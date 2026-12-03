import {
  isTorBoxCdnBadRequest,
  TORBOX_CDN_400_RETRY_DELAYS_MS
} from "./clientRemux/sourceHttpRetry.mjs";

const TERMINAL_HLS_HTTP_STATUSES = new Set([400, 401, 403, 404, 410]);

export function isTerminalHlsHttpStatus(statusCode = 0) {
  return TERMINAL_HLS_HTTP_STATUSES.has(Number(statusCode || 0));
}

export function hlsMediaLoadPolicies(defaultConfig) {
  const policies = {};
  const cdnRetries = TORBOX_CDN_400_RETRY_DELAYS_MS.length;
  for (const name of [
    "manifestLoadPolicy",
    "playlistLoadPolicy",
    "fragLoadPolicy",
    "keyLoadPolicy"
  ]) {
    const policy = defaultConfig?.[name];
    const retry = policy?.default?.errorRetry;
    if (!retry) continue;
    policies[name] = {
      ...policy,
      default: {
        ...policy.default,
        errorRetry: {
          ...retry,
          maxNumRetry: Math.max(retry.maxNumRetry, cdnRetries),
          shouldRetry(_config, count, timeout, response, shouldRetry) {
            if (!timeout && isTorBoxCdnBadRequest(response?.code, response?.url)) {
              return count < cdnRetries;
            }
            const defaultDecision = count < retry.maxNumRetry && shouldRetry;
            return (
              retry.shouldRetry?.(retry, count, timeout, response, defaultDecision) ??
              defaultDecision
            );
          }
        }
      }
    };
  }
  return policies;
}
