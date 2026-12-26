import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = await readFile(path.join(rootDir, "boot-guard.js"), "utf8");

class FakeElement {
  constructor(tagName, document) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = document;
    this.style = { cssText: "", opacity: "" };
    this.children = [];
    this.parentNode = null;
    this.id = "";
    this.className = "";
    this.innerHTML = "";
    this.attributes = {};
    this.onclick = null;
    this.onerror = null;
    this.onload = null;
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index !== -1) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  insertAdjacentHTML(_position, html) {
    this.innerHTML += html;
  }

  querySelector() {
    return null;
  }

  walk(callback) {
    callback(this);
    for (const child of this.children) child.walk(callback);
  }
}

function makeLottieStub(animations) {
  return {
    loadAnimation(options) {
      const listeners = new Map();
      const animation = {
        options,
        isLoaded: false,
        destroyed: false,
        addEventListener(type, listener) {
          const entries = listeners.get(type) || [];
          entries.push(listener);
          listeners.set(type, entries);
        },
        emit(type) {
          for (const listener of listeners.get(type) || []) listener({});
        },
        destroy() {
          this.destroyed = true;
        }
      };
      animations.push(animation);
      return animation;
    }
  };
}

function createHarness({
  storage = {},
  reducedMotion = false,
  lottie = "stub",
  fetchImpl = null,
  extraWindow = {}
} = {}) {
  const timers = [];
  let nextTimerId = 1;
  const keyListeners = [];
  const animations = [];
  const fetches = [];
  const requests = [];
  const document = {
    body: null,
    documentElement: null,
    head: null,
    createElement(tagName) {
      const element = new FakeElement(tagName, document);
      requests.push(element);
      return element;
    },
    getElementById(id) {
      let found = null;
      document.body.walk((element) => {
        if (!found && element.id === id) found = element;
      });
      return found;
    }
  };
  document.body = new FakeElement("body", document);
  document.documentElement = new FakeElement("html", document);
  document.head = new FakeElement("head", document);

  const window = {
    addEventListener(type, listener) {
      if (type === "keydown") keyListeners.push(listener);
    },
    removeEventListener(type, listener) {
      if (type === "keydown") {
        const index = keyListeners.indexOf(listener);
        if (index !== -1) keyListeners.splice(index, 1);
      }
    },
    clearTimeout(timerId) {
      const timer = timers.find((entry) => entry.id === timerId);
      if (timer) timer.cleared = true;
    },
    setTimeout(callback, delay) {
      const timer = { id: nextTimerId, callback, delay, cleared: false };
      nextTimerId += 1;
      timers.push(timer);
      return timer.id;
    },
    document,
    localStorage: {
      getItem(key) {
        return key in storage ? storage[key] : null;
      }
    },
    location: { reload() {} },
    navigator: { language: "en", languages: ["en"], userAgent: "Mozilla/5.0" },
    matchMedia(query) {
      return { matches: reducedMotion && query === "(prefers-reduced-motion: reduce)" };
    },
    fetch(url, options) {
      fetches.push({ url, options });
      if (fetchImpl) return fetchImpl(url, options);
      return Promise.resolve({
        ok: true,
        json: async () => ({ layers: [{ ty: 4 }] })
      });
    }
  };
  if (lottie === "stub") window.lottie = makeLottieStub(animations);
  else if (lottie) window.lottie = lottie;
  Object.assign(window, extraWindow);

  const context = vm.createContext({ console, document, window });
  vm.runInContext(source, context, { filename: "boot-guard.js" });
  return {
    document,
    guard: window.NuvioBootGuard,
    window,
    timers,
    requests,
    animations,
    fetches,
    keyListeners
  };
}

function activeTimer(timers, delay) {
  return timers.find((timer) => timer.delay === delay && !timer.cleared);
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

test("the boot splash loads the Lottie runtime and plays its SVG animation", async () => {
  const { document, guard, window, requests, animations, fetches, timers } = createHarness({
    lottie: false
  });
  const splash = document.getElementById("nuvio-startup-splash");
  assert.ok(splash);
  assert.equal(splash.attributes["aria-hidden"], "true");
  assert.equal(splash.className, "is-launch-intro is-launch-intro-animate");
  assert.match(splash.innerHTML, /launch_symbol\.png/);

  const script = requests.find((request) => request.tagName === "SCRIPT");
  assert.equal(script.src, "assets/libs/lottie_light.min.js");
  window.lottie = makeLottieStub(animations);
  script.onload();
  await flush();

  assert.equal(fetches[0].url, "assets/brand/splash.json");
  assert.equal(animations.length, 1);
  const animation = animations[0];
  assert.equal(animation.options.renderer, "svg");
  assert.equal(animation.options.loop, false);
  assert.equal(animation.options.autoplay, true);
  assert.match(animation.options.container.className, /nuvio-launch-lottie/);
  assert.deepEqual(animation.options.animationData.layers, [{ ty: 4 }]);

  animation.isLoaded = true;
  animation.emit("DOMLoaded");
  assert.equal(splash.className, "is-launch-intro is-launch-intro-playing");
  assert.equal(activeTimer(timers, 4200).cleared, false);

  animation.emit("complete");
  assert.equal(splash.className, "is-launch-intro is-launch-intro-done");
  assert.equal(animation.destroyed, false);

  guard.ready();
  assert.equal(guard.isSplashVisible(), false);
  assert.equal(splash.style.opacity, "0");
  activeTimer(timers, 400).callback();
  assert.equal(document.getElementById("nuvio-startup-splash"), null);
  assert.equal(animation.destroyed, true);
});

test("a failed Lottie intro keeps the static launch symbol and releases the app", async () => {
  const { document, guard, timers } = createHarness({
    lottie: {
      loadAnimation() {
        throw new Error("lottie-unavailable");
      }
    }
  });
  await flush();
  const splash = document.getElementById("nuvio-startup-splash");
  assert.equal(splash.className, "is-launch-intro is-launch-intro-static");
  assert.match(splash.innerHTML, /launch_symbol\.png/);
  assert.equal(timers.find((timer) => timer.delay === 4200)?.cleared, true);

  guard.ready();
  assert.equal(guard.isSplashVisible(), false);
});

test("a splash with an unreadable animation data keeps the static symbol", async () => {
  const { document, guard } = createHarness({
    fetchImpl: () => Promise.resolve({ ok: false, json: async () => null })
  });
  await flush();
  const splash = document.getElementById("nuvio-startup-splash");
  assert.equal(splash.className, "is-launch-intro is-launch-intro-static");
  guard.ready();
  assert.equal(guard.isSplashVisible(), false);
});

test("a direct Home keeps the splash until Home reveals its cards", () => {
  const { document, guard, timers } = createHarness({ reducedMotion: true });
  guard.ready(true);
  const splash = document.getElementById("nuvio-startup-splash");
  assert.equal(guard.isActive(), false);
  assert.equal(guard.isSplashVisible(), true);
  assert.ok(activeTimer(timers, 5000), "the slow-Home ceiling is armed");

  guard.ready();
  assert.equal(guard.isSplashVisible(), false);
  assert.equal(activeTimer(timers, 5000), undefined);
  assert.equal(splash.style.opacity, "0");
});

test("a slow Home is revealed after the wait ceiling instead of holding the splash", () => {
  const { guard, timers } = createHarness({ reducedMotion: true });
  guard.ready(true);
  activeTimer(timers, 5000).callback();
  assert.equal(guard.isSplashVisible(), false);
});

test("a non-Home first route releases the splash after its mount", () => {
  const { guard, timers } = createHarness({ reducedMotion: true });
  guard.ready(false);
  assert.equal(guard.isSplashVisible(), false);
  assert.ok(activeTimer(timers, 400));
});

test("the Startup Splash setting disables the intro and the Home wait", () => {
  const { document, guard, timers, requests, fetches } = createHarness({
    storage: { startupSplashEnabled: "false" }
  });
  const splash = document.getElementById("nuvio-startup-splash");
  assert.equal(splash.className, "is-launch-intro is-launch-intro-off");
  assert.equal(requests.filter((request) => request.tagName === "SCRIPT").length, 0);
  assert.equal(fetches.length, 0);
  assert.equal(guard.isStartupSplashEnabled(), false);

  guard.ready(true);
  assert.equal(guard.isSplashVisible(), false);
  assert.equal(splash.style.opacity, "0");
  assert.equal(activeTimer(timers, 5000), undefined);
});

test("reduced motion keeps the plain splash without loading the animation", () => {
  const { document, guard, timers, requests, fetches } = createHarness({
    reducedMotion: true
  });
  const splash = document.getElementById("nuvio-startup-splash");
  assert.doesNotMatch(splash.className, /is-launch-intro/);
  assert.equal(requests.filter((request) => request.tagName === "SCRIPT").length, 0);
  assert.equal(fetches.length, 0);
  assert.equal(guard.isStartupSplashEnabled(), true);
  assert.equal(activeTimer(timers, 4200), undefined);
  guard.ready(true);
  assert.equal(guard.isSplashVisible(), true);
});
