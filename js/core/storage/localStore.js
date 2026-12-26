let storageRevision = 0;
const revisions = new Map();

function bumpRevision(key) {
  revisions.set(key, ++storageRevision);
}

export const LocalStore = {
  // Lets a screen cache a parsed value and notice when another store write
  // replaced it (for example, the Calendar snapshot being refreshed remotely).
  revision(key) {
    return revisions.get(key) || 0;
  },

  get(key, defaultValue = null) {
    try {
      const value = localStorage.getItem(key);
      return value !== null ? JSON.parse(value) : defaultValue;
    } catch (e) {
      console.error("LocalStore get error:", e);
      return defaultValue;
    }
  },

  // Returns false when the write did not land. A full quota throws, and callers
  // that persist remote data need to know that happened instead of assuming the
  // read-back matched.
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      bumpRevision(key);
      return true;
    } catch (e) {
      console.error("LocalStore set error:", e);
      return false;
    }
  },

  remove(key) {
    localStorage.removeItem(key);
    bumpRevision(key);
  },

  clear() {
    localStorage.clear();
    Array.from(revisions.keys()).forEach((key) => bumpRevision(key));
  }
};
