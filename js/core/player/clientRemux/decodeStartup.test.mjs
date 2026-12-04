import assert from "node:assert/strict";
import test from "node:test";
import { decodeStartupDecision } from "./decodeStartup.mjs";

const startup = {
  hasPicture: true,
  hasAudio: true,
  ahead: 0.04,
  remaining: 60,
  rate: 1,
  waitedMs: 0
};

test("Decode Only gathers a playable reserve before releasing the clock", () => {
  assert.equal(decodeStartupDecision(startup), null);
  assert.equal(decodeStartupDecision({ ...startup, ahead: 2 }), "target-buffered");
  assert.equal(decodeStartupDecision({ ...startup, ahead: 2, rate: 1.5 }), null);
  assert.equal(
    decodeStartupDecision({ ...startup, ahead: 0.4, remaining: 0.4 }),
    "target-buffered"
  );
});

test("Decode Only starts with the reserve available under the device budget or deadline", () => {
  assert.equal(decodeStartupDecision({ ...startup, pictureBudgetReached: true }), "memory-budget");
  assert.equal(decodeStartupDecision({ ...startup, waitedMs: 1500 }), "startup-fill-deadline");
  assert.equal(decodeStartupDecision({ ...startup, hasAudio: false, waitedMs: 1500 }), null);
  assert.equal(
    decodeStartupDecision({ ...startup, hasPicture: false, pictureBudgetReached: true }),
    null
  );
});
