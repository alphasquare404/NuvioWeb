import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./playerScreen.js", import.meta.url), "utf8");
const start = source.indexOf("  async retryOfflineLocalPlayback(");
assert.ok(start >= 0, "offline local fallback method should exist");
const end = source.indexOf("\n  },", start);
assert.ok(end > start, "offline local fallback method should have a complete body");
const method = source.slice(start, end + 5);

function offlineContext(plan) {
  return {
    offlineObjectUrl: "blob:offline-local",
    offlineSourceFile: new Blob(["source"]),
    offlineLocalPlan: plan,
    offlineLocalRecoveryInFlight: false,
    hasPresentedPlaybackFrame: false,
    playerBackNavigationInProgress: false,
    activePlaybackUrl: "blob:offline-local",
    params: { playbackPlan: plan },
    calls: [],
    lastPlaybackErrorAt: 0,
    traceSourceStartup() {},
    clearStartupError() {},
    async playStreamByUrl(url, options) {
      this.calls.push({ url, options });
    }
  };
}

function retry(plan, canDecode = true, canRemux = true) {
  const methods = new Function(
    "canUseDecodePlayback",
    "clientRemuxAvailable",
    "return ({" + method + "});"
  )(
    () => canDecode,
    () => canRemux
  );
  return methods.retryOfflineLocalPlayback;
}

test("converted native startup can fall back to remux or decode once", async () => {
  const context = offlineContext({ method: "direct" });
  context.params.playbackPlan = null;
  assert.equal(await retry(null).call(context), true);
  assert.equal(context.offlineLocalPlan.method, "remux");
  assert.equal(context.params.playbackPlan.sourceUrl, context.offlineObjectUrl);
  const decode = offlineContext({ method: "direct" });
  decode.params.playbackPlan = null;
  assert.equal(await retry(null, true, false).call(decode), true);
  assert.equal(decode._forceOfflineDecode, true);
  assert.equal(await retry(null).call(decode), false);
  const missing = offlineContext({ method: "direct" });
  missing.params.playbackPlan = null;
  missing.offlineSourceFile = null;
  assert.equal(await retry(null).call(missing), true);
  assert.equal(missing._forceOfflineDecode, true);
});

test("local remux failure retries the same stored file through full transcode", async () => {
  const plan = {
    sourceUrl: "blob:offline-local",
    route: "client",
    method: "remux",
    delivery: "mse",
    audioIndex: 0
  };
  const context = offlineContext(plan);
  assert.equal(await retry(plan).call(context, { reason: "output-codecs-unsupported" }), true);
  assert.equal(context.params.playbackPlan.method, "transcode");
  assert.equal(context.offlineLocalPlan.method, "transcode");
  assert.equal(context.calls.length, 1);
  assert.equal(context.calls[0].url, "blob:offline-local");
});

test("a failed local transcode finally retries through the built-in decoder", async () => {
  const plan = {
    sourceUrl: "blob:offline-local",
    route: "client",
    method: "transcode",
    delivery: "mse",
    audioIndex: 0
  };
  const context = offlineContext(plan);
  assert.equal(await retry(plan).call(context, { reason: "transcode-failed" }), true);
  assert.equal(context.params.playbackPlan, null);
  assert.equal(context.offlineLocalPlan, null);
  assert.equal(context._forceOfflineDecode, true);
  assert.equal(context.calls.length, 1);
});

test("no further local route is invented when decode is unavailable or already exhausted", async () => {
  const plan = {
    sourceUrl: "blob:offline-local",
    route: "client",
    method: "transcode",
    delivery: "mse",
    audioIndex: 0
  };
  const canDecode = offlineContext(plan);
  assert.equal(await retry(plan, false).call(canDecode, {}), false);
  const exhausted = offlineContext(plan);
  exhausted.offlineLocalPlan = null;
  assert.equal(await retry(plan).call(exhausted, {}), false);
  assert.equal(canDecode.calls.length + exhausted.calls.length, 0);
});
