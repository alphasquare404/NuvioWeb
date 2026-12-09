// Remembers the party this browser joined so a refresh can rejoin it.
// The backend keeps the party and this device's membership; the code is the
// only thing the page needs to ask for that state again.

const STORAGE_KEY = "nuvio.party.activeCode";

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export function readStoredPartyCode() {
  try {
    const value = storage()?.getItem(STORAGE_KEY);
    return String(value || "").trim() || null;
  } catch {
    return null;
  }
}

export function storePartyCode(code) {
  try {
    const value = String(code || "").trim();
    if (!value) return;
    storage()?.setItem(STORAGE_KEY, value);
  } catch {
    // Storage can be unavailable in private modes; restoring is best effort.
  }
}

export function clearStoredPartyCode() {
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}
