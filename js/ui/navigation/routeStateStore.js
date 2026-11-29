const stateMap = new Map();
const MAX_SNAPSHOTS = 128;

export const RouteStateStore = {
  get(key) {
    if (!key) return null;
    if (!stateMap.has(key)) return null;
    const value = stateMap.get(key);
    stateMap.delete(key);
    stateMap.set(key, value);
    return value;
  },

  set(key, value) {
    if (!key) return;
    if (value == null) {
      stateMap.delete(key);
      return;
    }
    stateMap.delete(key);
    stateMap.set(key, value);
    if (stateMap.size > MAX_SNAPSHOTS) {
      stateMap.delete(stateMap.keys().next().value);
    }
  },

  clear(key) {
    if (!key) return;
    stateMap.delete(key);
  },

  clearByPrefix(prefix) {
    if (!prefix) return;
    for (const key of stateMap.keys()) {
      if (String(key).startsWith(prefix)) {
        stateMap.delete(key);
      }
    }
  },

  clearByHistoryEntry(index) {
    if (!Number.isInteger(index) || index < 0) return;
    const entryMarker = `:entry:${index}:`;
    for (const key of stateMap.keys()) {
      if (String(key).includes(entryMarker)) {
        stateMap.delete(key);
      }
    }
  },

  clearForwardHistoryEntries(currentIndex) {
    if (!Number.isInteger(currentIndex)) return;
    for (const key of stateMap.keys()) {
      const index = /^profile:[^:]+:entry:(\d+):/.exec(String(key))?.[1];
      if (index != null && Number(index) > currentIndex) stateMap.delete(key);
    }
  },

  clearAll() {
    stateMap.clear();
  }
};
