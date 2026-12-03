import { isTorBoxCdnHost, retryAfterMs } from "./sourceHttpMetrics.mjs";

export const TORBOX_CDN_400_RETRY_DELAYS_MS = [150, 400, 800];

export function isTorBoxCdnBadRequest(status, url) {
  if (Number(status) !== 400) return false;
  try {
    const target = new URL(url);
    return /^https?:$/.test(target.protocol) && isTorBoxCdnHost(target.hostname);
  } catch {
    return false;
  }
}

export function waitBeforeRetry(delay, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delay);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function retryTorBoxCdnBadRequest(request, url, signal, onRetry) {
  signal?.throwIfAborted();
  let response = await request();
  for (const backoff of TORBOX_CDN_400_RETRY_DELAYS_MS) {
    if (!isTorBoxCdnBadRequest(response.status, response.url || url)) break;
    const delay = Math.max(backoff, retryAfterMs(response.headers) || 0);
    if (delay > 5000) break;
    await response.body?.cancel().catch(() => {});
    await waitBeforeRetry(delay, signal);
    signal?.throwIfAborted();
    onRetry?.();
    response = await request();
  }
  return response;
}
