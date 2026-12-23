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

const { RATING_SOURCES, TraktSettingsStore, normalizeRatingSource } =
  await import("../../data/local/traktSettingsStore.js");
const { ratingMediaReference, TrackingRatings } = await import("./trackingRatings.js");
const { TraktAuthService } = await import("../../data/repository/traktAuthService.js");
const { SimklAuthService } = await import("../../data/repository/simklAuthService.js");
const { SimklSyncService } = await import("../../data/repository/simklSyncService.js");
const { MdbListAuthService } = await import("../../data/repository/mdbListAuthService.js");
const { MdbListRatings } = await import("../../data/repository/mdbListRatings.js");
const { TraktRatings } = await import("../../data/repository/traktRatings.js");

function restore(target, originals) {
  for (const [key, value] of Object.entries(originals)) {
    target[key] = value;
  }
}

test("rating references carry title, ids and episode coordinates", () => {
  const reference = ratingMediaReference(
    {
      id: "tt123",
      type: "series",
      name: "Show",
      releaseInfo: "2020-05-01",
      tmdbId: 42,
      traktId: "99"
    },
    { itemType: "series", itemId: "show-1" },
    { id: "ep-1", season: 1, episode: 2, title: "Episode Two" }
  );
  assert.equal(reference.itemId, "show-1");
  assert.equal(reference.itemType, "series");
  assert.equal(reference.imdbId, "tt123");
  assert.equal(reference.tmdbId, 42);
  assert.equal(reference.traktId, 99);
  assert.equal(reference.title, "Show");
  assert.equal(reference.year, 2020);
  assert.equal(reference.season, 1);
  assert.equal(reference.episode, 2);
  assert.equal(reference.episodeTitle, "Episode Two");
  assert.equal(reference.videoId, "ep-1");
});

test("ratings read from one chosen source but save to every connected tracker", async (t) => {
  const originals = {
    traktConnected: TraktAuthService.isAuthenticated,
    simklConnected: SimklAuthService.isAuthenticated,
    mdbConnected: MdbListAuthService.isAuthenticated,
    traktSupport: TraktRatings.supportsRating,
    simklSupport: SimklSyncService.supportsRating,
    mdbSupport: MdbListRatings.supportsRating,
    traktRating: TraktRatings.userRating,
    simklRating: SimklSyncService.userRating,
    mdbRating: MdbListRatings.userRating,
    traktRate: TraktRatings.rate,
    simklRate: SimklSyncService.rate,
    mdbRate: MdbListRatings.rate
  };
  const calls = [];
  const originalSource = TraktSettingsStore.get().ratingSource;
  t.after(() => {
    restore(TraktAuthService, { isAuthenticated: originals.traktConnected });
    restore(SimklAuthService, { isAuthenticated: originals.simklConnected });
    restore(MdbListAuthService, { isAuthenticated: originals.mdbConnected });
    restore(TraktRatings, {
      supportsRating: originals.traktSupport,
      userRating: originals.traktRating,
      rate: originals.traktRate
    });
    restore(SimklSyncService, {
      supportsRating: originals.simklSupport,
      userRating: originals.simklRating,
      rate: originals.simklRate
    });
    restore(MdbListRatings, {
      supportsRating: originals.mdbSupport,
      userRating: originals.mdbRating,
      rate: originals.mdbRate
    });
    TraktSettingsStore.setRatingSource(originalSource);
    TraktRatings.__resetForTests?.();
    MdbListRatings.__resetForTests?.();
  });

  TraktAuthService.isAuthenticated = () => true;
  SimklAuthService.isAuthenticated = () => true;
  MdbListAuthService.isAuthenticated = () => true;
  TraktRatings.supportsRating = () => true;
  SimklSyncService.supportsRating = () => true;
  MdbListRatings.supportsRating = () => true;
  TraktRatings.userRating = () => 8;
  SimklSyncService.userRating = () => 7;
  MdbListRatings.userRating = () => 6;
  TraktRatings.rate = async (_media, rating) => {
    calls.push(["trakt", rating]);
    return true;
  };
  SimklSyncService.rate = async (_media, rating) => {
    calls.push(["simkl", rating]);
    return true;
  };
  MdbListRatings.rate = async (_media, rating) => {
    calls.push(["mdblist", rating]);
    return true;
  };

  assert.deepEqual(RATING_SOURCES, ["trakt", "simkl", "mdblist"]);
  assert.equal(normalizeRatingSource("SIMKL"), "simkl");
  assert.equal(normalizeRatingSource("imdb"), null);
  TraktSettingsStore.setRatingSource("trakt");
  assert.equal(TrackingRatings.source(), "trakt");
  assert.deepEqual(TrackingRatings.availableSources(), ["trakt", "simkl", "mdblist"]);

  const movie = {
    itemType: "movie",
    itemId: "rating-fanout-movie",
    imdbId: "tt9000001",
    title: "Test Movie"
  };
  assert.deepEqual(TrackingRatings.current(movie), { provider: "trakt", rating: 8 });

  TraktSettingsStore.setRatingSource("mdblist");
  assert.deepEqual(TrackingRatings.current(movie), { provider: "mdblist", rating: 6 });
  TraktSettingsStore.setRatingSource("trakt");

  const saved = await TrackingRatings.rate(movie, 9);
  assert.equal(saved.saved, true);
  assert.equal(saved.removed, false);
  assert.deepEqual(saved.failures, []);
  assert.deepEqual(calls.map(([provider]) => provider).sort(), ["mdblist", "simkl", "trakt"]);
  assert.deepEqual(
    calls.map(([, rating]) => rating),
    [9, 9, 9]
  );
  assert.deepEqual(
    TrackingRatings.current(movie),
    { provider: "trakt", rating: 9 },
    "the source view uses the saved rating until the provider snapshot agrees"
  );

  calls.length = 0;
  SimklSyncService.rate = async (_media, rating) => {
    calls.push(["simkl", rating]);
    return false;
  };
  const partial = await TrackingRatings.rate(movie, null);
  assert.equal(partial.saved, true, "the selected source still accepted the removal");
  assert.equal(partial.removed, true);
  assert.deepEqual(partial.failures, ["simkl"]);
  assert.deepEqual(calls.map(([provider]) => provider).sort(), ["mdblist", "simkl", "trakt"]);

  calls.length = 0;
  SimklSyncService.rate = async (_media, rating) => {
    calls.push(["simkl", rating]);
    return true;
  };
  TraktRatings.rate = async (_media, rating) => {
    calls.push(["trakt", rating]);
    return false;
  };
  const failed = await TrackingRatings.rate(movie, 5);
  assert.equal(failed.saved, false, "the selected source decides success");
  assert.deepEqual(failed.failures, ["trakt"]);
  assert.deepEqual(calls.map(([provider]) => provider).sort(), ["mdblist", "simkl", "trakt"]);

  TraktSettingsStore.setRatingSource(null);
  assert.equal(TrackingRatings.source(), null);
  assert.deepEqual(TrackingRatings.current(movie), { provider: null, rating: null });
});
