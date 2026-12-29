import assert from "node:assert/strict";
import { test } from "node:test";

// A tiny IndexedDB stand-in: enough of the API for collectionsIdb.js (open,
// one object store, cursor reads, put/delete/clear) and a switch to make a write
// fail, which is what a full quota looks like to the store.
function createFakeIndexedDb() {
  const stores = new Map();
  const fake = { failWrites: false, writes: 0 };

  const db = {
    objectStoreNames: {
      contains: (name) => stores.has(name)
    },
    createObjectStore(name) {
      stores.set(name, new Map());
      return {};
    },
    transaction(name, _mode) {
      const data = stores.get(name) || new Map();
      stores.set(name, data);
      const operations = [];
      const transaction = { oncomplete: null, onerror: null, onabort: null, error: null };
      const store = {
        put(value, key) {
          fake.writes++;
          operations.push(() => {
            if (fake.failWrites) throw new Error("The quota has been exceeded.");
            data.set(String(key), value);
          });
        },
        delete(key) {
          operations.push(() => data.delete(String(key)));
        },
        clear() {
          operations.push(() => data.clear());
        },
        openCursor() {
          const request = { onsuccess: null, onerror: null, result: null };
          operations.push(() => {
            const entries = Array.from(data.entries());
            let index = 0;
            const step = () => {
              if (index >= entries.length) {
                request.result = null;
                request.onsuccess?.();
                return;
              }
              const [key, value] = entries[index];
              index += 1;
              request.result = { key, value, continue: () => queueMicrotask(step) };
              request.onsuccess?.();
            };
            queueMicrotask(step);
          });
          return request;
        }
      };
      transaction.objectStore = () => store;
      queueMicrotask(() => {
        try {
          operations.forEach((operation) => operation());
          transaction.oncomplete?.();
        } catch (error) {
          transaction.error = error;
          transaction.onerror?.();
        }
      });
      return transaction;
    }
  };

  fake.indexedDB = {
    open() {
      const request = {
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
        result: db
      };
      queueMicrotask(() => {
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    }
  };
  return fake;
}

const storage = new Map();
globalThis.localStorage = {
  getItem(key) {
    return storage.has(key) ? storage.get(key) : null;
  },
  setItem(key, value) {
    storage.set(key, String(value));
  },
  removeItem(key) {
    storage.delete(key);
  },
  clear() {
    storage.clear();
  },
  key(index) {
    return Array.from(storage.keys())[index] ?? null;
  },
  get length() {
    return storage.size;
  }
};

globalThis.__NUVIO_INCLUDE_TRAKT_CLIENT_SECRET__ = false;

const fakeDb = createFakeIndexedDb();
globalThis.indexedDB = fakeDb.indexedDB;

storage.set("activeProfileId", JSON.stringify("2"));
storage.set(
  "collectionsState",
  JSON.stringify({
    __profileScoped: true,
    version: 1,
    profiles: {
      1: { collections: [{ id: "c1", title: "Streaming", folders: [] }] },
      2: { collections: [{ id: "c2", title: "Kaptain", folders: [] }] }
    }
  })
);

const { CollectionsStore, hydrate } = await import("./collectionsStore.js");

test("legacy localStorage collections migrate into IndexedDB once", async () => {
  await hydrate();
  assert.deepEqual(
    CollectionsStore.getForProfile("1").map((collection) => collection.title),
    ["Streaming"]
  );
  assert.deepEqual(
    CollectionsStore.getForProfile("2").map((collection) => collection.title),
    ["Kaptain"]
  );
  assert.equal(storage.has("collectionsState"), false, "the legacy key is released");
});

test("a write round-trips and flush reports it landed", async () => {
  CollectionsStore.replaceForProfile("3", [{ id: "c3", title: "Mine", folders: [] }]);
  assert.deepEqual(
    CollectionsStore.getForProfile("3").map((collection) => collection.title),
    ["Mine"]
  );
  assert.equal(await CollectionsStore.flush(), true);
});

test("flush reports a write the storage layer refused", async () => {
  fakeDb.failWrites = true;
  try {
    CollectionsStore.replaceForProfile("4", [{ id: "c4", title: "Too big", folders: [] }]);
    assert.equal(await CollectionsStore.flush(), false);
  } finally {
    fakeDb.failWrites = false;
  }
});

test("a bare pre-profile array still belongs to the active profile only", async () => {
  await CollectionsStore.resetAll();
  storage.clear();
  storage.set("activeProfileId", JSON.stringify("2"));
  storage.set("collectionsState", JSON.stringify([{ id: "legacy", title: "Legacy", folders: [] }]));
  await CollectionsStore.hydrate();
  assert.deepEqual(
    CollectionsStore.getForProfile("2").map((collection) => collection.title),
    ["Legacy"]
  );
  assert.deepEqual(CollectionsStore.getForProfile("1"), []);
});

test("legacy addon genres normalize through import, export and legacy catalogSources", () => {
  const sources = ["none", "None", "  NONE  ", "  ", null, " Egypt "].map((genre, index) => ({
    addonId: "addon",
    type: "movie",
    catalogId: String(index),
    genre
  }));
  const input = [
    {
      id: "c",
      title: "Collection",
      folders: [{ id: "f", title: "Folder", catalogSources: sources }]
    }
  ];
  const imported = CollectionsStore.importFromJson(JSON.stringify(input));
  assert.deepEqual(
    imported[0].folders[0].sources.map((source) => source.genre),
    [null, null, null, null, null, "Egypt"]
  );
  assert.deepEqual(
    JSON.parse(CollectionsStore.exportToJson(imported))[0].folders[0].catalogSources.map(
      (source) => source.genre
    ),
    [null, null, null, null, null, "Egypt"]
  );
});

test("large IndexedDB hydration normalizes in memory without writing", async () => {
  const { CollectionsIdb } = await import("./collectionsIdb.js");
  await CollectionsStore.resetAll();
  const folders = Array.from({ length: 927 }, (_, index) => ({
    id: `f${index}`,
    title: `Folder ${index}`,
    coverImageUrl: `https://images.example/${index}?token=${"a".repeat(2900)}`,
    sources: [
      { provider: "addon", addonId: "addon", type: "movie", catalogId: "top", genre: "none" }
    ]
  }));
  const pack = [{ id: "k", title: "Kaptain", folders }];
  assert.ok(JSON.stringify(pack).length > 2700000);
  assert.equal(await CollectionsIdb.save("2", pack), true);
  const writes = fakeDb.writes;
  await hydrate();
  assert.equal(fakeDb.writes, writes);
  const loaded = CollectionsStore.getForProfile("2")[0];
  assert.equal(loaded.folders.length, 927);
  assert.equal(loaded.folders[926].coverImageUrl, folders[926].coverImageUrl);
  assert.equal(loaded.folders[926].sources[0].genre, null);
  assert.equal((await CollectionsIdb.loadAll())["2"][0].folders[926].sources[0].genre, "none");
  assert.equal(fakeDb.writes, writes);
});

test("folder genre controls use manifest options and persist edits through IndexedDB", async () => {
  await import("../../ui/navigation/router.js");
  const { CollectionFolderEditorScreen } =
    await import("../../ui/screens/collection/collectionEditorScreen.js");
  const { ProfileManager } = await import("../../core/profile/profileManager.js");
  const { CollectionsIdb } = await import("./collectionsIdb.js");
  const profile = String(ProfileManager.getActiveProfileId() || "1");
  const source = {
    provider: "addon",
    addonId: "addon",
    type: "movie",
    catalogId: "optional",
    title: "Keep title"
  };
  const folder = { id: "f", title: "Folder", sources: [source] };
  const collection = { id: "c", title: "Collection", folders: [folder] };
  CollectionsStore.replaceForProfile(profile, [collection], { silentSync: true });
  await CollectionsStore.flush();
  function control(value = "", dataset = {}) {
    const listeners = {};
    return {
      value,
      dataset,
      hidden: false,
      addEventListener(type, fn) {
        listeners[type] = fn;
      },
      fire(type) {
        listeners[type]?.();
      },
      set innerHTML(html) {
        this.html = html;
        const selected = html.match(/<option value="([^"]*)" selected>/);
        this.value = selected?.[1] || "";
      }
    };
  }
  const kind = control("addon");
  const addon = control("0");
  const genre = control();
  const add = control();
  const existing = control("Egypt", { sourceGenre: "0" });
  const nodes = {
    "[data-source-kind]": kind,
    "[data-addon-source]": addon,
    "[data-new-addon-genre]": genre,
    "[data-add-source]": add,
    "[data-trakt-list]": control()
  };
  const container = {
    querySelector(selector) {
      return nodes[selector] || null;
    },
    querySelectorAll(selector) {
      return selector === "[data-source-genre]" ? [existing] : [];
    }
  };
  const addonEntry = { id: "addon", baseUrl: "https://addon.example" };
  const options = [
    {
      addon: addonEntry,
      type: "movie",
      catalog: {
        id: "optional",
        extra: [{ name: "genre", options: ["Egypt", "Drama"], isRequired: false }]
      }
    },
    {
      addon: addonEntry,
      type: "movie",
      catalog: {
        id: "required",
        extra: [{ name: "genre", options: ["Comedy", "Drama"], isRequired: true }]
      }
    }
  ];
  const screen = { container, render() {}, bindSourceDrag() {} };
  CollectionFolderEditorScreen.bind.call(screen, collection, folder, options, [addonEntry]);
  assert.match(genre.html, /Egypt/);
  assert.equal(genre.value, "", "optional genre starts at All genres");
  existing.fire("change");
  await CollectionsStore.flush();
  let stored = (await CollectionsIdb.loadAll())[profile][0].folders[0].sources[0];
  assert.equal(stored.genre, "Egypt");
  assert.equal(stored.title, "Keep title");
  existing.value = "";
  existing.fire("change");
  await CollectionsStore.flush();
  stored = (await CollectionsIdb.loadAll())[profile][0].folders[0].sources[0];
  assert.equal(stored.genre, null);
  addon.value = "1";
  addon.fire("change");
  assert.equal(genre.value, "Comedy");
  add.fire("click");
  await CollectionsStore.flush();
  stored = (await CollectionsIdb.loadAll())[profile][0].folders[0].sources[1];
  assert.equal(stored.genre, "Comedy");
});
