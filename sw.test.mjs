import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("app shell precaches the local IMDb badge and Profile logo but not addon or catalog API responses", async () => {
  const source = await readFile(new URL("./sw.js", import.meta.url), "utf8");

  assert.match(source, /assets\/icons\/imdb_logo_2016\.svg/);
  assert.match(source, /assets\/brand\/app_logo_wordmark\.png/);
  assert.match(source, /assets\/brand\/launch_symbol\.png/);
  assert.match(source, /assets\/brand\/splash\.json/);
  assert.match(source, /assets\/libs\/lottie_light\.min\.js/);
  assert.match(source, /if \(url\.origin !== self\.location\.origin\) return;/);
  assert.match(source, /if \(!APP_SHELL\.some\(\(entry\) => url\.pathname\.endsWith/);
  assert.doesNotMatch(source, /manifest\.json.*cache\.put|catalog.*cache\.put/i);
});

test("app shell precaches every local stylesheet the page loads", async () => {
  const [html, source] = await Promise.all([
    readFile(new URL("./index.html", import.meta.url), "utf8"),
    readFile(new URL("./sw.js", import.meta.url), "utf8")
  ]);
  const stylesheets = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map((match) => match[0])
    .filter((tag) => /\brel=["']stylesheet["']/i.test(tag))
    .map((tag) => /\bhref=["']([^"']+)["']/i.exec(tag)?.[1] || "")
    .filter(Boolean)
    .map((href) => href.replace(/[?#].*$/, ""))
    .filter((href) => !/^(?:[a-z]+:)?\/\//i.test(href));
  assert.ok(stylesheets.length > 0, "index.html should link its local stylesheets");
  for (const href of stylesheets) {
    const entry = `./${href.replace(/^\.\//, "")}`;
    assert.ok(source.includes(`"${entry}"`), `app shell must precache ${entry}`);
  }
});

test("external playback push uses privacy-safe text and notification clicks focus only this worker scope", async () => {
  const source = await readFile(new URL("./sw.js", import.meta.url), "utf8");
  assert.match(source, /self\.addEventListener\("push"/);
  assert.match(source, /Playback updated\. Tap to return to NuvioWeb\./);
  assert.match(source, /Playback completed\. Tap to return to NuvioWeb\./);
  assert.match(source, /data: \{ type: "external-playback-return" \}/);
  assert.match(source, /self\.addEventListener\("notificationclick"/);
  assert.match(
    source,
    /self\.clients\.matchAll\(\{ type: "window", includeUncontrolled: true \}\)/
  );
  assert.match(source, /String\(client\.url \|\| ""\)\.startsWith\(scope\)/);
  assert.match(source, /self\.clients\.openWindow\(scope\)/);
  assert.doesNotMatch(source, /webapp:\/\//);
});

// sw.js is a classic worker script with a build-time placeholder for the locale
// list, so running it means substituting that first -- the same step
// scripts/build.mjs performs -- and standing in for the worker globals it
// closes over. Asserting on the source text would pass on a `reload` written
// anywhere in the file; this fails unless the entries actually carry it.
async function runServiceWorkerInstall() {
  const source = (await readFile(new URL("./sw.js", import.meta.url), "utf8"))
    .replace("__NUVIO_LOCALE_ASSETS__", JSON.stringify(["./res/values/strings.xml"]))
    .replaceAll("__NUVIO_APP_VERSION__", "0.0.0-test");

  const cached = [];
  const listeners = new Map();
  const workerSelf = {
    addEventListener: (type, handler) => listeners.set(type, handler),
    skipWaiting: () => {},
    clients: { claim: () => {} },
    location: { origin: "https://example.test" },
    registration: { scope: "https://example.test/" }
  };
  const cacheStub = {
    addAll: async (requests) => cached.push(...requests),
    put: async () => {},
    match: async () => null
  };
  const cachesStub = { open: async () => cacheStub };
  // Relative entries like "./" resolve against the worker URL in a browser and
  // have no base here, so the request is stood in for rather than constructed.
  class RequestStub {
    constructor(url, init = {}) {
      this.url = String(url);
      this.cache = init.cache;
    }
  }
  // The optional icon font is fetched during install behind its own try/catch.
  const fetchStub = async () => {
    throw new Error("no network in test");
  };

  new Function("self", "caches", "Request", "fetch", source)(
    workerSelf,
    cachesStub,
    RequestStub,
    fetchStub
  );

  const install = listeners.get("install");
  assert.equal(typeof install, "function", "sw.js must register an install handler");
  let pending = null;
  install({
    waitUntil: (promise) => {
      pending = promise;
    }
  });
  await pending;
  return cached;
}

test("a cached app shell file answers Safari's byte-range request with a slice", async () => {
  const source = (await readFile(new URL("./sw.js", import.meta.url), "utf8"))
    .replace("__NUVIO_LOCALE_ASSETS__", JSON.stringify(["./res/values/strings.xml"]))
    .replaceAll("__NUVIO_APP_VERSION__", "0.0.0-test");
  const listeners = new Map();
  const cachedResponse = new Response(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]), {
    status: 200,
    headers: { "Content-Type": "image/png" }
  });
  const workerSelf = {
    addEventListener: (type, handler) => listeners.set(type, handler),
    skipWaiting: () => {},
    clients: { claim: () => {} },
    location: { origin: "https://example.test" },
    registration: { scope: "https://example.test/" }
  };
  const cachesStub = {
    match: async () => cachedResponse,
    open: async () => ({ put: async () => {} })
  };
  const fetchStub = async () => {
    throw new Error("a cached range must not reach the network");
  };
  new Function("self", "caches", "Request", "fetch", source)(
    workerSelf,
    cachesStub,
    class RequestStub {},
    fetchStub
  );
  const request = {
    method: "GET",
    url: "https://example.test/assets/brand/launch_symbol.png",
    mode: "cors",
    headers: {
      get: (name) => (name.toLowerCase() === "range" ? "bytes=2-5" : null)
    }
  };
  let pending = null;
  listeners.get("fetch")({
    request,
    respondWith: (promise) => {
      pending = promise;
    }
  });
  const response = await pending;
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("accept-ranges"), "bytes");
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.equal(response.headers.get("content-range"), "bytes 2-5/8");
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [2, 3, 4, 5]);
});

test("the remux runtime is served from its versioned cache offline and cached on a miss", async () => {
  const source = (await readFile(new URL("./sw.js", import.meta.url), "utf8"))
    .replace("__NUVIO_LOCALE_ASSETS__", JSON.stringify([]))
    .replaceAll("__NUVIO_APP_VERSION__", "0.0.0-test");
  const listeners = new Map();
  const workerSelf = {
    addEventListener: (type, handler) => listeners.set(type, handler),
    skipWaiting: () => {},
    clients: { claim: () => {} },
    location: { origin: "https://example.test" },
    registration: { scope: "https://example.test/" }
  };
  const cachedResponse = new Response("cached runtime", { status: 200 });
  const networkResponse = new Response("network runtime", { status: 200 });
  let cachedLookup = cachedResponse;
  let putCalls = 0;
  let fetchCalls = 0;
  const cachesStub = {
    open: async (name) => {
      assert.equal(name, "nuvio-offline-runtime-abc123");
      return {
        match: async () => cachedLookup,
        put: async () => {
          putCalls++;
        }
      };
    },
    match: async () => null
  };
  const fetchStub = async () => {
    fetchCalls++;
    return networkResponse;
  };
  new Function("self", "caches", "Request", "fetch", source)(
    workerSelf,
    cachesStub,
    class RequestStub {},
    fetchStub
  );
  const request = {
    method: "GET",
    url: "https://example.test/assets/libs/remux/abc123/client-runtime.js",
    mode: "cors",
    headers: { get: () => null }
  };
  const respond = async () => {
    let pending = null;
    listeners.get("fetch")({ request, respondWith: (promise) => (pending = promise) });
    return pending;
  };
  assert.equal(await respond(), cachedResponse);
  assert.equal(fetchCalls, 0);
  cachedLookup = null;
  assert.equal(await respond(), networkResponse);
  assert.equal(fetchCalls, 1);
  assert.equal(putCalls, 1);
});

test("every precached app shell entry bypasses the HTTP cache", async () => {
  const cached = await runServiceWorkerInstall();

  // Build assets are served with a seven-day lifetime, so an entry fetched
  // through the HTTP cache fills a brand-new cache with the previous build.
  assert.ok(cached.length > 20, `expected the whole app shell, got ${cached.length} entries`);
  const reusingHttpCache = cached.filter((request) => request.cache !== "reload");
  assert.deepEqual(
    // A raw string entry has no .url, and that is exactly the regression.
    reusingHttpCache.map((request) => String(request?.url ?? request)),
    [],
    "these entries could be answered by a previous build's bytes"
  );
  assert.ok(
    cached.some((request) => request.url === "./app.bundle.js"),
    "the application bundle is the entry this exists to keep current"
  );
});
