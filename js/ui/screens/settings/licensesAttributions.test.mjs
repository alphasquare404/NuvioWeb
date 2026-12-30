import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("shared Playback attribution includes Mediabunny and its license", async () => {
  const source = await readFile(
    new URL("./licensesAttributionsScreen.js", import.meta.url),
    "utf8"
  );
  const playback = source.slice(source.indexOf('titleKey: "settings.sections.playback.label"'));
  assert.match(
    playback,
    /\["Mediabunny 1\.66\.5", "https:\/\/github\.com\/Vanilagy\/mediabunny", "MPL-2\.0"\]/
  );
  assert.equal((source.match(/\["Mediabunny /g) || []).length, 1);
});
