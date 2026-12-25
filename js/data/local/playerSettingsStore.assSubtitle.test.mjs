import assert from "node:assert/strict";
import test from "node:test";
import { PlayerSettingsStore, normalizePlayerSettings } from "./playerSettingsStore.js";

test("libass ASS subtitle rendering is on by default and can be turned off", () => {
  assert.equal(PlayerSettingsStore.getDefaults().assSubtitleRenderingEnabled, true);
  assert.equal(normalizePlayerSettings({}).assSubtitleRenderingEnabled, true);
  assert.equal(
    normalizePlayerSettings({ assSubtitleRenderingEnabled: false }).assSubtitleRenderingEnabled,
    false
  );
  assert.equal(
    normalizePlayerSettings({ assSubtitleRenderingEnabled: true }).assSubtitleRenderingEnabled,
    true
  );
});
