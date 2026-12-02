import assert from "node:assert/strict";
import test from "node:test";
import { createPlaybackMetrics, rangeAhead } from "./playbackMetrics.mjs";

test("playback log separates received bytes, active download time and produced media time", () => {
  const log = [];
  let now = 0;
  const mib = 1024 ** 2;
  const network = { size: 50 * mib, bytes: 0, sourceUrl: "excluded" };
  let position = 10;
  let fragment = 12;
  const sample = createPlaybackMetrics(
    "remux",
    () => ({
      network,
      position,
      counts: { outputBytes: network.bytes / 2 },
      markers: { processedThroughS: fragment },
      player: { decodedAheadS: null }
    }),
    { now: () => now, log: (_label, entry) => log.push(entry) }
  );
  now = 4000;
  sample();
  assert.equal(log.length, 0);
  now = 5000;
  Object.assign(network, { bytes: 10 * mib, rangeBusyMs: 2000 });
  sample();
  assert.equal(log[0].download.mibPerS, 2);
  assert.equal(log[0].download.mibPerActiveRangeS, 5);
  assert.equal(log[0].processing.outputMiBPerS, 1);
  assert.equal(log[0].processing.mediaSPerS, null);
  assert.equal(log[0].player.decodedAheadS, null);
  assert.equal(JSON.stringify(log).includes("excluded"), false);
  now += 10000;
  position += 10;
  fragment += 14;
  sample();
  assert.equal(log[1].processing.mediaSPerS, 1.4);
  assert.equal(log[1].player.playbackSPerS, 1);
  sample("seek", 40);
  now += 10000;
  position = 50;
  fragment = 53;
  sample();
  assert.equal(log[2].targetS, 40);
  assert.equal(log[3].player.playbackSPerS, null);
  assert.equal(log[3].processing.mediaSPerS, null);
});

test("buffer ahead stops at the next gap", () => {
  assert.equal(
    rangeAhead(
      [
        [5, 10],
        [20, 30]
      ],
      8
    ),
    2
  );
  assert.equal(
    rangeAhead(
      [
        [5, 10],
        [20, 30]
      ],
      12
    ),
    0
  );
  assert.equal(rangeAhead([[5.01, 10]], 5), 5);
});
