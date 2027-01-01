import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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

test("Discover keeps its filter trigger at the right end of the primary row", async () => {
  const css = await readFile(new URL("../../../../css/desktop.css", import.meta.url), "utf8");
  assert.match(
    css,
    /\.desktop-browser\s+\.discover-shell\.desktop-navigation-enabled\s+\.library-primary-filter-row\s+> \.library-picker\s*\{\s*margin-right:\s*0;\s*\}/
  );
  assert.match(
    css,
    /\.desktop-browser\s+\.discover-shell\.desktop-navigation-enabled\s+\.library-primary-filter-row\s+\.library-filter-toggle\s*\{\s*margin-left:\s*auto;\s*\}/
  );
});
