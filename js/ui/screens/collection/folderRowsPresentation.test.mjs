import assert from "node:assert/strict";
import test from "node:test";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
await import("../../navigation/router.js");
const { getFolderRowsPresentation } = await import("./folderDetailScreen.js");

test("empty leading addon sources do not hide later populated rows", () => {
  const tabs = Array.from({ length: 16 }, (_, index) => ({
    key: `source-${index}`,
    loaded: true,
    items: [5, 6, 7, 8, 9, 10, 11].includes(index) ? [{ id: `title-${index}` }] : [],
    emptyHint: index < 5 ? "Select a genre in Edit Folder." : ""
  }));
  const { rows, emptyMessage } = getFolderRowsPresentation(tabs);
  assert.deepEqual(
    rows.map(({ index }) => index),
    [5, 6, 7, 8, 9, 10, 11]
  );
  assert.deepEqual(
    rows.map(({ tab }) => tab.key),
    tabs.slice(5, 12).map((tab) => tab.key)
  );
  assert.equal(emptyMessage, null);
  assert.equal(tabs.length, 16);
});

test("all successfully empty sources show a single folder status", () => {
  const tabs = [
    { loaded: true, items: [] },
    { loaded: true, items: [], emptyHint: "Select a genre in Edit Folder." }
  ];
  assert.deepEqual(getFolderRowsPresentation(tabs), {
    rows: [],
    emptyMessage: "Select a genre in Edit Folder."
  });
  assert.equal(getFolderRowsPresentation([]).emptyMessage, "No items available in this folder.");
});

test("loading, failed and not-yet-loaded sources remain visible", () => {
  const tabs = [
    { loaded: true, items: [] },
    { loaded: true, loading: true, items: [] },
    { loaded: false, error: "Unavailable", items: [] },
    { loaded: false, items: [] }
  ];
  const { rows, emptyMessage } = getFolderRowsPresentation(tabs);
  assert.deepEqual(
    rows.map(({ index }) => index),
    [1, 2, 3]
  );
  assert.equal(emptyMessage, null);
});
