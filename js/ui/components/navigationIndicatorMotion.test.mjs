import assert from "node:assert/strict";
import test from "node:test";
import {
  canAnimateNavigationIndicator,
  isFloatingNavigationPlacement,
  navigationIndicatorOffset,
  navigationIndicatorRouteForPage
} from "./navigationIndicatorMotion.js";

function previous(overrides = {}) {
  return {
    route: "home",
    targetRoute: "search",
    placement: "top",
    at: 1000,
    rect: { left: 100, top: 20, width: 80, height: 40 },
    ...overrides
  };
}

test("navigation indicator maps page routes to the active navbar item", () => {
  assert.equal(navigationIndicatorRouteForPage("home"), "home");
  assert.equal(navigationIndicatorRouteForPage("search"), "search");
  assert.equal(navigationIndicatorRouteForPage("library"), "library");
  assert.equal(navigationIndicatorRouteForPage("settings"), "settings");
  assert.equal(navigationIndicatorRouteForPage("settingsSection"), "settings");
  assert.equal(navigationIndicatorRouteForPage("detail"), "");
  assert.equal(navigationIndicatorRouteForPage(""), "");
});

test("navigation indicator only slides between floating navbar pages", () => {
  assert.equal(isFloatingNavigationPlacement("top"), true);
  assert.equal(isFloatingNavigationPlacement("bottom"), true);
  assert.equal(isFloatingNavigationPlacement("sidebar"), false);

  const base = {
    previous: previous(),
    activeRoute: "search",
    placement: "top",
    now: 1500,
    reducedMotion: false
  };
  assert.equal(canAnimateNavigationIndicator(base), true);
  assert.equal(canAnimateNavigationIndicator({ ...base, placement: "bottom" }), true);
  assert.equal(canAnimateNavigationIndicator({ ...base, placement: "sidebar" }), false);
  assert.equal(canAnimateNavigationIndicator({ ...base, activeRoute: "library" }), false);
  assert.equal(canAnimateNavigationIndicator({ ...base, reducedMotion: true }), false);
  assert.equal(canAnimateNavigationIndicator({ ...base, now: 7000 }), false);
  assert.equal(
    canAnimateNavigationIndicator({
      ...base,
      previous: previous({ targetRoute: "home", route: "home" })
    }),
    false
  );
});

test("navigation indicator starts at the previous item's position and size", () => {
  assert.deepEqual(
    navigationIndicatorOffset(
      { left: 100, top: 20, width: 80, height: 40 },
      { left: 220, top: 20, width: 96, height: 40 }
    ),
    { x: -120, y: 0, width: 80, height: 40 }
  );
  assert.equal(navigationIndicatorOffset(null, {}), null);
});
