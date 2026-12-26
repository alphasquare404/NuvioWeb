import { createProfileScopedStore } from "./profileScopedStore.js";

const VALID_MODES = new Set(["ESSENTIAL", "ADVANCED"]);

// The Quick Setup version a profile has seen. Version 4 is the current browser
// tour; existing profiles are stamped by the one-time migration so an upgrade
// never replays onboarding.
export const QUICK_SETUP_VERSION = 4;

function normalizeQuickSetupVersion(value) {
  const version = Number(value);
  return Number.isFinite(version) && version > 0 ? Math.trunc(version) : 0;
}

function normalize(value = {}) {
  const mode = String(value?.mode || "")
    .trim()
    .toUpperCase();
  return {
    mode: VALID_MODES.has(mode) ? mode : null,
    addonSetupSkipped: Boolean(value?.addonSetupSkipped),
    quickSetupVersion: normalizeQuickSetupVersion(value?.quickSetupVersion)
  };
}

const store = createProfileScopedStore({
  key: "experienceMode",
  normalize
});

export const ExperienceModeStore = {
  getForProfile(profileId) {
    return store.getForProfile(profileId);
  },

  get() {
    return store.get();
  },

  setForProfile(profileId, partial, options = {}) {
    return store.setForProfile(profileId, partial, options);
  },

  set(partial, options = {}) {
    return store.set(partial, options);
  },

  isEssential(profileId = null) {
    const settings = profileId == null ? this.get() : this.getForProfile(profileId);
    return settings.mode === "ESSENTIAL";
  },

  needsQuickSetup(profileId = null) {
    const settings = profileId == null ? this.get() : this.getForProfile(profileId);
    return settings.quickSetupVersion < QUICK_SETUP_VERSION;
  },

  // New profile data is seeded from the primary profile. The tour is per
  // profile, so a freshly created profile must start at version 0 or it would
  // inherit the primary profile's "already seen" state.
  markQuickSetupPending(profileId, options = {}) {
    return this.setForProfile(
      profileId,
      { quickSetupVersion: 0 },
      { silentSync: true, syncSource: "profile-created", ...options }
    );
  },

  markQuickSetupSeen(profileId = null, options = {}) {
    return this.setForProfile(
      profileId,
      { quickSetupVersion: QUICK_SETUP_VERSION },
      { syncSource: "onboarding", ...options }
    );
  }
};
