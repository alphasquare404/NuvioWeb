import assert from "node:assert/strict";
import test from "node:test";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
await import("../../navigation/router.js");
const { DiscoverScreen } = await import("./discoverScreen.js");

test("Discover filter sections follow catalog options and clear with one reload", () => {
  let reloads = 0;
  const screen = {
    ...DiscoverScreen,
    catalogOptions: [
      { key: "first", catalogName: "First", extra: [{ name: "genre", options: ["Drama"] }] },
      { key: "second", catalogName: "Second", extra: [{ name: "genre", options: ["Comedy"] }] }
    ],
    selectedCatalogKey: "first",
    selectedGenre: "Default",
    genreOptions: ["Default", "Drama"],
    reloadItems() {
      reloads++;
    },
    syncDiscoverFilterTrigger() {}
  };
  assert.equal(screen.getDiscoverFilterMenuState().canClear, false);
  screen.setPickerValue("catalog", "second");
  assert.deepEqual(
    screen.getDiscoverFilterMenuState().sections[1].options.map((o) => o.value),
    ["Default", "Comedy"]
  );
  screen.setPickerValue("genre", "Comedy");
  assert.equal(screen.getDiscoverFilterMenuState().canClear, true);
  reloads = 0;
  screen.clearDiscoverFilters();
  assert.equal(reloads, 1);
  assert.equal(screen.selectedCatalogKey, "first");
  assert.equal(screen.selectedGenre, "Default");
  assert.equal(screen.getDiscoverFilterMenuState().canClear, false);
});
