import assert from "node:assert/strict";
import test from "node:test";
import { reportAutoPlaySelection } from "../streams/streamAutoResolve.js";
import {
  clearPlaybackTrace,
  playbackTraceEntries,
  traceCandidate,
  tracePlayback
} from "../util/playbackTrace.js";
import { createPlaybackMetrics } from "./clientRemux/playbackMetrics.mjs";

test("routine playback diagnostics require opt-in while selection failures still warn", (t) => {
  const previousDebug = globalThis.__NUVIO_PLAYBACK_STARTUP_DEBUG__;
  t.after(() => {
    clearPlaybackTrace();
    if (previousDebug === undefined) delete globalThis.__NUVIO_PLAYBACK_STARTUP_DEBUG__;
    else globalThis.__NUVIO_PLAYBACK_STARTUP_DEBUG__ = previousDebug;
  });
  const warnings = t.mock.method(console, "warn", () => {});
  const readMetrics = t.mock.fn(() => ({ position: 10 }));
  const candidate = { id: "source", addonName: "Test Addon" };
  const selection = { reason: "selected", selected: candidate };

  globalThis.__NUVIO_PLAYBACK_STARTUP_DEBUG__ = false;
  assert.deepEqual(traceCandidate(candidate), {});
  tracePlayback("startup-presented");
  createPlaybackMetrics("remux", readMetrics)("seek", 10);
  reportAutoPlaySelection("detail", selection);
  assert.equal(playbackTraceEntries().length, 0);
  assert.equal(readMetrics.mock.callCount(), 0);
  assert.equal(warnings.mock.callCount(), 0);

  reportAutoPlaySelection("detail", { reason: "timeout" });
  assert.match(warnings.mock.calls[0].arguments[0], /"reason":"timeout"/);
  warnings.mock.resetCalls();

  globalThis.__NUVIO_PLAYBACK_STARTUP_DEBUG__ = true;
  tracePlayback("startup-presented", traceCandidate(candidate));
  createPlaybackMetrics("remux", readMetrics)("seek", 10);
  reportAutoPlaySelection("detail", selection);
  assert.equal(playbackTraceEntries().at(-1).event, "startup-presented");
  assert.equal(readMetrics.mock.callCount(), 1);
  assert.equal(warnings.mock.callCount(), 3);
  assert.match(warnings.mock.calls[0].arguments[0], /^\[Trace\] startup-presented/);
  assert.equal(warnings.mock.calls[1].arguments[0], "[Playback metrics]");
  assert.match(warnings.mock.calls[2].arguments[0], /^\[AutoPlay\] .*"reason":"selected"/);
});
