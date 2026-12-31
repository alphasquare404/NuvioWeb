import assert from "node:assert/strict";
import test from "node:test";

const values = new Map();
globalThis.localStorage = {
  getItem: (key) => (values.has(key) ? values.get(key) : null),
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key),
  clear: () => values.clear()
};

const { TmdbSettingsStore } = await import("../../data/local/tmdbSettingsStore.js");
const { TmdbMetadataService } = await import("./tmdbMetadataService.js");

test("series finale lookup requires a terminal status and a regular last episode", async (t) => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let response = { status: "Ended", last_episode_to_air: { season_number: 2, episode_number: 8 } };
  TmdbSettingsStore.set({ enabled: true, apiKey: "test-key" }, { silentCredentialSync: true });
  globalThis.fetch = async (url, options) => {
    calls.push({ url: new URL(url), signal: options?.signal });
    return {
      ok: true,
      json: async () => (String(url).includes("/find/") ? { tv_results: [{ id: 123 }] } : response)
    };
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    values.clear();
  });

  assert.deepEqual(await TmdbMetadataService.fetchSeriesFinale({ tmdbId: "tmdb:123" }), {
    status: "Ended",
    last_episode_to_air: { season_number: 2, episode_number: 8 }
  });
  assert.equal(calls[0].url.pathname, "/3/tv/123");
  assert.equal(calls[0].url.searchParams.get("api_key"), "test-key");
  assert.ok(calls[0].signal instanceof AbortSignal);

  calls.length = 0;
  response = { status: "Canceled", last_episode_to_air: { season_number: 1, episode_number: 3 } };
  assert.deepEqual(await TmdbMetadataService.fetchSeriesFinale({ imdbId: "tt1234567" }), {
    status: "Canceled",
    last_episode_to_air: { season_number: 1, episode_number: 3 }
  });
  assert.equal(calls[0].url.pathname, "/3/find/tt1234567");
  assert.equal(calls[0].url.searchParams.get("external_source"), "imdb_id");
  assert.equal(calls[1].url.pathname, "/3/tv/123");
  assert.equal(calls[0].signal, calls[1].signal);

  response = {
    status: "Returning Series",
    last_episode_to_air: { season_number: 2, episode_number: 8 }
  };
  assert.equal(await TmdbMetadataService.fetchSeriesFinale({ tmdbId: 123 }), null);
  response = { status: "Ended", last_episode_to_air: { season_number: 0, episode_number: 8 } };
  assert.equal(await TmdbMetadataService.fetchSeriesFinale({ tmdbId: 123 }), null);
  response = { status: "Ended" };
  assert.equal(await TmdbMetadataService.fetchSeriesFinale({ tmdbId: 123 }), null);

  globalThis.fetch = async () => {
    throw new Error("Network unavailable");
  };
  assert.equal(await TmdbMetadataService.fetchSeriesFinale({ tmdbId: 123 }), null);
  TmdbSettingsStore.set({ enabled: false }, { silentCredentialSync: true });
  assert.equal(await TmdbMetadataService.fetchSeriesFinale({ tmdbId: 123 }), null);
});
