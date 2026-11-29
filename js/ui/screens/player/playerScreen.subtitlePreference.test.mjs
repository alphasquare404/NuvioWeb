import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
const source = readFileSync(new URL("./playerScreen.js", import.meta.url), "utf8");
function method(name, next, globals = {}) {
  const start = source.indexOf(`  ${name}(`);
  const end = source.indexOf(`  ${next}(`, start);
  assert.ok(start >= 0 && end > start);
  return vm.runInNewContext("({" + source.slice(start, end).trim().replace(/,$/, "") + "})", {
    SUBTITLE_LANGUAGE_OFF_KEY: "__off__",
    PlayerController: {},
    ...globals
  });
}
const option = (id, sourceType, languageKey = "en") => ({
  id,
  sourceType,
  languageKey,
  isForced: false,
  selected: false,
  entry: sourceType === "internal" ? { clientSubtitleId: 3 } : { id }
});
function fixture() {
  let finish;
  const calls = [];
  const reader = {
    prepare(id) {
      calls.push(id);
      return new Promise((resolve) => {
        finish = resolve;
      });
    }
  };
  const player = {
    ...method("findStartupPreferredSubtitleOption", "matchesStartupSubtitleTarget"),
    ...method("applyStartupSubtitlePreference", "getSubtitleStyleControls"),
    relayTextSubtitles: reader,
    options: [option("addon", "addon")],
    startupAudioPreferenceApplied: true,
    subtitleSelectionToken: 0,
    getStartupSubtitlePreferenceMode: () => "language",
    getStartupAutoSelectSubtitleLanguageTargets: () => ["en"],
    isSubtitlePreferenceDiscoveryPending: () => true,
    shouldUseStartupForcedSubtitles: () => false,
    collectSubtitleOptionItems() {
      return this.options;
    },
    matchesStartupSubtitleTarget: (entry, target) => entry.languageKey === target,
    selectSubtitleOption(entry) {
      this.subtitleSelectionToken++;
      this.options.forEach((o) => {
        o.selected = o === entry;
      });
    }
  };
  return { player, calls, finish: (value) => finish(value) };
}
test("automatic addon stays visible until late built-in cues are ready, then switches once", async () => {
  const { player, calls, finish } = fixture();
  assert.equal(player.applyStartupSubtitlePreference(), true);
  player.options.push(option("builtin", "internal"));
  player.applyStartupSubtitlePreference();
  player.applyStartupSubtitlePreference();
  assert.equal(player.options.find((o) => o.selected).id, "addon");
  assert.equal(calls.length, 1);
  finish(true);
  await new Promise(setImmediate);
  assert.equal(player.options.find((o) => o.selected).id, "builtin");
  assert.equal(player.startupSubtitleAutomaticAddonId, null);
  assert.equal(player.applyStartupSubtitlePreference(), false);
});
test("failed built-in preparation preserves addon without retrying on each UI refresh", async () => {
  const { player, calls, finish } = fixture();
  player.applyStartupSubtitlePreference();
  player.options.push(option("builtin", "internal"));
  player.applyStartupSubtitlePreference();
  finish(false);
  await new Promise(setImmediate);
  player.applyStartupSubtitlePreference();
  assert.equal(player.options.find((o) => o.selected).id, "addon");
  assert.equal(calls.length, 1);
});
test("manual selection, Off, and changed source invalidate pending promotion", async () => {
  for (const invalidate of [
    (p) => {
      p.subtitleSelectionToken++;
    },
    (p) => {
      p.subtitleExplicitlyOff = true;
    },
    (p) => {
      p.startupSubtitlePromotion = null;
    }
  ]) {
    const { player, finish } = fixture();
    player.applyStartupSubtitlePreference();
    player.options.push(option("builtin", "internal"));
    player.applyStartupSubtitlePreference();
    invalidate(player);
    finish(true);
    await new Promise(setImmediate);
    assert.equal(player.options.find((o) => o.selected).id, "addon");
  }
});
test("already available built-in wins; a different language never replaces the preferred addon", () => {
  const { player } = fixture();
  player.options.push(option("builtin", "internal"));
  player.applyStartupSubtitlePreference();
  assert.equal(player.options.find((o) => o.selected).id, "builtin");
  const { player: late, calls } = fixture();
  late.applyStartupSubtitlePreference();
  late.options.push(option("foreign", "internal", "fr"));
  late.applyStartupSubtitlePreference();
  assert.equal(late.options.find((o) => o.selected).id, "addon");
  assert.equal(calls.length, 0);
});
