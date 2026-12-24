import test from "node:test";
import assert from "node:assert/strict";
import {
  shouldThrottleAhead,
  playbackBufferLimits,
  BufferBudget,
  MAX_MEDIA_FRAGMENT_BYTES,
  MAX_PLAYBACK_COMPRESSED_BYTES
} from "./bufferBudget.mjs";
test("the byte ledger releases groups fully evicted by the browser", () => {
  const budget = new BufferBudget();
  budget.reserve(3000);
  budget.append(3000, 10, true, 0);
  budget.reserve(5000);
  budget.append(5000, 20, true, 10);
  budget.reconcileBuffered([[12, 20]]);
  assert.equal(budget.heldBytes, 5000);
});
test("a playing decoder that needs more future data can fill beyond the normal time window", () => {
  let buffered = 0,
    readyState = 2,
    appends = 0;
  while (readyState < 3 && appends < 40) {
    if (shouldThrottleAhead({ aheadSeconds: buffered, readyState, paused: false })) break;
    buffered += 4;
    appends++;
    if (buffered >= 128) readyState = 3;
  }
  assert.equal(readyState, 3);
  assert.equal(buffered, 128);
  assert.equal(shouldThrottleAhead({ aheadSeconds: buffered, readyState, paused: false }), true);
});
test("paused playback and a ready decoder aim for two minutes ahead", () => {
  assert.equal(shouldThrottleAhead({ aheadSeconds: 120, readyState: 2, paused: true }), true);
  assert.equal(shouldThrottleAhead({ aheadSeconds: 120, readyState: 3, paused: false }), true);
  assert.equal(shouldThrottleAhead({ aheadSeconds: 119, readyState: 4, paused: false }), false);
  assert.equal(
    shouldThrottleAhead({ aheadSeconds: 48, readyState: 4, paused: false, limitSeconds: 48 }),
    true
  );
});

test("a ready decoder can fill beyond two minutes when the app uses only its byte budget", () => {
  const facts = { aheadSeconds: 180, readyState: 4, paused: true };
  assert.equal(shouldThrottleAhead({ ...facts, limitSeconds: Infinity }), false);
  assert.equal(shouldThrottleAhead({ ...facts, limitSeconds: 140 }), true);
});

test("large buffer budgets require the browser to report sufficient device memory", () => {
  const mib = 1024 * 1024;
  for (const memory of [undefined, 2, 4, Infinity]) {
    assert.deepEqual(playbackBufferLimits(memory), {
      baseBytes: 50 * mib,
      maxBytes: Math.max(100 * mib, 2 * MAX_MEDIA_FRAGMENT_BYTES + 64 * 1024)
    });
  }
  assert.deepEqual(playbackBufferLimits(8), { baseBytes: 300 * mib, maxBytes: 300 * mib });
  assert.deepEqual(playbackBufferLimits(16), { baseBytes: 400 * mib, maxBytes: 400 * mib });
  const budget = new BufferBudget(playbackBufferLimits(16));
  for (let index = 1; index <= 8; index++) {
    budget.reserve(50 * mib);
    budget.append(50 * mib, index * 10, true);
  }
  assert.throws(() => budget.reserve(1), /compressed-byte-budget/);
});

test("a low-memory budget can admit one long-GOP media fragment", () => {
  const mib = 1024 * 1024,
    limits = playbackBufferLimits(undefined),
    budget = new BufferBudget(limits),
    fragmentBytes = 64 * mib;
  const plan = budget.plan(fragmentBytes, 0);
  assert.equal(plan.bytePressure, false);
  assert.ok(budget.limitBytes >= 2 * fragmentBytes + 64 * 1024);
  assert.ok(budget.limitBytes <= limits.maxBytes);
  assert.throws(
    () => budget.plan(MAX_MEDIA_FRAGMENT_BYTES + 1, 0),
    /output-write-exceeds-buffer-budget/
  );
  budget.reserve(fragmentBytes);
  budget.append(fragmentBytes, 10, true);
  assert.equal(budget.heldBytes, fragmentBytes);
});

test("readiness buffering still refuses output that exceeds the hard compressed-byte budget", () => {
  const unit = 25 * 1024 * 1024,
    budget = new BufferBudget({ maxBytes: MAX_PLAYBACK_COMPRESSED_BYTES });
  budget.reserve(unit);
  budget.append(unit, 20, true);
  budget.reserve(unit);
  budget.append(unit, 40, true);
  assert.equal(shouldThrottleAhead({ aheadSeconds: 130, readyState: 2, paused: false }), false);
  assert.equal(budget.plan(8 * 1024 * 1024, 0).bytePressure, true);
  assert.throws(() => budget.reserve(8 * 1024 * 1024), /compressed-byte-budget/);
  assert.ok(budget.heldBytes <= budget.limitBytes);
  assert.ok(budget.limitBytes <= MAX_PLAYBACK_COMPRESSED_BYTES);
});

test("byte pressure alone preserves 30 seconds of Remux history", () => {
  const mib = 1024 * 1024;
  const budget = new BufferBudget();
  budget.reserve(25 * mib);
  budget.append(25 * mib, 12, true, 0);
  budget.reserve(25 * mib);
  budget.append(25 * mib, 36, true, 12);
  const plan = budget.plan(mib, 35);
  assert.equal(plan.bytePressure, true);
  assert.equal(plan.trimBefore, 5);
  assert.equal(budget.trimPoint(plan.trimBefore), 0);
});

test("observed MMS stop blocks feeding even before canplay; bootstrap and renewed demand are allowed", async () => {
  const { isManagedBufferBlocked: blocked } = await import("./bufferBudget.mjs");
  assert.equal(
    blocked({ signalSeen: true, allowed: false, seekApplied: true, hasBufferedData: true }),
    true
  );
  assert.equal(
    blocked({ signalSeen: false, allowed: false, seekApplied: true, hasBufferedData: true }),
    false
  );
  assert.equal(
    blocked({ signalSeen: true, allowed: true, seekApplied: true, hasBufferedData: true }),
    false
  );
  assert.equal(
    blocked({ signalSeen: true, allowed: false, seekApplied: false, hasBufferedData: true }),
    false
  );
  assert.equal(
    blocked({ signalSeen: true, allowed: false, seekApplied: true, hasBufferedData: false }),
    false
  );
});
