import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldShowNextEpisodeCard } from "./playerNextEpisodeRules.js";

const shows = (positionSeconds, skipIntervals, extra = {}) =>
  shouldShowNextEpisodeCard({ positionSeconds, durationSeconds: 1200, skipIntervals, ...extra });
const beyondEnd = { type: "outro", startTime: 2847, endTime: 2900 };

test("an outro marker past the end of the file falls back to the threshold", () => {
  assert.equal(shows(1180, [beyondEnd]), false);
  assert.equal(shows(1190, [beyondEnd]), true);
  const minutes = { thresholdMode: "MINUTES_BEFORE_END", thresholdMinutesBeforeEnd: 2 };
  assert.equal(shows(1070, [beyondEnd], minutes), false);
  assert.equal(shows(1085, [beyondEnd], minutes), true);
});

test("an outro marker inside the file still decides when the card appears", () => {
  const outro = { type: "outro", startTime: 1150, endTime: 1200 };
  assert.equal(shows(1149, [outro, beyondEnd]), false);
  assert.equal(shows(1150, [outro, beyondEnd]), true);
});
