import assert from "node:assert/strict";
import test from "node:test";
import { PartyClock } from "./partyClock.js";

function fakeClock() {
  let now = 0;
  return {
    monotonicMs: () => now,
    wallClockMs: () => 10_000 + now,
    advance(ms) {
      now += ms;
    }
  };
}

test("the party clock keeps the sample with the shortest round trip", () => {
  const fake = fakeClock();
  const clock = new PartyClock(fake);
  assert.equal(clock.isSynced, false);

  clock.addSample(1_000_000, 0);
  // 200 ms round trip: the server time is anchored half way through it.
  fake.advance(200);
  clock.addSample(1_000_210, 0);
  assert.equal(clock.isSynced, true);
  fake.advance(100);
  assert.equal(clock.nowMs(), 1_000_300);

  // A slower sample must not replace the better anchor.
  const before = clock.nowMs();
  fake.advance(50);
  clock.addSample(9_999_999, 0);
  assert.ok(Math.abs(clock.nowMs() - (before + 50)) <= 1);

  clock.reset();
  assert.equal(clock.isSynced, false);
  assert.equal(clock.nowMs(), 10_350);
});

test("a clock without a sample falls back to the wall clock", () => {
  const fake = fakeClock();
  const clock = new PartyClock(fake);
  fake.advance(1234);
  assert.equal(clock.nowMs(), 10_000 + 1234);
  assert.equal(clock.elapsedSince(1000), 234);
});
