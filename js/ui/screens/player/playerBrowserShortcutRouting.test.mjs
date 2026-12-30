import assert from "node:assert/strict";
import test from "node:test";

import {
  findSameToolbarButton,
  handleTvPanelKey,
  isTvBrowser,
  resolveBrowserPlayerShortcutRoute,
  shouldBlurBrowserPlayerToolbarAfterPointer
} from "./playerBrowserShortcutRouting.js";

test("pointer-clicked fullscreen cannot take ownership of the Space shortcut", () => {
  assert.equal(shouldBlurBrowserPlayerToolbarAfterPointer({ detail: 1 }), true);
  assert.equal(
    resolveBrowserPlayerShortcutRoute({ keyCode: 32, dialogOpen: false }),
    "play-pause"
  );
});

test("subtitle and audio dialogs block shortcuts only while they are open", () => {
  assert.equal(
    resolveBrowserPlayerShortcutRoute({ keyCode: 32, dialogOpen: true }),
    "dialog"
  );
  assert.equal(
    resolveBrowserPlayerShortcutRoute({ keyCode: 32, dialogOpen: false }),
    "play-pause"
  );
  assert.equal(
    resolveBrowserPlayerShortcutRoute({ keyCode: 39, dialogOpen: false }),
    "seek"
  );
});

test("normal Player Space and Arrow shortcuts do not require a focused toolbar control", () => {
  assert.equal(resolveBrowserPlayerShortcutRoute({ keyCode: 32 }), "play-pause");
  assert.equal(resolveBrowserPlayerShortcutRoute({ keyCode: 37 }), "seek");
  assert.equal(
    resolveBrowserPlayerShortcutRoute({ keyCode: 39, dialogOpen: false }),
    "seek"
  );
});

test("browser Player dialogs and real inputs retain keyboard ownership", () => {
  assert.equal(
    resolveBrowserPlayerShortcutRoute({ keyCode: 39, editable: true }),
    "native-input"
  );
});

test("browser fullscreen Escape remains a native browser operation", () => {
  assert.equal(
    resolveBrowserPlayerShortcutRoute({ isBackKey: true, fullscreen: true }),
    "allow-fullscreen-exit"
  );
  assert.equal(resolveBrowserPlayerShortcutRoute({ isBackKey: true }), "back");
});

test("on a TV the arrows reach the buttons instead of changing the volume", () => {
  const route = (keyCode, extra = {}) => resolveBrowserPlayerShortcutRoute({ keyCode, ...extra });
  assert.equal(route(40, { tv: true }), "toolbar");
  assert.equal(route(38, { tv: true }), "toolbar");
  assert.equal(route(39, { tv: true }), "seek");
  assert.equal(route(39, { tv: true, toolbarFocused: true }), "toolbar");
  assert.equal(route(40, { tv: true, dialogOpen: true }), "dialog");
  assert.equal(route(40), "volume");
  assert.equal(route(39), "seek");
});

test("TV browsers are recognised and computers, phones and tablets are not", () => {
  for (const agent of [
    "Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 TV Safari/537.36",
    "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 Chrome/94.0 Safari/537.36",
    "Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
    "Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36 Silk/108.0 Safari/537.36"
  ])
    assert.equal(isTvBrowser(agent), true, agent);
  for (const agent of [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
    "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"
  ])
    assert.equal(isTvBrowser(agent), false, agent);
});

test("on a TV the remote walks a panel's buttons and presses the focused one", () => {
  const ownerDocument = { activeElement: null };
  const item = (name, extra = {}) => ({
    name,
    getClientRects: () => [1],
    focus() {
      ownerDocument.activeElement = this;
    },
    ...extra
  });
  const items = [
    item("close"),
    item("disabled", { disabled: true }),
    item("hidden", { getClientRects: () => [] }),
    item("french"),
    item("english")
  ];
  const panel = { ownerDocument, querySelectorAll: () => items };
  const press = (keyCode, last) => handleTvPanelKey(panel, keyCode, last);

  assert.equal(press(40).pressed, null);
  assert.equal(ownerDocument.activeElement.name, "close");
  press(40);
  assert.equal(ownerDocument.activeElement.name, "french");
  assert.equal(press(13).pressed.name, "french");
  press(38);
  assert.equal(ownerDocument.activeElement.name, "close");
  ownerDocument.activeElement = null;
  assert.equal(press(13, 2).pressed, null);
  assert.equal(ownerDocument.activeElement.name, "english");
  assert.equal(press(70), null);
});

test("on a TV the focused button is found again after the toolbar is drawn again", () => {
  const button = (dataset, rects = [{}]) => ({ dataset, getClientRects: () => rects });
  const drawn = [
    button({ action: "playPause" }, []),
    button({ action: "playPause" }),
    button({ action: "subtitleDialog" }),
    button({ playerDesktopAction: "volume" })
  ];
  assert.equal(findSameToolbarButton(button({ action: "playPause" }), drawn), drawn[1]);
  assert.equal(findSameToolbarButton(button({ action: "subtitleDialog" }), drawn), drawn[2]);
  assert.equal(findSameToolbarButton(button({ playerDesktopAction: "volume" }), drawn), drawn[3]);
  assert.equal(findSameToolbarButton(button({ action: "playNextEpisode" }), drawn), null);
  assert.equal(findSameToolbarButton(null, drawn), null);
});
