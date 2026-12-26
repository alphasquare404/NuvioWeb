import { AuthManager } from "../auth/authManager.js";
import { SessionStore } from "../storage/sessionStore.js";
import { isPrivateMediaUrl } from "../streams/privateMediaSource.js";
import { secureMediaUrl } from "../streams/secureMediaUrl.js";

const RELAY_PATH = "/api/debrid/media/download";

function isRelayEnabled() {
  return ["1", "true"].includes(
    String(globalThis.__NUVIO_ENV__?.OFFLINE_DOWNLOAD_RELAY_ENABLED || "")
      .trim()
      .toLowerCase()
  );
}

/** The address to relay, or an empty string when it must stay between browser and host. */
function relayableUrl(value) {
  if (!isRelayEnabled() || !SessionStore.accessToken || SessionStore.isAnonymousSession) return "";
  if (isPrivateMediaUrl(value)) return "";
  const url = secureMediaUrl(value);
  return url.startsWith("https://") ? url : "";
}

/**
 * Opens a media file for an offline download.
 *
 * The media host is always asked directly first. Saving a file means reading its bytes,
 * and a host without CORS headers makes fetch() reject even though the same link plays in
 * a <video>. Only then does a deployment that offers the relay fetch it on our behalf.
 */
export async function fetchOfflineMedia(
  url,
  requestInit,
  { offset = 0, fetchImpl = globalThis.fetch } = {}
) {
  try {
    return await fetchImpl(url, requestInit);
  } catch (error) {
    const signal = requestInit?.signal;
    const source = signal?.aborted ? "" : relayableUrl(url);
    if (!source) throw error;
    if (SessionStore.refreshToken && AuthManager.isAccessTokenExpired()) {
      await AuthManager.refreshSessionIfNeeded();
    }
    const response = await fetchImpl(RELAY_PATH, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${SessionStore.accessToken}`
      },
      body: JSON.stringify({ url: source, offset }),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal
    });
    if (response.headers.get("X-Nuvio-Relay") === "upstream") return response;
    // The relay refused, so nothing was learned about the file itself.
    await response.body?.cancel().catch(() => {});
    throw error;
  }
}
