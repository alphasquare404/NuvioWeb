import assert from "node:assert/strict";
import test from "node:test";
import { animeIdResolver, parseAnimeId } from "./animeIdResolver.js";

const okJson = (body) => ({ ok: true, status: 200, json: async () => body });

function stubFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return handler(String(url), options);
  };
  return { calls, fetchImpl };
}

test("provider prefixes in the add-on's ids are read without a network call", () => {
  assert.deepEqual(parseAnimeId("mal:21"), { service: "mal", id: "21" });
  assert.deepEqual(parseAnimeId("anilist:16498"), { service: "anilist", id: "16498" });
  assert.deepEqual(parseAnimeId("kitsu:55"), { service: "kitsu", id: "55" });
  assert.equal(parseAnimeId("tt0903747"), null);
  assert.equal(parseAnimeId(""), null);
});

test("a direct anime id is returned without Simkl when no client id is configured", async () => {
  const { calls, fetchImpl } = stubFetch(async () => okJson([]));
  const ids = await animeIdResolver.resolveAnimeIds(
    { imdbId: "tt9000001", contentId: "mal:21" },
    { fetchImpl, clientId: "" }
  );
  assert.deepEqual(ids, {
    simklId: null,
    mal: "21",
    anilist: null,
    kitsu: null,
    imdb: "tt9000001"
  });
  assert.equal(calls.length, 0);
});

test("an IMDb id is resolved through Simkl into MAL and AniList ids", async () => {
  const { calls, fetchImpl } = stubFetch(async (url) => {
    if (url.includes("/search/id?"))
      return okJson([{ type: "anime", ids: { simkl: 40000, imdb: "tt9000001" } }]);
    if (url.includes("/anime/40000?extended=full&")) {
      return okJson({ ids: { simkl: 40000, mal: "21", anilist: "16498" }, season: 1 });
    }
    return okJson(null);
  });
  animeIdResolver.clearCache();
  const ids = await animeIdResolver.resolveAnimeIds(
    { imdbId: "tt9000001", season: 1 },
    { fetchImpl, clientId: "test-client-id" }
  );
  assert.deepEqual(ids, { simklId: 40000, mal: "21", anilist: "16498", kitsu: null, imdb: null });
  assert.equal(calls.length, 2);
  // The credential is sent to Simkl, never exposed anywhere else.
  assert.match(calls[0].url, /client_id=test-client-id/);
});

test("a non-anime result resolves to nothing instead of a guess", async () => {
  const { fetchImpl } = stubFetch(async () => okJson([{ type: "movie", ids: { simkl: 7 } }]));
  animeIdResolver.clearCache();
  const ids = await animeIdResolver.resolveAnimeIds(
    { imdbId: "tt9000002" },
    { fetchImpl, clientId: "test-client-id" }
  );
  assert.equal(ids, null);
});

test("the episode number is mapped through Simkl when the season numbering differs", async () => {
  const { fetchImpl } = stubFetch(async (url) => {
    assert.match(url, /\/anime\/episodes\/40000\?/);
    return okJson([{ episode: 13, tvdb: { season: 2, episode: 1 } }]);
  });
  animeIdResolver.clearCache();
  const episode = await animeIdResolver.resolveAnimeEpisode(
    { simklId: 40000, season: 2, episode: 1 },
    { fetchImpl, clientId: "test-client-id" }
  );
  assert.equal(episode, 13);
  // Without a mapped entry the requested episode is used unchanged.
  const fallback = await animeIdResolver.resolveAnimeEpisode(
    { simklId: 40000, season: 9, episode: 7 },
    { fetchImpl, clientId: "test-client-id" }
  );
  assert.equal(fallback, 7);
});
