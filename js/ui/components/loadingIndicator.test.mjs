import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { renderLoadingBar, renderLoadingIndicator } from "./loadingIndicator.js";

test("the loading bar is a looping indicator rather than a progress value", () => {
  const markup = renderLoadingBar();

  assert.match(markup, /class="nuvio-loading-bar"/);
  assert.match(markup, /class="nuvio-loading-bar-fill"/);
  assert.doesNotMatch(markup, /progressbar|aria-valuenow|aria-valuemin|aria-valuemax/);
  assert.match(renderLoadingIndicator(), /class="nuvio-loading-indicator"/);
});

test("the bar's fill loops in the theme accent color", async () => {
  const css = await readFile(new URL("../../../css/components.css", import.meta.url), "utf8");

  assert.match(css, /\.nuvio-loading-bar-fill\s*\{[^}]*background:\s*var\(--secondary-color/);
  assert.match(
    css,
    /\.nuvio-loading-bar-fill\s*\{[^}]*animation:\s*nuvioLoadingBarLoop[^;]*infinite/
  );
  assert.match(css, /@keyframes nuvioLoadingBarLoop/);
});

test("performance-constrained mode keeps the loading bar looping", async () => {
  const css = await readFile(new URL("../../../css/components.css", import.meta.url), "utf8");

  assert.match(
    css,
    /\.performance-constrained \.nuvio-loading-bar-fill\s*\{[^}]*animation-duration:\s*1100ms !important;[^}]*animation-iteration-count:\s*infinite !important;/
  );
});

test("the profile activation bar carries the Nuvio logo gradient", async () => {
  const css = await readFile(new URL("../../../css/components.css", import.meta.url), "utf8");
  const track = css.match(
    /\.profile-activation-transition-overlay \.nuvio-loading-bar\s*\{[^}]*\}/
  )?.[0];
  const fill = css.match(
    /\.profile-activation-transition-overlay \.nuvio-loading-bar-fill\s*\{[^}]*\}/
  )?.[0];

  assert.match(track || "", /background:\s*linear-gradient\(/);
  assert.match(fill || "", /background:\s*linear-gradient\(/);
  for (const color of ["#43d4ea", "#2c6ccf", "#7665dd", "#b54df5"]) {
    assert.ok(fill.includes(color), `missing logo stop ${color}`);
  }
});

test("the loading screens use the bar instead of the spinning wheel", async () => {
  const [appShell, homeScreen, profileSelection, startupOverlay] = await Promise.all([
    readFile(new URL("../../bootstrap/renderAppShell.js", import.meta.url), "utf8"),
    readFile(new URL("../screens/home/homeScreen.js", import.meta.url), "utf8"),
    readFile(new URL("../../core/profile/profileSelectionScreen.js", import.meta.url), "utf8"),
    readFile(new URL("./startupLoadingOverlay.js", import.meta.url), "utf8")
  ]);

  assert.match(appShell, /renderLoadingBar\(\)/);
  assert.doesNotMatch(appShell, /home-loading-spinner|renderLoadingIndicator/);
  assert.match(homeScreen, /function renderHomeLoadingState\(\)\s*\{[\s\S]*?renderLoadingBar\(\)/);
  assert.doesNotMatch(homeScreen, /home-loading-spinner/);
  assert.match(profileSelection, /renderLoadingBar\(\)/);
  assert.doesNotMatch(
    profileSelection,
    /profile-activation-transition-overlay-spinner|renderLoadingIndicator/
  );
  assert.match(startupOverlay, /renderLoadingBar\(\)/);
  assert.doesNotMatch(startupOverlay, /unified-startup-spinner|renderLoadingIndicator/);
});
