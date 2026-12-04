import assert from "node:assert/strict";
import test from "node:test";
import { decodePlaybackWindow, decodeStarvedTrack } from "./decodePlaybackWindow.mjs";

const picture = (timestamp, duration = 0.04) => ({ timestamp, duration });

test("queued pictures behind the clock still mean Decode Only is waiting on video", () => {
  const job = {
    start: 0,
    lastDrawn: picture(170.96),
    pictures: Array.from({ length: 6 }, (_, index) => ({
      sample: picture(171 + index * 0.04)
    })),
    audioUntil: 177.09,
    sounds: []
  };
  const window = decodePlaybackWindow(job, 0, 600, true);
  assert.equal(decodeStarvedTrack(177.72, window), "video");
  assert.ok(Math.abs(window.end - 171.24) < 0.001);
});

test("audio and video each limit playback only while their tracks are active", () => {
  const job = {
    start: 10,
    lastDrawn: picture(11, 0.16),
    pictures: [],
    audioUntil: 11.02,
    sounds: [{ chunk: { timestamp: 11.02, duration: 0.08 } }]
  };
  const window = decodePlaybackWindow(job, 1, 70, true);
  assert.equal(decodeStarvedTrack(10.11, window), null);
  assert.equal(decodeStarvedTrack(10.15, window), "audio");

  const silent = decodePlaybackWindow(job, 1, 70, false);
  assert.equal(decodeStarvedTrack(10.15, silent), null);
  assert.equal(decodeStarvedTrack(10.25, silent), "video");

  const ended = decodePlaybackWindow({ ...job, videoDone: true }, 1, 70, true);
  assert.equal(ended.videoEnd, 70);
  assert.equal(decodeStarvedTrack(10.25, ended), "audio");
});
