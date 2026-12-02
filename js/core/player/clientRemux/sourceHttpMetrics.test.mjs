import assert from "node:assert/strict";
import test from "node:test";
import { createSourceHttpMetrics, retryAfterMs } from "./sourceHttpMetrics.mjs";

test("request and response windows expire independently of the most recent 429 details", () => {
  const meter = createSourceHttpMetrics({ log: () => {} });
  meter.record({ type: "request", at: 1000, torBoxCdn: true });
  meter.record({ type: "request", at: 2999, torBoxCdn: true, head: true });
  meter.record({
    type: "response",
    at: 3000,
    torBoxCdn: true,
    rateLimited: true,
    retryAfterMs: 12000
  });
  meter.record({ type: "request", at: 61000, torBoxCdn: false });
  const window = meter.snapshot(61000);
  assert.equal(window.sourceFetchesLast60s, 2);
  assert.equal(window.sourceHeadFetchesLast60s, 1);
  assert.equal(window.torBoxCdnRequestsLast60s, 1);
  assert.equal(window.responses429Last60s, 1);
  assert.equal(window.last429RetryAfterMs, 12000);
  const later = meter.snapshot(63000);
  assert.equal(later.sourceFetchesLast60s, 1);
  assert.equal(later.torBoxCdnRequestsLast60s, 0);
  assert.equal(later.responses429Last60s, 0);
  assert.equal(later.last429AgoMs, 60000);
  assert.equal(later.last429RetryAfterMs, 12000);
});

test("Retry-After accepts seconds and HTTP dates and reports unavailable headers as null", () => {
  const now = Date.UTC(2026, 11, 2, 12);
  assert.equal(retryAfterMs(new Headers({ "Retry-After": "6" }), now), 6000);
  assert.equal(
    retryAfterMs(new Headers({ "Retry-After": new Date(now + 5000).toUTCString() }), now),
    5000
  );
  assert.equal(retryAfterMs(new Headers(), now), null);
  assert.equal(retryAfterMs(new Headers({ "Retry-After": "malformed" }), now), null);
});
