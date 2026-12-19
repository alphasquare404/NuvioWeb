import assert from "node:assert/strict";
import test from "node:test";
import { fetchOfflineMedia } from "./offlineDownloadRelay.js";

const media = "https://cdn.example/film.mkv?signature=fixture";
const jwt = (exp) => `fixture.${btoa(JSON.stringify({ exp }))}.signature`;
const corsFailure = new TypeError("Failed to fetch");

function setup(t, { enabled = "true", session = {}, relay } = {}) {
  const values = new Map(
    Object.entries({ access_token: jwt(Math.floor(Date.now() / 1000) + 3600), ...session })
  );
  const previous = { env: globalThis.__NUVIO_ENV__, storage: globalThis.localStorage };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: (key) => values.delete(key)
    }
  });
  globalThis.__NUVIO_ENV__ = { OFFLINE_DOWNLOAD_RELAY_ENABLED: enabled };
  t.after(() => {
    globalThis.__NUVIO_ENV__ = previous.env;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: previous.storage
    });
  });
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (!String(url).startsWith("/api/")) throw corsFailure;
    return (
      relay?.() || new Response("film", { status: 200, headers: { "X-Nuvio-Relay": "upstream" } })
    );
  };
  return { calls, fetchImpl, token: values.get("access_token") };
}

test("a readable media host is never relayed", async (t) => {
  setup(t);
  const calls = [];
  const direct = new Response("film");
  const response = await fetchOfflineMedia(
    media,
    {},
    { fetchImpl: async (url) => (calls.push(url), direct) }
  );
  assert.equal(response, direct);
  assert.deepEqual(calls, [media]);
});

test("a host without CORS headers is fetched through the app's own origin", async (t) => {
  const { calls, fetchImpl, token } = setup(t);
  const { signal } = new AbortController();
  const response = await fetchOfflineMedia(media, { signal }, { offset: 4, fetchImpl });
  assert.equal(await response.text(), "film");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, "/api/debrid/media/download");
  assert.equal(calls[1].init.method, "POST");
  assert.equal(calls[1].init.signal, signal);
  assert.equal(calls[1].init.headers.Authorization, `Bearer ${token}`);
  assert.deepEqual(JSON.parse(calls[1].init.body), { url: media, offset: 4 });
});

test("the media host's own refusal is returned so an expired link is resolved again", async (t) => {
  const { fetchImpl } = setup(t, {
    relay: () => new Response(null, { status: 403, headers: { "X-Nuvio-Relay": "upstream" } })
  });
  assert.equal((await fetchOfflineMedia(media, {}, { fetchImpl })).status, 403);
});

test("a refusal by the relay keeps the original failure", async (t) => {
  const { fetchImpl } = setup(t, {
    relay: () => Response.json({ error: "session_required" }, { status: 401 })
  });
  await assert.rejects(fetchOfflineMedia(media, {}, { fetchImpl }), corsFailure);
});

test("the address stays in the browser when the relay may not be used", async (t) => {
  const cases = [
    ["disabled by the deployment", media, { enabled: "false" }],
    ["signed out", media, { session: { access_token: "" } }],
    ["anonymous session", media, { session: { is_anonymous_session: "1" } }],
    ["local network", "https://192.168.1.5/film.mkv", {}],
    ["media server", "https://tv.example/Videos/1/stream.mkv?api_key=fixture", {}],
    ["plain http", "http://cdn.example/film.mkv", {}]
  ];
  for (const [name, url, options] of cases) {
    await t.test(name, async (t) => {
      const { calls, fetchImpl } = setup(t, options);
      await assert.rejects(fetchOfflineMedia(url, {}, { fetchImpl }), corsFailure);
      assert.equal(calls.length, 1);
    });
  }
});

test("pausing a download does not start a relayed one", async (t) => {
  const { calls, fetchImpl } = setup(t);
  const signal = AbortSignal.abort();
  await assert.rejects(fetchOfflineMedia(media, { signal }, { fetchImpl }), corsFailure);
  assert.equal(calls.length, 1);
});
