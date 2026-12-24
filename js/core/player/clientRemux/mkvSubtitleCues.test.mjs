import test from "node:test";
import assert from "node:assert/strict";
import { MkvTextSubtitles } from "./mkvTextSubtitles.mjs";
import { coalesceCueRanges, MkvSubtitleCues, CUE_LIMITS } from "./mkvSubtitleCues.mjs";

function size(value) {
  let width = 1;
  while (value >= 2 ** (7 * width) - 1) width++;
  const bytes = Buffer.alloc(width);
  let n = value;
  for (let i = width - 1; i >= 0; i--) {
    bytes[i] = n % 256;
    n = Math.floor(n / 256);
  }
  bytes[0] |= 1 << (8 - width);
  return bytes;
}
function element(hex, content) {
  const body = Buffer.isBuffer(content) ? content : Buffer.concat(content);
  return Buffer.concat([Buffer.from(hex, "hex"), size(body.length), body]);
}
function reader(bytes) {
  const r = new MkvTextSubtitles({
    url: "https://fixture.invalid/movie.mkv",
    stats: { size: bytes.length },
    fetcher: async (_url, opts) => {
      const [, a, b] = new Headers(opts.headers).get("range").match(/bytes=(\d+)-(\d+)/);
      return new Response(bytes.subarray(+a, +b + 1), {
        status: 206,
        headers: {
          "Content-Range": `bytes ${a}-${b}/${bytes.length}`,
          "Content-Length": +b - +a + 1
        }
      });
    }
  });
  Object.assign(r, {
    elements: 0,
    readStart: 0,
    segmentStart: 0,
    end: bytes.length,
    tracks: [{ id: 3, supported: true, delay: 0 }]
  });
  const index = new MkvSubtitleCues(r);
  index.locate(0);
  return { r, index };
}
test("dense multilingual cue catalogs remain readable beyond 200k elements", async () => {
  const otherTrack = element("bb", [
    element("b3", Buffer.from([1])),
    element("b7", [element("f7", Buffer.from([4]))])
  ]);
  const selected = element("bb", [
    element("b3", Buffer.from([1])),
    element("b7", [
      element("f7", Buffer.from([3])),
      element("f1", Buffer.from([1])),
      element("f0", Buffer.from([1])),
      element("b2", Buffer.from([20]))
    ])
  ]);
  const bytes = element("1c53bb6b", [...Array(60000).fill(otherTrack), selected]);
  assert.ok(bytes.length < CUE_LIMITS.cueIndexBytes);
  const { r, index } = reader(bytes);
  await index.load(undefined, 3);
  assert.equal(index.reason, null);
  assert.equal(index.records, 1);
  assert.ok(r.stats.subtitleCueIndexElements > 200000);
});
test("oversized cue catalogs still fall back within the byte limit", async () => {
  const { index } = reader(element("1c53bb6b", Buffer.alloc(CUE_LIMITS.cueIndexBytes)));
  await index.load(undefined, 3);
  assert.equal(index.reason, "subtitle-cues-byte-budget");
  assert.equal(index.records, 0);
});

test("AutoSync timing remains readable and a Cues entry without duration stays resolvable", async () => {
  const timingOnlyPoint = element("bb", [
    element("b3", Buffer.from([42])),
    element("b7", [
      element("f7", Buffer.from([3])),
      element("f1", Buffer.from([1])),
      element("f0", Buffer.from([1]))
    ])
  ]);
  const { index } = reader(element("1c53bb6b", [timingOnlyPoint]));

  assert.deepEqual(await index.timeline(3), [{ startMs: 42, durationMs: null }]);
  await index.load(undefined, 3);
  assert.equal(index.availability(3), null);
  assert.equal(index.records, 1);
  assert.ok(
    Number.isNaN(index.data[2]),
    "playback keeps the duration unknown until it reads the block"
  );
});

test("cue prefetch coalesces the smallest gaps and respects the byte budget", () => {
  const spans = [
    { start: 0, end: 10 },
    { start: 20, end: 30 },
    { start: 100, end: 110 },
    { start: 1000, end: 1010 }
  ];
  assert.deepEqual(coalesceCueRanges(spans, { requests: 3 }), [
    { start: 0, end: 30 },
    { start: 100, end: 110 },
    { start: 1000, end: 1010 }
  ]);
  assert.deepEqual(coalesceCueRanges(spans, { requests: 2, bytes: 100 }), [
    { start: 0, end: 30 },
    { start: 100, end: 110 },
    { start: 1000, end: 1010 }
  ]);
  assert.deepEqual(coalesceCueRanges(spans, { requests: 2, bytes: 200 }), [
    { start: 0, end: 110 },
    { start: 1000, end: 1010 }
  ]);
  assert.deepEqual(
    coalesceCueRanges([
      { start: 10, end: 20 },
      { start: 0, end: 15 }
    ]),
    [{ start: 0, end: 20 }]
  );
});

test("a Cues entry without duration is only a candidate while its start is recent", () => {
  const index = new MkvSubtitleCues({});
  index.records = 2;
  index.data = new Float64Array([4, 90, NaN, 0, 0, 90, 4, 20, NaN, 0, 0, 20]);
  assert.deepEqual(index.candidates(4, 100, 120), [0]);
  assert.deepEqual(index.candidates(4, 200, 220), []);
});
