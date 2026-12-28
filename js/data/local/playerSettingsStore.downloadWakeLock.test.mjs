import test from "node:test";
import assert from "node:assert/strict";
import { normalizePlayerSettings } from "./playerSettingsStore.js";

test("keeping the screen awake during downloads is enabled by default and can be turned off", () => {
  assert.equal(normalizePlayerSettings({}).keepScreenAwakeOnDownloads, true);
  assert.equal(
    normalizePlayerSettings({ keepScreenAwakeOnDownloads: false }).keepScreenAwakeOnDownloads,
    false
  );
  assert.equal(
    normalizePlayerSettings({ keepScreenAwakeOnDownloads: true }).keepScreenAwakeOnDownloads,
    true
  );
});
