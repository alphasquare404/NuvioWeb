import { attachRemuxMediaSources } from "./airplaySource.mjs";
import {
  BufferBudget,
  playbackBufferLimits,
  shouldThrottleAhead,
  isManagedBufferBlocked
} from "./bufferBudget.mjs";
import {
  createNativeSeekRecovery,
  isTimeBuffered,
  waitForBufferedSeek
} from "./nativeSeekRecovery.mjs";
import { OpfsCache, removeOwned } from "./opfsCache.mjs";
import { IO_BYTES } from "./mediaFragments.mjs";
import { createStartupPlayback, STARTUP_AHEAD_SECONDS } from "./startupPlayback.mjs";
import { clientRemuxFailureFacts, runStartupStep } from "./startupFailure.mjs";
import { createEmbeddedSubtitles } from "./embeddedSubtitles.mjs";
import { holdStaging, cleanOrphanStaging } from "./stagingLease.mjs";
import { openRemuxSourceCache } from "./remuxSourceCache.mjs";
import { MAX_CACHE_BYTES } from "./cacheIndex.mjs";
import { createPlaybackMetrics, metricMiB, metricSeconds } from "./playbackMetrics.mjs";
import { classicRemuxMediaSource } from "./mediaSourcePolicy.mjs";
import { createSourceHttpMetrics } from "./sourceHttpMetrics.mjs";
import { PLAYBACK_HISTORY_SECONDS } from "../playbackBufferPolicy.mjs";

const MINIMUM_TRIM_GUARD_SECONDS = 0.25;
// Transcode writes its output to disk. A bounded raw-source cache lets the
// subtitle worker reuse bytes the media producer already fetched instead of
// issuing its own range requests for the same MKV clusters.
const TRANSCODE_SOURCE_CACHE_MIB = 256;

function sourceReadPath(stats) {
  const fromCache = stats.sourceCacheHitBytes > 0 || stats.sourcePrefetchHitBytes > 0;
  if (stats.sourceDemandNetworkBytes > 0) return fromCache ? "cache-and-network" : "network";
  return fromCache ? "source-cache" : null;
}

export function createClientRemux({
  video,
  assetBase,
  version,
  cacheMaxMiB = MAX_CACHE_BYTES / 1024 ** 2,
  sourcePrefetchPages = "adaptive",
  memoryStaging = false,
  transcode = false,
  adaptiveKind = null,
  requestHeaders = {},
  expectedAudio = null,
  sourceFile = null,
  canResolveSource = () => false,
  resolveSource = async () => null,
  resolveMediaHead,
  onStatus = () => {},
  onMetrics,
  onError = () => {},
  onTracks = () => {},
  onCues = () => {},
  onDecodedCues,
  onAssScript
}) {
  const DefaultSource = globalThis.ManagedMediaSource || globalThis.MediaSource;
  const useMemoryStaging = memoryStaging && !transcode;
  // Adaptive inputs have no file-range cache to restore media evicted from MSE.
  const cacheOutput = !useMemoryStaging && Boolean(transcode || adaptiveKind);
  const ClassicSource = classicRemuxMediaSource({ transcode });
  const sourceHttp = createSourceHttpMetrics();
  let useClassic = Boolean(ClassicSource);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const capabilities = {
    secureContext: globalThis.isSecureContext,
    opfs: !!navigator.storage?.getDirectory
  };
  let film = null,
    session = null,
    producer = null,
    intent = 0,
    control = Promise.resolve(),
    latest = {},
    position = 0,
    logicalDuration = 0,
    audioIndex = 0,
    desiredPaused = false,
    desiredRate = 1,
    disposed = false,
    memoryJobId = 0;
  const subtitles = createEmbeddedSubtitles({
    video,
    assetBase,
    version,
    requestHeaders,
    onTracks,
    onCues,
    onDecodedCues,
    onAssScript,
    resolveSource: (url, signal) => (canResolveSource(url) ? resolveSource(url, signal) : null),
    resolveHead: (url, signal) =>
      resolveMediaHead?.(
        url,
        new URL(url).origin === new URL(film.sourceUrl).origin ? requestHeaders : {},
        signal
      ),
    onStatus,
    getTime: () => (isRestoring() ? session?.target || position : video.currentTime)
  });
  function isRestoring() {
    try {
      return (
        !session ||
        !session.sb ||
        (session.media.readyState !== "open" && session.media.readyState !== "ended") ||
        !session.seekApplied ||
        !session.startup?.ready ||
        !session.sb.buffered.length
      );
    } catch {
      return true;
    }
  }
  function render() {
    if (session && !isRestoring()) {
      position = Math.max(0, video.currentTime);
      desiredRate = video.playbackRate;
    }
    if (latest.duration > 0) logicalDuration = latest.duration;
    onStatus(snapshot());
  }
  function snapshot() {
    let bufferStart = null,
      bufferEnd = null;
    try {
      if (video.buffered.length) {
        bufferStart = video.buffered.start(0);
        bufferEnd = video.buffered.end(video.buffered.length - 1);
      }
    } catch {}
    return {
      bufferStart,
      bufferEnd,
      ...latest,
      ...film?.cache.stats(),
      sourceReadPath: sourceReadPath(latest),
      processing:
        latest.processing ||
        (transcode === "audio" ? "audio-transcode" : transcode ? "transcode" : "remux"),
      outputContainer: latest.mime?.startsWith("video/webm;") ? "webm" : latest.mime ? "fmp4" : "",
      position: isRestoring() ? position : Math.max(0, video.currentTime),
      duration: logicalDuration,
      restoring: isRestoring(),
      audioIndex,
      audioTracks: film?.audioTracks || [],
      subtitle: subtitles.snapshot()
    };
  }
  function fail(reason) {
    latest.state = "error";
    latest.reason = /^[a-z0-9-]+$/.test(reason) ? reason : "playback-error";
    render();
    onError(latest.reason);
  }
  function logFailure(phase, error) {
    session?.reportMetrics("error");
    const facts = clientRemuxFailureFacts(phase, error, latest, video);
    const detail = JSON.stringify({
      ...facts,
      conversion: transcode === "audio" ? "audio" : transcode ? "full" : "copy"
    });
    console.warn("[ClientRemux] failure", detail);
    if (globalThis.__NUVIO_PLAYBACK_STARTUP_DEBUG__ === true) {
      void fetch("/api/debug/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "media-worker",
          message: facts.reason,
          stack: detail,
          at: new Date().toISOString()
        })
      }).catch(() => {});
    }
  }
  async function clean(name) {
    if (!name) return;
    const root = await navigator.storage.getDirectory();
    const owned = await root.getDirectoryHandle("nuvio-remux-staging", { create: true });
    await removeOwned(owned, name);
  }
  function queue(fn) {
    const p = control.then(fn);
    control = p.catch(() => {});
    return p;
  }
  function active(s) {
    return session === s && s.intent === intent;
  }
  function observe(job, stats) {
    if (!film || job.owner !== film || !stats) return;
    film.sourceBytes += Math.max(0, (stats.bytes || 0) - job.lastBytes);
    job.lastBytes = stats.bytes || 0;
    job.stats = { ...job.stats, ...stats };
    if (session?.runId === job.id)
      latest = { ...latest, ...stats, targetSourceBytes: stats.bytes || 0 };
    else latest.prefetchSourceBytes = stats.bytes || 0;
  }
  function reply(job, data, value) {
    if (producer === job)
      job.worker.postMessage({ type: "reply", jobId: job.id, requestId: data.requestId, value });
  }
  function ack(job, data) {
    if (producer === job)
      job.worker.postMessage({
        type: "ack",
        jobId: job.id,
        requestId: data.requestId,
        unitId: data.entry?.id
      });
  }
  async function abortProducer() {
    const old = producer;
    producer = null;
    if (!old) return;
    old.resolveAbort.abort();
    old.worker.terminate();
    await old.owner.cache.finishRun(old.id);
    try {
      if (!useMemoryStaging) await clean(old.id);
    } finally {
      old.lease?.release();
      await old.lease?.finished?.();
    }
  }
  function detachRenderer() {
    const old = session;
    if (!old) return;
    clearInterval(old.metricsTimer);
    old.cancelOpen?.();
    if (old.metricsFrameId != null) video.cancelVideoFrameCallback?.(old.metricsFrameId);
    if (!isRestoring()) position = Math.max(0, video.currentTime);
    session = null;
    old.bufferedSeek?.controller.abort();
    old?.seekRecovery.dispose();
    old?.startup.dispose();
    video.pause();
    old.releaseMediaSources?.();
    video.removeAttribute("src");
    video.load();
    if (old?.objectUrl) URL.revokeObjectURL(old.objectUrl);
  }
  async function releasePlayback() {
    detachRenderer();
    await abortProducer();
  }
  async function closeCache(owner) {
    await Promise.all([owner.cache.close(), owner.sourceCache?.close()]);
  }
  async function closeFilm() {
    subtitles.dispose();
    await releasePlayback();
    const old = film;
    film = null;
    if (old) {
      latest.totalSourceBytesReported = old.sourceBytes;
      latest.cacheReplayBytes = old.replayBytes;
      await closeCache(old);
    }
    latest = {
      ...latest,
      state: "stopped",
      opfsBytes: 0,
      rangeRequestsInFlight: 0,
      currentRangeStartedAt: null,
      cacheBytes: 0,
      cacheReservedBytes: 0,
      cleaned: true
    };
    render();
  }
  function stop() {
    ++intent;
    session?.cancelOpen?.();
    return queue(closeFilm);
  }
  async function stopAfterMediaFailure(reason) {
    const preserveCache = Boolean(film && session?.startup.ready);
    if (preserveCache) ++intent;
    const cleanup = preserveCache ? queue(releasePlayback) : stop();
    const failureIntent = intent;
    try {
      await cleanup;
    } catch {
      reason = "client-cleanup-failed";
    }
    if (!disposed && failureIntent === intent) fail(reason);
  }
  function update(sb, action) {
    return new Promise((resolve, reject) => {
      const done = () => {
          sb.removeEventListener("error", bad);
          resolve();
        },
        bad = () => {
          sb.removeEventListener("updateend", done);
          reject(Error("sourcebuffer-error"));
        };
      sb.addEventListener("updateend", done, { once: true });
      sb.addEventListener("error", bad, { once: true });
      try {
        action();
      } catch (e) {
        sb.removeEventListener("error", bad);
        sb.removeEventListener("updateend", done);
        reject(e);
      }
    });
  }
  function useDefaultMediaSource(reason) {
    useClassic = false;
    if (globalThis.__NUVIO_PLAYBACK_STARTUP_DEBUG__ === true) {
      console.warn("[ClientRemux] media source fallback", { from: "classic-mse", reason });
    }
  }
  async function renderer(target, options) {
    if (!useClassic) return openRenderer(target, options, DefaultSource);
    const openingIntent = intent;
    try {
      return await openRenderer(target, options, ClassicSource, true);
    } catch (error) {
      if (openingIntent !== intent) return null;
      if (DefaultSource === ClassicSource) throw error;
      detachRenderer();
      useDefaultMediaSource("source-open");
      return openRenderer(target, options, DefaultSource);
    }
  }
  function retryManagedStartup(s, reason) {
    if (
      !s?.classic ||
      !active(s) ||
      s.seekApplied ||
      !useClassic ||
      DefaultSource === ClassicSource
    )
      return false;
    useDefaultMediaSource(reason);
    const retry = begin(s.target, film.sourceUrl, {
      autoplay: !desiredPaused,
      playbackRate: desiredRate,
      reason: "classic-mse-fallback"
    });
    const retryIntent = intent;
    void retry.catch((error) => {
      if (retryIntent !== intent) return;
      logFailure("output-setup", error);
      void stop().then(
        () => fail(error.message),
        () => fail("client-cleanup-failed")
      );
    });
    return true;
  }
  async function openRenderer(
    target,
    {
      autoplay = true,
      playbackRate = 1,
      reason = "manual",
      seekPath = "source-read",
      nativeSeekRecoveries = 0,
      runId
    } = {},
    Source,
    classic = false
  ) {
    subtitles.seek(target);
    const began = performance.now(),
      media = new Source(),
      s = {
        media,
        Source,
        classic,
        runId,
        target,
        began,
        intent,
        objectUrl: URL.createObjectURL(media),
        seekApplied: false,
        managedAllowed: Source !== globalThis.ManagedMediaSource,
        managedSignalSeen: false,
        budget: new BufferBudget({
          ...playbackBufferLimits(globalThis.navigator?.deviceMemory),
          requireRandomAccessPoints: true
        }),
        sb: null,
        autoplay,
        playbackRate
      };
    session = s;
    const mode = transcode === "audio" ? "audio-transcode" : transcode ? "transcode" : "remux";
    s.reportMetrics = createPlaybackMetrics(mode, () => measurePlayback(s), {
      log: onMetrics ? (_label, data) => onMetrics(data) : undefined
    });
    s.metricsTimer = setInterval(() => {
      if (
        sourcePrefetchPages === "adaptive" &&
        s.seekApplied &&
        producer &&
        producer.id === s.runId
      ) {
        producer.worker.postMessage({
          type: "source-playback-window",
          jobId: producer.id,
          bufferedAheadS: ahead(),
          playbackRate: video.playbackRate,
          paused: video.paused
        });
      }
      s.reportMetrics();
    }, 2000);
    if (onMetrics || globalThis.__NUVIO_PLAYBACK_STARTUP_DEBUG__ === true) sampleNativeFrame(s);
    s.seekRecovery = createNativeSeekRecovery({
      video,
      autoplay,
      isActive: () => active(s) && !!s.sb && s.seekApplied,
      recover: ({ time, autoplay, rate }) =>
        void seekTo(time, {
          autoplay,
          playbackRate: rate,
          nativeSeekRecoveries: nativeSeekRecoveries + 1,
          reason: "native-seekbar"
        }).catch((e) => fail(e.message))
    });
    s.startup = createStartupPlayback({
      video,
      target,
      isActive: () => active(s),
      wantsPlay: () => !desiredPaused,
      noteSeek: (time) => {
        s.seekApplied = true;
        s.seekRecovery.noteInternalSeek(time);
        latest.targetBufferedMs ??= Math.round(performance.now() - s.began);
      },
      onPhase: (phase, window) => {
        latest.startupPhase = phase;
        if (phase === "seek-settled" && producer && producer.id === s.runId) {
          producer.worker.postMessage({ type: "start-source-read-ahead", jobId: producer.id });
        }
        if (window) {
          latest.startupBufferedAheadSeconds = window.ahead;
          latest.startupRequiredAheadSeconds = window.required;
        }
      },
      onBlocked: (error) => {
        if (error?.name !== "NotAllowedError") return;
        latest.autoplayBlocked = true;
        render();
      }
    });
    if (Source === globalThis.ManagedMediaSource) {
      for (const event of ["startstreaming", "endstreaming"]) {
        media.addEventListener(event, () => {
          if (!active(s)) return;
          s.managedSignalSeen = true;
          s.managedAllowed = event === "startstreaming";
          latest.managedStreaming = s.managedAllowed;
        });
      }
    }
    latest = {
      state: "opening",
      requested: target,
      seekPath,
      mediaSource: Source === globalThis.ManagedMediaSource ? "managed-mse" : "classic-mse",
      bufferPolicy: classic ? "byte-budget" : "default",
      targetSourceBytes: 0,
      sourceRestartReason: reason,
      nativeSeekRecoveries,
      sessionInitMs: 0
    };
    render();
    const opened = new Promise((resolve, reject) => {
      const canFallback = classic && DefaultSource !== Source;
      const ready = () => finish();
      const timer = setTimeout(
        () => finish(Error("sourceopen-timeout")),
        canFallback ? 3500 : 10000
      );
      const finish = (error) => {
        clearTimeout(timer);
        media.removeEventListener("sourceopen", ready);
        if (error) reject(error);
        else resolve();
      };
      s.cancelOpen = ready;
      if (canFallback) s.rejectOpen = () => finish(Error("client-media-error"));
      media.addEventListener("sourceopen", ready, { once: true });
    });
    try {
      s.releaseMediaSources = attachRemuxMediaSources(video, s.objectUrl, film?.sourceUrl);
      video.load();
      video.playbackRate = playbackRate;
      await opened;
    } finally {
      s.cancelOpen?.();
      s.cancelOpen = null;
      s.rejectOpen = null;
    }
    if (!active(s)) return null;
    latest.sourceOpenMs = Math.round(performance.now() - began);
    return s;
  }
  function metadata(s, info) {
    if (!active(s)) return;
    const outputMimeSupported = s.Source.isTypeSupported(info.mime);
    latest = { ...latest, ...info, outputMimeSupported, requested: s.target, state: "remuxing" };
    if (!outputMimeSupported) throw Error("output-codecs-unsupported");
    if (film) {
      film.audioTracks = (info.audioTracks || []).map((track) => ({
        ...track,
        supported:
          track.supported &&
          (Boolean(transcode) ||
            (track.mimes || [track.mime]).some((mime) => mime && s.Source.isTypeSupported(mime)))
      }));
      onTracks();
    }
    s.sb = s.media.addSourceBuffer(info.mime);
    if (info.timestampOffset) s.sb.timestampOffset = info.timestampOffset;
    s.media.duration = info.duration;
  }
  function sampleNativeFrame(s) {
    if (s.metricsFrameId != null || typeof video.requestVideoFrameCallback !== "function") return;
    s.metricsFrameId = video.requestVideoFrameCallback((_now, frame) => {
      s.metricsFrameId = null;
      if (!active(s)) return;
      s.lastFrame = frame;
    });
  }
  function measurePlayback(s) {
    sampleNativeFrame(s);
    let quality;
    try {
      quality = video.getVideoPlaybackQuality?.();
    } catch {}
    const position = s.seekApplied ? video.currentTime : s.target;
    const fragment = latest.muxFragmentStart ?? latest.lastFragmentTimestamp;
    const sourceReads = latest.sourceReadsInFlight || 0;
    const totalFrames = quality?.totalVideoFrames ?? video.webkitDecodedFrameCount;
    const droppedFrames = quality?.droppedVideoFrames ?? video.webkitDroppedFrameCount;
    return {
      state: latest.state,
      position,
      network: { ...latest, sourceHttp: sourceHttp.snapshot() },
      markers: { processedThroughS: fragment },
      counts: {
        outputBytes: latest.muxedBytes,
        stagingWriteMs: latest.stagingWriteMs,
        appendedBytes: s.appendedBytes,
        appendUpdateMs: s.appendUpdateMs,
        outputFrames: totalFrames - droppedFrames,
        droppedFrames
      },
      processing: {
        phase: latest.pipelinePhase ?? null,
        fragmentStartS: metricSeconds(fragment),
        fragmentStartAheadS: metricSeconds(
          Number.isFinite(fragment) ? Math.max(0, fragment - position) : null
        ),
        inputPacketMiB: metricMiB(latest.inputPacketBytes),
        muxedMiB: metricMiB(latest.muxedBytes),
        cachedOutputAheadS:
          latest.cacheOutputEnd == null
            ? null
            : metricSeconds(Math.max(0, latest.cacheOutputEnd - position)),
        sourceReads,
        sourceReadAgeMs: sourceReads ? Math.max(0, Date.now() - latest.sourceReadStartedAt) : null,
        lastSourceReadMs: latest.lastSourceReadMs ?? null,
        sourceCacheReadMiB: metricMiB(latest.sourceCacheHitBytes),
        stagingWriteMs: Math.round(latest.stagingWriteMs || 0),
        waitingFor: latest.workerWaitingFor ?? null
      },
      player: {
        mediaSource: latest.mediaSource,
        bufferPolicy: latest.bufferPolicy,
        browserQuotaLimitS: s.quotaAheadSeconds ?? null,
        bufferedAheadS: metricSeconds(ahead(position)),
        appendedMiB: metricMiB(s.appendedBytes || 0),
        compressedMiB: metricMiB(s.budget.heldBytes),
        compressedLimitMiB: metricMiB(s.budget.limitBytes),
        lastAppendAgoMs:
          s.lastAppendAt == null ? null : Math.round(performance.now() - s.lastAppendAt),
        pendingAppendMiB: metricMiB(s.pendingAppendBytes || 0),
        appendUpdateMs: Math.round(s.appendUpdateMs || 0),
        waitingFor: latest.state === "backpressure" ? latest.backpressureReason : null,
        readyState: video.readyState,
        paused: video.paused,
        playbackRate: video.playbackRate,
        frameMediaS: metricSeconds(s.lastFrame?.mediaTime),
        frameDecodeMs: metricSeconds(s.lastFrame?.processingDuration * 1000),
        decodedAheadS: null,
        seekPath: latest.seekPath,
        sourceReadPath: sourceReadPath(latest),
        sourceDemandNetworkMiB: metricMiB(latest.sourceDemandNetworkBytes),
        sourceCacheReadMiB: metricMiB(latest.sourceCacheHitBytes),
        seekCacheMissReason: latest.cacheMissReason ?? null
      }
    };
  }
  function ahead(time = video.currentTime) {
    for (let i = 0; i < video.buffered.length; i++)
      if (time >= video.buffered.start(i) && time <= video.buffered.end(i))
        return video.buffered.end(i) - time;
    return 0;
  }
  async function trimBufferedBehind(s, cutoff) {
    const sb = s.sb;
    const cut = s.budget.trimPoint(cutoff);
    if (sb.buffered.length && sb.buffered.start(0) < cut) {
      latest.lastRemovalDependencyEnd = s.budget.removalDependencyEnd(cut);
      latest.removalCurrentTime = video.currentTime;
      await update(sb, () => sb.remove(0, cut));
      if (!active(s)) return;
      latest.lastRemovalEnd = cut;
      latest.bufferStartAfterRemoval = sb.buffered.length ? sb.buffered.start(0) : null;
    }
    s.budget.forgetBefore(cut);
  }

  async function appendBytes(s, bytes) {
    const sb = s.sb;
    let retryUntil = 0;
    let quotaPosition = video.currentTime;
    while (active(s)) {
      try {
        const began = performance.now();
        await update(sb, () => sb.appendBuffer(bytes));
        s.appendUpdateMs = (s.appendUpdateMs || 0) + performance.now() - began;
        s.appendedBytes = (s.appendedBytes || 0) + bytes.byteLength;
        s.lastAppendAt = performance.now();
        return;
      } catch (error) {
        if (error?.name === "QuotaExceededError" && active(s) && s.bufferedSeek) {
          await s.bufferedSeek.done;
          continue;
        }
        const bufferedAhead = ahead();
        if (error?.name !== "QuotaExceededError" || !s.seekApplied) {
          throw error;
        }
        if (!retryUntil) {
          // The browser can have a lower quota than our compressed-byte cap.
          // Leave headroom in subsequent appends and retry only unaccepted bytes.
          s.quotaAheadSeconds = Math.min(
            s.quotaAheadSeconds ?? Infinity,
            Math.max(4, bufferedAhead - 4)
          );
          latest.state = "backpressure";
          latest.backpressureReason = "browser-quota";
          retryUntil = performance.now() + 5000;
          quotaPosition = video.currentTime;
        } else if (video.currentTime > quotaPosition + 0.1) {
          quotaPosition = video.currentTime;
          retryUntil = performance.now() + 5000;
        } else if (performance.now() >= retryUntil) {
          throw error;
        }
        const keepBehind =
          !video.paused && bufferedAhead < STARTUP_AHEAD_SECONDS
            ? MINIMUM_TRIM_GUARD_SECONDS
            : PLAYBACK_HISTORY_SECONDS;
        await trimBufferedBehind(s, video.currentTime - keepBehind);
        while (active(s) && video.paused && !video.ended) {
          await sleep(100);
          retryUntil = performance.now() + 5000;
        }
        await sleep(100);
      }
    }
  }

  async function appendFile(s, file, boundary) {
    const sb = s.sb;
    if (!sb || !active(s)) return;
    if (boundary.first) {
      s.pendingAppendBytes = boundary.writeBytes;
      s.budget.noteRandomAccessPoints(
        boundary.randomAccessPoints || [],
        boundary.randomAccessGuardSeconds || 0
      );
      while (active(s)) {
        // An in-buffer jump can temporarily lower readyState while the old
        // position's samples are still in use by the renderer.
        if (s.bufferedSeek) {
          latest.state = "backpressure";
          latest.backpressureReason = "native-seek";
          await s.bufferedSeek.done;
          continue;
        }
        if (s.seekApplied) {
          const ranges = sb.buffered;
          s.budget.reconcileBuffered(
            Array.from({ length: ranges.length }, (_, index) => [
              ranges.start(index),
              ranges.end(index)
            ])
          );
        }
        const { trimBefore } = s.budget.plan(boundary.writeBytes, video.currentTime);
        await trimBufferedBehind(s, trimBefore);
        if (!active(s)) return;
        if (s.bufferedSeek) continue;
        let plan = s.budget.plan(boundary.writeBytes, video.currentTime);
        if (
          plan.bytePressure &&
          s.seekApplied &&
          !video.paused &&
          ahead() < STARTUP_AHEAD_SECONDS
        ) {
          // Give new frames space if preserving history would stop playback.
          await trimBufferedBehind(s, video.currentTime - MINIMUM_TRIM_GUARD_SECONDS);
          if (!active(s)) return;
          if (s.bufferedSeek) continue;
          plan = s.budget.plan(boundary.writeBytes, video.currentTime);
        }
        latest.compressedByteBudget = s.budget.limitBytes;
        latest.maxCompressedByteBudget = s.budget.maxBytes;
        latest.videoRemovalGuardSeconds = s.budget.reorderGuardSeconds;
        const bufferedAhead = ahead();
        const managedBlocked = isManagedBufferBlocked({
            signalSeen: s.managedSignalSeen,
            allowed: s.managedAllowed,
            seekApplied: s.seekApplied,
            hasBufferedData: bufferedAhead > 0.02
          }),
          seekBlocked = s.seekRecovery.pending;
        latest.bufferedAheadSeconds = bufferedAhead;
        const timeBlocked = shouldThrottleAhead({
          aheadSeconds: bufferedAhead,
          readyState: video.readyState,
          paused: video.paused,
          limitSeconds: s.quotaAheadSeconds ?? (s.classic ? Infinity : undefined)
        });
        if (!plan.bytePressure && !timeBlocked && !managedBlocked && !seekBlocked) break;
        if (plan.bytePressure && !s.seekApplied)
          throw Error("startup-window-exceeds-buffer-budget");
        if (plan.bytePressure && !video.paused && video.readyState < 3 && !seekBlocked)
          throw Error("decoder-not-ready-within-buffer-budget");
        if (plan.bytePressure && bufferedAhead <= 0 && !video.paused && !seekBlocked)
          throw Error("buffer-budget-cannot-progress");
        latest.state = "backpressure";
        latest.backpressureReason = seekBlocked
          ? "native-seek"
          : plan.bytePressure
            ? "bytes"
            : managedBlocked
              ? "managed"
              : s.quotaAheadSeconds == null
                ? "time"
                : "browser-quota";
        if (plan.bytePressure) latest.byteBudgetWaits = (latest.byteBudgetWaits || 0) + 1;
        const job = producer;
        if (
          film?.sourceCache &&
          job?.id === s.runId &&
          s.startup.ready &&
          bufferedAhead >= 4 &&
          performance.now() >= (job.nextSourceWarmup || 0)
        ) {
          job.nextSourceWarmup = performance.now() + 500;
          job.worker.postMessage({ type: "warm-source", jobId: job.id });
        }
        maybePrefetch(s);
        await sleep(100);
      }
      if (!active(s)) return;
      s.budget.reserve(boundary.writeBytes);
    }
    for (let at = 0; at < file.size && active(s); at += IO_BYTES) {
      const bytes = await file.slice(at, at + IO_BYTES).arrayBuffer();
      if (!active(s)) return;
      await appendBytes(s, bytes);
      if (!active(s)) return;
      s.pendingAppendBytes = Math.max(0, s.pendingAppendBytes - bytes.byteLength);
      latest.firstAppendMs ??= Math.round(performance.now() - s.began);
      const rangeIndex = sb.buffered.length - 1;
      const end = rangeIndex >= 0 ? sb.buffered.end(rangeIndex) : 0;
      const start = rangeIndex >= 0 ? sb.buffered.start(rangeIndex) : undefined;
      s.budget.append(bytes.byteLength, end, boundary.last && at + IO_BYTES >= file.size, start);
      latest.retainedCompressedBytes = s.budget.heldBytes;
      latest.reservedCompressedBytes = s.budget.reservedBytes;
      latest.peakRetainedCompressedBytes = Math.max(
        latest.peakRetainedCompressedBytes || 0,
        s.budget.heldBytes
      );
      if (s.seekApplied && sb.buffered.length) {
        video.playbackRate = desiredRate;
        if (desiredPaused) video.pause();
      }
      latest.state = "remuxing";
    }
    // A range may expose audio samples before the complete muxer unit has landed.
    // Apply the initial position only at its final OPFS/MSE boundary, then play
    // after the browser has settled that seek. Do not await it in the producer queue.
    s.startup.completeBoundary(boundary.last);
    if (s.startup.ready) latest.state = "playing";
    render();
  }
  async function appendEntry(s, entry) {
    const owner = film;
    if (!owner || !owner.cache.pin(entry.id)) throw Error("cache-file-missing");
    try {
      const file = await owner.cache.file(entry);
      if (!active(s)) return;
      await appendFile(s, file, {
        writeBytes: file.size,
        first: true,
        last: true,
        randomAccessPoints: entry.timing?.randomAccessPoints || [],
        randomAccessGuardSeconds: entry.timing?.reorderGuardSeconds || 0
      });
      if (s.replay) owner.replayBytes += file.size;
    } finally {
      owner.cache.unpin(entry.id);
    }
  }
  function delivery(job, fn) {
    job.delivery = job.delivery.then(fn).catch(async (e) => {
      if (producer === job) {
        if (job.prefetch) {
          job.failed = true;
          latest.prefetchFailed = true;
          await abortProducer();
        } else {
          logFailure("output-append", e);
          await stop();
          fail(e.message);
        }
      }
    });
  }
  async function launchProducer(start, { prefetch = false, frontier = start } = {}) {
    if (!film) return null;
    const owner = film,
      expectedIntent = intent,
      id = useMemoryStaging ? String(++memoryJobId) : crypto.randomUUID(),
      cached = cacheOutput && (await runStartupStep("cache-run", () => owner.cache.createRun(id)));
    if (film !== owner || expectedIntent !== intent || producer) {
      await owner.cache.finishRun(id);
      return null;
    }
    const lease = useMemoryStaging
      ? null
      : await runStartupStep("staging-lock", () => holdStaging(id));
    if (film !== owner || expectedIntent !== intent || producer) {
      lease?.release();
      await owner.cache.finishRun(id);
      return null;
    }
    let worker;
    try {
      worker = await runStartupStep(
        "media-worker",
        () => new Worker(new URL("cache-worker.js", assetBase), { type: "module" })
      );
    } catch (error) {
      lease?.release();
      await lease?.finished();
      await owner.cache.finishRun(id);
      throw error;
    }
    const job = {
      id,
      owner,
      worker,
      Source: session?.Source || DefaultSource,
      lease,
      resolveAbort: new AbortController(),
      prefetch,
      info: null,
      init: null,
      units: [],
      queuedBytes: 0,
      cachedEnd: start,
      stats: {},
      lastBytes: 0,
      delivery: Promise.resolve(),
      failed: false
    };
    producer = job;
    if (!prefetch && session) session.runId = id;
    worker.onmessage = ({ data }) => {
      if (producer !== job || data.jobId !== id) return;
      if (data.type === "source-http") {
        sourceHttp.record(data.event);
        return;
      }
      observe(job, data.stats);
      let phase = "producer";
      void (async () => {
        if (data.type === "resolve-source") {
          const resolved = await resolveSource(owner.sourceUrl, job.resolveAbort.signal);
          reply(job, data, resolved);
        } else if (data.type === "resolve-media-head") {
          const sameOrigin = new URL(data.url).origin === new URL(owner.sourceUrl).origin;
          const size = await resolveMediaHead?.(
            data.url,
            sameOrigin ? requestHeaders : {},
            job.resolveAbort.signal
          );
          reply(job, data, size);
        } else if (data.type === "supports-output") {
          const { mime, audio } = data.output;
          let supported = job.Source.isTypeSupported(mime);
          if (supported && audio?.channels > 2) {
            try {
              const answer = await Promise.race([
                navigator.mediaCapabilities?.decodingInfo({ type: "media-source", audio }),
                sleep(750)
              ]);
              supported = answer?.supported === true;
            } catch {
              supported = false;
            }
          }
          reply(job, data, supported);
        } else if (data.type === "transcode-credit") {
          while (producer === job && session?.runId === id) {
            const durable = job.init && owner.cache.enabled;
            const target = Math.max(30, (job.info?.duration || 0) / 2);
            const waiting = durable
              ? job.cachedEnd - Math.max(video.currentTime, session.target) >= target ||
                job.queuedBytes >= owner.cache.index.limit / 2 ||
                job.queuedUnits >= 128
              : shouldThrottleAhead({
                  aheadSeconds: ahead(),
                  readyState: video.readyState,
                  paused: video.paused,
                  limitSeconds: Math.min(
                    session.quotaAheadSeconds ?? Infinity,
                    video.paused ? 12 : 24
                  )
                });
            if (!waiting) break;
            await sleep(100);
          }
          reply(job, data, true);
        } else if (data.type === "reserve") {
          const accepted = await owner.cache.reserve(data.entry);
          if (producer !== job) {
            if (accepted) await owner.cache.discard(data.entry.id);
            return;
          }
          reply(job, data, accepted);
        } else if (data.type === "discard") {
          await owner.cache.discard(data.unitId);
          reply(job, data, true);
        } else if (data.type === "evict") {
          await owner.cache.evictUnpinned();
          reply(job, data, true);
        } else if (data.type === "metadata") {
          phase = "output-setup";
          if (owner.size != null && owner.size !== data.stats.size) throw Error("source-changed");
          owner.size = data.stats.size;
          job.info = data.info;
          owner.cache.setInfo(id, data.info);
          if (!prefetch && session?.runId === id) metadata(session, data.info);
          reply(job, data, true);
        } else if (data.type === "capabilities") {
          latest.workerCapabilities = data.workerCapabilities;
        } else if (data.type === "unit") {
          const entry = await owner.cache.commit(data.entry.id);
          if (producer !== job) return;
          if (entry.kind === "init") {
            job.init = entry;
            if (job.prefetch) ack(job, data);
            else
              delivery(job, async () => {
                if (session?.runId === id) await appendEntry(session, entry);
                ack(job, data);
              });
          } else if (job.prefetch) {
            job.units.push({ entry, data });
          } else {
            const end = Math.min(
              entry.timing.video.at(-1)?.[1] ?? Infinity,
              job.info?.audio ? (entry.timing.audio.at(-1)?.[1] ?? -Infinity) : Infinity
            );
            if (Number.isFinite(end)) job.cachedEnd = Math.max(job.cachedEnd, end);
            latest.cacheOutputEnd = job.cachedEnd;
            job.queuedBytes += entry.bytes;
            job.queuedUnits = (job.queuedUnits || 0) + 1;
            // Committed disk files stay pinned until the renderer has consumed
            // them. The encoder can continue while MSE has enough data.
            ack(job, data);
            delivery(job, async () => {
              try {
                if (session?.runId === id) await appendEntry(session, entry);
              } finally {
                owner.cache.unpin(entry.id);
                job.queuedBytes -= entry.bytes;
                job.queuedUnits--;
              }
            });
          }
        } else if (data.type === "chunk") {
          if (job.prefetch) throw Error("cache-prefetch-unavailable");
          delivery(job, async () => {
            if (session?.runId === id) await appendFile(session, data.file, data.boundary);
            ack(job, data);
          });
        } else if (data.type === "cache-failed") {
          owner.cache.disable(data.reason);
          latest.cacheWriteFailure = data.reason;
        } else if (data.type === "sealed-end") {
          job.eof = true;
          owner.cache.eof(id);
        } else if (data.type === "done") {
          delivery(job, async () => {
            if (session?.runId === id) {
              latest.state = "remux-complete";
              if (session.media.readyState === "open") session.media.endOfStream();
              render();
            }
          });
        } else if (data.type === "error") {
          const error = Error(data.reason);
          if (data.name) error.workerErrorName = data.name;
          if (data.errorDetail) error.workerErrorDetail = data.errorDetail;
          throw error;
        }
        render();
      })().catch(async (e) => {
        if (producer !== job) return;
        if (
          session?.runId === id &&
          (e.message === "output-codecs-unsupported" ||
            (phase === "output-setup" &&
              ["NotSupportedError", "QuotaExceededError", "InvalidStateError"].includes(e.name))) &&
          retryManagedStartup(session, "output-setup")
        )
          return;
        if (job.prefetch) {
          job.failed = true;
          latest.prefetchFailed = true;
          await abortProducer();
        } else {
          logFailure(phase, e);
          await stopAfterMediaFailure(e.message);
        }
      });
    };
    worker.onerror = () => {
      if (producer !== job) return;
      logFailure("media-worker", Error("worker-error"));
      void stopAfterMediaFailure("worker-error");
    };
    worker.postMessage({
      type: "start",
      requestHeaders,
      expectedAudio,
      transcode,
      adaptiveKind,
      sourceFile: sourceFile || null,
      hostResolveAvailable: canResolveSource(owner.sourceUrl),
      hostMediaHeadAvailable: typeof resolveMediaHead === "function",
      version,
      audioIndex,
      jobId: id,
      url: owner.sourceUrl,
      start,
      session: id,
      cacheSession: cached ? owner.cache.id : null,
      sourceCacheId: owner.sourceCache?.id,
      sourceCacheLimit: owner.sourceCache?.limit,
      sourcePrefetchPages,
      memoryStaging: useMemoryStaging,
      expectedSourceSize: owner.size,
      prefetch,
      prefetchEnd: frontier + 20
    });
    return job;
  }
  function maybePrefetch(s) {
    if (
      !active(s) ||
      !s.replay ||
      !s.seekApplied ||
      s.prefetchStarting ||
      producer ||
      s.eof ||
      s.replayEnd - video.currentTime > 20 ||
      video.paused
    )
      return;
    s.prefetchStarting = true;
    void launchProducer(s.replayEnd, { prefetch: true, frontier: s.replayEnd })
      .catch(() => {
        latest.prefetchFailed = true;
      })
      .finally(() => (s.prefetchStarting = false));
  }
  async function replay(s, hit) {
    const owner = film;
    s.replay = true;
    s.replayEnd = hit.end;
    s.eof = hit.init.eof && hit.end >= latest.duration - 0.1;
    try {
      await appendEntry(s, hit.init);
      for (let i = 0; i < hit.units.length && active(s); i++) {
        const next = hit.units[i + 1];
        if (next) owner.cache.pin(next.id);
        try {
          await appendEntry(s, hit.units[i]);
        } finally {
          if (next) owner.cache.unpin(next.id);
        }
        maybePrefetch(s);
      }
      if (!active(s)) return;
      if (!s.seekApplied) throw Error("cache-range-too-short");
      if (s.eof) {
        latest.state = "remux-complete";
        s.media.endOfStream();
        return;
      }
      while (active(s) && video.currentTime < s.replayEnd - 0.12) {
        maybePrefetch(s);
        if (video.readyState < 3 && ahead() < 0.25) break;
        await sleep(100);
      }
      if (!active(s)) return;
      const position = video.currentTime;
      const atFrontier = position >= s.replayEnd - 0.12;
      const target = atFrontier ? s.replayEnd : position,
        options = {
          autoplay: !video.paused,
          playbackRate: video.playbackRate,
          reason: "cache-frontier",
          seekPath: "source-read"
        };
      await queue(async () => {
        if (!active(s)) return;
        const job = producer;
        if (atFrontier && job?.prefetch && job.info && job.init && job.units.length) {
          detachRenderer();
          const next = await renderer(target, { ...options, runId: job.id });
          if (!next) return;
          metadata(next, job.info);
          job.prefetch = false;
          job.worker.postMessage({ type: "activate", jobId: job.id });
          delivery(job, () => appendEntry(next, job.init));
          for (const item of job.units.splice(0))
            delivery(job, async () => {
              try {
                await appendEntry(next, item.entry);
              } finally {
                owner.cache.unpin(item.entry.id);
              }
              ack(job, item.data);
            });
          latest.cacheTransitions = owner.transitions = owner.transitions + 1;
        } else {
          await releasePlayback();
          const next = await renderer(target, options);
          if (next) await launchProducer(target);
          latest.cacheTransitions = owner.transitions = owner.transitions + 1;
        }
      });
    } catch (error) {
      if (active(s)) {
        const short = error.message === "cache-range-too-short";
        latest.cacheMissReason = short ? "range-too-short" : "file-unavailable";
        if (!short) await owner.cache.invalidateRun(hit.runId);
        if (!active(s)) return;
        await begin(isRestoring() ? s.target : video.currentTime, owner.sourceUrl, {
          autoplay: !desiredPaused,
          playbackRate: desiredRate,
          reason: "cache-read-fallback"
        });
      }
    }
  }
  function begin(
    start = 0,
    overrideUrl,
    { autoplay = true, playbackRate = video.playbackRate, newFilm = false, ...opts } = {}
  ) {
    desiredPaused = !autoplay;
    desiredRate = playbackRate;
    const targetIntent = ++intent,
      sourceUrl = new URL(overrideUrl, location.href).href;
    return queue(async () => {
      if (targetIntent !== intent) return;
      if (disposed) return;
      if (
        !DefaultSource ||
        (!useMemoryStaging && (!capabilities.secureContext || !capabilities.opfs)) ||
        typeof Worker !== "function"
      )
        throw Error("required-browser-api-unavailable");
      const sourceProtocol = new URL(sourceUrl).protocol;
      const localSource = Boolean(sourceFile) || sourceProtocol === "blob:";
      if (!["http:", "https:"].includes(sourceProtocol) && !localSource)
        throw Error("http-source-required");
      await runStartupStep("release-playback", releasePlayback);
      if (!film || film.sourceUrl !== sourceUrl || newFilm) {
        const old = film;
        film = null;
        if (old) await runStartupStep("cache-close", () => closeCache(old));
        if (!useMemoryStaging) void cleanOrphanStaging();
        const cache = await runStartupStep("cache-open", () =>
          cacheOutput
            ? OpfsCache.open(undefined, undefined, cacheMaxMiB * 1024 * 1024)
            : new OpfsCache()
        );
        const sourceCache =
          localSource || useMemoryStaging || adaptiveKind
            ? null
            : await runStartupStep("cache-open", () =>
                openRemuxSourceCache(
                  Math.min(cacheMaxMiB, transcode ? TRANSCODE_SOURCE_CACHE_MIB : cacheMaxMiB) *
                    1024 *
                    1024
                )
              );
        if (targetIntent !== intent) {
          await closeCache({ cache, sourceCache });
          return;
        }
        film = {
          sourceUrl,
          cache,
          sourceCache,
          size: null,
          sourceBytes: 0,
          replayBytes: 0,
          transitions: 0
        };
        if (!adaptiveKind && !localSource) {
          if (!old || old.sourceUrl !== sourceUrl)
            subtitles.setSource(sourceUrl, { sourceCacheId: sourceCache?.id });
          else if (old.sourceCache?.id !== sourceCache?.id)
            subtitles.setSourceCache(sourceCache?.id);
        }
      }
      if (targetIntent !== intent) return;
      const s = await runStartupStep("renderer-open", () =>
        renderer(start, { autoplay, playbackRate, ...opts })
      );
      if (s) await runStartupStep("producer-start", () => launchProducer(start));
    });
  }
  async function seekTo(
    time,
    {
      autoplay = isRestoring() || session?.bufferedSeek ? !desiredPaused : !video.paused,
      playbackRate = desiredRate,
      reopen = false,
      ...opts
    } = {}
  ) {
    desiredPaused = !autoplay;
    desiredRate = playbackRate;
    const owner = film;
    if (!owner || !Number.isFinite(time)) return;
    const duration = Number(latest.duration),
      target = Math.max(0, Math.min(duration > 0 ? duration - 0.05 : Infinity, time));
    const current = session;
    if (current?.bufferedSeek) {
      current.bufferedSeek.controller.abort();
      current.bufferedSeek = null;
    }
    if (
      !reopen &&
      current &&
      active(current) &&
      current.startup.ready &&
      isTimeBuffered(video, target)
    ) {
      const controller = new AbortController();
      const applySeek = (time) => {
        subtitles.seek(time);
        current.seekRecovery.noteInternalSeek(time);
        video.currentTime = time;
      };
      const seek = {
        controller,
        done: waitForBufferedSeek(
          video,
          target,
          controller.signal,
          current.classic ? applySeek : undefined
        )
      };
      current.bufferedSeek = seek;
      try {
        latest.seekPath = "buffer";
        latest.requested = target;
        latest.cacheMissReason = null;
        if (desiredPaused && !video.paused) video.pause();
        applySeek(target);
        video.playbackRate = playbackRate;
        current.reportMetrics("seek", target);
        const ready = await seek.done;
        if (!active(current) || current.bufferedSeek !== seek) return;
        if (!ready) {
          if (globalThis.__NUVIO_PLAYBACK_STARTUP_DEBUG__ === true) {
            console.warn("[ClientRemux] buffered seek reopening", {
              target,
              currentTime: video.currentTime,
              seeking: video.seeking,
              readyState: video.readyState,
              bufferedAheadS: ahead(target)
            });
          }
          return seekTo(target, {
            ...opts,
            autoplay: !desiredPaused,
            playbackRate: desiredRate,
            reopen: true,
            reason: "buffered-seek-timeout"
          });
        }
      } finally {
        controller.abort();
        if (current.bufferedSeek === seek) current.bufferedSeek = null;
      }
      if (!desiredPaused && video.paused) await video.play();
      render();
      return;
    }
    session?.reportMetrics("seek", target);
    const request = ++intent;
    session?.cancelOpen?.();
    return queue(async () => {
      if (request !== intent || film !== owner) return;
      await releasePlayback();
      if (request !== intent || film !== owner) return;
      const required =
        duration > 0
          ? Math.min(STARTUP_AHEAD_SECONDS, Math.max(0, duration - target - 0.05))
          : STARTUP_AHEAD_SECONDS;
      const hit = owner.cache.lookup(target, required);
      const s = await renderer(target, {
        autoplay,
        playbackRate,
        ...opts,
        reason: opts.reason || "seek",
        seekPath: hit ? "opfs" : "source-read",
        runId: hit?.runId
      });
      if (!s || request !== intent || film !== owner) return;
      if (hit) {
        latest.cacheHits = owner.hits = (owner.hits || 0) + 1;
        metadata(s, hit.init.info);
        void replay(s, hit);
      } else {
        latest.cacheMissReason = "no-playable-cache-range";
        await launchProducer(target);
      }
    });
  }

  const interceptClassicStartupError = (event) => {
    if (event.detail || !session?.classic || !active(session)) return;
    if (session.rejectOpen) session.rejectOpen();
    else if (!retryManagedStartup(session, "native-media")) return;
    event.stopImmediatePropagation();
  };
  const errorHandler = (event) => {
    if (event.detail) return; // Controller reports must not recursively become native failures.
    if (session) {
      logFailure("native-media", Error("client-media-error"));
      void stopAfterMediaFailure("client-media-error");
    }
  };
  const playHandler = () => {
    desiredPaused = false;
  };
  const pauseHandler = () => {
    if (!isRestoring()) desiredPaused = true;
  };
  const waitingHandler = () => session?.reportMetrics("waiting");
  const endedHandler = () => session?.reportMetrics("ended");
  video.addEventListener("play", playHandler);
  video.addEventListener("pause", pauseHandler);
  if (ClassicSource) video.addEventListener("error", interceptClassicStartupError, true);
  video.addEventListener("error", errorHandler);
  video.addEventListener("waiting", waitingHandler);
  video.addEventListener("ended", endedHandler);
  return {
    start({ url, start = 0, audioIndex: index = 0, autoplay = true, playbackRate = 1 }) {
      audioIndex = index;
      position = start;
      return begin(start, url, { autoplay, playbackRate, newFilm: true });
    },
    seek: seekTo,
    async recover(time, { paused = false } = {}) {
      if (!film || disposed) return false;
      await seekTo(time, { autoplay: !paused, reopen: true, reason: "playback-recovery" });
      return Boolean(session && !disposed);
    },
    snapshot,
    pause() {
      desiredPaused = true;
      video.pause();
    },
    resume() {
      desiredPaused = false;
      // A resume during loading records intent; it must not start an empty source.
      if (session && !session.startup.ready) return Promise.resolve();
      latest.autoplayBlocked = false;
      const current = session;
      const result = video.play();
      result?.catch((error) => {
        if (disposed || current !== session || error?.name !== "NotAllowedError") return;
        latest.autoplayBlocked = true;
        render();
      });
      return result;
    },
    setRate(rate) {
      desiredRate = rate;
      video.playbackRate = rate;
    },
    async selectAudio(index) {
      if (!Number.isInteger(index) || !film?.audioTracks[index]?.supported) return false;
      if (index === audioIndex) return true;
      const url = film.sourceUrl,
        time = isRestoring() ? position : video.currentTime;
      audioIndex = index;
      await begin(time, url, {
        autoplay: !desiredPaused,
        playbackRate: desiredRate,
        newFilm: true,
        reason: "audio-change"
      });
      return true;
    },
    getSubtitleTracks: () => subtitles.tracks(),
    selectSubtitle: (id) => subtitles.select(id),
    bitmapSubtitleActive: () => subtitles.bitmapActive(),
    bitmapSubtitleFrame: (time) => subtitles.bitmapFrame(time),
    prepareSubtitle: (id) => subtitles.prepare(id),
    readSubtitleTimeline: (chooseTrack, signal) => subtitles.readTimeline(chooseTrack, signal),
    setSubtitleDelay: (delay) => subtitles.setDelay(delay),
    async dispose() {
      if (disposed) return;
      disposed = true;
      video.removeEventListener("play", playHandler);
      video.removeEventListener("pause", pauseHandler);
      video.removeEventListener("error", errorHandler);
      if (ClassicSource) video.removeEventListener("error", interceptClassicStartupError, true);
      video.removeEventListener("waiting", waitingHandler);
      video.removeEventListener("ended", endedHandler);
      subtitles.destroy();
      await stop();
    }
  };
}
