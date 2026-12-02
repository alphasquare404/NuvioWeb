import assert from "node:assert/strict";
import test from "node:test";
import { PlayerController } from "./playerController.js";
import { TrackingScrobbleService } from "../../data/repository/trackingScrobbleService.js";

const context = { itemId: "tt0133093", itemType: "movie", title: "The Matrix" };

test("hiding the page saves progress without ending playback scrobble", (t) => {
  const handlers = new Map();
  const listen = (name, handler) => handlers.set(name, handler);
  const video = { paused: false };
  globalThis.document = {
    visibilityState: "hidden",
    getElementById: () => video,
    addEventListener: listen
  };
  globalThis.window = { addEventListener: listen };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
  });
  const calls = [];
  const controller = {
    video,
    bindVideoElement() {},
    flushCurrentProgress: (options) => calls.push(["save", options]),
    scrobbleTerminalReport: () => calls.push(["terminal"])
  };

  PlayerController.init.call(controller);
  handlers.get("visibilitychange")();
  assert.deepEqual(calls, [["save", { forceCloudSync: true }]]);

  handlers.get("pagehide")();
  assert.deepEqual(calls.slice(1), [["save", { forceCloudSync: true }], ["terminal"]]);
});

function controllerAt(positionMs, durationMs, overrides = {}) {
  return {
    createProgressContext: () => context,
    getRecordedProgressSnapshot: () => ({ positionMs, durationMs }),
    getCurrentTimeSeconds: () => positionMs / 1000,
    getDurationSeconds: () => durationMs / 1000,
    shouldSuppressOfflineProgress: () => false,
    playbackEndedNaturally: false,
    externalProgressHandoff: null,
    ...overrides
  };
}

function captureTerminalReports(run) {
  const originalReport = TrackingScrobbleService.report;
  const originalComplete = TrackingScrobbleService.complete;
  const calls = [];
  TrackingScrobbleService.report = (value) => {
    calls.push({ action: "report", value });
    return true;
  };
  TrackingScrobbleService.complete = (value) => {
    calls.push({ action: "complete", value });
    return true;
  };
  try {
    run();
  } finally {
    TrackingScrobbleService.report = originalReport;
    TrackingScrobbleService.complete = originalComplete;
  }
  return calls;
}

test("leaving during the last minutes closes the provider scrobble session", () => {
  // The reported failure: Nuvio records the title as watched and drops the
  // Continue Watching card, while the provider keeps showing it as scrobbling
  // until the session expires. A stop is the only message that ends a session.
  const calls = captureTerminalReports(() =>
    PlayerController.scrobbleTerminalReport.call(controllerAt(950_000, 1_000_000))
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "complete");
  assert.equal(calls[0].value.progressPercent, 100);
  assert.equal(calls[0].value.positionMs, 1_000_000);
  assert.equal(calls[0].value.durationMs, 1_000_000);
});

test("leaving mid-way still records where the viewer got to", () => {
  const calls = captureTerminalReports(() =>
    PlayerController.scrobbleTerminalReport.call(controllerAt(850_000, 1_000_000))
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "report");
  assert.equal(calls[0].value.progressPercent, 85);
});

test("leaving mid-way preserves resolved tracker IDs for an addon title", () => {
  const controller = controllerAt(500_000, 1_000_000, {
    createProgressContext: PlayerController.createProgressContext,
    currentItemId: "addon:movie123",
    currentItemType: "movie",
    currentTrackingIds: { imdbId: "tt0133093", tmdbId: 603 }
  });
  const [call] = captureTerminalReports(() =>
    PlayerController.scrobbleTerminalReport.call(controller)
  );
  assert.equal(call.value.imdbId, "tt0133093");
  assert.equal(call.value.tmdbId, 603);
  assert.equal(call.value.progressPercent, 50);
});

test("the natural end is not reported a second time by teardown", () => {
  const calls = captureTerminalReports(() =>
    PlayerController.scrobbleTerminalReport.call(
      controllerAt(1_000_000, 1_000_000, { playbackEndedNaturally: true })
    )
  );
  assert.equal(calls.length, 0);
});

test("an external player's session is left to its own final report", () => {
  const calls = captureTerminalReports(() =>
    PlayerController.scrobbleTerminalReport.call(
      controllerAt(950_000, 1_000_000, { externalProgressHandoff: { completed: false } })
    )
  );
  assert.equal(calls.length, 0);
});

test("offline playback with progress suppression reports nothing", () => {
  const calls = captureTerminalReports(() =>
    PlayerController.scrobbleTerminalReport.call(
      controllerAt(950_000, 1_000_000, { shouldSuppressOfflineProgress: () => true })
    )
  );
  assert.equal(calls.length, 0);
});
