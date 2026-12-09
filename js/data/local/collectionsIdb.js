// Collection definitions are the one piece of account data that can grow past a
// localStorage quota: a single curated pack runs to hundreds of folders. Safari
// caps localStorage at 5 MB of UTF-16 (about 2.5M characters), so the pack did
// not fit, the write failed silently and the device then pushed its empty state
// back over the account. IndexedDB has room for it and reports failures.
const DB_NAME = "nuvioCollections";
const DB_VERSION = 1;
const STORE = "profiles";

let dbPromise = null;

function isAvailable() {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch (_error) {
    return false;
  }
}

function openDatabase() {
  if (!isAvailable()) {
    return Promise.resolve(null);
  }
  if (dbPromise) {
    return dbPromise;
  }
  dbPromise = new Promise((resolve) => {
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      console.warn("Collection storage unavailable", error);
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      console.warn("Collection storage could not be opened", request.error);
      resolve(null);
    };
    request.onblocked = () => {
      console.warn("Collection storage upgrade blocked by another tab");
    };
  });
  return dbPromise;
}

function readAllProfiles(db) {
  return new Promise((resolve, reject) => {
    const rows = {};
    let transaction;
    try {
      transaction = db.transaction(STORE, "readonly");
    } catch (error) {
      reject(error);
      return;
    }
    const request = transaction.objectStore(STORE).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve(rows);
        return;
      }
      rows[String(cursor.key)] = Array.isArray(cursor.value) ? cursor.value : [];
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}

function runWrite(db, mode, work) {
  return new Promise((resolve) => {
    let transaction;
    try {
      transaction = db.transaction(STORE, mode);
    } catch (error) {
      console.warn("Collection storage write could not start", error);
      resolve(false);
      return;
    }
    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => {
      console.warn("Collection storage write failed", transaction.error);
      resolve(false);
    };
    transaction.onabort = () => {
      console.warn("Collection storage write aborted", transaction.error);
      resolve(false);
    };
    try {
      work(transaction.objectStore(STORE));
    } catch (error) {
      console.warn("Collection storage write failed", error);
      try {
        transaction.abort();
      } catch (_error) {}
      resolve(false);
    }
  });
}

export const CollectionsIdb = {
  isAvailable,

  /**
   * Every stored profile, or null when IndexedDB itself is unavailable. An
   * empty object means the database is reachable but holds nothing yet.
   */
  async loadAll() {
    const db = await openDatabase();
    if (!db) {
      return null;
    }
    try {
      return await readAllProfiles(db);
    } catch (error) {
      console.warn("Collection storage read failed", error);
      return null;
    }
  },

  async save(profileId, collections) {
    const db = await openDatabase();
    if (!db) {
      return false;
    }
    return runWrite(db, "readwrite", (store) => {
      store.put(Array.isArray(collections) ? collections : [], String(profileId));
    });
  },

  async remove(profileId) {
    const db = await openDatabase();
    if (!db) {
      return false;
    }
    return runWrite(db, "readwrite", (store) => {
      store.delete(String(profileId));
    });
  },

  async clear() {
    const db = await openDatabase();
    if (!db) {
      return false;
    }
    return runWrite(db, "readwrite", (store) => {
      store.clear();
    });
  }
};
