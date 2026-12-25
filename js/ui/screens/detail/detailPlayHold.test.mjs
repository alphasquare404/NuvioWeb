import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./metaDetailsScreen.js", import.meta.url), "utf8");
const start = source.indexOf("  bindHeroTouchHold() {");
const end = source.indexOf("\n  guardHeroHoldTextSelection()", start);
assert.ok(start >= 0 && end > start, "the hero touch hold binding should be present");
const methodSource = source.slice(start, end);

function createHarness() {
  class FakeElement {}
  class FakeHTMLElement extends FakeElement {
    constructor() {
      super();
      const classes = new Set();
      this.classes = classes;
      this.classList = {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
        toggle: (name, force) => {
          const next = force === undefined ? !classes.has(name) : Boolean(force);
          if (next) classes.add(name);
          else classes.delete(name);
          return next;
        }
      };
    }

    closest(selector) {
      return selector === ".series-primary-btn[data-action='playDefault']" ? this : null;
    }
  }

  const button = new FakeHTMLElement();
  const listeners = new Map();
  const playCalls = [];
  let guardCalls = 0;
  let clock = 0;
  let nextTimer = 1;
  const timers = new Map();

  const fakeSetTimeout = (callback, delay = 0) => {
    const id = nextTimer++;
    timers.set(id, {
      callback,
      at: clock + Math.max(0, Number(delay) || 0)
    });
    return id;
  };
  const fakeClearTimeout = (id) => timers.delete(id);
  const advance = async (ms) => {
    const target = clock + ms;
    while (true) {
      let due = null;
      for (const [id, timer] of timers) {
        if (timer.at > target) continue;
        if (!due || timer.at < due.timer.at || (timer.at === due.timer.at && id < due.id)) {
          due = { id, timer };
        }
      }
      if (!due) break;
      timers.delete(due.id);
      clock = due.timer.at;
      due.timer.callback();
      await Promise.resolve();
    }
    clock = target;
    await Promise.resolve();
  };

  const container = {
    contains: (node) => node === button,
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type, listener) => {
      if (listeners.get(type) === listener) listeners.delete(type);
    }
  };
  const detail = {
    container,
    guardHeroHoldTextSelection() {
      guardCalls += 1;
    },
    playDefaultFromHero(options) {
      playCalls.push(options);
      return Promise.resolve();
    }
  };
  const methods = new Function(
    "Platform",
    "Element",
    "HTMLElement",
    "setTimeout",
    "clearTimeout",
    "globalThis",
    `return ({ ${methodSource} });`
  )({ isBrowser: () => true }, FakeElement, FakeHTMLElement, fakeSetTimeout, fakeClearTimeout, {
    performance: { now: () => clock },
    getSelection: () => ({ removeAllRanges() {} })
  });
  const cleanup = methods.bindHeroTouchHold.call(detail);
  const fire = (type, event) => listeners.get(type)(event);
  const preventDefault = () => {};
  const touchStart = (x = 100, y = 100) =>
    fire("touchstart", {
      touches: [{ identifier: 1, clientX: x, clientY: y }],
      target: button,
      preventDefault
    });
  const touchMove = (x, y) =>
    fire("touchmove", {
      touches: [{ identifier: 1, clientX: x, clientY: y }],
      preventDefault
    });
  const touchEnd = () => fire("touchend", { preventDefault });

  return {
    button,
    advance,
    cleanup,
    touchStart,
    touchMove,
    touchEnd,
    playCalls: () => playCalls,
    guardCalls: () => guardCalls
  };
}

test("holding Play for one second opens stream selection before release", async () => {
  const harness = createHarness();
  harness.touchStart();
  assert.equal(harness.button.classes.has("is-pressed"), true);

  await harness.advance(999);
  assert.equal(harness.playCalls().length, 0);
  await harness.advance(1);
  assert.deepEqual(harness.playCalls(), [{ manualSelection: true }]);
  assert.equal(harness.button.classes.has("is-pressed"), true);

  harness.touchEnd();
  assert.equal(harness.playCalls().length, 1);
  assert.equal(harness.button.classes.has("is-pressed"), false);
  harness.cleanup();
});

test("a tap presses Play and starts the default stream on release", async () => {
  const harness = createHarness();
  harness.touchStart();
  assert.equal(harness.button.classes.has("is-pressed"), true);

  await harness.advance(120);
  harness.touchEnd();
  assert.deepEqual(harness.playCalls(), [undefined]);
  assert.equal(harness.button.classes.has("is-pressed"), false);
  harness.cleanup();
});

test("moving the finger cancels the hold and clears the pressed state", async () => {
  const harness = createHarness();
  harness.touchStart(100, 100);
  await harness.advance(100);
  harness.touchMove(200, 100);
  assert.equal(harness.button.classes.has("is-pressed"), false);

  await harness.advance(1000);
  harness.touchEnd();
  assert.equal(harness.playCalls().length, 0);
  harness.cleanup();
});

test("the Play button has an explicit pressed style", () => {
  const css = readFileSync(new URL("../../../../css/desktop.css", import.meta.url), "utf8");
  assert.match(
    css,
    /\.desktop-browser #detail \.series-primary-btn\.is-pressed,\s*\.desktop-browser #detail \.series-primary-btn:active \{\s*background: rgba\(231, 236, 245, 0\.96\);\s*transform: scale\(0\.96\);/
  );
});
