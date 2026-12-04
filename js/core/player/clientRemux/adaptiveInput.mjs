import { HLS_FORMATS, Input, UrlSource } from "mediabunny";
import { LIBRARY_CACHE_BYTES } from "./sourceReader.mjs";
import { retryTorBoxCdnBadRequest } from "./sourceHttpRetry.mjs";

export async function openAdaptiveInput({
  url,
  kind,
  headers,
  signal,
  stats,
  fetcher = fetch,
  onHttpEvent
}) {
  const origin = new URL(url).origin;
  const rootHeaders = new Headers(headers);
  const fetchResource = async (resource, options = {}) => {
    const target = new URL(resource instanceof Request ? resource.url : resource);
    if (!/^https?:$/.test(target.protocol) || target.username || target.password)
      throw Error("adaptive-resource-url-invalid");
    const requestHeaders = new Headers(resource instanceof Request ? resource.headers : undefined);
    for (const [name, value] of new Headers(options.headers)) requestHeaders.set(name, value);
    if (target.origin === origin) {
      for (const [name, value] of rootHeaders) {
        if (!requestHeaders.has(name)) requestHeaders.set(name, value);
      }
    }
    const requestSignal =
      signal && options.signal
        ? AbortSignal.any([signal, options.signal])
        : signal || options.signal;
    const request = async () => {
      onHttpEvent?.(target);
      return fetcher(target.href, {
        ...options,
        headers: requestHeaders,
        signal: requestSignal,
        credentials: "omit"
      });
    };
    let response;
    try {
      response = await retryTorBoxCdnBadRequest(request, target.href, requestSignal, () => {
        if (stats) stats.rangeHttp400Retries = (stats.rangeHttp400Retries || 0) + 1;
      });
    } catch (cause) {
      requestSignal?.throwIfAborted();
      throw Error("adaptive-source-read-failed", { cause });
    }
    if (stats) stats.lastRangeStatus = response.status;
    // A range read beyond EOF is part of UrlSource's length discovery.
    if (response.status >= 400 && response.status !== 416) {
      await response.body?.cancel().catch(() => {});
      throw Object.assign(Error(`adaptive-http-${response.status}`), {
        httpStatus: response.status
      });
    }
    if (!stats) return response;
    if (!response.body || !response.ok) return response;
    const body = response.body.pipeThrough(
      new TransformStream({
        transform(bytes, controller) {
          stats.bytes = (stats.bytes || 0) + bytes.byteLength;
          controller.enqueue(bytes);
        }
      })
    );
    const measured = new Response(body, { status: response.status, headers: response.headers });
    Object.defineProperties(measured, {
      url: { value: response.url },
      type: { value: response.type }
    });
    return measured;
  };
  signal?.throwIfAborted();
  let inputUrl = url;
  let fetchSource = fetchResource;
  if (kind === "dash") {
    const { openDashPlaylist } = await import("./dashPlaylist.mjs");
    ({ inputUrl, fetchSource } = await openDashPlaylist(url, fetchResource, signal));
  }
  return new Input({
    formats: HLS_FORMATS,
    source: new UrlSource(inputUrl, {
      maxCacheSize: LIBRARY_CACHE_BYTES,
      parallelism: 1,
      getRetryDelay: () => null,
      fetchFn: fetchSource
    })
  });
}
