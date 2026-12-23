import assert from "node:assert/strict";
import test from "node:test";

const entries = new Map();
globalThis.localStorage = {
  getItem: (key) => (entries.has(key) ? entries.get(key) : null),
  setItem: (key, value) => entries.set(key, String(value)),
  removeItem: (key) => entries.delete(key),
  clear: () => entries.clear()
};

const { RATING_SOURCES, TraktSettingsStore, normalizeRatingSource } =
  await import("./traktSettingsStore.js");

test("the rating source is nullable, normalized and defaults to off", () => {
  assert.deepEqual(RATING_SOURCES, ["trakt", "simkl", "mdblist"]);
  assert.equal(normalizeRatingSource("SIMKL"), "simkl");
  assert.equal(normalizeRatingSource(" trakt "), "trakt");
  assert.equal(normalizeRatingSource("imdb"), null);
  assert.equal(normalizeRatingSource(""), null);
  assert.equal(TraktSettingsStore.get().ratingSource, null);

  TraktSettingsStore.setRatingSource("MDBLIST");
  assert.equal(TraktSettingsStore.get().ratingSource, "mdblist");
  TraktSettingsStore.setRatingSource("not-a-tracker");
  assert.equal(TraktSettingsStore.get().ratingSource, null);
});
