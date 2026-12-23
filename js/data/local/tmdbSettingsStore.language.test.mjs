import assert from "node:assert/strict";
import test from "node:test";

const values = new Map();
globalThis.localStorage = {
  getItem: (key) => values.get(key) || null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key),
  clear: () => values.clear()
};
let locales = ["fr-FR"];
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    get languages() {
      return locales;
    }
  }
});

const { TmdbSettingsStore } = await import("./tmdbSettingsStore.js");

test("an unset metadata language follows the interface and is not saved as a choice", () => {
  assert.equal(TmdbSettingsStore.getForProfile("2").language, "fr");
  assert.equal(TmdbSettingsStore.getStoredForProfile("2").language, "");
  locales = ["pt-BR"];
  assert.equal(TmdbSettingsStore.getForProfile("2").language, "pt-BR");
  locales = ["fr-FR"];
});

test("a chosen metadata language is kept whatever the interface language", () => {
  TmdbSettingsStore.setForProfile("3", { language: "en" }, { silentSync: true });
  assert.equal(TmdbSettingsStore.getForProfile("3").language, "en");
});
