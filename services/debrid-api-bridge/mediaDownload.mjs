import { pipeline } from "node:stream/promises";
import { parseHttpsPlaybackUrl } from "./addonPlaybackPolicy.mjs";
import {
  REDIRECTS,
  createSessionVerifier,
  failure,
  json,
  openProviderResponse,
  readRequest,
  sameOriginHostname,
  sessionToken
} from "./pluginFetch.mjs";
import { resolvePublicAddresses } from "./publicAddonRedirect.mjs";

const MAX_REDIRECTS = 4;
const MAX_ACTIVE = 8;
const MAX_ACTIVE_PER_USER = 3;
const NOT_MEDIA = /^(?:text\/html|application\/(?:json|problem\+json|xhtml\+xml))\b/i;

async function openMedia(source, headers, appHostname, { lookup, openResponse }, signal) {
  let url = parseHttpsPlaybackUrl(source);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    // Every hop is checked again: a public link may redirect to a private address.
    if (!url || url.hostname === appHostname) throw failure(403, "destination_not_public");
    const addresses = await resolvePublicAddresses(url, lookup, signal);
    const upstream = await openResponse(url, addresses, signal, { method: "GET", headers });
    const location = upstream.headers.location;
    if (!REDIRECTS.has(upstream.statusCode) || !location) return upstream;
    upstream.destroy();
    url = parseHttpsPlaybackUrl(new URL(location, url).href);
  }
  throw failure(502, "too_many_redirects");
}

/**
 * Streams one media file to the page that asked for it.
 *
 * Offline downloads have to read the bytes, which a browser refuses when the media
 * host sends no CORS headers. The page's own origin can hand them over instead. It
 * copies a whole film through the host, so a deployment has to turn it on.
 */
export function createMediaDownloadHandler({
  enabled = ["1", "true"].includes(
    String(process.env.OFFLINE_DOWNLOAD_RELAY_ENABLED || "")
      .trim()
      .toLowerCase()
  ),
  supabaseUrl = process.env.NUVIO_SUPABASE_URL,
  anonKey = process.env.NUVIO_SUPABASE_ANON_KEY,
  authFetch = fetch,
  lookup,
  openResponse = openProviderResponse,
  openTimeoutMs = 20_000,
  idleTimeoutMs = 60_000
} = {}) {
  const verifySession = createSessionVerifier({ supabaseUrl, anonKey, authFetch });
  const activeByUser = new Map();
  let active = 0;
  return async (request, response) => {
    if (!enabled) return json(response, 404, { error: "not_enabled" });
    if (request.method !== "POST") return json(response, 405, { error: "method_not_allowed" });
    if (!verifySession) return json(response, 503, { error: "download_relay_unavailable" });
    const appHostname = sameOriginHostname(request);
    if (!appHostname) return json(response, 403, { error: "same_origin_required" });
    const token = sessionToken(request);
    if (!token) return json(response, 401, { error: "session_required" });
    if (active >= MAX_ACTIVE) return json(response, 429, { error: "download_relay_busy" });
    active++;
    let userId = null;
    const controller = new AbortController();
    const onClose = () => controller.abort();
    response.once("close", onClose);
    const openTimer = setTimeout(onClose, openTimeoutMs);
    try {
      const verifiedId = await verifySession(token);
      if (!verifiedId) return json(response, 401, { error: "session_required" });
      const userActive = activeByUser.get(verifiedId) || 0;
      if (userActive >= MAX_ACTIVE_PER_USER) {
        return json(response, 429, { error: "download_relay_busy" });
      }
      userId = verifiedId;
      activeByUser.set(userId, userActive + 1);

      // There is no total time limit, because a film takes as long as it takes. A
      // transfer that moves no bytes in either direction closes the socket instead.
      response.setTimeout(idleTimeoutMs);
      const { url, offset = 0 } = await readRequest(request);
      if (!Number.isSafeInteger(offset) || offset < 0) throw failure(400, "invalid_offset");
      const headers = { accept: "*/*", "accept-encoding": "identity" };
      if (request.headers["user-agent"]) headers["user-agent"] = request.headers["user-agent"];
      if (offset > 0) headers.range = `bytes=${offset}-`;
      const upstream = await openMedia(
        url,
        headers,
        appHostname,
        { lookup, openResponse },
        controller.signal
      );
      clearTimeout(openTimer);
      const status = upstream.statusCode;
      // Marks an answer that came from the media host. The app reads 401, 403 and 410
      // as an expired link, which a refusal by this relay is not.
      const relayed = { "X-Nuvio-Relay": "upstream", "Cache-Control": "no-store" };
      if (status >= 400) {
        upstream.destroy();
        response.writeHead(status, { ...relayed, "Content-Length": 0 });
        return response.end();
      }
      const encoding = String(upstream.headers["content-encoding"] || "identity").toLowerCase();
      if (
        ![200, 206].includes(status) ||
        encoding !== "identity" ||
        NOT_MEDIA.test(upstream.headers["content-type"] || "")
      ) {
        upstream.destroy();
        throw failure(502, "not_media");
      }
      const length = upstream.headers["content-length"];
      const range = upstream.headers["content-range"];
      response.writeHead(status, {
        ...relayed,
        // Never the provider's own type: this is served from the app's origin.
        "Content-Type": "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        ...(length ? { "Content-Length": length } : {}),
        ...(range ? { "Content-Range": range } : {})
      });
      await pipeline(upstream, response);
    } catch (error) {
      // Once the body has started, a closed connection is the only honest failure.
      if (response.headersSent) return response.destroy();
      const status = error.statusCode || (controller.signal.aborted ? 504 : 502);
      return json(response, status, {
        error: error.statusCode ? error.message : "media_request_failed"
      });
    } finally {
      clearTimeout(openTimer);
      response.off("close", onClose);
      active--;
      if (userId) {
        const remaining = activeByUser.get(userId) - 1;
        if (remaining > 0) activeByUser.set(userId, remaining);
        else activeByUser.delete(userId);
      }
    }
  };
}
