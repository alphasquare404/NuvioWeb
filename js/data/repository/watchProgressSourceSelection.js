import { TraktSettingsStore } from "../local/traktSettingsStore.js";

// This selects a read source. Connected trackers receive playback and history
// writes independently of the source selected for Continue Watching.
export function isSelectedWatchProgressSource(provider) {
  return Boolean(provider) && TraktSettingsStore.get().watchProgressSource === provider;
}
