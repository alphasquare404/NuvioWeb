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

  play() {
    this.played = true;
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }

  querySelector() {
    return null;
  }

  walk(callback) {
    callback(this);
    for (const child of this.children) child.walk(callback);
  }
}

function createHarness({ launchIntro = true, storage = {}, extraWindow = {} } = {}) {
  const timers = [];
  let nextTimerId = 1;
  const keyListeners = [];
  const requests = [];
  const document = {
    body: null,
    documentElement: null,
    createElement(tagName) {
      const element = new FakeElement(tagName, document);
      if (String(tagName).toLowerCase() === "video") {
        requests.push(element);
      }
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
    navigator: { language: "en", languages: ["en"], userAgent: "Mozilla/5.0" }
  };

  if (launchIntro) {
    window.Image = function FakeImage() {
      const image = new FakeElement("img", document);
      requests.push(image);
      return image;
    };
  }
  Object.assign(window, extraWindow);

  const context = vm.createContext({ console, document, window });
  vm.runInContext(source, context, { filename: "boot-guard.js" });
  return { document, guard: window.NuvioBootGuard, timers, requests, keyListeners };
}

function activeTimer(timers, delay) {
  return timers.find((timer) => timer.delay === delay && !timer.cleared);
}

test("the boot splash plays the launch animation while the app loads", () => {
  const { document, guard, timers, requests, keyListeners } = createHarness();
  const splash = document.getElementById("nuvio-startup-splash");
  assert.ok(splash);
  assert.equal(splash.attributes["aria-hidden"], "true");
  assert.equal(splash.className, "is-launch-intro is-launch-intro-animate");
  assert.match(splash.innerHTML, /ic_splash_logo\.webp/);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].src, undefined);
  assert.equal(keyListeners.length, 1);

  activeTimer(timers, 350).callback();
  assert.equal(requests[0].src, "assets/brand/splash.webp");
  assert.equal(requests[0].parentNode, splash);
  requests[0].onload();
  assert.equal(splash.className, "is-launch-intro is-launch-intro-playing");
  activeTimer(timers, 1350).callback();
  assert.equal(splash.className, "is-launch-intro is-launch-intro-done");
  assert.equal(keyListeners.length, 0);

  guard.ready();
  assert.equal(guard.isSplashVisible(), false);
  assert.equal(splash.style.opacity, "0");
  activeTimer(timers, 400).callback();
  assert.equal(document.getElementById("nuvio-startup-splash"), null);
});

test("Apple WebKit plays the launch reveal through the video fallback", () => {
  const { document, guard, timers, requests } = createHarness({
    extraWindow: {
      navigator: {
        language: "en",
        languages: ["en"],
        platform: "MacIntel",
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15"
      }
    }
  });
  const splash = document.getElementById("nuvio-startup-splash");
  assert.equal(splash.className, "is-launch-intro is-launch-intro-animate");
  assert.equal(requests.length, 1);
  const video = requests[0];
  assert.equal(video.tagName, "VIDEO");
  assert.equal(video.autoplay, true);
  assert.equal(video.muted, true);
  assert.equal(video.playsInline, true);
  assert.equal(video.attributes.autoplay, "");
  assert.equal(video.attributes.poster, "assets/brand/ic_splash_logo.webp");

  activeTimer(timers, 350).callback();
  assert.equal(video.src, "assets/brand/splash.mp4");
  assert.equal(video.parentNode, splash);
  assert.equal(video.played, true);
  assert.equal(splash.className, "is-launch-intro is-launch-intro-video-loading");

  video.onplaying();
  assert.equal(splash.className, "is-launch-intro is-launch-intro-playing");
  video.onended();
  assert.equal(splash.className, "is-launch-intro is-launch-intro-done");
  assert.equal(video.paused, true);
  guard.ready();
  assert.equal(guard.isSplashVisible(), false);
});

test("Apple WebKit falls back to the GIF reveal when the launch video cannot autoplay", async () => {
  const { document, timers, requests } = createHarness({
    extraWindow: {
      navigator: {
        language: "en",
        languages: ["en"],
        platform: "MacIntel",
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15"
      }
    }
  });
  const splash = document.getElementById("nuvio-startup-splash");
  const video = requests[0];
  video.play = () => Promise.reject(new Error("NotAllowedError"));

  activeTimer(timers, 350).callback();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(video.parentNode, null);
  assert.equal(requests.length, 2);
  const image = requests[1];
  assert.equal(image.tagName, "IMG");
  assert.equal(image.src, "assets/brand/splash.gif");
  assert.equal(image.parentNode, splash);
  assert.equal(splash.className, "is-launch-intro is-launch-intro-animate");

  image.onload();
  assert.equal(splash.className, "is-launch-intro is-launch-intro-playing");
  activeTimer(timers, 2000).callback();
  assert.equal(splash.className, "is-launch-intro is-launch-intro-done");
});

test("a direct Home keeps the splash until Home reveals its cards", () => {
  const { document, guard, timers } = createHarness({ launchIntro: false });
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
  const { guard, timers } = createHarness({ launchIntro: false });
  guard.ready(true);
  activeTimer(timers, 5000).callback();
  assert.equal(guard.isSplashVisible(), false);
});

test("a non-Home first route releases the splash after its mount", () => {
  const { guard, timers } = createHarness({ launchIntro: false });
  guard.ready(false);
  assert.equal(guard.isSplashVisible(), false);
  assert.ok(activeTimer(timers, 400));
});

test("the Startup Splash setting disables the intro and the Home wait", () => {
  const { document, guard, timers, requests } = createHarness({
    storage: { startupSplashEnabled: "false" }
  });
  const splash = document.getElementById("nuvio-startup-splash");
  assert.equal(splash.className, "is-launch-intro is-launch-intro-off");
  assert.equal(requests.length, 0);
  assert.equal(guard.isStartupSplashEnabled(), false);

  guard.ready(true);
  assert.equal(guard.isSplashVisible(), false);
  assert.equal(splash.style.opacity, "0");
  assert.equal(activeTimer(timers, 5000), undefined);
});

test("reduced motion keeps the plain splash without loading the animation", () => {
  const { document, guard, requests } = createHarness({
    extraWindow: {
      matchMedia: (query) => ({ matches: query === "(prefers-reduced-motion: reduce)" })
    }
  });
  const splash = document.getElementById("nuvio-startup-splash");
  assert.doesNotMatch(splash.className, /is-launch-intro/);
  assert.equal(requests.length, 0);
  assert.equal(guard.isStartupSplashEnabled(), true);
  guard.ready(true);
  assert.equal(guard.isSplashVisible(), true);
});
