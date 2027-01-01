import assert from "node:assert/strict";
import test from "node:test";

globalThis.localStorage = {
  getItem: () => null,
  setItem() {},
  removeItem() {}
};
const { libraryRepository, LibrarySourceMode } = await import("./libraryRepository.js");
const { savedLibraryRepository } = await import("./savedLibraryRepository.js");
const { watchedItemsRepository } = await import("./watchedItemsRepository.js");
const { watchProgressRepository } = await import("./watchProgressRepository.js");

test("local status selection is exclusive and preserves saved metadata", async () => {
  const original = {
    all: savedLibraryRepository.getAll,
    save: savedLibraryRepository.save,
    remove: savedLibraryRepository.remove,
    watched: watchedItemsRepository.getAll,
    progress: watchProgressRepository.getAll
  };
  let row = {
    contentId: "tt1",
    contentType: "series",
    title: "Title",
    updatedAt: 10,
    status: "plantowatch",
    statusUpdatedAt: 20
  };
  savedLibraryRepository.getAll = async () => (row ? [row] : []);
  savedLibraryRepository.save = async (item) => {
    row = item;
  };
  savedLibraryRepository.remove = async () => {
    row = null;
  };
  watchedItemsRepository.getAll = async () => [];
  watchProgressRepository.getAll = async () => [
    { contentId: "tt1", updatedAt: 5, position: 100, duration: 1000 }
  ];
  const item = { id: "tt1", type: "series" };
  const options = { sourceMode: LibrarySourceMode.LOCAL };
  try {
    assert.equal(
      (await libraryRepository.getMembershipSnapshot(item, options)).listMembership[
        "local:status:plantowatch"
      ],
      true
    );
    await libraryRepository.applyMembershipChanges(
      item,
      {
        desiredMembership: {
          "local:status:plantowatch": false,
          "local:status:hold": true
        }
      },
      options
    );
    assert.equal(row.status, "hold");
    assert.equal(row.updatedAt, 10);
    assert.ok(row.statusUpdatedAt > 20);
    assert.equal(
      (await libraryRepository.getMembershipSnapshot(item, options)).listMembership[
        "local:status:hold"
      ],
      true
    );
    await libraryRepository.applyMembershipChanges(
      item,
      { desiredMembership: { "local:status:hold": false } },
      options
    );
    assert.equal(row, null);
  } finally {
    savedLibraryRepository.getAll = original.all;
    savedLibraryRepository.save = original.save;
    savedLibraryRepository.remove = original.remove;
    watchedItemsRepository.getAll = original.watched;
    watchProgressRepository.getAll = original.progress;
  }
});
