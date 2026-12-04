import {
  ALL_FORMATS,
  AudioBufferSink,
  BlobSource,
  CanvasSink,
  CustomSource,
  Input,
  VideoSampleSink
} from "mediabunny";
import { createRangeFetcher, readRange } from "./range.mjs";
import { createSourceReader } from "./sourceReader.mjs";
import { ensureAudioDecoder, ensureVideoDecoder } from "./decoderSupport.mjs";
import { createDecodeNetworkBuffer } from "./decodeNetworkBuffer.mjs";
import { createPlaybackMetrics, metricMiB, metricSeconds, rangeAhead } from "./playbackMetrics.mjs";
import { createSourceHttpMetrics, isTorBoxCdnHost } from "./sourceHttpMetrics.mjs";
import { openAdaptiveInput } from "./adaptiveInput.mjs";
import { retainAdaptiveSourceHistory } from "./adaptiveSourceHistory.mjs";
import { decodeStartupDecision } from "./decodeStartup.mjs";
import { decodePlaybackWindow, decodeStarvedTrack } from "./decodePlaybackWindow.mjs";

const AUDIO_AHEAD = 2;
// A short lead and a bigger read cache let a software decoder absorb network
// jitter instead of restarting on the first slow range request.
const START_LEAD = 0.25;
const DECODE_CACHE_BYTES = 8 * 1024 * 1024;
const READ_CHUNK_BYTES = 512 * 1024;
const MIB = 1024 * 1024;
const MIN_PICTURE_BYTES = 64 * 1024;
const MIN_SOUND_BYTES = 4 * 1024;
const BUFFER_TIMEOUT_MS = 15000;
const RECOVERY_AHEAD_SECONDS = 3;
const RECOVERY_MAX_WAIT_MS = 4000;
const STALL_REPORT_INTERVAL_MS = 5000;
const sourceStats = new WeakMap();

export async function openDecodeSource({
  url,
  headers,
  signal,
  resolveSource,
  prefetch = true,
  adaptiveKind
}) {
  if (adaptiveKind) {
    const stats = {};
    const sourceHttp = prefetch ? createSourceHttpMetrics() : null;
    const input = await openAdaptiveInput({
      url,
      kind: adaptiveKind,
      headers,
      signal,
      stats,
      onHttpEvent: (target) =>
        sourceHttp?.record({
          type: "request",
          at: Date.now(),
          torBoxCdn: isTorBoxCdnHost(target.hostname)
        })
    });
    const adaptiveHistory = prefetch ? retainAdaptiveSourceHistory(input, signal) : null;
    sourceStats.set(input, { stats, sourceHttp, adaptiveHistory });
    return input;
  }
  let source;
  let stats;
  let networkBuffer;
  let sourceHttp;
  if (url.startsWith("blob:")) {
    source = new BlobSource(await (await fetch(url, { signal })).blob());
  } else {
    stats = {};
    if (prefetch) sourceHttp = createSourceHttpMetrics();
    const fetcher = createRangeFetcher(url, headers, fetch, resolveSource, sourceHttp?.record);
    await readRange(url, 0, 1, signal, stats, fetcher);
    const read = createSourceReader({ url, signal, stats, fetcher });
    if (prefetch) {
      networkBuffer = createDecodeNetworkBuffer({ url, signal, stats, fetcher, readDirect: read });
    }
    source = new CustomSource({
      getSize: () => stats.size,
      maxCacheSize: DECODE_CACHE_BYTES,
      dispose: () => networkBuffer?.close(),
      read(start, end) {
        if (networkBuffer) return networkBuffer.read(start, end);
        if (end - start <= READ_CHUNK_BYTES) return read(start, end);
        const cancel = new AbortController();
        const readSignal = signal ? AbortSignal.any([signal, cancel.signal]) : cancel.signal;
        let offset = start;
        // Mediabunny can request a span larger than a single HTTP range read.
        // Yield each piece as it arrives so a pending sample can use it immediately.
        return new ReadableStream(
          {
            async pull(controller) {
              const next = Math.min(offset + READ_CHUNK_BYTES, end);
              const bytes = await readRange(url, offset, next, readSignal, stats, fetcher);
              readSignal.throwIfAborted();
              controller.enqueue(bytes);
              offset = next;
              if (offset === end) controller.close();
            },
            cancel() {
              cancel.abort();
            }
          },
          { highWaterMark: 0 }
        );
      }
    });
  }
  const input = new Input({ source, formats: ALL_FORMATS });
  sourceStats.set(input, { stats, networkBuffer, sourceHttp, local: !stats });
  return input;
}

export async function openSeekThumbnailSource(options) {
  options.signal?.throwIfAborted();
  const input = await openDecodeSource({
    ...options,
    adaptiveKind: options.adaptiveKind || (options.hls ? "hls" : null),
    prefetch: false
  });
  const onAbort = () => input.dispose();
  const dispose = () => {
    options.signal?.removeEventListener("abort", onAbort);
    input.dispose();
  };
  try {
    options.signal?.addEventListener("abort", onAbort, { once: true });
    options.signal?.throwIfAborted();
    let video = await input.getPrimaryVideoTrack();
    if (!video || (await video.isLive())) {
      throw Error("Seek thumbnail decoder unavailable");
    }
    if (options.hls && !(await video.canDecode())) {
      // Prefer a native decoder on another rendition before using software.
      video = (await input.getPrimaryVideoTrack({ filter: (track) => track.canDecode() })) || video;
    }
    if (!(await ensureVideoDecoder(video))) throw Error("Seek thumbnail decoder unavailable");
    const first = await video.getFirstTimestamp();
    // "cover" fills the 16:9 preview with the frame. "contain" letterboxes any
    // wider or taller source, and those black bars read as part of the thumbnail.
    const sink = new CanvasSink(video, { width: 160, height: 90, fit: "cover" });
    return {
      async frame(seconds) {
        return (await sink.getCanvas(first + seconds))?.canvas || null;
      },
      dispose
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

export async function createDecodePlayback({
  input,
  canvas,
  audioContext,
  chooseAudio,
  onState,
  onFrame = () => {},
  onError
}) {
  const video = await input.getPrimaryVideoTrack();
  let decoder = "browser";
  if (
    !video ||
    !(await ensureVideoDecoder(video, () => {
      decoder = "software";
    }))
  )
    throw Error("Video decoder unavailable");
  if (await video.isLive()) throw Error("adaptive-hls-live-unsupported");
  const tracks = await input.getAudioTracks();
  if (tracks.length > 32) throw Error("Too many audio tracks");
  const [first, duration, format, videoCodec, videoCodecString, audioTracks] = await Promise.all([
    input.getFirstTimestamp([video]),
    input.getDurationFromMetadata([video]),
    input.getFormat(),
    video.getCodec().catch(() => null),
    video.getCodecParameterString().catch(() => null),
    Promise.all(
      tracks.map(async (track, index) => {
        const [language, name, codec, channels, sampleRate, disposition] = await Promise.all([
          track.getLanguageCode(),
          track.getName(),
          track.getCodec(),
          track.getNumberOfChannels().catch(() => 0),
          track.getSampleRate().catch(() => 0),
          track.getDisposition()
        ]);
        return {
          index,
          language,
          name,
          codec,
          channels,
          sampleRate,
          disposition,
          default: disposition.default
        };
      })
    )
  ]);
  const length = (duration ?? (await video.computeDuration())) - first;
  if (!Number.isFinite(length) || length <= 0) throw Error("Video duration unavailable");
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw Error("Canvas unavailable");
  const gain = audioContext.createGain();
  gain.connect(audioContext.destination);
  const deviceMemory = globalThis.navigator?.deviceMemory ?? 0;
  const pictureLimit = (deviceMemory >= 16 ? 128 : deviceMemory >= 8 ? 96 : 64) * MIB;
  const soundLimit = (deviceMemory >= 8 ? 16 : 8) * MIB;
  let rate = 1;
  let volume = 1;
  let boost = 1;

  let audioIndex = chooseAudio(audioTracks);
  let audioSelectionGeneration = 0;
  let position = 0;
  let requestedPlaying = false;
  let ended = false;
  let run = null;
  let disposed = false;
  let decoderRetries = 0;
  let lastReport = -Infinity;
  let stalls = 0;
  let decodedFrames = 0;
  let outputFrames = 0;
  let droppedFrames = 0;
  let seekPath = null;
  const sourceInfo = sourceStats.get(input);
  const networkBuffer = sourceInfo?.networkBuffer;
  const adaptiveHistory = sourceInfo?.adaptiveHistory;
  const downloadedRanges = (time) =>
    sourceInfo?.local ? [[0, length]] : (networkBuffer?.ranges(time) ?? []);
  const fillNetworkBuffer = (time) => {
    adaptiveHistory?.update(time);
    if (!networkBuffer) return;
    const range = playableRange(run);
    networkBuffer.update(time, first, length, video.id, tracks[audioIndex]?.id, {
      bufferedAheadS: rangeAhead(range ? [range] : [], time),
      playbackRate: rate
    });
  };
  const mediaWindow = (job) =>
    decodePlaybackWindow(job, first, length, Boolean(tracks[audioIndex]));
  const playableRange = (job) => {
    if (!job) return null;
    const { start, end } = mediaWindow(job);
    return [start, end];
  };
  const playbackTime = () =>
    run?.anchor != null
      ? (run.starvedPosition ??
        Math.min(
          mediaWindow(run).end,
          run.start + Math.max(0, (audioContext.currentTime - run.anchor) * rate)
        ))
      : position;
  const snapshot = () => {
    const range = playableRange(run);
    const time = playbackTime();
    return {
      time,
      duration: length,
      ended,
      playing: requestedPlaying,
      buffering: Boolean(requestedPlaying && (run?.anchor == null || run?.starvedPosition != null)),
      audioIndex,
      bufferedRanges: range && range[1] > range[0] ? [range] : [],
      downloadedRanges: downloadedRanges(time),
      seekPath,
      decodedPictureBytes: run?.pictureBytes ?? 0,
      decodedAudioBytes: run?.soundBytes ?? 0,
      decodedAudioAheadSeconds: Math.max(
        0,
        (run?.decodedAudioUntil ?? first + time) - first - time
      ),
      scheduledAudioAheadSeconds: Math.max(0, (run?.audioUntil ?? first + time) - first - time)
    };
  };

  const reportMetrics = createPlaybackMetrics("decode-only", () => {
    const state = snapshot();
    const source = sourceInfo?.stats;
    const storage = networkBuffer?.storage();
    const ready = rangeAhead(state.bufferedRanges, state.time);
    const videoAhead =
      run?.decodedVideoUntil == null
        ? null
        : Math.max(0, run.decodedVideoUntil - first - state.time);
    const processedThroughS =
      run?.decodedVideoUntil == null
        ? null
        : Math.min(
            run.decodedVideoUntil,
            tracks[audioIndex] ? run.decodedAudioUntil : first + length
          ) - first;
    return {
      position: state.time,
      state: state.ended
        ? "ended"
        : state.buffering
          ? "buffering"
          : state.playing
            ? "playing"
            : "paused",
      network: {
        ...source,
        sourceHttp: sourceInfo?.sourceHttp?.snapshot(),
        sourceCacheBytes: storage?.diskBytes,
        sourceCacheRamBytes: storage?.ramBytes,
        cachedAheadS:
          networkBuffer || sourceInfo?.local ? rangeAhead(state.downloadedRanges, state.time) : null
      },
      markers: { processedThroughS },
      counts: { decodedFrames, outputFrames, droppedFrames },
      processing: {
        decodedThroughS: metricSeconds(processedThroughS),
        decodedVideoAheadS: metricSeconds(videoAhead),
        decodedAudioAheadS: tracks[audioIndex]
          ? metricSeconds(state.decodedAudioAheadSeconds)
          : null,
        decodedPictureMiB: metricMiB(state.decodedPictureBytes),
        decodedAudioMiB: metricMiB(state.decodedAudioBytes),
        pictureLimitMiB: metricMiB(pictureLimit),
        audioLimitMiB: metricMiB(soundLimit),
        sourceRamMiB: metricMiB(storage?.ramBytes),
        scanState: source?.decodeScanState ?? null,
        scanError: source?.decodeScanError ?? null,
        pictureReadMs:
          run?.videoPending == null
            ? (run?.lastVideoReadMs ?? null)
            : Math.round(performance.now() - run.videoPending),
        audioReadMs:
          run?.audioPending == null
            ? (run?.lastAudioReadMs ?? null)
            : Math.round(performance.now() - run.audioPending)
      },
      player: {
        decodedAheadS: metricSeconds(ready),
        startupBufferedAheadS: metricSeconds(run?.startup?.ahead),
        startupBufferReason: run?.startup?.reason,
        videoDecoder: decoder,
        seekPath,
        paused: !state.playing,
        playbackRate: rate
      }
    };
  });
  const report = () => {
    onState(snapshot());
    if (requestedPlaying) reportMetrics();
  };
  const closeIterator = (iterator) => {
    void iterator?.return().catch(() => {});
  };
  function stopScheduledSound(job) {
    for (const node of job.nodes.keys()) {
      node.onended = null;
      node.stop();
      node.disconnect();
    }
    job.nodes.clear();
  }
  function stopRun() {
    const old = run;
    run = null;
    if (!old) return;
    clearTimeout(old.timeout);
    clearInterval(old.audioTimer);
    cancelAnimationFrame(old.frame);
    stopScheduledSound(old);
    for (const { sample } of old.pictures) sample.close();
    old.pictures.length = 0;
    old.sounds.length = 0;
    closeIterator(old.video);
    closeIterator(old.audio);
  }

  function fail(job, error, stage = "runtime") {
    if (disposed || run !== job) return;
    const positionAtFailure = snapshot().time;
    const videoDecoderError = stage === "video" && error?.name === "EncodingError";
    if (videoDecoderError && decoder === "browser" && decoderRetries < 2) {
      const resumeAt = Math.max(job.start, Math.min(positionAtFailure, job.lastPictureTime));
      decoderRetries++;
      if (decoderRetries === 2) decoder = "software";
      console.warn("[Decode] restarting video decoder", {
        position: Math.round(resumeAt * 100) / 100,
        codec: videoCodecString || videoCodec,
        decoder,
        attempt: decoderRetries,
        name: error.name,
        message: error.message
      });
      restart(resumeAt);
      return;
    }
    reportMetrics("error");
    position = positionAtFailure;
    requestedPlaying = false;
    stopRun();
    report();
    // The engine label alone ("mediabunny-decode") hid whether this was a
    // timeout, a starved decoder or a codec refusal.
    console.warn("[Decode] failed", {
      stage,
      decoder,
      codec: videoCodecString || videoCodec,
      name: String(error?.name || ""),
      message: String(error?.message || error || ""),
      time: Math.round(Number(position || 0) * 100) / 100
    });
    const terminalVideoDecode =
      videoDecoderError ||
      (decoderRetries > 0 && ["video", "video-setup", "startup", "stall"].includes(stage));
    onError(
      terminalVideoDecode
        ? Object.assign(Error("decode-video-unrecoverable", { cause: error }), {
            code: "DECODE_VIDEO_UNRECOVERABLE"
          })
        : error
    );
  }

  function schedule(job, chunk, bytes) {
    const offset = Math.max(0, job.start + first - chunk.timestamp);
    const when = job.anchor + (chunk.timestamp - job.start - first + offset) / rate;
    const late = Math.max(0, audioContext.currentTime - when);
    if (offset + late * rate >= chunk.buffer.duration) {
      job.soundBytes -= bytes;
      return;
    }
    const node = audioContext.createBufferSource();
    node.buffer = chunk.buffer;
    node.playbackRate.value = rate;
    node.connect(gain);
    job.nodes.set(node, { chunk, bytes });
    node.onended = () => {
      if (!job.nodes.delete(node)) return;
      node.disconnect();
      job.soundBytes -= bytes;
      readSound(job);
    };
    node.start(Math.max(when, audioContext.currentTime), offset + late * rate);
  }

  function draw(sample) {
    const width = sample.displayWidth;
    const height = sample.displayHeight;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    sample.draw(context, 0, 0, width, height);
    outputFrames++;
    onFrame();
  }

  function drawThrough(job, time, countDropped = true) {
    let sample;
    while (job.pictures[0]?.sample.timestamp <= time + first + 0.01) {
      if (sample && countDropped) droppedFrames++;
      sample?.close();
      const ready = job.pictures.shift();
      sample = ready.sample;
      job.pictureBytes -= ready.bytes;
    }
    if (!sample) return false;
    try {
      job.lastDrawn = { timestamp: sample.timestamp, duration: sample.duration };
      job.lastPictureTime = sample.timestamp - first;
      draw(sample);
    } finally {
      sample.close();
    }
    return true;
  }

  function hasDecodedTarget(job, time) {
    if (!job?.video || time >= length) return false;
    const timestamp = first + time;
    let picture = job.lastDrawn;
    for (const { sample } of job.pictures) {
      if (sample.timestamp > timestamp + 0.01) break;
      picture = sample;
    }
    if (
      !picture ||
      picture.timestamp > timestamp + 0.01 ||
      picture.timestamp + (picture.duration || 0) <= timestamp - 0.005
    )
      return false;
    if (!tracks[audioIndex]) return true;
    const covers = ({ chunk }) =>
      chunk.timestamp <= timestamp + 0.02 && chunk.timestamp + chunk.duration > timestamp;
    return job.sounds.some(covers) || [...job.nodes.values()].some(covers);
  }

  function rebase(job, time, playing) {
    const timestamp = first + time;
    job.sounds = [...job.nodes.values(), ...job.sounds].filter(
      ({ chunk }) => chunk.timestamp + chunk.duration > timestamp
    );
    stopScheduledSound(job);
    job.soundBytes = job.sounds.reduce((total, { bytes }) => total + bytes, 0);
    job.audioUntil = timestamp;
    position = job.start = time;
    job.anchor = playing ? audioContext.currentTime : null;
    job.starvedSince = 0;
    job.starvedPosition = null;
    job.stallResetAt = time;
    job.recovering = false;
  }

  function readPicture(job) {
    if (job.videoPending != null || job.videoDone || pictureQueueFull(job)) return;
    job.videoPending = performance.now();
    void job.video
      .next()
      .then(({ value, done }) => {
        if (run !== job) {
          value?.close();
          return;
        }
        job.lastVideoReadMs = Math.round(performance.now() - job.videoPending);
        job.videoPending = null;
        job.videoDone = done;
        if (value) {
          decodedFrames++;
          job.decodedVideoUntil = Math.max(
            job.decodedVideoUntil ?? value.timestamp,
            value.timestamp + (value.duration || 0)
          );
          let bytes;
          try {
            bytes = value.allocationSize();
          } catch {
            // Some opaque native surfaces cannot report their pixel layout.
            bytes = value.codedWidth * value.codedHeight * 4;
          }
          bytes = Math.max(bytes, MIN_PICTURE_BYTES);
          job.lastPictureBytes = Math.max(job.lastPictureBytes, bytes);
          job.pictureBytes += bytes;
          job.pictures.push({ sample: value, bytes });
          job.peakPictureBytes = Math.max(job.peakPictureBytes, job.pictureBytes);
        }
        if (requestedPlaying) readPicture(job);
      })
      .catch((error) => fail(job, error, "video"));
  }

  function readSound(job) {
    if (
      run !== job ||
      !job.audio ||
      job.audioPending != null ||
      job.audioDone ||
      soundQueueFull(job)
    )
      return;
    job.audioPending = performance.now();
    void job.audio
      .next()
      .then(({ value, done }) => {
        if (run !== job) return;
        job.lastAudioReadMs = Math.round(performance.now() - job.audioPending);
        job.audioPending = null;
        job.audioDone = done;
        if (value) {
          const bytes = Math.max(
            MIN_SOUND_BYTES,
            value.buffer.length * value.buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT
          );
          job.lastSoundBytes = Math.max(job.lastSoundBytes, bytes);
          job.soundBytes += bytes;
          job.sounds.push({ chunk: value, bytes });
          job.decodedAudioUntil = Math.max(job.decodedAudioUntil, value.timestamp + value.duration);
        }
        if (job.anchor !== null) pumpSound(job, playbackTime());
        else if (requestedPlaying) readSound(job);
      })
      .catch((error) => fail(job, error, "audio"));
  }

  function pictureQueueFull(job) {
    return job.pictures.length > 0 && job.pictureBytes + job.lastPictureBytes > pictureLimit;
  }

  function soundQueueFull(job) {
    return job.soundBytes > 0 && job.soundBytes + job.lastSoundBytes > soundLimit;
  }

  function pumpSound(job, time) {
    if (job.anchor === null || job.starvedPosition != null) return;
    // Schedule only audio that the decoded picture can accompany.
    const through = Math.min(time + AUDIO_AHEAD, mediaWindow(job).videoEnd) + first;
    while (job.sounds[0]?.chunk.timestamp < through) {
      const { chunk, bytes } = job.sounds.shift();
      schedule(job, chunk, bytes);
      job.audioUntil = Math.max(job.audioUntil, chunk.timestamp + chunk.duration);
    }
    // The audio clock limits scheduling. It does not stop decoding while the
    // queue still has room, and scheduled PCM counts until the node finishes.
    readSound(job);
  }

  function tick(job, now) {
    if (run !== job || !requestedPlaying) return;
    const recovering = job.recovering && networkBuffer;
    if (recovering) fillNetworkBuffer(playbackTime());
    const waitForRecovery =
      recovering &&
      job.anchor === null &&
      now - job.startedAt < RECOVERY_MAX_WAIT_MS &&
      !downloadedRanges(job.start).some(
        ([from, to]) =>
          from <= job.start + 0.02 &&
          to >= Math.min(job.start + RECOVERY_AHEAD_SECONDS, length) - 0.02
      );
    if (job.anchor === null && job.starvedPosition == null) {
      const hasPicture = Boolean(job.pictures.length || job.videoDone);
      const hasAudio = Boolean(job.sounds.length || job.audioDone);
      if (hasPicture && hasAudio && job.startupReadyAt == null) {
        job.startupReadyAt = now;
        clearTimeout(job.timeout);
      }
      const ahead = mediaWindow(job).end - job.start;
      const reason =
        !waitForRecovery &&
        decodeStartupDecision({
          hasPicture,
          hasAudio,
          ahead,
          remaining: length - job.start,
          pictureBudgetReached: pictureQueueFull(job),
          audioBudgetReached: soundQueueFull(job),
          waitedMs: now - (job.startupReadyAt ?? now),
          rate
        });
      if (reason) {
        job.startup = { reason, ahead };
        job.anchor = audioContext.currentTime + START_LEAD;
        pumpSound(job, job.start);
        reportMetrics("startup-buffer", job.start);
        report();
      }
    }
    if (job.starvedPosition != null) {
      const at = job.starvedPosition;
      const { end } = mediaWindow(job);
      if (end > job.starvedReadyEnd + 0.02) {
        job.starvedSince = now;
        job.starvedReadyEnd = end;
      }
      if (
        hasDecodedTarget(job, at) &&
        (end >= Math.min(length, at + 0.2) - 0.005 ||
          (end > at + 0.02 && (pictureQueueFull(job) || soundQueueFull(job))))
      ) {
        rebase(job, at, true);
        job.anchor += START_LEAD;
      } else if (now - job.starvedSince >= 1200) {
        stalls++;
        if (stalls > 3) fail(job, Error("Decode Only cannot keep up with this stream"), "stall");
        else restart(at, true);
        return;
      }
    }
    if (job.anchor !== null) {
      const time = Math.min(
        length,
        job.start + Math.max(0, (audioContext.currentTime - job.anchor) * rate)
      );
      const pictureReachedEnd =
        (job.videoDone && !job.pictures.length) || job.lastPictureTime >= length - 0.65;
      const audioReachedEnd =
        (job.audioDone && !job.sounds.length) || job.audioUntil >= first + length - 0.75;
      if (time >= length && pictureReachedEnd && audioReachedEnd) {
        reportMetrics("ended");
        ended = true;
        position = length;
        requestedPlaying = false;
        stopRun();
        report();
        return;
      }
      const window = mediaWindow(job);
      const starved = decodeStarvedTrack(time, window);
      if (starved) {
        const at = Math.max(job.start, Math.min(time, window.end));
        if (
          globalThis.__NUVIO_PLAYBACK_STARTUP_DEBUG__ === true &&
          now - (job.lastStallReportAt ?? -Infinity) >= STALL_REPORT_INTERVAL_MS
        ) {
          job.lastStallReportAt = now;
          reportMetrics("waiting");
          console.warn("[Decode] stalled", {
            reason: starved,
            time: Math.round(time * 100) / 100,
            heldAt: Math.round(at * 100) / 100,
            videoReadyUntil: Math.round(window.videoEnd * 100) / 100,
            audioReadyUntil: Math.round(window.audioEnd * 100) / 100,
            audioUntil: Math.round(Number(job.audioUntil || 0) * 100) / 100,
            lastPictureTime: Math.round(Number(job.lastPictureTime || 0) * 100) / 100,
            queuedPictures: job.pictures.length,
            peakPictureBytes: job.peakPictureBytes,
            decodedAudioUntil: Math.round(job.decodedAudioUntil * 100) / 100,
            decodedAudioBytes: job.soundBytes,
            audioReadMs:
              job.audioPending == null
                ? job.lastAudioReadMs
                : Math.round(performance.now() - job.audioPending),
            videoReadMs:
              job.videoPending == null
                ? job.lastVideoReadMs
                : Math.round(performance.now() - job.videoPending),
            lastRangeMs: sourceInfo?.stats?.lastRangeMs,
            downloadedAhead:
              downloadedRanges(at).find(([from, to]) => from <= at + 0.02 && to >= at)?.[1] - at ||
              0
          });
        }
        drawThrough(job, at, false);
        if (run !== job || !requestedPlaying) return;
        rebase(job, at, false);
        job.starvedPosition = at;
        job.starvedSince = now;
        job.starvedReadyEnd = window.end;
        report();
      } else {
        drawThrough(job, time);
        if (run !== job || !requestedPlaying) return;
        pumpSound(job, time);
        if (time - Number(job.stallResetAt || 0) >= 3) {
          stalls = 0;
          job.stallResetAt = time;
        }
      }
    }
    readPicture(job);
    readSound(job);
    if (now - lastReport >= 150) {
      lastReport = now;
      if (job.lastDrawn) fillNetworkBuffer(playbackTime());
      report();
    }
    if (run !== job || !requestedPlaying) return;
    job.frame = requestAnimationFrame((stamp) => {
      try {
        tick(job, stamp);
      } catch (error) {
        fail(job, error);
      }
    });
  }

  function drivePlayback(job) {
    tick(job, performance.now());
    if (run !== job || !requestedPlaying) return;
    // Keep feeding audio when animation frames are throttled or delayed.
    clearInterval(job.audioTimer);
    job.audioTimer = setInterval(() => {
      if (run !== job || job.anchor === null) return;
      pumpSound(job, playbackTime());
    }, 400);
  }

  function restart(time, recovering = false) {
    stopRun();
    ended = false;
    position = Math.max(0, Math.min(time, length));
    if (disposed) return;
    adaptiveHistory?.update(position);
    const job = {
      start: position,
      startedAt: performance.now(),
      recovering,
      anchor: null,
      nodes: new Map(),
      pictures: [],
      pictureBytes: 0,
      lastPictureBytes: 0,
      peakPictureBytes: 0,
      sounds: [],
      soundBytes: 0,
      lastSoundBytes: 0,
      audioUntil: first + position,
      decodedAudioUntil: first + position,
      audioDone: false,
      stallResetAt: position,
      lastPictureTime: position,
      starvedSince: 0
    };
    run = job;
    report();
    if (run !== job) return;
    if (position >= length) {
      requestedPlaying = false;
      report();
      return;
    }
    job.timeout = setTimeout(
      () => fail(job, Error("Decode Only timed out"), "startup"),
      BUFFER_TIMEOUT_MS
    );
    networkBuffer?.prepare(length, rate);
    void (async () => {
      const start = first + job.start;
      if (decoder === "software" && decoderRetries > 0) {
        const { registerSoftwareVideoDecoder } = await import("./softwareVideoDecoder.mjs");
        if (!(await registerSoftwareVideoDecoder(videoCodec, { preferSoftwareOnly: true })))
          throw Error("decode-software-video-unavailable");
      }
      if (run !== job) return;
      const sink = new VideoSampleSink(
        video,
        decoder === "software" ? { hardwareAcceleration: "prefer-software" } : {}
      );
      job.video = sink.samples(start);
      if (!requestedPlaying) {
        const { value: sample } = await job.video.next().catch((error) => {
          fail(job, error, "video");
          return {};
        });
        try {
          if (run !== job) return;
          closeIterator(job.video);
          job.video = null;
          if (sample) draw(sample);
        } finally {
          sample?.close();
        }
        clearTimeout(job.timeout);
        return;
      }
      const selected = tracks[audioIndex];
      if (selected && !(await ensureAudioDecoder(selected))) {
        fail(job, Error("Audio decoder unavailable"), "audio");
        return;
      }
      if (run !== job) return;
      job.audio = selected ? new AudioBufferSink(selected).buffers(start) : null;
      job.audioDone = !selected;
      drivePlayback(job);
    })().catch((error) => fail(job, error, "video-setup"));
  }

  return {
    audioTracks,
    format: format.name,
    videoCodec,
    videoCodecString,
    sourceSizeBytes: sourceStats.get(input)?.stats?.size,
    sourceStart: first,
    snapshot,
    seek(time) {
      if (disposed || !Number.isFinite(time)) return;
      const target = Math.max(0, Math.min(time, length));
      const job = run;
      const decoded = hasDecodedTarget(job, target);
      const cached = networkBuffer?.seek(target) ?? sourceInfo?.local;
      stalls = 0;
      seekPath = decoded ? "decoded-buffer" : cached ? "source-cache" : "source-read";
      reportMetrics("seek", target);
      if (!decoded) {
        restart(target);
        return;
      }
      rebase(job, target, requestedPlaying);
      if (!drawThrough(job, target, false)) onFrame();
      if (run !== job) return;
      if (requestedPlaying) {
        pumpSound(job, target);
        readPicture(job);
      }
      fillNetworkBuffer(target);
      report();
    },
    async selectAudio(index) {
      const track = tracks[index];
      const generation = ++audioSelectionGeneration;
      if (!track || index === audioIndex) return false;
      let supported = false;
      try {
        if (await ensureAudioDecoder(track)) {
          const time = Math.min(snapshot().time, Math.max(0, length - 0.05));
          supported = Boolean(await new AudioBufferSink(track).getBuffer(first + time));
        }
      } catch (_) {
        // Leave the working track active if the replacement cannot supply audio.
      }
      if (disposed || generation !== audioSelectionGeneration) return false;
      audioTracks[index].supported = supported;
      if (!supported) return false;
      stalls = 0;
      audioIndex = index;
      networkBuffer?.reset();
      restart(snapshot().time);
      return true;
    },
    async play() {
      try {
        const session = globalThis.navigator?.audioSession;
        if (session && "type" in session) session.type = "playback";
      } catch (_) {
        // Unsupported browsers keep their default session.
      }
      const resumed = audioContext.resume();
      if (audioContext.state !== "running") {
        // A suspended context would keep the picture running in silence. Wait
        // briefly for a gesture-granted resume, then ask for a tap instead.
        await Promise.race([
          resumed.catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 250))
        ]);
      }
      if (audioContext.state !== "running") {
        throw new DOMException("Tap Play to enable audio", "NotAllowedError");
      }
      await resumed;
      if (disposed || requestedPlaying) return;
      if (audioContext.state !== "running")
        throw new DOMException("Tap Play to enable audio", "NotAllowedError");
      stalls = 0;
      requestedPlaying = true;
      const target = position >= length ? 0 : position;
      if (hasDecodedTarget(run, target)) {
        const job = run;
        rebase(job, target, true);
        drivePlayback(job);
      } else {
        restart(target);
      }
    },
    pause() {
      if (!requestedPlaying) return;
      position = snapshot().time;
      requestedPlaying = false;
      if (run?.anchor != null) {
        cancelAnimationFrame(run.frame);
        clearInterval(run.audioTimer);
        rebase(run, position, false);
      } else {
        stopRun();
      }
      report();
    },
    setVolume(value) {
      volume = value;
      gain.gain.value = volume * boost;
    },
    setGain(value) {
      boost = value;
      gain.gain.value = volume * boost;
    },
    setRate(value) {
      if (!Number.isFinite(value) || value <= 0 || value === rate) return;
      const time = snapshot().time;
      rate = value;
      if (run) restart(time);
    },
    destroy() {
      disposed = true;
      stopRun();
      adaptiveHistory?.close();
      input.dispose();
    }
  };
}
