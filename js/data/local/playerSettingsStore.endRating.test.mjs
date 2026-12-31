import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PlayerSettingsStore, normalizePlayerSettings } from "./playerSettingsStore.js";

test("end rating defaults off and only an explicit true enables it", () => {
  assert.equal(PlayerSettingsStore.getDefaults().showEndRatingCard, false);
  assert.equal(normalizePlayerSettings({}).showEndRatingCard, false);
  for (const value of [undefined, null, 0, "true", {}, false]) {
    assert.equal(normalizePlayerSettings({ showEndRatingCard: value }).showEndRatingCard, false);
  }
  assert.equal(normalizePlayerSettings({ showEndRatingCard: true }).showEndRatingCard, true);
});

test("tracking behavior exposes the toggle and playback respects it", async () => {
  const settings = await readFile(
    new URL("../../ui/screens/settings/settingsScreen.js", import.meta.url),
    "utf8"
  );
  const player = await readFile(
    new URL("../../ui/screens/player/playerScreen.js", import.meta.url),
    "utf8"
  );
  assert.match(
    settings,
    /actionMap\.set\("tracking:desktop:endRating"[\s\S]*?PlayerSettingsStore\.set\(\{\s*showEndRatingCard:/
  );
  assert.match(settings, /focusKey: "tracking:desktop:endRating"/);
  assert.match(player, /showEndRatingCard !== true \|\|\s*this\.endRatingOffered/);
  assert.match(player, /showEndRatingCard === true &&\s*!this\.endRatingOffered/);
});
