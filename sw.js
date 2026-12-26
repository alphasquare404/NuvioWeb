const CACHE_NAME = "nuvio-app-shell-__NUVIO_APP_VERSION__";
const OFFLINE_RUNTIME_CACHE_PREFIX = "nuvio-offline-runtime-";
const LOCALE_ASSETS = __NUVIO_LOCALE_ASSETS__;
const APP_SHELL = [
  "./",
  "./index.html",
  "./boot-guard.js",
  "./assets/runtime/legacy-features.js",
  "./core-js.bundle.js",
  "./app.bundle.js",
  "./css/base.css",
  "./css/layout.css",
  "./css/components.css",
  "./css/themes.css",
  "./css/desktop.css",
  "./css/browser-settings.css",
  "./css/browser-hero.css",
  "./css/browser-player.css",
  "./manifest.webmanifest",
  "./assets/brand/nuvio-favicon.png",
  "./assets/brand/app_logo_wordmark.png",
  "./assets/brand/launch_symbol.png",
  "./assets/brand/splash.json",
  "./assets/libs/lottie_light.min.js",
  "./assets/brand/pwa-apple-touch-icon-180.png",
  "./assets/brand/pwa-icon-192.png",
  "./assets/brand/pwa-icon-512.png",
  "./assets/brand/pwa-icon-maskable-192.png",
  "./assets/brand/pwa-icon-maskable-512.png",
  "./assets/brand/seerr.svg",
  "./assets/icons/imdb_logo_2016.svg",
  "./assets/icons/ic_player_play.svg",
  "./assets/icons/ic_player_pause.svg",
  "./assets/icons/ic_player_skip_next.svg",
  "./assets/icons/ic_player_subtitles.svg",
  "./assets/icons/ic_player_audio_filled.svg",
  "./assets/icons/ic_player_audio_outline.svg",
  "./assets/icons/ic_player_source.svg",
  "./assets/icons/ic_player_episodes.svg",
  "./assets/icons/ic_player_aspect_ratio.svg",
  "./assets/icons/ic_player_picture_in_picture.svg",
  "./assets/icons/ic_player_volume.svg",
  "./assets/icons/ic_player_volume_muted.svg",
  "./assets/icons/ic_player_fullscreen.svg",
  "./assets/icons/ic_player_fullscreen_exit.svg",
  "./assets/icons/ic_player_external.svg",
  "./assets/icons/ic_player_back.svg",
  "./assets/icons/ic_player_more.svg",
  "./assets/libs/qrcode-generator.js",
  ...LOCALE_ASSETS
];

const GOOGLE_FONT_ORIGINS = new Set(["https://fonts.googleapis.com", "https://fonts.gstatic.com"]);
const MATERIAL_ICONS_STYLESHEET = "https://fonts.googleapis.com/icon?family=Material+Icons";

// The cache name follows the build, so each build installs into an empty cache
// -- but filling it is where the new build was being lost. `addAll` fetches
// through the HTTP cache, and build assets are served with a seven-day lifetime
// (nginx/default.conf), so a brand-new cache was filled with the app.bundle.js
// the browser already had. The shell looked freshly cached and was a week old.
//
// `cache: "reload"` is the whole fix: every entry comes from the network, so
// nothing a previous build left behind can answer for it.
function cacheAppShell() {
  return caches
    .open(CACHE_NAME)
    .then((cache) =>
      cache.addAll(APP_SHELL.map((entry) => new Request(entry, { cache: "reload" })))
    );
}

async function cacheGoogleFont(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.ok || response.type === "opaque") {
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return cache.match(request);
  }
}

async function cacheMaterialIconAssets() {
  try {
    const cache = await caches.open(CACHE_NAME);
    const stylesheetRequest = new Request(MATERIAL_ICONS_STYLESHEET);
    const response = await fetch(stylesheetRequest);
    if (!response.ok) return;
    await cache.put(stylesheetRequest, response.clone());
    const stylesheet = await response.text();
    const fontUrls = [...stylesheet.matchAll(/url\(([^)]+)\)/g)]
      .map((match) => match[1].trim().replace(/^['"]|['"]$/g, ""))
      .filter((url) => {
        try {
          return new URL(url).origin === "https://fonts.gstatic.com";
        } catch {
          return false;
        }
      });
    await Promise.all(
      fontUrls.map(async (fontUrl) => {
        const fontRequest = new Request(fontUrl);
        const fontResponse = await fetch(fontRequest);
        if (fontResponse.ok || fontResponse.type === "opaque") {
          await cache.put(fontRequest, fontResponse);
        }
      })
    );
  } catch {
    // The shell remains installable if the optional icon font is temporarily unavailable.
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    cacheAppShell()
      .then(cacheMaterialIconAssets)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys
      .filter((key) => key.startsWith("nuvio-app-shell-") && key !== CACHE_NAME)
      .map((key) => caches.delete(key)))).then(() => self.clients.claim())
  );
});

self.addEventListener("push", (event) => {
  let payload;
  try { payload = event.data?.json?.(); } catch (_) { return; }
  if (payload?.type !== "external-playback-return") return;
  const finished = payload.kind === "finished";
  event.waitUntil(self.registration.showNotification("NuvioWeb", {
    body: finished ? "Playback completed. Tap to return to NuvioWeb." : "Playback updated. Tap to return to NuvioWeb.",
    tag: "nuvio-external-playback-return",
    data: { type: "external-playback-return" }
  }));
});

self.addEventListener("notificationclick", (event) => {
  if (event.notification?.data?.type !== "external-playback-return") return;
  event.notification.close();
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = clients.find((client) => String(client.url || "").startsWith(scope));
    if (existing) return existing.focus();
    return self.clients.openWindow(scope);
  })());
});

// Safari only plays a media element it can seek with byte ranges, and a
// cached response to a Range request has to be cut down to that range. The
// install list already holds the complete file, so serve slices of it.
function parseByteRange(rangeHeader, totalBytes) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader || "").trim());
  if (!match || (!match[1] && !match[2])) return null;
  let start;
  let end;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(totalBytes - suffixLength, 0);
    end = totalBytes - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : totalBytes - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return null;
    end = Math.min(end, totalBytes - 1);
  }
  if (totalBytes <= 0 || start >= totalBytes) return { unsatisfiable: true };
  return { start, end };
}

async function cachedRangeResponse(response, rangeHeader) {
  const body = await response.arrayBuffer();
  const range = parseByteRange(rangeHeader, body.byteLength);
  if (!range) {
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers
    });
  }
  if (range.unsatisfiable) {
    return new Response(null, {
      status: 416,
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes */${body.byteLength}`
      }
    });
  }
  const headers = new Headers();
  const contentType = response.headers.get("Content-Type");
  if (contentType) headers.set("Content-Type", contentType);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Content-Range", `bytes ${range.start}-${range.end}/${body.byteLength}`);
  headers.set("Content-Length", String(range.end - range.start + 1));
  return new Response(body.slice(range.start, range.end + 1), {
    status: 206,
    statusText: "Partial Content",
    headers
  });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (GOOGLE_FONT_ORIGINS.has(url.origin)) {
    event.respondWith(cacheGoogleFont(request));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // Runtime deployment configuration must always be fetched from the active
  // container, so the network answers first and a redeployed container's
  // values win. But a failed fetch is not "no configuration" -- it is offline,
  // and letting the script fail leaves every config value empty. An empty
  // SUPABASE_URL turns every cloud call into a relative URL, answered by
  // whatever served the page with a 404, for the rest of that page's life and
  // with no way back. So the last copy that was fetched stands in.
  if (url.pathname === "/nuvio.env.js") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request, { ignoreSearch: true }).then((cached) => cached || Response.error())
        )
    );
    return;
  }
  // The lazy remux/decode runtime is not in APP_SHELL. When an offline download
  // exists, the page caches its versioned files in this separate cache; serve
  // them offline and keep any online misses for the next run.
  const runtimeMatch = /^\/assets\/libs\/remux\/([a-z0-9-]+)\//.exec(url.pathname);
  if (runtimeMatch) {
    const runtimeCache = `${OFFLINE_RUNTIME_CACHE_PREFIX}${runtimeMatch[1]}`;
    event.respondWith(
      caches.open(runtimeCache).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      })
    );
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("./index.html")));
    return;
  }
  if (!APP_SHELL.some((entry) => url.pathname.endsWith(entry.replace(/^\.\//, "")))) return;
  const rangeHeader = request.headers.get("Range");
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return rangeHeader ? cachedRangeResponse(cached, rangeHeader) : cached;
      return fetch(request).then((response) => {
        if (response.ok && !rangeHeader) {
          void caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
        }
        return response;
      });
    })
  );
});
