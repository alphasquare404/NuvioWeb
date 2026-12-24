import test from "node:test";
import assert from "node:assert/strict";
import { CacheIndex } from "./cacheIndex.mjs";
import { MAX_MEDIA_FRAGMENT_BYTES } from "./bufferBudget.mjs";

function mediaEntry(bytes, id) {
  return {
    id,
    runId: "run",
    kind: "media",
    bytes,
    seq: 0,
    timing: {
      video: [[0, 10]],
      audio: [[0, 10]],
      randomAccessPoints: [0],
      reorderGuardSeconds: 0
    }
  };
}

test("media cache accepts long-GOP fragments up to the output fragment limit", () => {
  const cache = new CacheIndex();
  for (const bytes of [33 * 1024 * 1024, 64 * 1024 * 1024, MAX_MEDIA_FRAGMENT_BYTES]) {
    const entry = cache.descriptor(mediaEntry(bytes, `long-${bytes}`));
    assert.equal(entry.bytes, bytes);
  }
  assert.throws(
    () => cache.descriptor(mediaEntry(MAX_MEDIA_FRAGMENT_BYTES + 1, "too-large")),
    /cache-entry-invalid/
  );
});
