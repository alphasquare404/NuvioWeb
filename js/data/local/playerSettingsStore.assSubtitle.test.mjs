import assert from "node:assert/strict";
import test from "node:test";
import { PlayerSettingsStore, normalizePlayerSettings } from "./playerSettingsStore.js";

test("new profiles turn libass off while saved profiles without the field keep it on", () => {
  assert.equal(PlayerSettingsStore.getDefaults().assSubtitleRenderingEnabled, false);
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
