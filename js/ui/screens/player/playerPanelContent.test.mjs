import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("./browserPlayerPresentationScreen.js", import.meta.url),
  "utf8"
).replace(/\r\n/g, "\n");

test("proposal audio rows use the same flat row chrome as subtitle rows", () => {
  const start = source.indexOf("const row = (entry, index) => {");
  const end = source.indexOf("\n    };", start);
  assert.ok(start >= 0 && end > start, "audio row renderer should be present");
  const audioRow = source.slice(start, end);
  assert.match(audioRow, /class="nv-sub-row\$\{/);
  assert.doesNotMatch(audioRow, /player-dialog-item/);
});

test("nested player panels keep their back action in the header", () => {
  const panels = [
    [
      "playback information",
      /if \(this\.playbackInfoVisible\) \{[\s\S]*?return;\n {4}\}/,
      /playerPanelHead\([\s\S]*?"backFromMore",\s*"moreInfoBack"/,
      /data-action="moreInfoBack"/
    ],
    [
      "watch party",
      /if \(this\.partyPanelVisible\) \{[\s\S]*?return;\n {4}\}/,
      /playerPanelHead\([\s\S]*?"backFromMore",\s*"partyPanelBack"/,
      /data-action="partyPanelBack"/
    ],
    [
      "chapters",
      /if \(this\.moreChaptersVisible\) \{[\s\S]*?return;\n {4}\}/,
      /playerPanelHead\([\s\S]*?"backFromMore",\s*"moreChaptersBack"/,
      /data-action="moreChaptersBack"/
    ],
    [
      "subtitle line sync",
      /if \(this\.subtitleManualSync\) \{[\s\S]*?return true;\n {4}\}/,
      /playerPanelHead\([\s\S]*?"subtitleDialog",\s*"manualSyncCancel"/,
      /data-action="manualSyncCancel"/
    ]
  ];
  for (const [name, blockPattern, headerPattern, bodyBack] of panels) {
    const block = source.match(blockPattern);
    assert.ok(block, `${name} panel markup should be present`);
    assert.match(block[0], headerPattern, `${name} back action belongs in the header`);
    assert.doesNotMatch(block[0], bodyBack, `${name} should not repeat back below the content`);
  }
});
