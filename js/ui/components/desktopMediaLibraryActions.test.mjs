import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

globalThis.localStorage = {
  getItem: () => null,
  setItem() {},
  removeItem() {}
};

const { libraryRepository, LibrarySourceMode } =
  await import("../../data/repository/libraryRepository.js");
const { getDesktopMediaLibraryMembership, toggleDesktopMediaLibraryMembership } =
  await import("./desktopMediaLibraryActions.js");

const originals = {
  getSourceMode: libraryRepository.getSourceMode,
  getListTabs: libraryRepository.getListTabs,
  getLocalMembershipTabs: libraryRepository.getLocalMembershipTabs,
  getMembershipSnapshot: libraryRepository.getMembershipSnapshot,
  applyMembershipChanges: libraryRepository.applyMembershipChanges
};
const item = { id: "tt1", type: "movie", name: "Fixture" };

afterEach(() => {
  Object.assign(libraryRepository, originals);
});

test("hover preview membership follows the active library source", async () => {
  libraryRepository.getSourceMode = async () => LibrarySourceMode.SIMKL;
  libraryRepository.getMembershipSnapshot = async () => ({
    listMembership: { "simkl:status:completed": true }
  });
  assert.equal((await getDesktopMediaLibraryMembership(item)).isSaved, true);

  libraryRepository.getSourceMode = async () => LibrarySourceMode.MDBLIST;
  libraryRepository.getMembershipSnapshot = async () => ({
    listMembership: { watchlist: true }
  });
  assert.equal((await getDesktopMediaLibraryMembership(item)).isSaved, true);
});

test("hover preview mirrors Detail's Simkl status toggle", async () => {
  libraryRepository.getSourceMode = async () => LibrarySourceMode.SIMKL;
  libraryRepository.getListTabs = async () => [
    { key: "simkl:status:plantowatch", isMembershipDestination: true },
    { key: "simkl:status:watching", isMembershipDestination: true },
    { key: "simkl:status:completed", isMembershipDestination: true }
  ];
  libraryRepository.getMembershipSnapshot = async () => ({
    listMembership: { "simkl:status:completed": true }
  });
  let applied;
  libraryRepository.applyMembershipChanges = async (libraryItem, changes, options) => {
    applied = { libraryItem, changes, options };
  };

  await toggleDesktopMediaLibraryMembership(item);
  assert.deepEqual(applied.changes.desiredMembership, {
    "simkl:status:plantowatch": false,
    "simkl:status:watching": false,
    "simkl:status:completed": false
  });
  assert.equal(applied.options.sourceMode, LibrarySourceMode.SIMKL);

  libraryRepository.getMembershipSnapshot = async () => ({
    listMembership: { "simkl:status:plantowatch": false }
  });
  applied = null;
  await toggleDesktopMediaLibraryMembership(item);
  assert.deepEqual(applied.changes.desiredMembership, {
    "simkl:status:plantowatch": true,
    "simkl:status:watching": false,
    "simkl:status:completed": false
  });
});

test("hover preview maps MDBList to the watchlist and local to local", async () => {
  libraryRepository.getSourceMode = async () => LibrarySourceMode.MDBLIST;
  libraryRepository.getListTabs = async () => [{ key: "watchlist", isMembershipDestination: true }];
  libraryRepository.getMembershipSnapshot = async () => ({
    listMembership: { watchlist: false }
  });
  let applied;
  libraryRepository.applyMembershipChanges = async (_item, changes, options) => {
    applied = { changes, options };
  };

  await toggleDesktopMediaLibraryMembership(item);
  assert.deepEqual(applied.changes.desiredMembership, { watchlist: true });
  assert.equal(applied.options.sourceMode, LibrarySourceMode.MDBLIST);

  libraryRepository.getSourceMode = async () => LibrarySourceMode.LOCAL;
  libraryRepository.getMembershipSnapshot = async () => ({
    listMembership: { local: true }
  });
  applied = null;
  await toggleDesktopMediaLibraryMembership(item);
  assert.deepEqual(applied.changes.desiredMembership, { local: false });
  assert.equal(applied.options.sourceMode, LibrarySourceMode.LOCAL);
});

test("hover preview leaves membership alone when the default destination is missing", async () => {
  libraryRepository.getSourceMode = async () => LibrarySourceMode.TRAKT;
  libraryRepository.getListTabs = async () => [
    { key: "custom-list", isMembershipDestination: true }
  ];
  libraryRepository.getMembershipSnapshot = async () => ({ listMembership: {} });
  let applied = false;
  libraryRepository.applyMembershipChanges = async () => {
    applied = true;
  };

  await toggleDesktopMediaLibraryMembership(item);
  assert.equal(applied, false);
});
