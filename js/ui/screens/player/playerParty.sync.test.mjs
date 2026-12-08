import assert from "node:assert/strict";
import test from "node:test";
import { PartyRepository } from "../../../core/party/partyRepository.js";
import { createPlayerPartyMethods } from "./playerParty.js";

const KEY = "movie|tt1||";
const NOW = 1_000_000;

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

const originalRepository = {
  getState: PartyRepository.getState,
  getPlayback: PartyRepository.getPlayback,
  nowMs: PartyRepository.nowMs,
  publishPlayback: PartyRepository.publishPlayback,
  publishMedia: PartyRepository.publishMedia,
  shareStream: PartyRepository.shareStream,
  setLocalStatus: PartyRepository.setLocalStatus
};

function createPlayer({ partyState, videoPaused = false, position = 0 }) {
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
  const methods = createPlayerPartyMethods({
    t: (_key, _params, fallback) => String(fallback ?? ""),
    escapeHtml: (value) => String(value ?? ""),
    escapeAttribute: (value) => String(value ?? ""),
    PlayerController
  });
  const seeks = [];
  const rates = [];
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
    getPlaybackCurrentSeconds: () => position,
    getPlaybackDurationSeconds: () => 600,
    getPlaybackSpeed: () => 1,
    seekPlaybackSeconds: (seconds) => {
      seeks.push(Math.round(Number(seconds) * 1000));
      position = Number(seconds);
      player.getPlaybackCurrentSeconds = () => position;
      return true;
    },
    applyPlaybackSpeed: (rate) => {
      rates.push(rate);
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
  return { player, PlayerController, seeks, rates };
}

function patchRepository({ partyState, getPlayback, published, mediaPublished }) {
  PartyRepository.getState = () => ({ party: partyState, busy: false });
  PartyRepository.getPlayback = getPlayback;
  PartyRepository.nowMs = () => NOW;
  PartyRepository.publishPlayback = (paused, positionMs, rate) =>
    published.push({ paused, positionMs, rate });
  PartyRepository.publishMedia = async (media, positionMs) =>
    mediaPublished.push({ media, positionMs });
  PartyRepository.shareStream = () => {};
  PartyRepository.setLocalStatus = () => {};
}

test("a joiner adopts the host position and play state on the first sync tick", () => {
  const published = [];
  const mediaPublished = [];
  const guest = party();
  const playback = {
    seq: 4,
    member_id: "m1",
    paused: false,
    position_ms: 300000,
    rate: 1,
    at: NOW,
    media_key: KEY,
    waiting: false
  };
  patchRepository({ partyState: guest, getPlayback: () => playback, published, mediaPublished });
  const { player, seeks } = createPlayer({ partyState: guest, videoPaused: true, position: 0 });
  player.partySync = player.createPartySyncState();
  player.partyTick();
  assert.equal(player.paused, false, "guest resumes to match the party");
  assert.equal(seeks.at(-1), 300000, "and seeks to the host position");
  assert.equal(published.length, 0, "joining must not publish the local 0");
});

test("a host pause outside the party controls is published after the grace period", async () => {
  const published = [];
  const mediaPublished = [];
  const host = party({ memberId: "m1" });
  const playback = {
    seq: 1,
    member_id: "m1",
    paused: false,
    position_ms: 60000,
    rate: 1,
    at: NOW,
    media_key: KEY,
    waiting: false
  };
  patchRepository({ partyState: host, getPlayback: () => playback, published, mediaPublished });
  const { player } = createPlayer({ partyState: host, videoPaused: false, position: 60000 });
  player.partySync = player.createPartySyncState();
  player.partyTick();
  player.playerPauseForParty();
  player.partyTick();
  assert.equal(published.length, 0, "not published immediately");
  await new Promise((resolve) => setTimeout(resolve, 1250));
  player.partyTick();
  assert.equal(published.at(-1)?.paused, true);
});

test("the host now applies a guest seek instead of ignoring it", () => {
  const published = [];
  const mediaPublished = [];
  const host = party({ memberId: "m1" });
  let playback = {
    seq: 3,
    member_id: "m1",
    paused: false,
    position_ms: 100000,
    rate: 1,
    at: NOW,
    media_key: KEY,
    waiting: false
  };
  patchRepository({ partyState: host, getPlayback: () => playback, published, mediaPublished });
  const { player, seeks } = createPlayer({
    partyState: host,
    videoPaused: false,
    position: 100000
  });
  player.partySync = player.createPartySyncState();
  player.partyTick();
  playback = { ...playback, seq: 4, member_id: "m2", position_ms: 420000 };
  player.partyTick();
  assert.equal(seeks.at(-1), 420000, "host seeks to the guest position");
});

test("video events do not publish; the seek command does", () => {
  const published = [];
  const mediaPublished = [];
  const guest = party();
  const playback = {
    seq: 2,
    member_id: "m1",
    paused: false,
    position_ms: 200000,
    rate: 1,
    at: NOW,
    media_key: KEY,
    waiting: false
  };
  patchRepository({ partyState: guest, getPlayback: () => playback, published, mediaPublished });
  const { player } = createPlayer({ partyState: guest, videoPaused: false, position: 200000 });
  player.partySync = player.createPartySyncState();
  player.partySync.lastSeq = "2|m1";
  player.partyOnLocalEvent("play");
  player.partyOnLocalEvent("pause");
  player.partyOnLocalEvent("seeked");
  assert.equal(published.length, 0, "video events are handled by the sync tick");
  assert.equal(player.partyUserSeekTarget(240000), 240000);
  assert.equal(published.length, 1, "the seek command publishes");
  assert.equal(published[0].positionMs, 240000);
  assert.equal(published[0].paused, false);
});

test.after(() => {
  Object.assign(PartyRepository, originalRepository);
});
