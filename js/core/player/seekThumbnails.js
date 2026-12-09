import { clientMediaUrlResolver } from "../streams/clientMediaUrlResolver.js";
import { clientRemuxAssets } from "./remuxClient.js";
import { thumbnailLookupSeconds } from "./seekThumbnailTiming.js";

const MAX_CACHED_FRAMES = 32;
const REQUEST_DELAY_MS = 100;
const REQUEST_TIMEOUT_MS = 8000;
// One slow or failed decode must not kill every later preview. Retry after a pause,
// and let a new request restart immediately once that pause has passed.
const RETRY_AFTER_MS = 15000;
const IMMEDIATE_RETRY_AFTER_MS = 2000;

export function createSeekThumbnails(url, headers, { hls = false } = {}) {
  let abort = new AbortController();
  const cache = new Map();
  let source;
  let request;
  let timer;
  let retryTimer;
  let failedAt = 0;
  let busy = false;
  let unavailable = false;

  function resetPipeline({ abortInFlight = false } = {}) {
    unavailable = true;
    failedAt = Date.now();
    source?.dispose();
    source = null;
    if (abortInFlight) abort.abort();
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      unavailable = false;
      // The previous controller may have been aborted by a timeout; a retry needs
      // a fresh signal or every subsequent fetch would throw immediately.
      abort = new AbortController();
      schedule();
    }, RETRY_AFTER_MS);
  }

  async function loadFrame() {
    const { time } = request;
    busy = true;
    const timeout = setTimeout(() => {
      resetPipeline({ abortInFlight: true });
    }, REQUEST_TIMEOUT_MS);
    try {
      if (!source) {
        const { assetBase } = clientRemuxAssets();
        const module = await import(new URL("decode-runtime.js", assetBase).href);
        abort.signal.throwIfAborted();
        const opened = await module.openSeekThumbnailSource({
          url,
          headers,
          hls,
          signal: abort.signal,
          resolveSource: async (signal) => {
            if (!clientMediaUrlResolver.canUseHost(url)) return null;
            const resolved = await clientMediaUrlResolver.resolve(url, {
              signal,
              skipDirect: true
            });
            return resolved.ok ? resolved.url : null;
          }
        });
        if (abort.signal.aborted) {
          opened.dispose();
          return;
        }
        source = opened;
      }
      const frame = await source.frame(time);
      if (abort.signal.aborted) return;
      cache.set(time, frame);
      if (cache.size > MAX_CACHED_FRAMES) cache.delete(cache.keys().next().value);
      if (request?.time === time) {
        request.show(frame, time);
        request = null;
      }
    } catch (_) {
      resetPipeline();
    } finally {
      clearTimeout(timeout);
      busy = false;
      schedule();
    }
  }

  function schedule() {
    if (!request || abort.signal.aborted) return;
    if (cache.has(request.time)) {
      clearTimeout(timer);
      timer = null;
      const frame = cache.get(request.time);
      request.show(frame, request.time);
      request = null;
    } else if (!busy && !unavailable && !timer) {
      timer = setTimeout(() => {
        timer = null;
        void loadFrame();
      }, REQUEST_DELAY_MS);
    }
  }

  return {
    request(seconds, show) {
      const time = thumbnailLookupSeconds(seconds);
      if (request?.time === time) {
        request.show = show;
        return;
      }
      if (unavailable && Date.now() - failedAt >= IMMEDIATE_RETRY_AFTER_MS) {
        unavailable = false;
        clearTimeout(retryTimer);
        retryTimer = null;
        abort = new AbortController();
      }
      request = { time, show };
      schedule();
    },
    clear() {
      request = null;
      clearTimeout(timer);
      timer = null;
    },
    dispose() {
      this.clear();
      clearTimeout(retryTimer);
      retryTimer = null;
      abort.abort();
      source?.dispose();
      source = null;
      cache.clear();
    }
  };
}
