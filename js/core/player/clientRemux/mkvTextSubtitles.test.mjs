import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { MkvTextSubtitles } from "./mkvTextSubtitles.mjs";

const bytes = await readFile(new URL("../fixtures/ass-style-sample.mkv", import.meta.url));

async function openReader() {
  const reader = new MkvTextSubtitles({
    url: "https://fixture.invalid/ass-style-sample.mkv",
    stats: { size: bytes.length },
    fetcher: async (_url, options) => {
      const [, start, end] = new Headers(options.headers).get("range").match(/bytes=(\d+)-(\d+)/);
      const from = Number(start);
      const to = Number(end);
      return new Response(bytes.subarray(from, to + 1), {
        status: 206,
        headers: {
          "Content-Range": `bytes ${from}-${to}/${bytes.length}`,
          "Content-Length": to - from + 1
        }
      });
    }
  });
  return { reader, tracks: await reader.open(new AbortController().signal) };
}

test("prefetched subtitle ranges serve reads without another transport request", async () => {
  const source = new Uint8Array(2 * 1024 * 1024);
  for (let i = 0; i < source.length; i++) source[i] = i & 255;
  const requested = [];
  const reader = new MkvTextSubtitles({
    url: "https://fixture.invalid/dense.mkv",
    stats: { size: source.length },
    fetcher: async (_url, options) => {
      if (options.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { "Content-Length": source.length, "Accept-Ranges": "bytes" }
        });
      }
      const [, start, end] = new Headers(options.headers).get("range").match(/bytes=(\d+)-(\d+)/);
      const from = Number(start);
      const to = Number(end);
      requested.push(to - from + 1);
      return new Response(source.subarray(from, to + 1), {
        status: 206,
        headers: {
          "Content-Range": `bytes ${from}-${to}/${source.length}`,
          "Content-Length": to - from + 1
        }
      });
    }
  });
  reader.readStart = 0;
  await reader.prefetchRanges([{ start: 900_000, end: 900_300 }], new AbortController().signal);
  assert.deepEqual(requested, [300]);
  const value = await reader.bytes(900_005, 4, new AbortController().signal);
  assert.deepEqual(
    [...value],
    [source[900_005], source[900_006], source[900_007], source[900_008]]
  );
  assert.equal(value.buffer.byteLength, 4);
  assert.deepEqual(requested, [300], "covered reads must not issue another request");
  await reader.bytes(2_000_000, 1, new AbortController().signal);
  assert.equal(requested.length, 2, "uncovered reads still fall back to page reads");
});

function elementSize(value) {
  let width = 1;
  while (value >= 2 ** (7 * width) - 1) width++;
  const out = Buffer.alloc(width);
  let n = value;
  for (let i = width - 1; i >= 0; i--) {
    out[i] = n % 256;
    n = Math.floor(n / 256);
  }
  out[0] |= 1 << (8 - width);
  return out;
}
function element(hex, content) {
  const body = Buffer.isBuffer(content) ? content : Buffer.concat(content);
  return Buffer.concat([Buffer.from(hex, "hex"), elementSize(body.length), body]);
}
function unsigned(value) {
  const out = [];
  let n = value;
  do {
    out.unshift(n % 256);
    n = Math.floor(n / 256);
  } while (n > 0);
  return Buffer.from(out);
}
function simpleSubtitleBlock(track, relative, text) {
  const header = Buffer.alloc(4);
  header[0] = 0x80 | track;
  header.writeInt16BE(relative, 1);
  header[3] = 0;
  return element("a3", Buffer.concat([header, Buffer.from(text)]));
}
function subtitleFixture() {
  const tracks = element("1654ae6b", [
    element("ae", [
      element("d7", unsigned(2)),
      element("83", unsigned(17)),
      element("86", Buffer.from("S_TEXT/ASS"))
    ])
  ]);
  const clusters = [
    element("1f43b675", [
      element("e7", unsigned(1000)),
      simpleSubtitleBlock(2, 0, "1,0,Default,,0,0,0,,First")
    ]),
    element("1f43b675", [
      element("e7", unsigned(2000)),
      simpleSubtitleBlock(2, 0, "2,0,Default,,0,0,0,,Second")
    ])
  ];
  return element("18538067", [tracks, ...clusters]);
}
async function openSubtitleFixture() {
  const bytes = subtitleFixture();
  const reader = new MkvTextSubtitles({
    url: "https://fixture.invalid/durationless.mkv",
    stats: { size: bytes.length },
    fetcher: async (_url, options) => {
      const [, start, end] = new Headers(options.headers).get("range").match(/bytes=(\d+)-(\d+)/);
      const from = Number(start),
        to = Number(end);
      return new Response(bytes.subarray(from, to + 1), {
        status: 206,
        headers: {
          "Content-Range": `bytes ${from}-${to}/${bytes.length}`,
          "Content-Length": to - from + 1
        }
      });
    }
  });
  return { reader, tracks: await reader.open(new AbortController().signal) };
}

test("subtitle blocks without a duration last until the next cue in sequential mode", async () => {
  const { reader, tracks } = await openSubtitleFixture();
  const track = tracks.find((entry) => entry.id === 2);
  assert.ok(track);
  const window = await reader.window(track.id, 1, { ahead: 5, behind: 2 });
  assert.equal(reader.stats.subtitleIndexMethod, "sequential");
  assert.deepEqual(
    window.cues.map((cue) => [cue.start, cue.end, cue.text]),
    [
      [1, 2, "First"],
      [2, 7, "Second"]
    ]
  );
});

async function openLargeAssHeaderFixture() {
  const style =
    "Style: Default,Arial,24,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1\n";
  const header = `[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\n${style.repeat(2600)}\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  assert.ok(header.length > 256 * 1024);
  const bytes = element("18538067", [
    element("1654ae6b", [
      element("ae", [
        element("d7", unsigned(2)),
        element("83", unsigned(17)),
        element("86", Buffer.from("S_TEXT/ASS")),
        element("63a2", Buffer.from(header))
      ])
    ]),
    element("1f43b675", [element("e7", unsigned(1000))])
  ]);
  const reader = new MkvTextSubtitles({
    url: "https://fixture.invalid/large-ass-header.mkv",
    stats: { size: bytes.length },
    fetcher: async (_url, options) => {
      const [, start, end] = new Headers(options.headers).get("range").match(/bytes=(\d+)-(\d+)/);
      const from = Number(start);
      const to = Number(end);
      return new Response(bytes.subarray(from, to + 1), {
        status: 206,
        headers: {
          "Content-Range": `bytes ${from}-${to}/${bytes.length}`,
          "Content-Length": to - from + 1
        }
      });
    }
  });
  return { reader, header, tracks: await reader.open(new AbortController().signal) };
}

test("large ASS style headers are preserved instead of silently dropped", async () => {
  const { reader, header, tracks } = await openLargeAssHeaderFixture();
  try {
    const track = tracks.find((entry) => entry.codec === "S_TEXT/ASS");
    assert.ok(track);
    assert.equal(track.assHeader.length, header.length);
    assert.match(track.assHeader, /\[V4\+ Styles\]/);
  } finally {
    reader.stats = {};
  }
});

function attachedFont(name, data) {
  return element("61a7", [
    element("466e", Buffer.from(name)),
    element("4660", Buffer.from("font/ttf")),
    element("465c", data)
  ]);
}

async function openFontFixture() {
  const files = [
    { name: "alpha.ttf", bytes: Buffer.alloc(48 * 1024, 0x11) },
    { name: "beta.ttf", bytes: Buffer.alloc(64 * 1024, 0x22) },
    { name: "gamma.ttf", bytes: Buffer.alloc(80 * 1024, 0x33) }
  ];
  const bytes = element("18538067", [
    element("1654ae6b", []),
    element(
      "1941a469",
      files.map((file) => attachedFont(file.name, file.bytes))
    ),
    element("1f43b675", [element("e7", unsigned(1000))])
  ]);
  const requests = [];
  const reader = new MkvTextSubtitles({
    url: "https://fixture.invalid/fonts.mkv",
    stats: { size: bytes.length },
    fetcher: async (_url, options) => {
      const [, start, end] = new Headers(options.headers).get("range").match(/bytes=(\d+)-(\d+)/);
      requests.push([Number(start), Number(end)]);
      const from = Number(start);
      const to = Number(end);
      return new Response(bytes.subarray(from, to + 1), {
        status: 206,
        headers: {
          "Content-Range": `bytes ${from}-${to}/${bytes.length}`,
          "Content-Length": to - from + 1
        }
      });
    }
  });
  return { reader, files, requests, tracks: await reader.open(new AbortController().signal) };
}

test("font attachments reuse pages already read while opening the MKV", async () => {
  const { reader, files, requests } = await openFontFixture();
  try {
    requests.length = 0;
    const fonts = await reader.readFontAttachments(new AbortController().signal);
    assert.equal(requests.length, 0);
    assert.deepEqual(
      fonts.map((font) => [font.name, font.mime, font.bytes.length]),
      files.map((file) => [file.name, "font/ttf", file.bytes.length])
    );
    fonts.forEach((font, index) => {
      assert.deepEqual(font.bytes, new Uint8Array(files[index].bytes));
    });
  } finally {
    reader.stats = {};
  }
});

test("adjacent font attachments are fetched in one range when their pages are not cached", async () => {
  const { reader, files, requests } = await openFontFixture();
  try {
    reader.pages.clear();
    requests.length = 0;
    const fonts = await reader.readFontAttachments(new AbortController().signal);
    assert.equal(requests.length, 1);
    assert.deepEqual(
      fonts.map((font) => [font.name, font.mime, font.bytes.length]),
      files.map((file) => [file.name, "font/ttf", file.bytes.length])
    );
    fonts.forEach((font, index) => {
      assert.deepEqual(font.bytes, new Uint8Array(files[index].bytes));
    });
  } finally {
    reader.stats = {};
  }
});

test("Matroska ASS tracks carry their style header and raw styled events", async () => {
  const { reader, tracks } = await openReader();
  try {
    const track = tracks.find((entry) => entry.codec === "S_TEXT/ASS");
    assert.ok(track);
    assert.match(track.assHeader, /\[V4\+ Styles\]/);
    assert.match(track.assHeader, /Style: Default,Gandhi Sans,75/);
    assert.match(track.assHeader, /\[Events\]/);

    const fonts = await reader.readFontAttachments(new AbortController().signal);
    assert.equal(fonts.length, 1);
    assert.equal(fonts[0].name, "fixture-font.ttf");
    assert.equal(fonts[0].mime, "font/ttf");
    assert.equal(new TextDecoder().decode(fonts[0].bytes), "NuvioWeb ASS fixture font bytes");

    const window = await reader.window(track.id, 1.2, { ahead: 25, behind: 10 });
    const styled = window.cues.find((cue) => /Opening sign/.test(cue.ass || ""));
    assert.ok(styled, "the raw ASS packet survives subtitle extraction");
    assert.match(
      styled.ass,
      /^1,1,Signs,,0,0,0,fx,\{\\an5\\pos\(960,240\)\\fad\(120,80\)\\t\(0,600,\\fscx120\\fscy120\)\}Opening sign$/
    );
    assert.equal(styled.text, "Opening sign");

    const dialogue = window.cues.find((cue) => /Styled, with commas/.test(cue.ass || ""));
    assert.ok(dialogue);
    assert.match(dialogue.ass, /\{\\i1\}Styled, with commas\{\\i0\}\\NSecond line$/);
    assert.equal(dialogue.text, "Styled, with commas\nSecond line");
  } finally {
    reader.stats = {};
  }
});
