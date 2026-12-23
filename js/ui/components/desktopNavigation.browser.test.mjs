import assert from "node:assert/strict";
import test from "node:test";

globalThis.__NUVIO_PLATFORM__ = "browser";

const listeners = {};
const classList = () => ({ add() {}, remove() {}, toggle() {}, contains: () => false });
globalThis.document = {
  documentElement: { classList: classList(), dataset: {}, clientHeight: 900 },
  activeElement: null,
  addEventListener: (type, listener) => (listeners[type] ||= []).push(listener),
  querySelectorAll: () => []
};

const { bindDesktopNavigationEvents, deferUntilNavigationSearchIdle } =
  await import("./desktopNavigation.js");

function makeNavigation() {
  const cancel = {};
  const input = { value: "", focus() {}, blur() {} };
  const form = {
    isConnected: true,
    inert: true,
    elements: { namedItem: () => input },
    querySelector: (selector) => (selector.includes("cancel") ? cancel : null),
    contains: () => false
  };
  const button = {
    dataset: { desktopRoute: "search" },
    setAttribute() {},
    focus() {},
    closest: () => nav
  };
  const tabs = { inert: false };
  const nav = {
    isConnected: true,
    dataset: {},
    classList: classList(),
    style: { setProperty() {}, removeProperty() {} },
    hasAttribute: () => false,
    querySelector: (selector) =>
      selector.includes("data-desktop-route") ? button : selector.includes("scroll") ? tabs : form
  };
  const container = {
    querySelector: () => null,
    querySelectorAll: (selector) => (selector.includes("data-desktop-route") ? [button] : [])
  };
  bindDesktopNavigationEvents(container);
  button.onclick({ preventDefault() {}, stopPropagation() {} });
  return { container, form };
}

const press = (target) => {
  for (const listener of listeners.pointerdown) listener({ target });
};

const click = async (target) => {
  for (const listener of listeners.click) listener({ target });
  await new Promise((resolve) => setTimeout(resolve, 5));
};

test("a click in the page closes the search field and lets the held redraw through", async () => {
  const { container, form } = makeNavigation();
  let redraws = 0;
  assert.equal(
    deferUntilNavigationSearchIdle(container, () => (redraws += 1)),
    true
  );

  await click({ closest: (selector) => (selector === ".desktop-navigation" ? {} : null) });
  assert.equal(form.inert, false, "a click in the bar itself keeps the field open");
  assert.equal(redraws, 0);

  const inside = (name) => ({ closest: (selector) => (selector === name ? {} : null) });
  await click(inside("[data-desktop-navigation-suggestions]"));
  assert.equal(form.inert, false, "a click in the suggestions keeps the field open");

  press(inside(".desktop-navigation"));
  await click({ closest: () => null });
  assert.equal(form.inert, false, "a text selection released outside keeps the field open");

  press({ closest: () => null });
  await click({ closest: () => null });
  assert.equal(form.inert, true);
  assert.equal(redraws, 1);
  assert.equal(
    deferUntilNavigationSearchIdle(container, () => {}),
    false
  );
});
