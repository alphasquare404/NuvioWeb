import assert from "node:assert/strict";
import test from "node:test";
import {
  isRememberMeEnabled,
  REMEMBER_ME_OFF_SESSION_MS,
  setRememberMeEnabled
} from "./rememberMePreference.js";

test("remember me defaults on and keeps the chosen value", () => {
  const values = new Map();
  const originalLocalStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    }
  };
  try {
    assert.equal(isRememberMeEnabled(), true);
    assert.equal(REMEMBER_ME_OFF_SESSION_MS, 12 * 60 * 60 * 1000);
    setRememberMeEnabled(false);
    assert.equal(isRememberMeEnabled(), false);
    setRememberMeEnabled(true);
    assert.equal(isRememberMeEnabled(), true);
  } finally {
    if (originalLocalStorage) {
      globalThis.localStorage = originalLocalStorage;
    } else {
      delete globalThis.localStorage;
    }
  }
});
