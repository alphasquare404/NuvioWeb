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
