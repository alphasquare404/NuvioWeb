import assert from "node:assert/strict";
import test from "node:test";
import { PlayerSettingsStore, normalizePlayerSettings } from "./playerSettingsStore.js";

test("download auto source preferences default to the complete priority policy", () => {
  const defaults = PlayerSettingsStore.getDefaults();
  assert.deepEqual(defaults.downloadAutoSourcePolicy, {
    groups: ["addons", "plugins", "servers"],
    strategy: "PRIORITY",
    order: { addons: [], plugins: [], servers: [] }
  });
  assert.deepEqual(defaults.downloadAutoSourcePriority, []);
  assert.deepEqual(defaults.downloadAutoSourceSelectedAddons, []);
  assert.deepEqual(defaults.downloadAutoSourceSelectedPlugins, []);
  assert.deepEqual(defaults.downloadAutoSourceSelectedServers, []);
  assert.equal(defaults.downloadAutoSourceAddonsDisabled, false);
  assert.equal(defaults.downloadAutoSourcePluginsDisabled, false);
});

test("download source preferences normalize without changing Auto-play preferences", () => {
  const normalized = normalizePlayerSettings({
    downloadAutoSourcePolicy: {
      groups: ["plugins"],
      strategy: "FIRST_READY",
      order: { addons: ["A"], plugins: ["P"], servers: [] }
    },
    downloadAutoSourcePriority: ["plugins", "addons"],
    downloadAutoSourceSelectedAddons: ["A", " A ", "B"],
    downloadAutoSourceSelectedServers: ["server-1", "server-1"],
    downloadAutoSourceAddonsDisabled: true,
    streamAutoPlaySelectedAddons: ["Auto-play addon"],
    streamAutoPlaySourcePolicy: {
      groups: ["addons"],
      strategy: "PRIORITY",
      order: { addons: [], plugins: [], servers: [] }
    }
  });
  assert.deepEqual(normalized.downloadAutoSourcePolicy, {
    groups: ["plugins"],
    strategy: "FIRST_READY",
    order: { addons: ["A"], plugins: ["P"], servers: [] }
  });
  assert.deepEqual(normalized.downloadAutoSourcePriority, ["plugins", "addons", "servers"]);
  assert.deepEqual(normalized.downloadAutoSourceSelectedAddons, ["A", "B"]);
  assert.deepEqual(normalized.downloadAutoSourceSelectedServers, ["server-1"]);
  assert.equal(normalized.downloadAutoSourceAddonsDisabled, true);
  assert.equal(normalized.downloadAutoSourcePluginsDisabled, false);
  assert.deepEqual(normalized.streamAutoPlaySelectedAddons, ["Auto-play addon"]);
  assert.deepEqual(normalized.streamAutoPlaySourcePolicy.groups, ["addons"]);
});

test("an unknown download source strategy reads as priority", () => {
  assert.equal(
    normalizePlayerSettings({
      downloadAutoSourcePolicy: {
        groups: ["addons"],
        strategy: "SOMETIMES",
        order: { addons: [], plugins: [], servers: [] }
      }
    }).downloadAutoSourcePolicy.strategy,
    "PRIORITY"
  );
});
