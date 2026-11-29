import assert from "node:assert/strict";
import test from "node:test";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
  clear: () => store.clear()
};

const { TraktSettingsStore, WatchProgressSource } = await import("../local/traktSettingsStore.js");
const { isSelectedWatchProgressSource } = await import("./watchProgressSourceSelection.js");

function selectSource(source) {
  TraktSettingsStore.set({ watchProgressSource: source });
}

test("only the configured source is selected for reads", () => {
  selectSource(WatchProgressSource.SIMKL);
  assert.equal(isSelectedWatchProgressSource(WatchProgressSource.SIMKL), true);
  assert.equal(isSelectedWatchProgressSource(WatchProgressSource.TRAKT), false);
});

test("selecting Nuvio Sync excludes tracker reads", () => {
  selectSource(WatchProgressSource.NUVIO_SYNC);
  assert.equal(isSelectedWatchProgressSource(WatchProgressSource.SIMKL), false);
  assert.equal(isSelectedWatchProgressSource(WatchProgressSource.TRAKT), false);
});

test("selecting Trakt excludes Nuvio Sync reads", () => {
  selectSource(WatchProgressSource.TRAKT);
  assert.equal(isSelectedWatchProgressSource(WatchProgressSource.NUVIO_SYNC), false);
});

test("an empty source never matches", () => {
  selectSource(WatchProgressSource.SIMKL);
  assert.equal(isSelectedWatchProgressSource(""), false);
  assert.equal(isSelectedWatchProgressSource(null), false);
  assert.equal(isSelectedWatchProgressSource(undefined), false);
});
