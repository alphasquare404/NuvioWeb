import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const desktopCssUrl = new URL("../../../css/desktop.css", import.meta.url);

const GLASS_CLASSES = [
  ".settings-section-back",
  ".profile-desktop-back-button",
  ".profile-pin-desktop-back",
  ".desktop-collection-editor-back",
  ".desktop-qr-back-button",
  ".debug-console-back",
  ".party-screen-back",
  ".detail-desktop-back-button",
  ".stream-desktop-back-button",
  ".folder-detail-desktop-back",
  ".discover-desktop-back-button",
  ".catalog-seeall-browser-back"
];

const BARE_CLASSES = [
  ".detail-heading-back",
  ".stream-page-heading-back",
  ".collection-editor-mobile-back",
  ".folder-detail-mobile-back",
  ".debug-console-mobile-back",
  ".player-desktop-back-button",
  ".startup-loading-back"
];

test("back controls have one shared hover, focus, and active interaction language", async () => {
  const css = await readFile(desktopCssUrl, "utf8");
  const start = css.indexOf("/* Back controls share one interaction language.");
  assert.ok(start >= 0, "the shared back-control state layer should exist");
  const block = css.slice(start);

  for (const selector of [...GLASS_CLASSES, ...BARE_CLASSES]) {
    assert.ok(block.includes(selector), `${selector} should use the shared back-control states`);
  }

  assert.match(
    block,
    /@media \(hover: hover\) and \(pointer: fine\) \{[\s\S]*?background-color: rgba\(18, 18, 20, 0\.72\) !important;[\s\S]*?border-color: rgba\(255, 255, 255, 0\.34\) !important;[\s\S]*?transform: scale\(1\.04\) !important;/
  );
  assert.match(
    block,
    /width: 38px;[\s\S]*?height: 38px;[\s\S]*?border-radius: 50%;[\s\S]*?background: rgba\(255, 255, 255, 0\.1\);[\s\S]*?opacity: 0;/
  );
  assert.match(block, /:hover::before[\s\S]*?opacity: 1 !important;/);
  assert.match(
    block,
    /:focus-visible::before[\s\S]*?box-shadow: 0 0 0 2px rgb\(var\(--secondary-color-rgb\) \/ 0\.9\) !important;[\s\S]*?opacity: 1 !important;/
  );
  assert.match(
    block,
    /outline: 2px solid rgb\(var\(--secondary-color-rgb\) \/ 0\.9\) !important;[\s\S]*?outline-offset: 2px !important;/
  );
  assert.match(block, /transform: scale\(0\.96\) !important;/);
  assert.match(block, /background-color 140ms ease,[\s\S]*?transform 140ms ease !important;/);
});
