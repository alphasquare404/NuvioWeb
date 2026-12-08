// Regression guards for the watch party player engine. These cover the behaviours
// that upstream (NuvioTVSmart playerParty) protects and that a DOM-event based
// publish path can silently break:
//   - joining from the panel must not throw,
//   - the drift nudge and remote rate applies must never be published as the
//     party's playback rate (that compounds the rate for everyone),
//   - a member watching another title must not publish into the party,
//   - a failed player is not steered by the sync tick,
//   - a locked member cannot drag the party with a seek (Android ownSeekTarget),
//   - a party-applied seek never echoes back, but a real user seek still publishes.
import assert from "node:assert/strict";
import test from "node:test";
import { PartyRepository } from "../../../core/party/partyRepository.js";
import { createPlayerPartyMethods } from "./playerParty.js";
import { mediaKeyOf } from "../../../core/party/partyModels.js";
import { partyMediaParams } from "../party/partyNavigation.js";

const KEY = "movie|tt1||";
const NOW = 1_000_000;

const originalRepository = {
  getState: PartyRepository.getState,
  getPlayback: PartyRepository.getPlayback,
  nowMs: PartyRepository.nowMs,
  publishPlayback: PartyRepository.publishPlayback,
  publishMedia: PartyRepository.publishMedia,
  shareStream: PartyRepository.shareStream,
  setLocalStatus: PartyRepository.setLocalStatus,
  join: PartyRepository.join
};

function party(overrides = {}) {
  return {
    id: "p1",
    code: "AB23CD",
    memberId: "m2",
    hostMemberId: "m1",
    maxMembers: 8,
    hostOnly: false,
    sharing: false,
    mediaKey: KEY,
    media: {
      type: "movie",
      meta_type: "movie",
      meta_id: "tt1",
      video_id: "tt1",
      title: "Film",
      season: null,
      episode: null
    },
    members: [
      { id: "m1", display_name: "Host" },
      { id: "m2", display_name: "Guest" }
    ],
    presence: {},
    ...overrides
  };
}

function playbackOf(overrides = {}) {
  return {
    seq: 2,
    member_id: "m1",
    paused: false,
    position_ms: 10_000,
    rate: 1,
    at: NOW,
    media_key: KEY,
    waiting: false,
    ...overrides
  };
}

function createHarness({ partyState, playback, position = 10_000, videoPaused = false } = {}) {
  const published = [];
  const statuses = [];
  const seeks = [];
  // `position` is in milliseconds, like the party state; the player API is seconds.
  let positionMs = position;
  const PlayerController = {
    video: {
      paused: videoPaused,
      playbackRate: 1,
      pause() {
        this.paused = true;
      },
      play() {
        this.paused = false;
      }
    }
  };
  PartyRepository.getState = () => ({ party: partyState, busy: false });
  PartyRepository.getPlayback = () => playback;
  PartyRepository.nowMs = () => NOW;
  PartyRepository.publishPlayback = (paused, positionMs, rate) =>
    published.push({ paused, positionMs, rate });
  PartyRepository.publishMedia = async () => {};
  PartyRepository.shareStream = () => {};
  PartyRepository.setLocalStatus = (status) => statuses.push(status);

  const methods = createPlayerPartyMethods({
    t: (_key, _params, fallback) => String(fallback ?? ""),
    escapeHtml: (value) => String(value ?? ""),
    escapeAttribute: (value) => String(value ?? ""),
    PlayerController
  });

  const player = {
    ...methods,
    params: { itemId: "tt1", itemType: "movie", playerTitle: "Film" },
    buildPlaybackIdentityContext: () => ({
      itemType: "movie",
      imdbId: "tt1",
      tmdbId: 0,
      traktId: 0,
      season: null,
      episode: null
    }),
    partySession: { party: partyState },
    hasPresentedPlaybackFrame: true,
    bufferingActive: false,
    loadingVisible: false,
    seekLoading: false,
    paused: videoPaused,
    partyDialogVisible: false,
    partySuppressPublishUntil: 0,
    partyLastLocalPublishAt: 0,
    getPlaybackCurrentSeconds: () => positionMs / 1000,
    getPlaybackDurationSeconds: () => 600,
    getPlaybackSpeed: () => PlayerController.video.playbackRate,
    seekPlaybackSeconds: (seconds) => {
      seeks.push(Math.round(Number(seconds) * 1000));
      positionMs = Math.round(Number(seconds) * 1000);
      return true;
    },
    applyPlaybackSpeed: (rate) => {
      PlayerController.video.playbackRate = rate;
    },
    playerPauseForParty: () => {
      PlayerController.video.paused = true;
      player.paused = true;
    },
    playerPlayForParty: () => {
      PlayerController.video.paused = false;
      player.paused = false;
    },
    renderControlButtons() {},
    schedulePauseOverlay() {},
    dismissPauseOverlay() {},
    updateMediaSessionPlaybackState() {}
  };
  return { player, published, statuses, seeks, PlayerController };
}

function readySync(player, seq = "2|m1") {
  player.partySync = player.createPartySyncState();
  player.partySync.lastSeq = seq;
  player.partySync.wasRendered = true;
  player.partySync.publishedInitial = true;
  return player.partySync;
}

test("joining from the player panel completes and re-renders", async () => {
  const state = party();
  const { player } = createHarness({ partyState: state, playback: playbackOf() });
  PartyRepository.join = async () => null;
  let rendered = 0;
  player.partyUiElement = () => ({ querySelector: () => ({ value: "AB23CD" }) });
  player.renderPartyDialog = () => {
    rendered += 1;
  };
  await player.handlePartyAction("join", {});
  assert.equal(rendered, 2, "the panel is re-rendered before and after a successful join");
});

test("a drift nudge is never published as the party rate", () => {
  const state = party();
  const { published, player, PlayerController } = createHarness({
    partyState: state,
    playback: playbackOf({ paused: false }),
    position: 10_400
  });
  readySync(player);
  player.partyTick();
  assert.equal(player.partyNudgeRate, 0.95, "the engine nudges locally");
  assert.equal(PlayerController.video.playbackRate, 0.95);
  player.partyOnLocalEvent("ratechange");
  assert.equal(published.length, 0, "the nudge must not move the whole party's speed");
});

test("applying a remote rate does not echo back", () => {
  const state = party();
  const { published, player, PlayerController } = createHarness({
    partyState: state,
    playback: playbackOf({ rate: 1.25 }),
    position: 10_000
  });
  PlayerController.video.playbackRate = 1.25;
  readySync(player);
  player.partyOnLocalEvent("ratechange");
  assert.equal(published.length, 0);
});

test("a member watching another title publishes nothing into the party", () => {
  const state = party();
  const { published, player } = createHarness({
    partyState: state,
    playback: playbackOf(),
    position: 120_000
  });
  player.params = { itemId: "tt2", itemType: "movie", playerTitle: "Other" };
  readySync(player);
  // The seek command is allowed but the media gate must stop the publish.
  assert.equal(player.partyUserSeekTarget(120_000), 120_000);
  assert.equal(published.length, 0);
});

test("a failed player is not steered by the sync tick", () => {
  const state = party();
  const { statuses, seeks, player } = createHarness({
    partyState: state,
    playback: playbackOf({ paused: false }),
    position: 20_000
  });
  player.isStartupErrorVisible = () => true;
  readySync(player);
  player.partyTick();
  player.partyTick();
  assert.equal(seeks.length, 0, "no corrections on a player that failed to load");
  assert.ok(statuses.includes("browsing"), "the member reports as browsing");
});

test("a locked member cannot drag the party, but may rewind out of it", () => {
  const state = party({ hostOnly: true });
  const { player } = createHarness({ partyState: state, playback: playbackOf() });
  // Ahead of the party: blocked.
  assert.equal(player.partyUserSeekTarget(40_000), null);
  // Far behind (beyond the rejoin gap): allowed, and the member is marked behind.
  assert.equal(player.partyUserSeekTarget(7_000), 7_000);
  assert.equal(player.partyBehind, true);
  // While behind, seeking back up re-joins instead of moving the party.
  assert.equal(player.partyUserSeekTarget(10_000), null);
  assert.equal(player.partyBehind, false);
  // The host is never blocked.
  player.partySession = { party: party({ memberId: "m1", hostOnly: true }) };
  PartyRepository.getState = () => ({
    party: party({ memberId: "m1", hostOnly: true }),
    busy: false
  });
  assert.equal(player.partyUserSeekTarget(40_000), 40_000);
});

test("a seeked event never publishes, a user seek publishes once", () => {
  const state = party();
  const { published, player } = createHarness({
    partyState: state,
    playback: playbackOf({ paused: true }),
    position: 600_000,
    videoPaused: true
  });
  readySync(player);
  player.partyOnLocalEvent("seeked");
  assert.equal(published.length, 0, "the engine's seeked event is not a command");

  const target = player.partyUserSeekTarget(120_000);
  assert.equal(target, 120_000);
  assert.equal(published.length, 1, "the seek command publishes once");
  assert.equal(published[0].positionMs, 120_000);
  assert.equal(published[0].paused, true);
});

test("the party media key matches for series params (native meta_id, not video id)", () => {
  const media = {
    type: "series",
    meta_type: "series",
    meta_id: "tt1",
    video_id: "tt9",
    season: 2,
    episode: 5,
    title: "The Show"
  };
  const params = partyMediaParams(media, null, 0);
  const { player } = createHarness({
    partyState: party({ mediaKey: mediaKeyOf(media) }),
    playback: playbackOf({ paused: true })
  });
  player.params = params;
  player.buildPlaybackIdentityContext = () => ({
    itemType: "series",
    imdbId: "tt1",
    tmdbId: 0,
    traktId: 0,
    season: 2,
    episode: 5
  });
  const local = player.partyMedia();
  assert.equal(local.meta_id, "tt1");
  assert.equal(local.video_id, "tt9");
  assert.equal(
    mediaKeyOf(local),
    mediaKeyOf(media),
    "the sync tick only applies when the keys match"
  );
});

test.after(() => {
  Object.assign(PartyRepository, originalRepository);
});

test("a party resume retries play when the engine is paused despite the intent", () => {
  const state = party();
  const { player, PlayerController } = createHarness({
    partyState: state,
    playback: playbackOf({ paused: false }),
    videoPaused: true
  });
  readySync(player);
  let resumed = 0;
  player.playerPlayForParty = () => {
    resumed += 1;
    PlayerController.video.paused = false;
  };
  player.dismissPauseOverlay = () => {};
  player.applyPartyPaused(false);
  assert.equal(resumed, 1, "the paused engine is retried even when the intent matches");
  assert.equal(player.paused, false);

  // A blocked engine that keeps rejecting is retried at most once per 1.2 s.
  PlayerController.video.paused = true;
  player.applyPartyPaused(false);
  assert.equal(resumed, 1, "the resume attempt is throttled");
});

test("a party pause still pauses a playing engine", () => {
  const state = party();
  const { player, PlayerController } = createHarness({
    partyState: state,
    playback: playbackOf({ paused: true }),
    videoPaused: false
  });
  readySync(player);
  player.applyPartyPaused(true);
  assert.equal(PlayerController.video.paused, true);
  assert.equal(player.paused, true);
});

test("an autoplay block shows the play affordance and never publishes a pause", () => {
  const state = party();
  const { published, player } = createHarness({
    partyState: state,
    playback: playbackOf({ paused: false }),
    videoPaused: false
  });
  readySync(player);
  let toasts = 0;
  let overlays = 0;
  player.partyToast = () => {
    toasts += 1;
  };
  player.schedulePauseOverlay = () => {
    overlays += 1;
  };

  player.partyOnAutoplayBlocked();
  assert.equal(player.partyAutoplayBlocked, true);
  assert.equal(player.paused, true, "the intent reflects the paused engine");
  assert.equal(toasts, 1, "the member is told to tap play");
  assert.equal(overlays, 1, "the play affordance is shown");

  // The sync tick must not turn the blocked engine into a party pause.
  published.length = 0;
  player.partyTick();
  assert.deepEqual(published, [], "no pause is published while the browser holds playback");

  player.partyOnPlayStarted();
  assert.equal(player.partyAutoplayBlocked, false);
});
