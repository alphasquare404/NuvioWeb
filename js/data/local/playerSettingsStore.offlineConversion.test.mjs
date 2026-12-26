import test from "node:test";
import assert from "node:assert/strict";
import { normalizePlayerSettings } from "./playerSettingsStore.js";

test("convert downloads for this device is opt-in and normalizes to a boolean", () => {
  assert.equal(normalizePlayerSettings({}).convertOfflineDownloads, false);
  assert.equal(
    normalizePlayerSettings({ convertOfflineDownloads: true }).convertOfflineDownloads,
    true
  );
  assert.equal(
    normalizePlayerSettings({ convertOfflineDownloads: "yes" }).convertOfflineDownloads,
    false
  );
});
