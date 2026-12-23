import assert from "node:assert/strict";
import test from "node:test";

const entries = new Map();
globalThis.localStorage = {
  getItem: (key) => (entries.has(key) ? entries.get(key) : null),
  setItem: (key, value) => entries.set(key, String(value)),
  removeItem: (key) => entries.delete(key),
  clear: () => entries.clear()
};
globalThis.window ||= {
  addEventListener() {},
  removeEventListener() {},
  location: { origin: "http://127.0.0.1:4174" }
};

const { SimklSyncService, simklNotFoundCount, simklRatingBody } =
  await import("./simklSyncService.js");

test("Simkl rating body picks the bucket from the library entry and anime removals go to shows", () => {
  const item = {
    itemId: "tt123",
    itemType: "series",
    imdbId: "tt123",
    title: "Show",
    year: 2020
  };
  assert.deepEqual(simklRatingBody(item, null, 8), {
    shows: [{ rating: 8, title: "Show", year: 2020, ids: { imdb: "tt123" } }]
  });
  const anime = { mediaType: "anime", show: { title: "Anime", ids: { simkl: 5, mal: 9 } } };
  assert.equal(Object.keys(simklRatingBody(item, anime, 9))[0], "anime");
  assert.equal(Object.keys(simklRatingBody(item, anime, null))[0], "shows");
  assert.equal(Object.keys(simklRatingBody({ ...item, itemType: "movie" }, null, 7))[0], "movies");
  assert.equal(simklNotFoundCount({ not_found: { movies: [{}], shows: [] } }), 1);
  assert.equal(simklNotFoundCount({ added: {} }), 0);
});

test("Simkl supports whole titles with a matching id, never episodes", () => {
  assert.equal(SimklSyncService.supportsRating({ itemType: "movie", imdbId: "tt1" }), true);
  assert.equal(SimklSyncService.supportsRating({ itemType: "movie" }), false);
  assert.equal(
    SimklSyncService.supportsRating({ itemType: "series", imdbId: "tt1", season: 1, episode: 2 }),
    false
  );
});
