import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const screen = readFileSync(new URL("./playerScreen.js", import.meta.url), "utf8");
const mixin = readFileSync(
  new URL("./browserPlayerPresentationScreen.js", import.meta.url),
  "utf8"
);

test("appearance panel buttons reach the pointer dispatcher", () => {
  // The pointerup handler filters by its own selector before onPointerActivate
  // runs; the restyled panel buttons must be in that list.
  assert.match(
    screen,
    /actionTarget = target\.closest\([\s\S]{0,600}?\.nv-style-footer-button\[data-action\]/
  );
  assert.match(
    screen,
    /actionTarget = target\.closest\([\s\S]{0,600}?\.nv-style-action\[data-action\]/
  );
  assert.match(
    screen,
    /controlButton = target\.closest\?\.\([\s\S]{0,400}?\.nv-style-footer-button\[data-action\]/
  );
});

test("appearance panel reset and back dispatch to their handlers", () => {
  assert.match(mixin, /data-action="proposalSubtitleReset"/);
  assert.match(mixin, /playerPanelHead\([^;]*"proposalSubtitleBack"\s*\)/);
  assert.doesNotMatch(mixin, /nv-style-footer-button" data-action="proposalSubtitleBack"/);
  assert.match(mixin, /if \(action === "proposalSubtitleReset"\)/);
  assert.match(mixin, /action === "proposalSubtitleStyle" \|\| action === "proposalSubtitleBack"/);
});
