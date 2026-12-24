import { createWakeLock } from "./movi/wakeLock.js";
import { takeDecodeAudioContext } from "./decodeAudioContext.js";
import { resolveMediaHead } from "./mediaHeadResolver.js";
import { clientRemuxAssets } from "./remuxClient.js";
import { createEmbeddedSubtitles } from "./clientRemux/embeddedSubtitles.mjs";
import { clientMediaUrlResolver } from "../streams/clientMediaUrlResolver.js";
import { normalizeTrackLanguageCode } from "./trackLanguage.js";
import { rankPreferredAudioOptions } from "./audioTrackRoles.js";

export function createDecodePlayer({
  video,
  requestHeaders,
  languages,
  emit,
  onError,
  onCues,
  onAssScript
}) {
  const audioContext = takeDecodeAudioContext();
  const abort = new AbortController();
  const { signal } = abort;
  const { assetBase, version } = clientRemuxAssets();
  const canvas = video.ownerDocument.createElement("canvas");
  canvas.className = "player-decode-picture";
  canvas.setAttribute("aria-hidden", "true");
  video.after(canvas);
  const originals = new Map();
  const expose = (name, descriptor) => {
    originals.set(name, Object.getOwnPropertyDescriptor(video, name));
    Object.defineProperty(video, name, { configurable: true, ...descriptor });
  };

  const wakeLock = createWakeLock();
  let input;
  let sourceKind;
  let playback;
  let subtitles;
  let ready = 0;
  let previous = null;
  let seekPending = false;
  let autoplayBlocked = false;
  let failed = false;
  let pendingPlay = false;
  let playingRequest = null;
  const state = () => playback?.snapshot();
  const paused = () => !state()?.playing;
  const time = () => state()?.time ?? 0;
  const duration = () => state()?.duration ?? NaN;
  expose("paused", { get: paused });
  expose("currentTime", {
    get: time,
    set: (value) => {
      void seek(value);
    }
  });
  expose("duration", { get: duration });
  expose("readyState", { get: () => (ready === 3 && state()?.buffering ? 2 : ready) });
  expose("ended", { get: () => Boolean(state()?.ended) });
  expose("seeking", { get: () => seekPending });
  expose("videoWidth", { get: () => (ready >= 2 ? canvas.width : 0) });
  expose("videoHeight", { get: () => (ready >= 2 ? canvas.height : 0) });
  expose("play", { value: resume });
  expose("pause", {
    value: () => {
      pendingPlay = false;
      playback?.pause();
    }
  });

  function setVolume(value) {
    const next = Number(value);
    playback?.setVolume(Number.isFinite(next) ? Math.max(0, Math.min(1, next)) : 1);
  }
  // The element's mute state is the app's own startup gate, and a missed
  // volumechange must not leave the decoded audio silent for the whole run.
  function syncElementVolume() {
    setVolume(video.muted ? 0 : video.volume);
  }
  video.addEventListener("volumechange", syncElementVolume);

  function reportState(next) {
    if (signal.aborted) return;
    const last = previous;
    previous = next;
    if (next.playing && !next.buffering && !wakeLock.isWanted()) void wakeLock.start();
    else if (!next.playing && wakeLock.isWanted()) void wakeLock.stop();
    if (next.buffering && !last?.buffering) emit("waiting");
    if (next.playing && !next.buffering && (!last?.playing || last?.buffering)) emit("playing");
    if (next.ended && !last?.ended) emit("ended");
    else if (!next.playing && last?.playing) emit("pause");
    emit("timeupdate");
    emit("remuxstatus");
  }

  function reportFrame() {
    if (signal.aborted) return;
    if (ready < 3) {
      ready = 3;
      video.classList.add("player-decode-source");
      emit("loadeddata");
      emit("canplay");
    }
    if (seekPending) {
      seekPending = false;
      subtitles?.seek(time() + playback.sourceStart);
      emit("seeked");
    }
  }

  function chooseAudio(tracks) {
    const options = tracks.map((track) => ({
      entry: { track },
      languageKey: normalizeTrackLanguageCode(track.language),
      supported: track.supported !== false
    }));
    const targets = languages
      .map((language) =>
        language === "original" ? language : normalizeTrackLanguageCode(language)
      )
      .filter(Boolean);
    const choice = rankPreferredAudioOptions(
      options,
      targets,
      (option, code) => option.languageKey.split("-")[0] === code.split("-")[0]
    );
    return (
      choice?.entry.track.index ??
      tracks.find((track) => track.default)?.index ??
      tracks[0]?.index ??
      -1
    );
  }

  async function seek(value) {
    if (!playback || !Number.isFinite(value)) return;
    const waitForFrame = value < duration();
    seekPending = waitForFrame;
    if (waitForFrame) emit("seeking");
    playback.seek(value);
    if (!waitForFrame) emit("seeked");
  }

  async function resume() {
    pendingPlay = true;
    if (!playback || ready < 2) return;
    if (paused()) {
      autoplayBlocked = false;
      try {
        playingRequest ||= playback.play().finally(() => {
          playingRequest = null;
        });
        await playingRequest;
        if (!pendingPlay) playback.pause();
      } catch (error) {
        if (!signal.aborted && error.name === "NotAllowedError") {
          autoplayBlocked = true;
          emit("remuxstatus");
          return;
        }
        throw error;
      }
    }
  }

  return {
    canvas,
    async start({ url, start = 0, autoplay, playbackRate, adaptiveKind }) {
      sourceKind = adaptiveKind;
      pendingPlay = autoplay;
      emit("loadstart");
      const module = await import(new URL("decode-runtime.js", assetBase).href);
      signal.throwIfAborted();
      let headers = requestHeaders;
      try {
        input = await module.openDecodeSource({ url, headers, signal, adaptiveKind });
      } catch (error) {
        if (adaptiveKind || !clientMediaUrlResolver.canUseHost(url) || signal.aborted) throw error;
        const resolved = await clientMediaUrlResolver.resolve(url, { signal, skipDirect: true });
        if (!resolved?.ok || resolved.url === url) throw error;
        if (new URL(resolved.url).origin !== new URL(url).origin) headers = null;
        url = resolved.url;
        input = await module.openDecodeSource({ url, headers, signal });
      }
      try {
        signal.throwIfAborted();
        playback = await module.createDecodePlayback({
          input,
          canvas,
          audioContext,
          chooseAudio,
          onState: reportState,
          onFrame: reportFrame,
          onError: (error) => {
            if (signal.aborted) return;
            failed = true;
            onError(error);
          }
        });
      } catch (error) {
        if (signal.aborted) input.dispose();
        throw error;
      }
      if (signal.aborted) {
        playback.destroy();
        signal.throwIfAborted();
      }
      playback.setRate(playbackRate);
      setVolume(video.muted ? 0 : video.volume);
      if (/matroska|webm/i.test(playback.format)) {
        subtitles = createEmbeddedSubtitles({
          video,
          assetBase,
          version,
          requestHeaders: headers,
          getTime: () => time() + playback.sourceStart,
          onTracks: () => emit("audiotrackschanged"),
          onCues: () => {},
          onAssScript,
          onDecodedCues: (cues) =>
            onCues(
              cues.map((cue) => ({
                ...cue,
                start: cue.start - playback.sourceStart,
                end: cue.end - playback.sourceStart
              }))
            ),
          resolveHead: (target, signal) =>
            resolveMediaHead(
              target,
              new URL(target).origin === new URL(url).origin ? headers : {},
              signal
            ),
          resolveSource: async (target, signal) => {
            if (!clientMediaUrlResolver.canUseHost(target)) return null;
            const result = await clientMediaUrlResolver.resolve(target, {
              signal,
              skipDirect: true
            });
            return result.ok ? result.url : null;
          },
          onStatus: () => emit("remuxstatus")
        });
        subtitles.setSource(url);
      }
      ready = 1;
      emit("audiotrackschanged");
      // Metadata handlers may synchronously restore a percentage-based resume.
      playback.seek(start < duration() ? start : 0);
      emit("loadedmetadata");
      if (pendingPlay) {
        const onReady = () => {
          if (pendingPlay) void resume().catch(onError);
        };
        if (ready >= 2) onReady();
        else video.addEventListener("canplay", onReady, { once: true, signal });
      }
    },
    snapshot() {
      const current = state();
      return {
        state: failed ? "error" : ready >= 2 ? "ready" : "opening",
        position: time(),
        duration: duration(),
        sourceContainer: (playback && sourceKind?.toUpperCase()) || playback?.format,
        sourceSizeBytes: playback?.sourceSizeBytes,
        video: playback?.videoCodec,
        videoCodecString: playback?.videoCodecString,
        bufferedRanges: current?.bufferedRanges ?? null,
        downloadedRanges: current?.downloadedRanges ?? null,
        seekPath: current?.seekPath ?? null,
        decodedPictureBytes: current?.decodedPictureBytes ?? 0,
        decodedAudioBytes: current?.decodedAudioBytes ?? 0,
        decodedAudioAheadSeconds: current?.decodedAudioAheadSeconds ?? 0,
        scheduledAudioAheadSeconds: current?.scheduledAudioAheadSeconds ?? 0,
        restoring: seekPending,
        autoplayBlocked,
        audioTracks: (playback?.audioTracks || []).map((track) => ({
          ...track,
          id: String(track.index),
          label: track.name || track.language || "Audio " + (track.index + 1),
          supported: track.supported
        })),
        audioIndex: current?.audioIndex ?? -1,
        subtitle: subtitles?.snapshot() || { state: "off" }
      };
    },
    resume,
    async recover(position, { paused = false } = {}) {
      if (!playback || ready < 2 || signal.aborted) return false;
      failed = false;
      await seek(position);
      if (paused) video.pause();
      else await resume();
      return !signal.aborted;
    },
    pause: () => video.pause(),
    seek,
    async selectAudio(index) {
      const switched = await playback?.selectAudio(index);
      if (signal.aborted) return false;
      emit("audiotrackschanged");
      return switched;
    },
    setRate: (rate) => playback?.setRate(rate),
    setGain: (gain) => playback?.setGain(gain),
    setVolume,
    getSubtitleTracks: () => subtitles?.tracks() || [],
    selectSubtitle: (id) => subtitles?.select(id) ?? false,
    async readSubtitleTimeline(chooseTrack, signal) {
      const sourceStartMs = Math.round((playback?.sourceStart || 0) * 1000);
      const reference = await subtitles?.readTimeline(chooseTrack, signal);
      if (!reference || !sourceStartMs) return reference;
      // Decode playback is zero based even when the source timestamps are not.
      const cues = reference.cues.flatMap(({ startMs, durationMs }) => {
        const start = startMs - sourceStartMs;
        if (start >= 0) return [{ startMs: start, durationMs }];
        const end = start + durationMs;
        return end > 0 ? [{ startMs: 0, durationMs: end }] : [];
      });
      return { ...reference, cues };
    },
    setSubtitleDelay: (delay) => subtitles?.setDelay(delay),
    dispose() {
      if (signal.aborted) return;
      abort.abort();
      void wakeLock.stop();
      video.removeEventListener("volumechange", syncElementVolume);
      subtitles?.destroy();
      if (playback) playback.destroy();
      else input?.dispose();
      void audioContext.close().catch(() => {});
      for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(video, name, descriptor);
        else delete video[name];
      }
      video.classList.remove("player-decode-source");
      canvas.remove();
    }
  };
}
