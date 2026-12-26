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

test("embedded ASS windows are published to libass intact and cleared through the same channel", async () => {
  const messages = [];
  const scripts = [];
  const decoded = [];
  const worker = { postMessage: (message) => messages.push(message), terminate() {} };
  let time = 100;
  const reader = createEmbeddedSubtitles({
    video: { paused: true },
    getTime: () => time,
    onTracks() {},
    onStatus() {},
    onAssScript: (script) => scripts.push(script),
    onDecodedCues: (cues) => decoded.push(cues),
    makeTransport: () => worker
  });
  try {
    reader.setSource("https://media.example/ass.mkv");
    const sourceId = messages[0].sourceId;
    const receive = (data) => worker.onmessage({ data: { sourceId, ...data } });
    await receive({
      type: "tracks",
      tracks: [
        {
          id: 4,
          codec: "S_TEXT/ASS",
          language: "eng",
          supported: true,
          assHeader: `[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nStyle: Signs,FOT-Chiaro Std B,68,&H00FFFFFF,&H000000FF,&H00181818,&H00000000,-1,0,0,0,100,100,0,0,1,3,0,8,50,10,30,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`
        }
      ]
    });
    assert.equal(reader.select(4), true);
    const request = messages.at(-1);
    assert.equal(request.type, "window");
    assert.equal(request.ahead, 30);
    assert.equal(request.behind, 10);
    await receive({
      type: "window",
      requestId: request.requestId,
      result: {
        from: 98,
        to: 125,
        stats: {},
        cues: [
          {
            start: 100,
            end: 104,
            text: "Opening sign",
            ass: "1,1,Signs,,0,0,0,fx,{\\an5\\pos(960,240)\\fad(120,80)\\t(0,600,\\fscx120\\fscy120)}Opening sign"
          }
        ]
      }
    });
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0].trackId, 4);
    assert.equal(scripts[0].codec, "S_TEXT/ASS");
    assert.match(scripts[0].content, /Style: Signs,FOT-Chiaro Std B,68/);
    assert.match(
      scripts[0].content,
      /^Dialogue: 1,0:01:40\.00,0:01:44\.00,Signs,,0,0,0,fx,\{\\an5\\pos\(960,240\)\\fad\(120,80\)\\t\(0,600,\\fscx120\\fscy120\)\}Opening sign$/m
    );
    assert.ok(decoded.every((entries) => entries.length === 0));
    assert.equal(reader.snapshot().state, "showing");

    assert.equal(reader.select(null), true);
    assert.equal(scripts.at(-1), null);
  } finally {
    reader.destroy();
  }
});

test("embedded ASS fonts are loaded before the first draw and delivered once", async () => {
  const messages = [];
  const scripts = [];
  const worker = { postMessage: (message) => messages.push(message), terminate() {} };
  const fontBytes = Uint8Array.of(0, 1, 2, 3, 4, 5, 6, 7);
  const reader = createEmbeddedSubtitles({
    video: { paused: true },
    getTime: () => 60,
    onTracks() {},
    onStatus() {},
    onAssScript: (script) => scripts.push(script),
    onDecodedCues() {},
    makeTransport: () => worker
  });
  try {
    reader.setSource("https://media.example/ass.mkv");
    const sourceId = messages[0].sourceId;
    const receive = (data) => worker.onmessage({ data: { sourceId, ...data } });
    await receive({
      type: "tracks",
      fontAttachments: [{ name: "Signs.ttf", mime: "application/x-truetype-font", size: 8 }],
      tracks: [
        {
          id: 4,
          codec: "S_TEXT/ASS",
          supported: true,
          assHeader: `[Script Info]\nScriptType: v4.00+\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`
        }
      ]
    });
    assert.equal(reader.select(4), true);
    assert.equal(messages.at(-1).type, "fonts");
    assert.equal(messages.filter((message) => message.type === "window").length, 0);
    const fontRequest = messages.at(-1);
    await receive({
      type: "fonts",
      requestId: fontRequest.requestId,
      result: [{ name: "Signs.ttf", mime: "application/x-truetype-font", bytes: fontBytes }]
    });
    const windowRequest = messages.at(-1);
    assert.equal(windowRequest.type, "window");
    assert.equal(windowRequest.ahead, 30);
    assert.equal(windowRequest.behind, 10);
    await receive({
      type: "window",
      requestId: windowRequest.requestId,
      result: {
        from: 58,
        to: 85,
        stats: {},
        cues: [{ start: 60, end: 62, text: "Sign", ass: "0,0,Signs,,0,0,0,,{\\an5}Sign" }]
      }
    });
    assert.equal(scripts.at(-1).fonts.length, 1);
    assert.equal(scripts.at(-1).fonts[0], fontBytes);

    reader.seek(90);
    assert.equal(scripts.at(-1), null);
    const nextWindow = messages.at(-1);
    assert.equal(nextWindow.type, "window");
    await receive({
      type: "window",
      requestId: nextWindow.requestId,
      result: { from: 88, to: 115, stats: {}, cues: [] }
    });
    assert.deepEqual(scripts.at(-1).fonts, []);
  } finally {
    reader.destroy();
  }
});

test("a failed embedded font read still reaches the ASS track", async () => {
  const messages = [];
  const scripts = [];
  const worker = { postMessage: (message) => messages.push(message), terminate() {} };
  const reader = createEmbeddedSubtitles({
    video: { paused: true },
    getTime: () => 20,
    onTracks() {},
    onStatus() {},
    onAssScript: (script) => scripts.push(script),
    onDecodedCues() {},
    makeTransport: () => worker
  });
  try {
    reader.setSource("https://media.example/ass.mkv");
    const sourceId = messages[0].sourceId;
    const receive = (data) => worker.onmessage({ data: { sourceId, ...data } });
    await receive({
      type: "tracks",
      fontAttachments: [{ name: "Signs.ttf", mime: "font/ttf", size: 8 }],
      tracks: [{ id: 4, codec: "S_TEXT/ASS", supported: true, assHeader: "" }]
    });
    assert.equal(reader.select(4), true);
    const fontRequest = messages.at(-1);
    assert.equal(fontRequest.type, "fonts");
    await receive({
      type: "error",
      requestId: fontRequest.requestId,
      reason: "subtitle-font-budget"
    });
    assert.equal(messages.at(-1).type, "window");
    assert.equal(scripts.length, 0);
  } finally {
    reader.destroy();
  }
});

test("ASS tracks keep the wide window when libass rendering is disabled", async () => {
  const messages = [];
  const worker = { postMessage: (message) => messages.push(message), terminate() {} };
  const reader = createEmbeddedSubtitles({
    video: { paused: true },
    getTime: () => 20,
    onTracks() {},
    onStatus() {},
    onDecodedCues() {},
    makeTransport: () => worker
  });
  try {
    reader.setSource("https://media.example/ass-text.mkv");
    const sourceId = messages[0].sourceId;
    const receive = (data) => worker.onmessage({ data: { sourceId, ...data } });
    await receive({
      type: "tracks",
      tracks: [{ id: 4, codec: "S_TEXT/ASS", supported: true }]
    });
    assert.equal(reader.select(4), true);
    const request = messages.at(-1);
    assert.equal(request.type, "window");
    assert.equal(request.ahead, 30);
    assert.equal(request.behind, 10);
  } finally {
    reader.destroy();
  }
});

test("a normal embedded text window still uses the cue path when an ASS callback exists", async () => {
  const messages = [];
  const scripts = [];
  const decoded = [];
  const worker = { postMessage: (message) => messages.push(message), terminate() {} };
  const reader = createEmbeddedSubtitles({
    video: { paused: true },
    getTime: () => 20,
    onTracks() {},
    onStatus() {},
    onAssScript: (script) => scripts.push(script),
    onDecodedCues: (cues) => decoded.push(cues),
    makeTransport: () => worker
  });
  try {
    reader.setSource("https://media.example/text.mkv");
    const sourceId = messages[0].sourceId;
    const receive = (data) => worker.onmessage({ data: { sourceId, ...data } });
    await receive({
      type: "tracks",
      tracks: [{ id: 5, codec: "S_TEXT/UTF8", supported: true }]
    });
    assert.equal(reader.select(5), true);
    const request = messages.at(-1);
    assert.equal(request.ahead, undefined);
    assert.equal(request.behind, undefined);
    await receive({
      type: "window",
      requestId: request.requestId,
      result: { from: 18, to: 45, stats: {}, cues: [{ start: 20, end: 22, text: "Plain" }] }
    });
    assert.equal(decoded.at(-1)[0].text, "Plain");
    assert.deepEqual(scripts, []);
  } finally {
    reader.destroy();
  }
});

test("subtitle open receives the shared raw-source cache id", () => {
  const messages = [];
  const worker = {
    postMessage: (message) => messages.push(message),
    terminate() {}
  };
  const reader = createEmbeddedSubtitles({
    video: { paused: true },
    getTime: () => 0,
    onTracks() {},
    onStatus() {},
    makeTransport: () => worker
  });
  try {
    reader.setSource("https://media.example/movie.mkv", { sourceCacheId: "remux-source-test" });
    assert.equal(messages[0].sourceCacheId, "remux-source-test");
    reader.setSourceCache("remux-source-replacement");
    assert.equal(messages.at(-1).type, "source-cache");
    assert.equal(messages.at(-1).sourceCacheId, "remux-source-replacement");
  } finally {
    reader.destroy();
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
