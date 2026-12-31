import assert from "node:assert/strict";
import test from "node:test";
import {
  isConfirmedSeriesFinale,
  shouldOfferEndRating,
  PausableCountdown
} from "./playerEndRatingRules.js";

test("only terminal regular finales with matching episode are confirmed", () => {
  const meta = { status: "Ended", last_episode_to_air: { season_number: 3, episode_number: 8 } };
  assert.equal(isConfirmedSeriesFinale(meta, 3, 8), true);
  assert.equal(isConfirmedSeriesFinale(meta, 3, 7), false);
  assert.equal(isConfirmedSeriesFinale({ ...meta, status: "Returning Series" }, 3, 8), false);
  assert.equal(
    isConfirmedSeriesFinale({ status: "Ended", videos: [{ season: 0, episode: 1 }] }, 0, 1),
    false
  );
  assert.equal(
    isConfirmedSeriesFinale(
      {
        status: "Canceled",
        videos: [
          { season: 1, episode: 9 },
          { season: 2, episode: 1 }
        ]
      },
      2,
      1
    ),
    true
  );
});

test("credits wait for post credits and ignore ambiguous or early chapters", () => {
  const intervals = [
    { type: "movie-credits", startTime: 100, endTime: 120 },
    { type: "movie-credits", startTime: 700, endTime: 800 },
    { type: "post-credits", startTime: 850, endTime: 920 }
  ];
  assert.equal(shouldOfferEndRating({ position: 900, duration: 1000, intervals }), false);
  assert.equal(shouldOfferEndRating({ position: 920, duration: 1000, intervals }), true);
  assert.equal(
    shouldOfferEndRating({
      position: 800,
      duration: 1000,
      intervals: [{ type: "outro", title: "Credits Scene", startTime: 700, endTime: 800 }]
    }),
    false
  );
  assert.equal(
    shouldOfferEndRating({
      position: 990,
      duration: 1000,
      intervals: [{ type: "post-credits", startTime: 980, endTime: 1100 }]
    }),
    false
  );
  assert.equal(shouldOfferEndRating({ position: 1000, duration: 1000, intervals }), true);
  assert.equal(
    shouldOfferEndRating({
      position: 1000,
      duration: 1000,
      intervals: [
        { type: "movie-credits", startTime: 700, endTime: 800 },
        { type: "post-credits", startTime: 850, endTime: 1100 }
      ]
    }),
    true
  );
  assert.equal(shouldOfferEndRating({ position: 990, duration: 1000 }), true);
  assert.equal(shouldOfferEndRating({ position: 900, duration: 1000 }), false);
});

test("countdown preserves remaining time across pause and cancellation wakes waiters", async () => {
  let now = 0;
  const timer = new PausableCountdown(3000, () => now);
  now = 1000;
  timer.pause();
  now = 10000;
  assert.equal(timer.remainingMs(), 2000);
  const waiting = timer.wait();
  timer.resume();
  now = 11000;
  assert.equal(timer.remainingMs(), 1000);
  timer.cancel();
  assert.equal(await waiting, false);
});

test("cancelling inside a paused countdown tick wakes immediately", async () => {
  const timer = new PausableCountdown(3000);
  timer.pause();
  assert.equal(await timer.wait(() => timer.cancel()), false);
  assert.equal(timer.waiters.size, 0);
});

test("explicit next promotes the active launch and wakes a paused countdown", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("./playerScreen.js", import.meta.url), "utf8");
  const method = source.match(/ {2}async playNextEpisode\([\s\S]*?\n {2}\},/)?.[0];
  assert.ok(method);
  const play = new Function("return ({" + method + "}).playNextEpisode")();
  const timer = new PausableCountdown(3000);
  timer.pause();
  let launches = 0;
  const pending = timer.wait();
  const screen = {
    nextEpisodeLaunchPromise: pending,
    endRatingCountdown: timer,
    endRatingGrace: null,
    endRatingInteractionToken: 0,
    endRatingCard: { update() {} },
    performNextEpisodeLaunch() {
      launches++;
    }
  };
  assert.equal(await play.call(screen, { userInitiated: true }), false);
  assert.equal(screen.endRatingLaunchPromoted, true);
  assert.equal(screen.endRatingOffered, true);
  assert.equal(launches, 0);
});

test("cancel next launch wakes a paused countdown", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("./playerScreen.js", import.meta.url), "utf8");
  const method = source.match(/ {2}cancelNextEpisodeLaunch\([\s\S]*?\n {2}\},/)?.[0];
  assert.ok(method);
  const cancel = new Function("return ({" + method + "}).cancelNextEpisodeLaunch")();
  const timer = new PausableCountdown(3000);
  timer.pause();
  const pending = timer.wait();
  const screen = {
    endRatingCountdown: timer,
    renderNextEpisodeCard() {},
    resetNextEpisodeLaunchPresentation() {}
  };
  cancel.call(screen);
  assert.equal(await pending, false);
  assert.equal(screen.nextEpisodeLaunching, false);
});

test("paused playback keeps an eligible rating and allows normal pause UI otherwise", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("./playerScreen.js", import.meta.url), "utf8");
  const extract = (name) => {
    const match = source.match(new RegExp(` {2}${name}\\([^]*?\\n {2}\\},`))?.[0];
    assert.ok(match);
    return match;
  };
  const settings = { showEndRatingCard: true, pauseOverlayEnabled: true };
  const playerSettings = { get: () => settings };
  const methods = new Function(
    "PlayerSettingsStore",
    "Environment",
    "TrackingRatings",
    "PlayerController",
    "shouldOfferEndRating",
    "mapChaptersToSkipIntervals",
    "ratingMediaReference",
    "return ({" + extract("syncEndRating") + extract("canShowPauseOverlay") + "})"
  )(
    playerSettings,
    { isBrowser: () => true },
    { source: () => "trakt", current: () => ({ provider: "trakt", rating: null }) },
    { video: {} },
    shouldOfferEndRating,
    () => [],
    () => ({})
  );
  const card = {
    element: { hidden: true },
    update(state) {
      this.element.hidden = !state;
    }
  };
  const screen = {
    ...methods,
    paused: true,
    hasPresentedPlaybackFrame: true,
    container: { querySelector: () => ({}) },
    endRatingCard: card,
    isExternalFrameMode: () => false,
    isDialogOpen: () => false,
    isStartupErrorVisible: () => false,
    isNextEpisodeCardVisible: () => false,
    buildPlaybackIdentityContext: () => ({ itemType: "movie" }),
    getPlaybackDurationSeconds: () => 1000,
    getPlaybackCurrentSeconds: () => 995,
    getProbeChapters: () => [],
    syncEndRatingCard: () => card.update({})
  };
  screen.syncEndRating();
  assert.equal(card.element.hidden, false);
  assert.equal(screen.canShowPauseOverlay(), false);
  screen.getPlaybackCurrentSeconds = () => 500;
  screen.syncEndRating();
  assert.equal(card.element.hidden, true);
  assert.equal(screen.canShowPauseOverlay(), true);
});
