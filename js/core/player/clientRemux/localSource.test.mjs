import test from "node:test";
import assert from "node:assert/strict";
import { createClientRemux } from "./clientRuntime.mjs";

test("a local offline file is passed to the remux worker without a source-cache worker", async (t) => {
  let media;
  const startMessages = [];
  const workers = [];
  class Video extends EventTarget {
    buffered = { length: 0 };
    paused = true;
    currentTime = 0;

    load() {
      media?.dispatchEvent(new Event("sourceopen"));
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
    removeAttribute() {}
    append() {}
    querySelectorAll() {
      return [];
    }
  }
  class MediaSource extends EventTarget {
    static isTypeSupported() {
      return true;
    }
    readyState = "open";

    constructor() {
      super();
      media = this;
    }
    addSourceBuffer() {
      const buffer = new EventTarget();
      buffer.buffered = { length: 0 };
      buffer.appendBuffer = () =>
        queueMicrotask(() => buffer.dispatchEvent(new Event("updateend")));
      return buffer;
    }
    endOfStream() {}
  }
  class Worker {
    constructor() {
      workers.push(this);
    }
    postMessage(data) {
      if (data.type === "start") startMessages.push(data);
    }
    terminate() {}
  }
  const globals = {
    location: new URL("https://watch.example.test/"),
    navigator: {},
    MediaSource,
    Worker
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  t.mock.method(URL, "createObjectURL", () => "blob:local-mse");
  t.mock.method(URL, "revokeObjectURL", () => {});

  const sourceFile = new Blob([new Uint8Array(64)], { type: "video/x-matroska" });
  const player = createClientRemux({
    video: new Video(),
    assetBase: "https://watch.example.test/",
    memoryStaging: true,
    sourceFile
  });
  t.after(async () => {
    await player.dispose();
  });
  await player.start({ url: "blob:offline-download" });
  assert.equal(startMessages.length, 1);
  assert.equal(startMessages[0].url, "blob:offline-download");
  assert.equal(startMessages[0].sourceFile, sourceFile);
  assert.equal(startMessages[0].sourceCacheId, undefined);
  assert.equal(workers.length, 1, "embedded-subtitle worker should not open for a local file");
});
