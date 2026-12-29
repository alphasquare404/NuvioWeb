import assert from "node:assert/strict";
import test from "node:test";
import { normalizePlayerSettings } from "./playerSettingsStore.js";

test('a "forced" language never invents a language for full subtitles', () => {
  const only = normalizePlayerSettings({ subtitleStyle: { preferredLanguage: "forced" } });
  assert.equal(only.subtitleStyle.preferredLanguage, "off");
  assert.equal(only.subtitleStyle.useForcedSubtitles, true);

  const withSecondary = normalizePlayerSettings({
    subtitleStyle: { preferredLanguage: "forced", secondaryPreferredLanguage: "fr" }
  });
  assert.equal(withSecondary.subtitleStyle.preferredLanguage, "fr");
  assert.equal(withSecondary.subtitleStyle.useForcedSubtitles, true);
});
