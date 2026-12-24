import assert from "node:assert/strict";
import test from "node:test";

const values = new Map();
globalThis.localStorage = {
  getItem: (key) => (values.has(key) ? values.get(key) : null),
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key),
  clear: () => values.clear()
};

const {
  normalizeBrowserNavigationStyle,
  normalizeBrowserNavigationRailCorner,
  normalizeBrowserNavigationSidebarSide,
  resolveBrowserNavigationStyle,
  resolveFloatingNavigationPlacement
} = await import("./layoutPreferences.js");

// Four placements, chosen by the reader: a touch device may carry the bar at
// either edge, the rail keeps a corner, and the sidebar follows its button.
// "floating" from older builds means "let the layout decide".
test("the four placements are kept as they are", () => {
  assert.equal(normalizeBrowserNavigationStyle("top"), "top");
  assert.equal(normalizeBrowserNavigationStyle(" RAIL "), "rail");
  assert.equal(normalizeBrowserNavigationStyle("Bottom"), "bottom");
  assert.equal(normalizeBrowserNavigationStyle(" SIDEPANEL "), "sidepanel");
});

test("older profiles are read as the placement they described", () => {
  assert.equal(normalizeBrowserNavigationStyle("", "sidebar"), "rail");
  assert.equal(normalizeBrowserNavigationStyle("", "top"), "top");
  assert.equal(normalizeBrowserNavigationStyle("", "bottom"), "bottom");
  assert.equal(normalizeBrowserNavigationStyle("rail", "bottom"), "rail");
  assert.equal(normalizeBrowserNavigationStyle("floating"), "");
});

// A value this build does not know must not move the navigation somewhere the
// reader cannot find it; empty means nobody has chosen.
test("anything else reads as nobody having chosen", () => {
  assert.equal(normalizeBrowserNavigationStyle("left"), "");
  assert.equal(normalizeBrowserNavigationStyle("floating-rail"), "");
  assert.equal(normalizeBrowserNavigationStyle(""), "");
  assert.equal(normalizeBrowserNavigationStyle(null), "");
  assert.equal(normalizeBrowserNavigationStyle(undefined), "");
  assert.equal(normalizeBrowserNavigationStyle(42), "");
});

test("the resolved style is always one of the four placements", () => {
  assert.equal(resolveBrowserNavigationStyle({ browserNavigationStyle: "rail" }), "rail");
  assert.equal(resolveBrowserNavigationStyle({ browserNavigationStyle: "top" }), "top");
  assert.equal(resolveBrowserNavigationStyle({ browserNavigationStyle: "bottom" }), "bottom");
  assert.equal(resolveBrowserNavigationStyle({ browserNavigationStyle: "sidepanel" }), "sidepanel");
  assert.equal(resolveBrowserNavigationStyle({ browserNavigationPlacement: "sidebar" }), "rail");
});

test("the navbar defaults to the bottom only on phones", (t) => {
  const previousDocument = globalThis.document;
  t.after(() => {
    globalThis.document = previousDocument;
  });
  const dataset = {};
  globalThis.document = { documentElement: { dataset } };

  for (const [device, expected] of [
    ["phone", "bottom"],
    ["tablet", "top"],
    ["desktop", "top"]
  ]) {
    dataset.device = device;
    assert.equal(resolveBrowserNavigationStyle({}), expected, device);
    assert.equal(resolveFloatingNavigationPlacement(), expected, device);
    assert.equal(resolveBrowserNavigationStyle({ browserNavigationStyle: "rail" }), "rail");
  }
});

test("the three rail corners are kept as they are", () => {
  assert.equal(normalizeBrowserNavigationRailCorner("top-right"), "top-right");
  assert.equal(normalizeBrowserNavigationRailCorner("bottom-right"), "bottom-right");
  assert.equal(normalizeBrowserNavigationRailCorner(" BOTTOM-LEFT "), "bottom-left");
});

// Top left is the one corner there is no rule for, because Back owns it. A
// setting asking for it must land somewhere real rather than under Back.
test("a corner with no rules reads as the default one", () => {
  assert.equal(normalizeBrowserNavigationRailCorner("top-left"), "top-right");
  assert.equal(normalizeBrowserNavigationRailCorner("center"), "top-right");
  assert.equal(normalizeBrowserNavigationRailCorner(""), "top-right");
  assert.equal(normalizeBrowserNavigationRailCorner(null), "top-right");
});

test("the sidebar docks left unless right is chosen", () => {
  assert.equal(normalizeBrowserNavigationSidebarSide(""), "left");
  assert.equal(normalizeBrowserNavigationSidebarSide("left"), "left");
  assert.equal(normalizeBrowserNavigationSidebarSide(" RIGHT "), "right");
  assert.equal(normalizeBrowserNavigationSidebarSide("center"), "left");
});
