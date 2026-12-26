import test from "node:test";
import assert from "node:assert/strict";
import { cacheOfflinePlaybackRuntime, offlineRuntimeCacheName } from "./offlineRuntimeCache.js";

function createCacheStorage() {
  const stores = new Map();
  const addAllCalls = [];
  const api = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async match(request) {
          return store.get(typeof request === "string" ? request : request.url) || null;
        },
        async addAll(requests) {
          addAllCalls.push({ name, urls: requests.map((request) => request.url || request) });
          for (const request of requests) {
            const url = request.url || request;
            store.set(url, { url });
          }
        }
      };
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    }
  };
  return { api, stores, addAllCalls };
}

function manifestFetch(files, calls) {
  return async (url) => {
    calls.push(url);
    return {
      ok: true,
      async json() {
        return files;
      }
    };
  };
}

test("the versioned runtime cache fetches the manifest and prunes older versions", async () => {
  const storage = createCacheStorage();
  storage.stores.set("nuvio-offline-runtime-old", new Map());
  const calls = [];
  const assetBase = "https://app.example.test/assets/libs/remux/abc123/";
  assert.equal(
    await cacheOfflinePlaybackRuntime({
      version: "abc123",
      assetBase,
      caches: storage.api,
      fetchImpl: manifestFetch(["client-runtime.js", "libav-audio.wasm"], calls)
    }),
    true
  );
  assert.deepEqual(calls, [`${assetBase}manifest.json`]);
  assert.equal(storage.addAllCalls.length, 1);
  assert.equal(storage.addAllCalls[0].name, "nuvio-offline-runtime-abc123");
  assert.deepEqual(
    storage.addAllCalls[0].urls.map((url) => new URL(url).pathname),
    ["/assets/libs/remux/abc123/client-runtime.js", "/assets/libs/remux/abc123/libav-audio.wasm"]
  );
  assert.deepEqual([...storage.stores.keys()], ["nuvio-offline-runtime-abc123"]);
});

test("an already complete runtime cache does not download the files again", async () => {
  const storage = createCacheStorage();
  const first = offlineRuntimeCacheName("abc123");
  storage.stores.set(
    first,
    new Map([["https://app.example.test/assets/libs/remux/abc123/client-runtime.js", { ok: true }]])
  );
  const calls = [];
  assert.equal(
    await cacheOfflinePlaybackRuntime({
      version: "abc123",
      assetBase: "https://app.example.test/assets/libs/remux/abc123/",
      caches: storage.api,
      fetchImpl: manifestFetch(["client-runtime.js"], calls)
    }),
    true
  );
  assert.equal(storage.addAllCalls.length, 0);
  assert.equal(calls.length, 1);
});

test("a missing manifest or an unsafe filename leaves the previous cache alone", async () => {
  const storage = createCacheStorage();
  assert.equal(
    await cacheOfflinePlaybackRuntime({
      version: "abc123",
      assetBase: "https://app.example.test/assets/libs/remux/abc123/",
      caches: storage.api,
      fetchImpl: async () => ({ ok: false })
    }),
    false
  );
  assert.equal(storage.addAllCalls.length, 0);
  assert.equal(
    await cacheOfflinePlaybackRuntime({
      version: "abc123",
      assetBase: "https://app.example.test/assets/libs/remux/abc123/",
      caches: storage.api,
      fetchImpl: manifestFetch(["../escape.js"], [])
    }),
    false
  );
  assert.equal(storage.addAllCalls.length, 0);
});
