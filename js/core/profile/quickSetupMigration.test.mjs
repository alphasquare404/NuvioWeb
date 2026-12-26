import assert from "node:assert/strict";
import test from "node:test";

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear()
};

const { runQuickSetupMigrations } = await import("./quickSetupMigration.js");
const { ExperienceModeStore, QUICK_SETUP_VERSION } =
  await import("../../data/local/experienceModeStore.js");
const { PlayerSettingsStore } = await import("../../data/local/playerSettingsStore.js");
const { StreamBadgeSettingsStore } = await import("../../data/local/streamBadgeSettingsStore.js");
const { ProfileManager } = await import("./profileManager.js");

function storeProfiles(...ids) {
  storage.set(
    "profiles",
    JSON.stringify(ids.map((id) => ({ id: String(id), name: `Profile ${id}` })))
  );
}

test("a fresh install gets the new profile defaults", () => {
  storage.clear();
  storeProfiles("1");
  storage.delete("profiles");
  assert.deepEqual(ProfileManager.getStoredProfileIds(), []);
  assert.equal(storage.has("profiles"), false);

  assert.equal(runQuickSetupMigrations(), true);
  storeProfiles("1");

  assert.equal(StreamBadgeSettingsStore.getForProfile("1").showPlaybackLabels, true);
  assert.equal(PlayerSettingsStore.getForProfile("1").assSubtitleRenderingEnabled, false);
  assert.equal(ExperienceModeStore.getForProfile("1").quickSetupVersion, 0);
  assert.equal(runQuickSetupMigrations(), false);
});

test("existing profiles are marked seen and keep their old missing-value defaults", () => {
  storage.clear();
  storeProfiles("1", "2");

  assert.equal(runQuickSetupMigrations(), true);
  for (const profileId of ["1", "2"]) {
    assert.equal(
      ExperienceModeStore.getForProfile(profileId).quickSetupVersion,
      QUICK_SETUP_VERSION
    );
    assert.equal(StreamBadgeSettingsStore.getForProfile(profileId).showPlaybackLabels, false);
    assert.equal(PlayerSettingsStore.getForProfile(profileId).assSubtitleRenderingEnabled, true);
  }

  const nextProfile = "3";
  ExperienceModeStore.markQuickSetupPending(nextProfile);
  assert.equal(ExperienceModeStore.getForProfile(nextProfile).quickSetupVersion, 0);
  assert.equal(StreamBadgeSettingsStore.getForProfile(nextProfile).showPlaybackLabels, true);
  assert.equal(PlayerSettingsStore.getForProfile(nextProfile).assSubtitleRenderingEnabled, false);
});

test("existing saved choices survive the migration", () => {
  storage.clear();
  storeProfiles("1", "2");
  StreamBadgeSettingsStore.setForProfile("1", { showPlaybackLabels: true }, { silentSync: true });
  PlayerSettingsStore.setForProfile(
    "1",
    { assSubtitleRenderingEnabled: false },
    { silentSync: true }
  );

  runQuickSetupMigrations();

  assert.equal(StreamBadgeSettingsStore.getForProfile("1").showPlaybackLabels, true);
  assert.equal(PlayerSettingsStore.getForProfile("1").assSubtitleRenderingEnabled, false);
  assert.equal(StreamBadgeSettingsStore.getForProfile("2").showPlaybackLabels, false);
  assert.equal(PlayerSettingsStore.getForProfile("2").assSubtitleRenderingEnabled, true);
});

test("legacy unwrapped preferences are not overwritten by default preservation", () => {
  storage.clear();
  storeProfiles("1");
  storage.set("streamBadgeSettings", JSON.stringify({ show_playback_labels: true }));
  storage.set("playerSettings", JSON.stringify({ assSubtitleRenderingEnabled: false }));

  runQuickSetupMigrations();

  assert.equal(StreamBadgeSettingsStore.getForProfile("1").showPlaybackLabels, true);
  assert.equal(PlayerSettingsStore.getForProfile("1").assSubtitleRenderingEnabled, false);
  assert.equal(ExperienceModeStore.needsQuickSetup("1"), false);
});
