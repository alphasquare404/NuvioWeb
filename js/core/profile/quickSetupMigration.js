import { LocalStore } from "../storage/localStore.js";
import { ExperienceModeStore, QUICK_SETUP_VERSION } from "../../data/local/experienceModeStore.js";
import { PlayerSettingsStore } from "../../data/local/playerSettingsStore.js";
import { StreamBadgeSettingsStore } from "../../data/local/streamBadgeSettingsStore.js";
import { ProfileManager } from "./profileManager.js";

// One-time migration shipped with the browser Quick Setup. Existing profiles
// are treated as already onboarded, while the "new in this version" profile
// defaults must not change the old defaults an existing profile was using
// without having saved a value.
const MIGRATION_KEY = "quickSetupTourMigration";
const MIGRATION_VERSION = 1;
const LEGACY_PLAYBACK_LABELS = false;
const LEGACY_ASS_SUBTITLE_RENDERING = true;

export function runQuickSetupMigrations() {
  if (Number(LocalStore.get(MIGRATION_KEY, 0) || 0) >= MIGRATION_VERSION) {
    return false;
  }

  ProfileManager.getStoredProfileIds().forEach((profileId) => {
    // Existing profiles do not see the new tour automatically. A later new
    // profile is explicitly reset to version 0 when it is created.
    if (ExperienceModeStore.needsQuickSetup(profileId)) {
      ExperienceModeStore.setForProfile(
        profileId,
        { quickSetupVersion: QUICK_SETUP_VERSION },
        { silentSync: true }
      );
    }

    // A profile with no saved settings used the old initial values. Save them
    // explicitly before new profiles start receiving the new initial values.
    if (!StreamBadgeSettingsStore.hasSavedProfileSettings(profileId)) {
      StreamBadgeSettingsStore.setForProfile(
        profileId,
        { showPlaybackLabels: LEGACY_PLAYBACK_LABELS },
        { silentSync: true }
      );
    }
    if (!PlayerSettingsStore.hasSavedProfileSettings(profileId)) {
      PlayerSettingsStore.setForProfile(
        profileId,
        { assSubtitleRenderingEnabled: LEGACY_ASS_SUBTITLE_RENDERING },
        { silentSync: true }
      );
    }
  });

  LocalStore.set(MIGRATION_KEY, MIGRATION_VERSION);
  return true;
}
