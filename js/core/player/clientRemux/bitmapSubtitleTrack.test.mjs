import assert from "node:assert/strict";
import test from "node:test";
import {
  bitmapSubtitleFormat,
  bitmapSubtitleLayout,
  isBitmapSubtitleCodec,
  mergeBitmapBlockSpans
} from "./bitmapSubtitleTrack.js";

test("only PGS is rebuilt from Matroska blocks", () => {
  assert.equal(isBitmapSubtitleCodec("S_HDMV/PGS"), true);
  assert.equal(isBitmapSubtitleCodec("S_VOBSUB"), true);
  assert.equal(isBitmapSubtitleCodec("S_TEXT/UTF8"), false);
  assert.equal(bitmapSubtitleFormat("S_HDMV/PGS"), "pgs");
  assert.equal(bitmapSubtitleFormat("s_vobsub"), null);
});

test("nearby block spans are merged and their payloads kept", () => {
  const spans = mergeBitmapBlockSpans(
    [
      { offset: 100, size: 10 },
      { offset: 120, size: 5 },
      { offset: 10_000, size: 4 }
    ],
    100
  );
  assert.equal(spans.length, 2);
  assert.deepEqual(spans[0], {
    start: 100,
    end: 125,
    parts: [
      { offset: 100, size: 10 },
      { offset: 120, size: 5 }
    ]
  });
  assert.equal(spans[1].start, 10_000);
});

test("invalid spans are dropped instead of producing empty reads", () => {
  const spans = mergeBitmapBlockSpans([
    { offset: 5, size: 0 },
    { offset: "x", size: 4 },
    { offset: 9, size: 3 }
  ]);
  assert.equal(spans.length, 1);
  assert.deepEqual(spans[0].parts, [{ offset: 9, size: 3 }]);
});

test("PGS coordinates map onto the letterboxed video rectangle", () => {
  const layout = bitmapSubtitleLayout({
    screenWidth: 1920,
    screenHeight: 1080,
    videoWidth: 1920,
    videoHeight: 1080,
    elementWidth: 1000,
    elementHeight: 1000
  });
  assert.ok(layout);
  assert.ok(Math.abs(layout.width - 1000) < 1e-6);
  assert.ok(Math.abs(layout.height - 562.5) < 1e-6);
  assert.ok(Math.abs(layout.top - 218.75) < 1e-6);
  assert.ok(Math.abs(layout.scaleX - 1000 / 1920) < 1e-9);
  assert.equal(bitmapSubtitleLayout({}), null);
});
