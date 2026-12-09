import assert from "node:assert/strict";
import { test } from "node:test";

// A tiny IndexedDB stand-in: enough of the API for collectionsIdb.js (open,
// one object store, cursor reads, put/delete/clear) and a switch to make a write
// fail, which is what a full quota looks like to the store.
function createFakeIndexedDb() {
  const stores = new Map();
  const fake = { failWrites: false };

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
