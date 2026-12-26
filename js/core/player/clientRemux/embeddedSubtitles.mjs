import { cueText } from "./mkvTextSubtitles.mjs";
import { bitmapSubtitleFormat } from "./bitmapSubtitleTrack.js";
import { BitmapSubtitleDecoder } from "../bitmapSubtitleDecoder.js";
import { buildAssScriptFromMkvEvents, isAssSubtitleCodec } from "../assSubtitle.js";

// Remote MKV cue extraction can take longer than a 20s future window, leaving
// every delivered ASS window already stale and the reader in a permanent
// fetching loop. Coalesced range reads keep a window under the reader's eight
// second reload lead while 30s still leaves room for a slower provider.
const ASS_WINDOW_AHEAD_SECONDS = 30;
export function clearSubtitleCues(track) {
  if (!track) return;
  track.mode = "hidden";
  for (const cue of Array.from(track.cues || [])) track.removeCue(cue);
  track.mode = "disabled";
}
// One selected language, one removable native track. PlayerScreen owns styling.
export function createEmbeddedSubtitles({
  video,
  assetBase,
  version,
  requestHeaders = {},
  getTime,
  onTracks,
  onCues,
  onDecodedCues,
  onAssScript,
  onStatus,
  makeTransport = null,
  resolveSource,
  resolveHead
}) {
  let worker = null,
    sourceAbort = null,
    sourceId = null,
    request = 0,
    list = [],
    selected = null,
    node = null,
    pending = false,
    window = null,
    state = "off",
    reason = null,
    delay = 0,
    stats = {},
    revision = 0,
    preparation = null,
    prepared = null,
    timelineRequest = null,
    bitmap = null,
    bitmapSelected = false,
    bitmapFormat = null,
    fontAttachments = [],
    assFonts = [],
    assFontState = "idle",
    assFontRequestId = null,
    assFontsDelivered = false;
  const track = () => node?.track;
  const selectedTrack = () => list.find((entry) => String(entry.id) === String(selected));
  const usesAssRenderer = (candidate = selectedTrack()) =>
    Boolean(onAssScript && candidate && isAssSubtitleCodec(candidate.codec));
  function notify() {
    onStatus({ subtitle: snapshot() });
  }
  function snapshot() {
    return { state, reason, selectedTrack: selected, coverage: window, ...stats };
  }
  function clear() {
    revision++;
    onDecodedCues?.([]);
    if (usesAssRenderer()) onAssScript(null);
    clearSubtitleCues(track());
    bitmap?.dispose?.();
    bitmap = null;
    bitmapFormat = null;
  }
  function resetAssFonts() {
    fontAttachments = [];
    assFonts = [];
    assFontState = "idle";
    assFontRequestId = null;
    assFontsDelivered = false;
  }
  function beginAssFontLoad() {
    if (!onAssScript) return;
    if (!fontAttachments.length) {
      assFontState = "ready";
      return;
    }
    if (assFontState !== "idle") return;
    assFontState = "loading";
    assFontRequestId = ++request;
    worker?.postMessage({ type: "fonts", sourceId, requestId: assFontRequestId });
  }
  function finishAssFontLoad(fonts = []) {
    assFonts = fonts.map((font) => font?.bytes).filter(Boolean);
    assFontState = "ready";
    assFontRequestId = null;
    if (selected !== null && usesAssRenderer()) load(getTime(), true);
    notify();
  }
  function failAssFontLoad() {
    assFonts = [];
    assFontState = "failed";
    assFontRequestId = null;
    if (selected !== null && usesAssRenderer()) load(getTime(), true);
    notify();
  }
  function dispose() {
    bitmap?.dispose?.();
    bitmap = null;
    bitmapSelected = false;
    finishTimeline(null);
    cancelPreparation();
    prepared = null;
    sourceAbort?.abort();
    sourceAbort = null;
    worker?.terminate();
    worker = null;
    sourceId = null;
    request++;
    clear();
    node?.remove();
    node = null;
    list = [];
    selected = null;
    pending = false;
    window = null;
    state = "off";
    reason = null;
    stats = {};
    resetAssFonts();
  }
  function cancelPreparation() {
    if (!preparation) return;
    preparation.resolve(false);
    preparation = null;
    request++;
    worker?.postMessage({ type: "cancel", sourceId, requestId: request });
  }
  function preparedAtCurrentTime(id) {
    const time = Math.max(0, getTime() - delay);
    return prepared?.id === id && time >= prepared.result.from && time < prepared.result.to - 8;
  }
  // Read a candidate without clearing or rendering over the current addon.
  function prepare(id) {
    const candidate = list.find((t) => String(t.id) === String(id));
    if (!worker || !candidate?.supported || selected !== null) return Promise.resolve(false);
    if (preparedAtCurrentTime(candidate.id)) return Promise.resolve(true);
    if (preparation?.id === candidate.id) return preparation.promise;
    finishTimeline(null);
    cancelPreparation();
    prepared = null;
    request++;
    let resolve;
    const promise = new Promise((done) => {
      resolve = done;
    });
    preparation = { id: candidate.id, resolve, promise };
    worker.postMessage({
      type: "window",
      sourceId,
      requestId: request,
      trackId: candidate.id,
      time: Math.max(0, getTime() - delay),
      ...(isAssSubtitleCodec(candidate.codec)
        ? { ahead: ASS_WINDOW_AHEAD_SECONDS, behind: 10 }
        : {})
    });
    return promise;
  }
  function finishTimeline(value, { cancel = false } = {}) {
    const current = timelineRequest;
    if (!current) return;
    timelineRequest = null;
    current.signal?.removeEventListener("abort", current.abort);
    if (cancel && current.sent) {
      request++;
      worker?.postMessage({ type: "cancel", sourceId, requestId: request });
    }
    current.resolve(value);
  }
  function beginTimeline() {
    const current = timelineRequest;
    if (!current || current.sent || state === "opening") return;
    const trackId = current.chooseTrack(list.filter((track) => track.supported));
    if (!list.some((track) => track.supported && track.id === trackId)) {
      finishTimeline(null);
      return;
    }
    current.trackId = trackId;
    current.sent = true;
    worker.postMessage({ type: "timeline", sourceId, requestId: ++request, trackId });
  }
  // A reference is read while an add-on is active. Built-in playback and
  // preparation always take priority on this serial subtitle transport.
  function readTimeline(chooseTrack, signal) {
    if (!worker || selected !== null || preparation || state === "error" || signal?.aborted) {
      return Promise.resolve(null);
    }
    finishTimeline(null, { cancel: true });
    return new Promise((resolve) => {
      const abort = () => finishTimeline(null, { cancel: true });
      timelineRequest = { chooseTrack, signal, resolve, abort, sent: false, trackId: null };
      signal?.addEventListener("abort", abort, { once: true });
      beginTimeline();
    });
  }
  function showWindow(result) {
    if (selected === null) return;
    pending = false;
    window = { from: result.from, to: result.to };
    stats = result.stats;
    state = "showing";
    reason = null;
    const candidate = selectedTrack();
    if (usesAssRenderer(candidate)) {
      const fonts = assFontsDelivered ? [] : assFonts.slice();
      if (fonts.length) assFontsDelivered = true;
      onAssScript({
        trackId: candidate.id,
        codec: candidate.codec,
        language: candidate.language || "",
        name: candidate.name || "",
        from: result.from,
        to: result.to,
        fonts,
        content: buildAssScriptFromMkvEvents(candidate.assHeader || "", result.cues)
      });
      notify();
      return;
    }
    if (onDecodedCues) {
      onDecodedCues(result.cues.map((cue) => ({ ...cue, text: cueText(cue.text) })));
      notify();
      return;
    }
    const layer = track();
    if (!layer || selected === null) return;
    const mode = layer.mode,
      rev = ++revision;
    layer.mode = "hidden";
    for (const cue of Array.from(layer.cues || [])) layer.removeCue(cue);
    for (const c of result.cues) {
      const cue = new VTTCue(c.start, c.end, cueText(c.text));
      cue.id = c.id;
      layer.addCue(cue);
    }
    layer.mode = mode === "disabled" ? "showing" : mode;
    onCues();
    requestAnimationFrame(() => {
      if (rev === revision && selected !== null && layer.mode === "disabled")
        layer.mode = mode === "disabled" ? "hidden" : mode;
    });
    notify();
  }
  function load(time, force = false) {
    if (bitmapSelected) return;
    if (!worker || selected === null) return;
    const candidate = selectedTrack();
    if (usesAssRenderer(candidate)) {
      beginAssFontLoad();
      if (assFontState === "loading") {
        pending = false;
        if (state !== "loading") {
          state = "loading";
          notify();
        }
        return;
      }
    }
    const target = Math.max(0, time - delay);
    if (!force && (pending || (window && target >= window.from && target < window.to - 8))) return;
    pending = true;
    state = "loading";
    reason = null;
    request++;
    notify();
    worker.postMessage({
      type: "window",
      sourceId,
      requestId: request,
      trackId: selected,
      time: target,
      ...(isAssSubtitleCodec(candidate?.codec)
        ? { ahead: ASS_WINDOW_AHEAD_SECONDS, behind: 10 }
        : {})
    });
  }
  function select(id) {
    const candidate = list.find((t) => String(t.id) === String(id));
    finishTimeline(null, { cancel: true });
    cancelPreparation();
    if (!candidate && selected === null && (id === null || id === -1 || id === "off")) return true;
    if (id !== null && id !== -1 && id !== "off" && !candidate?.supported) return false;
    const preserveFontLoad = usesAssRenderer(candidate) && assFontState === "loading";
    if (!preserveFontLoad) {
      request++;
      worker?.postMessage({ type: "cancel", sourceId, requestId: request });
      if (assFontState === "loading") {
        assFontState = "idle";
        assFontRequestId = null;
      }
    }
    pending = false;
    clear();
    window = null;
    selected = candidate?.id ?? null;
    if (selected !== null && candidate?.bitmap) {
      bitmapSelected = true;
      bitmapFormat = candidate.format || bitmapSubtitleFormat(candidate.codec) || "pgs";
      state = "loading";
      reason = null;
      notify();
      worker?.postMessage({
        type: "bitmap",
        sourceId,
        requestId: ++request,
        trackId: candidate.id
      });
      return true;
    }
    bitmapSelected = false;
    bitmapFormat = null;
    if (selected === null) {
      state = "off";
      notify();
      return true;
    }
    if (usesAssRenderer(candidate)) {
      state = "loading";
      reason = null;
      beginAssFontLoad();
      notify();
      if (assFontState !== "loading") {
        if (preparedAtCurrentTime(selected)) showWindow(prepared.result);
        else load(getTime(), true);
      }
      prepared = null;
      return true;
    }
    if (onDecodedCues) {
      if (preparedAtCurrentTime(selected)) showWindow(prepared.result);
      else load(getTime(), true);
      prepared = null;
      return true;
    }
    if (typeof VTTCue !== "function") {
      state = "error";
      reason = "texttrack-api-unavailable";
      notify();
      return false;
    }
    if (!node) {
      node = document.createElement("track");
      node.kind = "subtitles";
      node.label = "Embedded text";
      video.appendChild(node);
    }
    track().mode = "showing";
    if (preparedAtCurrentTime(selected)) showWindow(prepared.result);
    else load(getTime(), true);
    prepared = null;
    return true;
  }
  function setSource(url, options = {}) {
    dispose();
    sourceId = globalThis.crypto?.randomUUID?.() ?? String(++request);
    sourceAbort = new AbortController();
    state = "opening";
    try {
      worker = makeTransport
        ? makeTransport()
        : new Worker(new URL("subtitle-worker.js", assetBase));
    } catch {
      state = "error";
      reason = "subtitle-worker-error";
      notify();
      return;
    }
    const transport = worker;
    worker.onmessage = async ({ data }) => {
      if (data.sourceId !== sourceId) return;
      if (data.type === "resolve-source" || data.type === "resolve-head") {
        const resolver = data.type === "resolve-source" ? resolveSource : resolveHead;
        let value = null;
        try {
          value = await resolver?.(data.url, sourceAbort.signal);
        } catch {}
        if (worker === transport && data.sourceId === sourceId)
          transport.postMessage({ type: "resolve-result", sourceId, id: data.id, value });
        return;
      }
      if (data.type === "tracks") {
        // A PGS track would need a file-wide scan the subtitle reader cannot
        // budget yet, so bitmap tracks stay listed but disabled for now.
        list = data.tracks.map((track) => {
          const format = bitmapSubtitleFormat(track.codec);
          if (!format) return track;
          return {
            ...track,
            bitmap: true,
            format,
            supported: false,
            reason: "bitmap-subtitle-extraction-unsupported"
          };
        });
        fontAttachments = Array.isArray(data.fontAttachments) ? data.fontAttachments : [];
        assFonts = [];
        assFontsDelivered = false;
        assFontRequestId = null;
        assFontState = fontAttachments.length ? "idle" : "ready";
        state = "ready";
        onTracks();
        notify();
        beginTimeline();
        return;
      }
      if (
        data.type === "fonts" &&
        assFontRequestId !== null &&
        data.requestId === assFontRequestId
      ) {
        finishAssFontLoad(data.result);
        return;
      }
      if (
        data.type === "error" &&
        assFontState === "loading" &&
        data.requestId === assFontRequestId
      ) {
        failAssFontLoad();
        return;
      }
      if (data.requestId !== undefined && data.requestId !== request) return;
      if (timelineRequest?.sent && data.type === "timeline") {
        finishTimeline({ trackId: timelineRequest.trackId, cues: data.result });
        return;
      }
      if (timelineRequest && data.type === "error") {
        const referenceFailed = timelineRequest.sent && data.requestId !== undefined;
        finishTimeline(null);
        if (referenceFailed) return;
      }
      if (preparation && (data.type === "window" || data.type === "error")) {
        const current = preparation;
        preparation = null;
        if (data.type === "window") prepared = { id: current.id, result: data.result };
        current.resolve(data.type === "window" && preparedAtCurrentTime(current.id));
        return;
      }
      if (data.type === "bitmap") {
        if (!bitmapSelected || selected !== data.trackId) return;
        try {
          const decoder = new BitmapSubtitleDecoder();
          await decoder.load({ format: bitmapFormat || "pgs", data: data.result.bytes });
          bitmap?.dispose?.();
          bitmap = decoder;
          state = "showing";
          reason = null;
        } catch {
          state = "error";
          reason = "bitmap-subtitle-decode-failed";
        }
        notify();
        return;
      }
      if (data.type === "window") {
        showWindow(data.result);
      } else if (data.type === "error") {
        pending = false;
        state = "error";
        reason = data.reason;
        stats = data.stats || stats;
        notify();
      }
    };
    worker.onerror = () => {
      finishTimeline(null);
      cancelPreparation();
      pending = false;
      state = "error";
      reason = "subtitle-worker-error";
      notify();
    };
    worker.postMessage({
      type: "open",
      version,
      requestHeaders,
      sourceId,
      url,
      sourceCacheId: options.sourceCacheId ?? null,
      canResolveSource: Boolean(resolveSource),
      canResolveHead: Boolean(resolveHead)
    });
    notify();
  }
  function setSourceCache(id) {
    if (!worker || !sourceId) return;
    worker.postMessage({ type: "source-cache", sourceId, sourceCacheId: id ?? null });
  }
  const timer = setInterval(() => {
    if (selected !== null && !video.paused && state !== "error") load(getTime());
  }, 500);
  return {
    setSource,
    setSourceCache,
    dispose,
    seek(time) {
      if (bitmapSelected) return;
      if (onDecodedCues && selected !== null) clear();
      load(time, true);
    },
    select,
    prepare,
    readTimeline,
    tracks: () => list.map((t) => ({ ...t, selected: t.id === selected })),
    bitmapActive: () => bitmapSelected,
    bitmapFrame: (time) =>
      bitmapSelected && bitmap ? bitmap.renderAtSeconds(Math.max(0, Number(time) || 0)) : null,
    setDelay(value) {
      if (delay !== value) {
        delay = Number(value) || 0;
        load(getTime(), true);
      }
    },
    snapshot,
    destroy() {
      clearInterval(timer);
      dispose();
    }
  };
}
