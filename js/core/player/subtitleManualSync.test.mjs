import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateSubtitleManualSyncDelayMs,
  formatSubtitleManualSyncTimestamp,
  nearestSubtitleManualSyncCueIndex,
  selectSubtitleManualSyncCues,
  SUBTITLE_MANUAL_SYNC_MAX_CUES
} from "./subtitleManualSync.js";

function cue(startMs, text = "") {
  return { startMs, endMs: startMs + 1500, text };
}

test("delay is the gap between the heard line and the cue start, less reaction time", () => {
  assert.equal(calculateSubtitleManualSyncDelayMs(10000, 5000), 4700);
  assert.equal(calculateSubtitleManualSyncDelayMs(5000, 10000), -5300);
  assert.equal(calculateSubtitleManualSyncDelayMs(NaN, 1000), 0);
  assert.equal(calculateSubtitleManualSyncDelayMs(1000, NaN), 0);
});

test("a missed press cannot push the delay past the allowed range", () => {
  assert.equal(calculateSubtitleManualSyncDelayMs(600000, 0), 180000);
  assert.equal(calculateSubtitleManualSyncDelayMs(0, 600000), -180000);
  assert.equal(calculateSubtitleManualSyncDelayMs(600000, 0, { maxMs: 60000 }), 60000);
});

test("cues are taken around the captured moment, nearest line first", () => {
  const cues = [cue(1000), cue(11000), cue(21000), cue(31000), cue(41000)];
  const windowed = selectSubtitleManualSyncCues(cues, 22000, { marginMs: 15000 });
  assert.deepEqual(
    windowed.map((entry) => entry.startMs),
    [11000, 21000, 31000]
  );
  assert.equal(nearestSubtitleManualSyncCueIndex(windowed, 22500), 1);
});

test("a capture far from every line still shows the nearest lines", () => {
  const cues = [cue(1000), cue(2000)];
  const windowed = selectSubtitleManualSyncCues(cues, 10 * 60 * 1000);
  assert.deepEqual(
    windowed.map((entry) => entry.startMs),
    [1000, 2000]
  );
});

test("the list is capped so a long file cannot flood the dialog", () => {
  const cues = Array.from({ length: 200 }, (_, index) => cue(index * 1000));
  const windowed = selectSubtitleManualSyncCues(cues, 100000, {
    marginMs: 600000,
    maxCues: SUBTITLE_MANUAL_SYNC_MAX_CUES
  });
  assert.equal(windowed.length, SUBTITLE_MANUAL_SYNC_MAX_CUES);
  assert.ok(windowed.some((entry) => entry.startMs === 100000));
});

test("timestamps read as clock positions", () => {
  assert.equal(formatSubtitleManualSyncTimestamp(65000), "01:05");
  assert.equal(formatSubtitleManualSyncTimestamp(3665000), "1:01:05");
  assert.equal(formatSubtitleManualSyncTimestamp(-5), "00:00");
});
