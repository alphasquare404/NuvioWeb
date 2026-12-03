import { isTorBoxCdnHost, retryAfterMs } from "./sourceHttpMetrics.mjs";
import {
  isTorBoxCdnBadRequest,
  retryTorBoxCdnBadRequest,
  TORBOX_CDN_400_RETRY_DELAYS_MS,
  waitBeforeRetry
} from "./sourceHttpRetry.mjs";

export const MAX_READ = 8 * 1024 * 1024;
const NETWORK_RETRY_DELAYS_MS = [150, 400];
const RANGE_TIMEOUTS = { headersMs: 8000, bodyIdleMs: 5000 };
const headSizes = new WeakMap();
const rangeSources = new WeakMap();
const rateLimits = new WeakMap();

function waitForTransfer(operation, controller, timeoutMs, phase) {
  const { signal } = controller;
  signal.throwIfAborted();
  let timer, onAbort;
  return new Promise((resolve, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => {
      const error = Error(`range-${phase}-timeout`);
      error.name = "TimeoutError";
      controller.abort(error);
    }, timeoutMs);
    Promise.resolve().then(operation).then(resolve, reject);
  }).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  });
}

const positiveSize = (value) =>
  value !== null && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0
    ? Number(value)
    : null;

export function createRangeFetcher(
  sourceUrl,
  requestHeaders,
  fetchImpl = fetch,
  resolveSource,
  onHttpEvent
) {
  const sourceOrigin = new URL(sourceUrl).origin;
  const request = async (url, options) => {
    options.signal?.throwIfAborted();
    const target = new URL(url);
    const headers = new Headers(
      target.origin === sourceOrigin ? (requestHeaders ?? undefined) : undefined
    );
    for (const [name, value] of Object.entries(options.headers || {})) headers.set(name, value);
    onHttpEvent?.({
      type: "request",
      at: Date.now(),
      head: options.method === "HEAD",
      torBoxCdn: isTorBoxCdnHost(target.hostname)
    });
    const response = await fetchImpl(url, { ...options, headers });
    if (onHttpEvent && (response.redirected || response.status === 429)) {
      const final = response.url ? new URL(response.url) : target;
      const torBoxCdn = isTorBoxCdnHost(final.hostname);
      const redirectedToTorBoxCdn = response.redirected && torBoxCdn;
      const rateLimited = response.status === 429;
      if (redirectedToTorBoxCdn || rateLimited) {
        onHttpEvent({
          type: "response",
          at: Date.now(),
          torBoxCdn,
          redirectedToTorBoxCdn,
          rateLimited,
          retryAfterMs: rateLimited ? retryAfterMs(response.headers) : null
        });
      }
    }
    return response;
  };
  return async (url, options) => {
    try {
      return await request(url, options);
    } catch (error) {
      if (
        error?.name !== "TypeError" ||
        !resolveSource ||
        url !== sourceUrl ||
        !options.headers?.Range ||
        options.signal?.aborted
      )
        throw error;
      const resolved = await resolveSource(options.signal);
      options.signal?.throwIfAborted();
      if (!resolved || resolved === url) throw error;
      return request(resolved, options);
    }
  };
}

function responseTarget(response, target, requireRedirect = true) {
  if ((requireRedirect && !response.redirected) || !response.url) return target;
  try {
    const url = new URL(response.url);
    const secure = url.protocol === "https:";
    const localHttp = url.protocol === "http:" && new URL(target).protocol === "http:";
    if ((secure || localHttp) && !url.username && !url.password) return url.href;
  } catch {}
  return target;
}

function headSize(url, signal, stats, fetcher) {
  let record = headSizes.get(stats);
  if (
    !record ||
    record.url !== url ||
    record.fetcher !== fetcher ||
    (!record.done && record.signal !== signal)
  ) {
    record = { url, fetcher, signal, done: false };
    record.promise = (async () => {
      const began = performance.now();
      let response;
      stats.lastHeadStatus = 0;
      stats.headRequests = (stats.headRequests || 0) + 1;
      try {
        signal?.throwIfAborted();
        const options = {
          method: "HEAD",
          signal,
          credentials: "omit",
          cache: "no-store"
        };
        response = await retryTorBoxCdnBadRequest(
          () => fetcher(url, options),
          url,
          signal,
          () => {
            stats.headRequests++;
            stats.rangeHttp400Retries = (stats.rangeHttp400Retries || 0) + 1;
          }
        );
        stats.lastHeadStatus = response.status;
        const size = positiveSize(response.headers.get("content-length"));
        const encoding = response.headers.get("content-encoding");
        if (
          response.status !== 200 ||
          (response.url && response.url !== url) ||
          !size ||
          (stats.size != null && stats.size !== size) ||
          (encoding && encoding.toLowerCase() !== "identity")
        )
          throw Error("range-head-invalid");
        record.done = true;
        return size;
      } finally {
        await response?.body?.cancel().catch(() => {});
        stats.lastHeadMs = Math.round(performance.now() - began);
        stats.totalHeadMs = (stats.totalHeadMs || 0) + stats.lastHeadMs;
      }
    })().catch((error) => {
      if (headSizes.get(stats) === record) headSizes.delete(stats);
      throw error;
    });
    headSizes.set(stats, record);
  }
  return record.promise;
}

export function readRange(
  url,
  start,
  end,
  signal,
  stats,
  fetcher = fetch,
  timeouts = RANGE_TIMEOUTS
) {
  return transferRange(url, start, end, signal, stats, fetcher, timeouts);
}

export function readRangePages(
  url,
  start,
  end,
  signal,
  stats,
  fetcher,
  { pageBytes, onPage, timeouts = RANGE_TIMEOUTS }
) {
  if (!Number.isSafeInteger(pageBytes) || pageBytes <= 0 || pageBytes > MAX_READ)
    return Promise.reject(Error("range-read-limit"));
  return transferRange(url, start, end, signal, stats, fetcher, timeouts, { pageBytes, onPage });
}

async function transferRange(url, start, end, signal, stats, fetcher, timeouts, pages) {
  let cursor = start;
  const stream = pages && {
    pageBytes: pages.pageBytes,
    async onPage(offset, page) {
      await pages.onPage(offset, page);
      cursor = offset + page.length;
    }
  };
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    let throttled;
    while ((throttled = rateLimits.get(stats))?.url === url && throttled.until > Date.now()) {
      const remaining = throttled.until - Date.now();
      if (remaining > 5000) throw throttled.error;
      await waitBeforeRetry(remaining, signal);
    }
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      return await readRangeAttempt(url, cursor, end, controller, stats, fetcher, timeouts, stream);
    } catch (error) {
      signal?.throwIfAborted();
      if (error?.httpStatus === 429 && error.retryAfterMs > 0) {
        const until = Date.now() + error.retryAfterMs;
        const previousLimit = rateLimits.get(stats);
        if (previousLimit?.url !== url || until > previousLimit.until)
          rateLimits.set(stats, { url, until, error });
      }
      const badRequest = error?.torBoxCdnBadRequest;
      const transient =
        badRequest ||
        error?.name === "TypeError" ||
        error?.name === "TimeoutError" ||
        error?.message === "range-body-truncated" ||
        [429, 502, 503, 504].includes(error?.httpStatus);
      if (error?.name === "TimeoutError") stats.rangeLastFailure = error.message;
      const backoff = badRequest
        ? TORBOX_CDN_400_RETRY_DELAYS_MS[attempt]
        : NETWORK_RETRY_DELAYS_MS[attempt];
      if (!transient || backoff === undefined || cursor >= end) throw error;
      if (error?.retryAfterMs > 5000) throw error;
      stats.rangeNetworkRetries = (stats.rangeNetworkRetries || 0) + 1;
      if (badRequest) stats.rangeHttp400Retries = (stats.rangeHttp400Retries || 0) + 1;
      const delay = Math.max(backoff, error?.retryAfterMs || 0);
      stats.rangeLastFailure ||= "range-retry";
      await waitBeforeRetry(delay, signal);
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  }
}

function collectRangePages(start, end, { pageBytes, onPage }) {
  let offset = start;
  let page;
  let filled = 0;
  return async (bytes) => {
    for (let from = 0; from < bytes.length;) {
      page ??= new Uint8Array(Math.min(pageBytes, end - offset));
      const count = Math.min(page.length - filled, bytes.length - from);
      page.set(bytes.subarray(from, from + count), filled);
      from += count;
      filled += count;
      if (filled === page.length) {
        await onPage(offset, page);
        offset += page.length;
        page = undefined;
        filled = 0;
      }
    }
  };
}

async function readRangeAttempt(url, start, end, controller, stats, fetcher, timeouts, stream) {
  const { signal } = controller;
  const size = end - start;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end <= start ||
    (!stream && size > MAX_READ)
  )
    throw Error("range-read-limit");
  const out = stream ? null : new Uint8Array(size);
  const collectPage = stream && collectRangePages(start, end, stream);
  stats.maxRead = Math.max(stats.maxRead || 0, stream ? Math.min(size, stream.pageBytes) : size);
  const last = end - 1;
  stats.maxNetworkRangeBytes = Math.max(stats.maxNetworkRangeBytes || 0, size);
  const rangeStarted = performance.now();
  stats.rangeAttempts = (stats.rangeAttempts || 0) + 1;
  if (!stats.rangeRequestsInFlight) stats.rangeBusySinceMs = Date.now();
  stats.rangeRequestsInFlight = (stats.rangeRequestsInFlight || 0) + 1;
  stats.currentRangeStartedAt = Date.now();
  let count = 0,
    rangeStatus = 0,
    rangeHeadersMs = null,
    bodyStarted = null,
    headWaitMs = 0;
  stats.rangeStep = "request";
  stats.rangeRedirected = null;
  stats.rangeContentRangeVisible = null;
  stats.rangeRedirectRetry = false;
  let source = rangeSources.get(stats);
  if (!source || source.original !== url || source.fetcher !== fetcher) {
    source = { original: url, target: url, fetcher };
    rangeSources.set(stats, source);
  }
  const startingTarget = source.target;
  let target = startingTarget;
  let retriedRedirect = false;
  try {
    const requestOptions = {
      headers: { Range: `bytes=${start}-${last}` },
      signal,
      credentials: "omit",
      cache: "no-store"
    };
    const request = () =>
      waitForTransfer(
        () => fetcher(target, requestOptions),
        controller,
        timeouts.headersMs,
        "headers"
      );
    let response = await request();
    if (target !== url && [401, 403, 410].includes(response.status)) {
      await response.body?.cancel().catch(() => {});
      signal?.throwIfAborted();
      if (source.target === target) source.target = url;
      target = url;
      response = await request();
    }
    const finalTarget = responseTarget(response, target);
    if (response.status === 200 && finalTarget !== target) {
      // Cancel the full response before retrying the same bounded read at the CDN.
      stats.rangeRedirected = true;
      retriedRedirect = true;
      stats.rangeRedirectRetry = true;
      await response.body?.cancel().catch(() => {});
      signal?.throwIfAborted();
      target = finalTarget;
      response = await request();
    }
    rangeHeadersMs = Math.round(performance.now() - rangeStarted);
    rangeStatus = response.status;
    stats.rangeRedirected = retriedRedirect || response.redirected === true;
    stats.rangeStep = "headers";
    stats.rangeContentRangeVisible = response.headers.has("content-range");
    if (response.status !== 206) {
      stats.invalidRangeContentLength = positiveSize(response.headers.get("content-length"));
      stats.invalidRangeContentType = response.headers
        .get("content-type")
        ?.split(";")[0]
        ?.trim()
        .toLowerCase();
      try {
        stats.invalidRangeHost = new URL(response.url).hostname;
      } catch {
        stats.invalidRangeHost = null;
      }
    }
    try {
      if (response.status !== 206) {
        const error = Error("range-response-invalid");
        error.httpStatus = response.status;
        error.retryAfterMs = retryAfterMs(response.headers) ?? 0;
        error.torBoxCdnBadRequest = isTorBoxCdnBadRequest(response.status, response.url || target);
        throw error;
      }
      const contentRange = response.headers.get("content-range");
      stats.rangeContentRangeVisible = contentRange !== null;
      if (contentRange !== null) {
        const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(contentRange);
        if (
          !match ||
          !Number.isSafeInteger(+match[3]) ||
          +match[1] !== start ||
          +match[2] !== last ||
          +match[3] <= last ||
          (stats.size != null && stats.size !== +match[3])
        )
          throw Error("range-response-invalid");
        stats.size = +match[3];
        stats.rangeValidation = "content-range";
      } else {
        stats.headFallbackAttempted = true;
        // Content-Length is CORS-safelisted. Reject an oversized/full body
        // before HEAD or body consumption; never downgrade a visible bad range.
        if (positiveSize(response.headers.get("content-length")) !== size)
          throw Error("range-response-invalid");
        const encoding = response.headers.get("content-encoding");
        if (encoding && encoding.toLowerCase() !== "identity")
          throw Error("range-response-invalid");
        const began = performance.now();
        let fileSize;
        try {
          stats.rangeStep = "head-fallback";
          fileSize = await waitForTransfer(
            () => headSize(responseTarget(response, target, false), signal, stats, fetcher),
            controller,
            timeouts.headersMs,
            "headers"
          );
        } finally {
          headWaitMs = Math.round(performance.now() - began);
        }
        signal?.throwIfAborted();
        if (end > fileSize || (stats.size != null && stats.size !== fileSize))
          throw Error("range-head-invalid");
        stats.size = fileSize;
        stats.headFallbackUsed = true;
        stats.rangeValidation = "head-status-length";
      }
    } catch (error) {
      await response.body?.cancel().catch(() => {});
      throw error;
    }
    stats.requests = (stats.requests || 0) + 1;
    stats.rangeStep = "body";
    bodyStarted = performance.now();
    const reader = response.body.getReader();
    try {
      while (true) {
        const { value, done } = await waitForTransfer(
          () => reader.read(),
          controller,
          timeouts.bodyIdleMs,
          "body"
        );
        if (done) break;
        if (count + value.length > size) throw Error("range-body-too-large");
        stats.maxResponseChunkBytes = Math.max(stats.maxResponseChunkBytes || 0, value.length);
        if (out) out.set(value, count);
        count += value.length;
        stats.bytes = (stats.bytes || 0) + value.length;
        if (collectPage) await collectPage(value);
      }
      if (count !== size) throw Error("range-body-truncated");
      const validatedTarget = responseTarget(response, target, false);
      if (source.target === startingTarget || source.target === url)
        source.target = validatedTarget;
      stats.rangeSuccesses = (stats.rangeSuccesses || 0) + 1;
      stats.rangeLastFailure = null;
      stats.lastCompletedRangeStart = start;
      stats.lastCompletedRangeEnd = end;
      stats.rangeStep = "complete";
    } finally {
      void reader.cancel().catch(() => {});
    }
  } finally {
    stats.lastRangeMs = Math.round(performance.now() - rangeStarted);
    stats.lastRangeStatus = rangeStatus;
    stats.lastRangeHeadersMs = rangeHeadersMs;
    stats.lastRangeBodyMs =
      bodyStarted === null ? null : Math.round(performance.now() - bodyStarted);
    stats.lastRangeHeadWaitMs = headWaitMs;
    stats.totalRangeMs = (stats.totalRangeMs || 0) + stats.lastRangeMs;
    stats.lastRangeBodyBytes = count;
    stats.rangeRequestsInFlight--;
    if (!stats.rangeRequestsInFlight) {
      stats.rangeBusyMs = (stats.rangeBusyMs || 0) + Date.now() - stats.rangeBusySinceMs;
      stats.rangeBusySinceMs = null;
    }
  }
  return out;
}
