/* global __NUVIO_REMUX_ASSET_ID__ */
import { MkvTextSubtitles, SUBTITLE_LIMITS } from "./mkvTextSubtitles.mjs";
import { createRangeFetcher } from "./range.mjs";
import { openSharedSourceCache, sharedSourceResponse } from "./sharedSourceCache.mjs";
let reader,
  sharedSource,
  sourceId,
  abort,
  serial = Promise.resolve(),
  latest = 0;
let resolveId = 0;
const requests = new Map();

function request(type, url, signal) {
  signal?.throwIfAborted();
  const id = ++resolveId;
  return new Promise((resolve, reject) => {
    const cancel = () => {
      requests.delete(id);
      reject(signal.reason);
    };
    signal?.addEventListener("abort", cancel, { once: true });
    requests.set(id, (value) => {
      signal?.removeEventListener("abort", cancel);
      resolve(value);
    });
    postMessage({ type, sourceId, id, url });
  });
}
self.onmessage = ({ data }) => {
  if (data.type === "open") {
    if (data.version !== __NUVIO_REMUX_ASSET_ID__) {
      postMessage({ type: "error", sourceId: data.sourceId, reason: "remux-version-mismatch" });
      return;
    }
    if (reader) return;
    sourceId = data.sourceId;
    abort = new AbortController();
    serial = (async () => {
      sharedSource = data.sourceCacheId ? await openSharedSourceCache(data.sourceCacheId) : null;
      reader = new MkvTextSubtitles({
        url: data.url,
        fetcher: createRangeFetcher(
          data.url,
          data.requestHeaders,
          async (url, options) => {
            if (
              sharedSource &&
              Number.isFinite(reader?.stats?.size) &&
              (options.method || "GET").toUpperCase() === "GET"
            ) {
              const hit = await sharedSourceResponse(
                sharedSource,
                options.headers,
                reader.stats.size,
                options.signal
              );
              if (hit) {
                const length = Number(hit.headers.get("content-length")) || 0;
                reader.stats.subtitleSourceCacheHits =
                  (reader.stats.subtitleSourceCacheHits || 0) + 1;
                reader.stats.subtitleSourceCacheBytes =
                  (reader.stats.subtitleSourceCacheBytes || 0) + length;
                return hit;
              }
            }
            try {
              return await fetch(url, options);
            } catch (error) {
              if (
                !data.canResolveHead ||
                options.method !== "HEAD" ||
                error.name !== "TypeError" ||
                options.signal?.aborted
              )
                throw error;
              const size = await request("resolve-head", url, options.signal);
              if (!size) throw error;
              return new Response(null, { headers: { "Content-Length": size } });
            }
          },
          data.canResolveSource
            ? (signal) => request("resolve-source", data.url, signal)
            : undefined
        )
      });
      return reader.open(abort.signal);
    })()
      .then((tracks) =>
        postMessage({
          type: "tracks",
          sourceId,
          tracks,
          limits: SUBTITLE_LIMITS,
          fontAttachments: reader
            .fontAttachments()
            .map(({ name, mime, size }) => ({ name, mime, size }))
        })
      )
      .catch((error) => postMessage({ type: "error", sourceId, reason: reason(error) }));
    return;
  }
  if (data.sourceId !== sourceId) return;
  if (data.type === "source-cache") {
    const id = data.sourceCacheId ?? null;
    serial = serial
      .catch(() => {})
      .then(async () => {
        sharedSource = id ? await openSharedSourceCache(id) : null;
      });
    return;
  }
  if (data.type === "resolve-result") {
    requests.get(data.id)?.(data.value);
    requests.delete(data.id);
    return;
  }
  latest = data.requestId;
  abort?.abort();
  if (
    data.type === "window" ||
    data.type === "timeline" ||
    data.type === "bitmap" ||
    data.type === "fonts"
  )
    serial = serial
      .catch(() => {})
      .then(async () => {
        if (data.requestId !== latest) return;
        abort = new AbortController();
        try {
          const result =
            data.type === "timeline"
              ? await reader.timeline(data.trackId, abort.signal)
              : data.type === "bitmap"
                ? await reader.readBitmapTrack(data.trackId, abort.signal)
                : data.type === "fonts"
                  ? await reader.readFontAttachments(abort.signal)
                  : await reader.window(data.trackId, data.time, {
                      signal: abort.signal,
                      ...(Number.isFinite(data.ahead) ? { ahead: data.ahead } : {}),
                      ...(Number.isFinite(data.behind) ? { behind: data.behind } : {})
                    });
          if (data.requestId === latest)
            postMessage(
              { type: data.type, sourceId, requestId: data.requestId, result },
              data.type === "bitmap" && result?.bytes
                ? [result.bytes.buffer]
                : data.type === "fonts"
                  ? result.map((font) => font.bytes.buffer)
                  : []
            );
        } catch (error) {
          if (error.name !== "AbortError" && data.requestId === latest)
            postMessage({
              type: "error",
              sourceId,
              requestId: data.requestId,
              reason: reason(error),
              stats: reader.stats
            });
        }
      });
};
function reason(error) {
  return /^[a-z0-9-]+$/.test(error.message) ? error.message : "subtitle-read-failed";
}
