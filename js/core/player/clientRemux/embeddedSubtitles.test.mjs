import assert from "node:assert/strict";
import { test } from "node:test";
import { createEmbeddedSubtitles } from "./embeddedSubtitles.mjs";

function preparationFixture() {
  const messages = [],
    rendered = [];
  const worker = { postMessage: (m) => messages.push(m), terminate() {} };
  let time = 60;
  const reader = createEmbeddedSubtitles({
    video: { paused: true },
    getTime: () => time,
    onTracks() {},
    onStatus() {},
    onDecodedCues: (cues) => rendered.push(cues),
    makeTransport: () => worker
  });
  reader.setSource("https://media.example/movie.mkv");
  const sourceId = messages[0].sourceId;
  const receive = (data) => worker.onmessage({ data: { sourceId, ...data } });
  receive({ type: "tracks", tracks: [{ id: 3, supported: true }] });
  rendered.length = 0;
  return {
    reader,
    messages,
    rendered,
    receive,
    seek: (value) => {
      time = value;
    },
    window: { from: 58, to: 85, cues: [{ start: 60, end: 63, text: "Ready" }], stats: {} }
  };
}

test("preparation leaves addon rendering untouched and selection uses prepared cues without another read", async () => {
  const f = preparationFixture();
  try {
    const ready = f.reader.prepare(3);
    const request = f.messages.at(-1);
    await f.receive({ type: "window", requestId: request.requestId, result: f.window });
    assert.equal(await ready, true);
    assert.deepEqual(f.rendered, []);
    assert.equal(f.reader.tracks()[0].selected, false);
    f.reader.select(3);
    assert.equal(f.rendered.at(-1)[0].text, "Ready");
    assert.equal(f.messages.filter((m) => m.type === "window").length, 1);
  } finally {
    f.reader.destroy();
  }
});

test("failed preparation, cancellation and source disposal never publish stale cues", async () => {
  for (const mode of ["error", "off", "dispose"]) {
    const f = preparationFixture();
    try {
      const ready = f.reader.prepare(3);
      const request = f.messages.at(-1);
      if (mode === "error")
        await f.receive({
          type: "error",
          requestId: request.requestId,
          reason: "subtitle-scan-budget"
        });
      else if (mode === "off") f.reader.select(null);
      else f.reader.dispose();
      assert.equal(await ready, false);
      await f.receive({ type: "window", requestId: request.requestId, result: f.window });
      assert.ok(f.rendered.every((cues) => cues.length === 0));
    } finally {
      f.reader.destroy();
    }
  }
});

test("a seek outside the prepared window prevents automatic handoff", async () => {
  const f = preparationFixture();
  try {
    const ready = f.reader.prepare(3);
    const request = f.messages.at(-1);
    f.seek(600);
    await f.receive({ type: "window", requestId: request.requestId, result: f.window });
    assert.equal(await ready, false);
    assert.deepEqual(f.rendered, []);
  } finally {
    f.reader.destroy();
  }
});

test("a timing reference never renders built-in cues and can be interrupted by track selection", async () => {
  const f = preparationFixture();
  try {
    const timeline = f.reader.readTimeline((tracks) => tracks[0].id);
    const request = f.messages.at(-1);
    assert.equal(request.type, "timeline");
    const referenceCues = [{ startMs: 1900, durationMs: 1000 }];
    await f.receive({ type: "timeline", requestId: request.requestId, result: referenceCues });
    assert.deepEqual(await timeline, { trackId: 3, cues: referenceCues });
    assert.deepEqual(f.rendered, []);

    const interrupted = f.reader.readTimeline((tracks) => tracks[0].id);
    const interruptedRequest = f.messages.at(-1);
    f.reader.select(3);
    const windowRequest = f.messages.at(-1);
    assert.equal(windowRequest.type, "window");
    assert.equal(await interrupted, null);
    await f.receive({
      type: "timeline",
      requestId: interruptedRequest.requestId,
      result: referenceCues
    });
    await f.receive({ type: "window", requestId: windowRequest.requestId, result: f.window });
    assert.equal(f.rendered.at(-1)[0].text, "Ready");
  } finally {
    f.reader.destroy();
  }
});

test("subtitle worker can resolve a source and keeps stale cues cleared after None", async () => {
  const messages = [];
  const cues = [];
  const worker = {
    postMessage: (message) => messages.push(message),
    terminate() {}
  };
  let resolve;
  const reader = createEmbeddedSubtitles({
    video: { paused: true },
    getTime: () => 20,
    onTracks() {},
    onStatus() {},
    onDecodedCues: (entries) => cues.push(entries),
    makeTransport: () => worker,
    resolveSource: (url, signal) => {
      assert.equal(url, "https://addon.example/resolve");
      assert.equal(signal.aborted, false);
      return new Promise((done) => {
        resolve = done;
      });
    }
  });
  try {
    reader.setSource("https://addon.example/resolve");
    const { sourceId, canResolveSource } = messages[0];
    assert.equal(canResolveSource, true);
    const result = worker.onmessage({
      data: {
        type: "resolve-source",
        url: "https://addon.example/resolve",
        sourceId,
        id: 1
      }
    });
    resolve("https://media.example/file.mkv");
    await result;
    assert.equal(messages.at(-1).value, "https://media.example/file.mkv");
    await worker.onmessage({
      data: {
        type: "tracks",
        sourceId,
        tracks: [{ id: 2, supported: true, language: "ind" }]
      }
    });
    assert.equal(reader.tracks()[0].language, "ind");
    assert.equal(reader.select(2), true);
    const { requestId } = messages.at(-1);
    assert.equal(reader.select(null), true);
    await worker.onmessage({
      data: {
        type: "window",
        sourceId,
        requestId,
        result: { cues: [{ start: 19, end: 21, text: "stale" }] }
      }
    });
    assert.deepEqual(cues.at(-1), []);
  } finally {
    reader.destroy();
  }
});
