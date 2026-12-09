import assert from "node:assert/strict";
import test from "node:test";
import { thumbnailLookupSeconds } from "./seekThumbnailTiming.js";

test("thumbnail lookup keeps the requested second instead of a coarse grid", () => {
  // It used to floor to 5 s buckets, so a hover at 12.34 showed the frame at 10 s.
  assert.equal(thumbnailLookupSeconds(12.34), 12.34);
  assert.equal(thumbnailLookupSeconds(17.9), 17.9);
  assert.equal(thumbnailLookupSeconds(5), 5);
});

test("a missing or negative time is the start of the stream", () => {
  assert.equal(thumbnailLookupSeconds(0), 0);
  assert.equal(thumbnailLookupSeconds(-4), 0);
  assert.equal(thumbnailLookupSeconds(NaN), 0);
  assert.equal(thumbnailLookupSeconds(undefined), 0);
  assert.equal(thumbnailLookupSeconds("13.5"), 13.5);
});
