import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { createClientRemux } from "./clientRuntime.mjs";

const MIB = 1024 ** 2;
const fragmentBytes = 7 * MIB;

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (predicate()) return;
    await delay(20);
  }
  assert.fail("Remux did not reach the expected state");
}

function createRemuxFixture(t) {
  let bufferedEnd = 0;
  let media;
  let worker;
  let appendedBytes = 0;
  const errors = [];
  const starts = [];
  const ranges = {
    get length() {
      return bufferedEnd > 0 ? 1 : 0;
    },
    start: () => 0,
    end: () => bufferedEnd
  };

  class Video extends EventTarget {
    buffered = ranges;
    time = 0;
    readyState = 0;
    paused = true;
    playCalls = 0;

    get currentTime() {
      return this.time;
    }
    set currentTime(time) {
      this.time = time;
      this.seeking = true;
      this.readyState = 1;
      this.dispatchEvent(new Event("seeking"));
    }
    finishSeek(readyState = 4) {
      this.seeking = false;
      this.readyState = readyState;
      this.dispatchEvent(new Event("seeked"));
    }
    play() {
      this.playCalls++;
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
    load() {
      media?.dispatchEvent(new Event("sourceopen"));
    }
    removeAttribute() {}
  }

  const video = new Video();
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
      const sb = new EventTarget();
      sb.buffered = ranges;
      sb.appendBuffer = (bytes) => {
        appendedBytes += bytes.byteLength;
        if (appendedBytes % fragmentBytes === 0) {
          bufferedEnd += 20;
          if (!video.seeking) video.readyState = 4;
        }
        queueMicrotask(() => sb.dispatchEvent(new Event("updateend")));
      };
      sb.remove = () => assert.fail("Remux removed media needed by the buffered seek");
      return sb;
    }
  }

  class Worker {
    postMessage(data) {
      if (data.type !== "start") return;
      starts.push({ url: data.url, time: data.start });
      worker = this;
      this.jobId = data.jobId;
    }
    emit(data) {
      this.onmessage({ data: { ...data, jobId: this.jobId } });
    }
    terminate() {}
  }

  const globals = {
    location: new URL("https://watch.example.test/"),
    navigator: { userAgent: "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15" },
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
  t.mock.method(URL, "createObjectURL", () => "blob:remux-test");
  t.mock.method(URL, "revokeObjectURL", () => {});
  const player = createClientRemux({
    video,
    assetBase: "https://watch.example.test/",
    adaptiveKind: "hls",
    memoryStaging: true,
    onError: (reason) => errors.push(reason),
    onMetrics: () => {}
  });

  function feedFragment(size, start) {
    const bytes = new Uint8Array(size);
    worker.emit({
      type: "chunk",
      boundary: {
        first: true,
        last: true,
        writeBytes: size,
        randomAccessPoints: [start, start + 20]
      },
      file: { size, slice: (from, to) => new Blob([bytes.subarray(from, to)]) }
    });
  }

  const url = "https://media.example.test/movie.m3u8";
  async function fillBuffer(time = 0) {
    await player.start({ url });
    worker.emit({
      type: "metadata",
      stats: { size: 100 * MIB },
      info: { mime: "video/mp4", duration: 600 }
    });
    video.duration = 600;
    for (let index = 0; index < 7; index++) feedFragment(fragmentBytes, index * 20);
    await waitFor(() => bufferedEnd === 140);
    video.time = time;
    feedFragment(4 * MIB, 140);
    await waitFor(() => player.snapshot().backpressureReason === "bytes");
  }
  return { player, video, getWorker: () => worker, url, starts, errors, fillBuffer };
}

test("a buffered seek can settle while the next fragment is waiting for space", async (t) => {
  const { player, video, starts, errors, fillBuffer } = createRemuxFixture(t);
  try {
    await fillBuffer(35);

    const seek = player.seek(5);
    await waitFor(() => player.snapshot().backpressureReason === "native-seek" || errors.length);
    assert.deepEqual(errors, []);
    assert.equal(video.buffered.end(0), 140);
    video.finishSeek(2);
    await delay(120);
    assert.equal(player.snapshot().backpressureReason, "native-seek");
    video.readyState = 4;
    video.dispatchEvent(new Event("canplay"));
    await seek;

    assert.equal(player.snapshot().seekPath, "buffer");
    assert.equal(starts.length, 1);
    assert.equal(video.currentTime, 5);
    assert.equal(video.paused, false);
    assert.equal(video.playCalls, 1);
  } finally {
    await player.dispose();
  }
});

test("a stalled third seek retries inside the existing Safari buffer", async (t) => {
  const { player, video, starts, errors, fillBuffer } = createRemuxFixture(t);
  try {
    await fillBuffer();
    t.mock.timers.enable({ apis: ["setTimeout"] });

    for (const target of [10, 20]) {
      const seek = player.seek(target);
      video.finishSeek();
      await seek;
      assert.equal(video.currentTime, target);
    }

    const seek = player.seek(30);
    // Safari can show the target frame and report enough data while its seek is still pending.
    video.readyState = 4;
    assert.equal(video.seeking, true);
    await Promise.resolve();
    // The seek flag can clear without a completion event or playback advancing.
    video.seeking = false;
    t.mock.timers.tick(750);

    assert.ok(video.currentTime > 30 && video.currentTime < 30.1);
    video.finishSeek();
    await seek;
    t.mock.timers.tick(3000);

    assert.equal(player.snapshot().seekPath, "buffer");
    assert.equal(starts.length, 1);
    assert.equal(video.paused, false);
    assert.deepEqual(errors, []);
  } finally {
    await player.dispose();
  }
});

test("a buffered seek that cannot settle reopens the same source at the requested position", async (t) => {
  const { player, video, url, starts, errors, fillBuffer } = createRemuxFixture(t);
  try {
    await fillBuffer();
    t.mock.timers.enable({ apis: ["setTimeout"] });

    const seek = player.seek(10);
    player.pause();
    t.mock.timers.tick(3000);
    await seek;

    assert.deepEqual(starts, [
      { url, time: 0 },
      { url, time: 10 }
    ]);
    assert.equal(player.snapshot().sourceRestartReason, "buffered-seek-timeout");
    assert.equal(video.paused, true);
    assert.deepEqual(errors, []);
  } finally {
    await player.dispose();
  }
});

test("the Safari retry stays on the original side of a buffer gap", async (t) => {
  const { player, video, starts, fillBuffer } = createRemuxFixture(t);
  try {
    await fillBuffer();
    player.pause();
    video.buffered = {
      length: 2,
      start: (i) => [0, 20.04][i],
      end: (i) => [20.02, 140][i]
    };
    t.mock.timers.enable({ apis: ["setTimeout"] });

    const seek = player.seek(19.99);
    t.mock.timers.tick(750);
    assert.ok(video.currentTime >= 19.9 && video.currentTime < 19.99);
    video.finishSeek(2);
    await seek;

    assert.equal(starts.length, 1);
    assert.equal(video.paused, true);
  } finally {
    await player.dispose();
  }
});

test("a worker failure keeps the original error name without logging its message", async (t) => {
  const warnings = [];
  t.mock.method(console, "warn", (...args) => warnings.push(args));
  const { player, errors, getWorker, fillBuffer } = createRemuxFixture(t);
  try {
    await fillBuffer();
    player.pause();
    getWorker().emit({
      type: "error",
      reason: "EncodingError: private source detail",
      name: "EncodingError"
    });
    await waitFor(() => errors.length > 0);
    const failure = warnings.find(([label]) => label === "[ClientRemux] failure");
    assert.ok(failure, "the remux failure was logged");
    const facts = JSON.parse(failure[1]);
    assert.equal(facts.errorName, "EncodingError");
    assert.equal(JSON.stringify(facts).includes("private source detail"), false);
  } finally {
    await player.dispose();
  }
});

test("superseding a buffered seek preserves the latest target and the paused state", async (t) => {
  const { player, video, starts, errors, fillBuffer } = createRemuxFixture(t);
  try {
    await fillBuffer();
    player.pause();

    const first = player.seek(8);
    const second = player.seek(12);
    await first;
    video.finishSeek(2);
    await second;

    assert.equal(video.currentTime, 12);
    assert.equal(video.paused, true);
    assert.equal(video.playCalls, 1);
    assert.equal(starts.length, 1);
    assert.deepEqual(errors, []);
  } finally {
    await player.dispose();
  }
});
