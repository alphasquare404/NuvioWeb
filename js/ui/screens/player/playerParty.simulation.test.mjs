import assert from "node:assert/strict";
import test from "node:test";
import { PartyRepository } from "../../../core/party/partyRepository.js";
import { createPlayerPartyMethods } from "./playerParty.js";

const KEY = "movie|tt1||";
const STEP_MS = 250;

const originalRepository = {
  getState: PartyRepository.getState,
  getPlayback: PartyRepository.getPlayback,
  nowMs: PartyRepository.nowMs,
  publishPlayback: PartyRepository.publishPlayback,
  publishMedia: PartyRepository.publishMedia,
  shareStream: PartyRepository.shareStream,
  setLocalStatus: PartyRepository.setLocalStatus,
  refresh: PartyRepository.refresh
};
const originalDateNow = Date.now;

function createSimulation() {
  let now = 1_000_000;
  let clientOffset = 0;
  Date.now = () => now + clientOffset;
  const server = { seq: 0, playback: null, hostOnly: false };
  const parties = {
    m1: {
      id: "p1",
      code: "AB23CD",
      memberId: "m1",
      hostMemberId: "m1",
      maxMembers: 8,
      hostOnly: false,
      sharing: true,
      mediaKey: KEY,
      media: { type: "movie", meta_type: "movie", meta_id: "tt1", video_id: "tt1", title: "Film" },
      members: [
        { id: "m1", display_name: "Host" },
        { id: "m2", display_name: "Guest" }
      ],
      presence: {}
    },
    m2: null
  };
  parties.m2 = { ...parties.m1, memberId: "m2" };
  parties.m3 = { ...parties.m1, memberId: "m3" };
  parties.m1.members.push({ id: "m3", display_name: "Guest 2" });
  parties.m2.members.push({ id: "m3", display_name: "Guest 2" });
  parties.m3.members.push({ id: "m3", display_name: "Guest 2" });

  function participant(id, host) {
    const video = { paused: true, playbackRate: 1, currentTime: 0, duration: 3600, ended: false };
    const PlayerController = {
      video,
      pause() {
        video.paused = true;
      },
      resume() {
        video.paused = false;
      },
      play() {
        video.paused = false;
      }
    };
    const methods = createPlayerPartyMethods({
      t: (_key, _params, fallback) => String(fallback ?? ""),
      escapeHtml: (value) => String(value ?? ""),
      escapeAttribute: (value) => String(value ?? ""),
      PlayerController
    });
    const seeks = [];
    const published = [];
    const rates = [];
    const player = {
      ...methods,
      id,
      isHost: host,
      video,
      seeks,
      published,
      rates,
      partyView: parties[id],
      params: { itemId: "tt1", itemType: "movie", playerTitle: "Film" },
      buildPlaybackIdentityContext: () => ({
        itemType: "movie",
        imdbId: "tt1",
        tmdbId: 0,
        traktId: 0,
        season: null,
        episode: null
      }),
      partySession: { party: parties[id] },
      hasPresentedPlaybackFrame: true,
      bufferingActive: false,
      loadingVisible: false,
      seekLoading: false,
      paused: true,
      partyDialogVisible: false,
      getPlaybackCurrentSeconds: () => video.currentTime,
      getPlaybackDurationSeconds: () => video.duration,
      getPlaybackSpeed: () => video.playbackRate,
      seekPlaybackSeconds: (seconds) => {
        const value = Number(seconds);
        seeks.push(Math.round(value * 1000));
        video.currentTime = value;
        return true;
      },
      applyPlaybackSpeed: (rate) => {
        video.playbackRate = rate;
        player.rates.push(rate);
      },
      playerPauseForParty: () => {
        video.paused = true;
        player.paused = true;
      },
      playerPlayForParty: () => {
        video.paused = false;
        player.paused = false;
      },
      renderControlButtons() {},
      schedulePauseOverlay() {},
      dismissPauseOverlay() {},
      updateMediaSessionPlaybackState() {}
    };
    return player;
  }

  const players = {
    m1: participant("m1", true),
    m2: participant("m2", false),
    m3: participant("m3", false)
  };

  function accept(candidate) {
    if (candidate.media_key != null && candidate.media_key !== KEY) return;
    if (server.hostOnly && candidate.member_id !== "m1") return;
    if (server.playback && candidate.seq <= server.playback.seq) return;
    server.playback = candidate;
    for (const id of Object.keys(players)) players[id].partyView = partyFor(id);
  }

  function partyFor(id) {
    return { ...parties[id], hostOnly: server.hostOnly };
  }

  function publish(id, paused, positionMs, rate) {
    const sender = players[id];
    sender.published.push({ paused, positionMs, rate });
    server.seq += 1;
    accept({
      seq: server.seq,
      member_id: id,
      paused,
      position_ms: Math.round(positionMs),
      rate,
      at: now,
      media_key: KEY,
      waiting: false
    });
  }

  function installView(id) {
    const player = players[id];
    PartyRepository.getState = () => ({ party: player.partyView, busy: false });
    PartyRepository.getPlayback = () => server.playback;
    PartyRepository.nowMs = () => now;
    PartyRepository.publishPlayback = (paused, positionMs, rate) =>
      publish(id, paused, positionMs, rate);
    PartyRepository.publishMedia = async () => {};
    PartyRepository.shareStream = () => {};
    PartyRepository.setLocalStatus = () => {};
    PartyRepository.refresh = async () => null;
    return player;
  }

  // Global wall clock is shared; only this step moves the playing videos.
  function advance(step = STEP_MS) {
    now += step;
    for (const player of Object.values(players)) {
      if (!player.paused) player.video.currentTime += step / 1000;
    }
  }

  function tick(id) {
    const player = installView(id);
    player.partyTick();
    if (player.partyApplyingRemote) {
      if (player.partyApplyTimer) clearTimeout(player.partyApplyTimer);
      player.partyApplyTimer = null;
      player.partyApplyingRemote = false;
    }
    return player;
  }

  function round() {
    advance();
    tick("m1");
    tick("m2");
  }

  function roundAll() {
    advance();
    tick("m1");
    tick("m2");
    tick("m3");
  }

  function remotePublish(id, paused, positionMs, rate) {
    publish(id, paused, positionMs, rate);
  }

  function startHostPlayback(positionSeconds = 600) {
    const host = players.m1;
    host.video.currentTime = positionSeconds;
    host.video.paused = false;
    host.paused = false;
    tick("m1");
  }

  function joinGuest() {
    const guest = players.m2;
    guest.paused = true;
    guest.video.paused = true;
    guest.video.currentTime = 0;
    // The guest's join tick happens on a fresh sync state.
    tick("m2");
  }

  return {
    players,
    server,
    tick,
    round,
    roundAll,
    advance,
    remotePublish,
    setClientOffset: (value) => {
      clientOffset = value;
    },
    use: installView,
    startHostPlayback,
    joinGuest,
    now: () => now,
    partyFor
  };
}

test("simulation: opening the player must not pause the party, and a web guest starts at the host position", () => {
  const sim = createSimulation();
  sim.startHostPlayback(600);
  assert.equal(sim.server.playback.paused, false, "host publishes a playing state");
  assert.equal(Math.round(sim.server.playback.position_ms), 600000);

  sim.joinGuest();
  const guest = sim.players.m2;
  assert.equal(guest.paused, false, "guest resumes to match the party");
  assert(Math.abs(guest.seeks.at(-1) - 600000) < 500, "guest starts at the host position");
  assert.equal(guest.published.length, 0, "guest does not publish its local 0");

  // Ten ticks of playback: no loop, no correction back to zero.
  for (let i = 0; i < 10; i += 1) sim.round();
  assert.equal(guest.seeks.length, 1, "the guest is not repeatedly seeked back");
  assert(
    Math.abs(guest.video.currentTime - sim.players.m1.video.currentTime) < 2,
    "both players stay together"
  );
});

test("simulation: host pause/resume reaches the web guest, guest pause/resume reaches the host", () => {
  const sim = createSimulation();
  sim.startHostPlayback(300);
  sim.joinGuest();
  const host = sim.players.m1;
  const guest = sim.players.m2;
  sim.tick("m1");
  sim.tick("m2");

  // Host pauses.
  host.paused = true;
  host.video.paused = true;
  for (let i = 0; i < 7; i += 1) sim.round();
  assert.equal(sim.server.playback.paused, true, "host pause is published");
  assert.equal(guest.paused, true, "guest pauses");

  // Host resumes.
  host.paused = false;
  host.video.paused = false;
  for (let i = 0; i < 7; i += 1) sim.round();
  assert.equal(sim.server.playback.paused, false, "host resume is published");
  assert.equal(guest.paused, false, "guest resumes");

  // Guest pauses.
  guest.paused = true;
  guest.video.paused = true;
  for (let i = 0; i < 7; i += 1) sim.round();
  assert.equal(sim.server.playback.paused, true, "guest pause is published");
  assert.equal(host.paused, true, "host pauses with the guest");

  // Guest resumes.
  guest.paused = false;
  guest.video.paused = false;
  for (let i = 0; i < 7; i += 1) sim.round();
  assert.equal(sim.server.playback.paused, false, "guest resume is published");
  assert.equal(host.paused, false, "host resumes");
});

test("simulation: seeks cross both ways through the real state broadcast", () => {
  const sim = createSimulation();
  sim.startHostPlayback(200);
  sim.joinGuest();
  const host = sim.players.m1;
  const guest = sim.players.m2;

  // Host seeks to 5:00.
  host.video.currentTime = 300;
  host.partySync.lastSeq = "1|m1";
  sim.use("m1");
  host.partyUserSeekTarget(300000);
  sim.tick("m2");
  assert(Math.abs(guest.video.currentTime - 300) < 1, "guest follows host seek");

  // Guest seeks to 1:40.
  guest.video.currentTime = 100;
  guest.partySync.lastSeq = "1|m1";
  sim.use("m2");
  guest.partyUserSeekTarget(100000);
  sim.tick("m1");
  assert(Math.abs(host.video.currentTime - 100) < 1, "host follows guest seek");
});

test("simulation: host-only blocks guest commands without moving the host", () => {
  const sim = createSimulation();
  sim.server.hostOnly = true;
  sim.startHostPlayback(500);
  sim.joinGuest();
  const host = sim.players.m1;
  const guest = sim.players.m2;
  guest.paused = true;
  guest.video.paused = true;
  for (let i = 0; i < 7; i += 1) sim.round();
  assert.equal(sim.server.playback.paused, false, "guest cannot publish a pause");
  assert.equal(host.paused, false, "host keeps playing");
});

test("simulation: a long run never loops the guest back to zero", () => {
  const sim = createSimulation();
  sim.startHostPlayback(600);
  sim.joinGuest();
  for (let i = 0; i < 200; i += 1) sim.round();
  const host = sim.players.m1;
  const guest = sim.players.m2;
  assert(
    guest.seeks.length <= 1,
    `guest was seeked ${guest.seeks.length} times in 50 simulated seconds`
  );
  assert(
    Math.abs(host.video.currentTime - guest.video.currentTime) < 2,
    "players stay together for the whole run"
  );
  assert.equal(sim.server.playback.paused, false, "the party never pauses on its own");
  assert.equal(guest.published.length, 0, "the guest never publishes local startup state");
});

test("simulation: joining a paused party starts paused at the paused position", () => {
  const sim = createSimulation();
  sim.startHostPlayback(300);
  sim.tick("m1");
  sim.tick("m2");
  const host = sim.players.m1;
  const guest = sim.players.m2;
  host.paused = true;
  host.video.paused = true;
  for (let i = 0; i < 7; i += 1) sim.round();
  assert.equal(sim.server.playback.paused, true);

  // A late guest opens its player at 0 with a fresh sync state.
  guest.partySync = guest.createPartySyncState();
  guest.video.currentTime = 0;
  guest.paused = true;
  guest.video.paused = true;
  sim.tick("m2");
  assert.equal(guest.paused, true, "the guest does not auto-play a paused party");
  assert(
    Math.abs(guest.video.currentTime - sim.server.playback.position_ms / 1000) < 2,
    "the guest seeks to the paused position"
  );
  assert.equal(guest.published.length, 0, "joining does not publish");

  // Host resumes; the guest follows.
  host.paused = false;
  host.video.paused = false;
  for (let i = 0; i < 8; i += 1) sim.round();
  assert.equal(guest.paused, false);
});

test("simulation: buffering is not mistaken for a user pause", () => {
  const sim = createSimulation();
  sim.startHostPlayback(200);
  sim.joinGuest();
  const guest = sim.players.m2;
  const before = sim.players.m1.published.length;
  guest.bufferingActive = true;
  for (let i = 0; i < 10; i += 1) sim.round();
  assert.equal(sim.server.playback.paused, false, "buffering does not pause the party");
  assert.equal(sim.players.m1.published.length, before, "host does not publish a pause");
});

test("simulation: a startup/restore seek is not published as a party command", () => {
  const sim = createSimulation();
  sim.startHostPlayback(100);
  const guest = sim.players.m2;
  guest.partySync = guest.createPartySyncState();
  guest.video.currentTime = 1000;
  sim.use("m2");
  guest.partyOnLocalEvent("seeked");
  assert.equal(guest.published.length, 0, "before the first party state, seeks stay local");
});

test("simulation: a rate change is published and applied remotely", () => {
  const sim = createSimulation();
  sim.startHostPlayback(100);
  sim.joinGuest();
  sim.tick("m1");
  sim.tick("m2");
  const host = sim.players.m1;
  const guest = sim.players.m2;
  host.video.playbackRate = 1.25;
  host.partySync.lastSeq = `${sim.server.playback.seq}|${sim.server.playback.member_id}`;
  sim.use("m1");
  host.partyOnLocalEvent("ratechange");
  assert.equal(sim.server.playback.rate, 1.25, "host rate is published");
  sim.tick("m2");
  assert(guest.rates.includes(1.25), "guest applies the host rate");
});

test("simulation: clock skew does not change the join target", () => {
  const sim = createSimulation();
  sim.startHostPlayback(600);
  sim.setClientOffset(10 * 60 * 1000);
  sim.joinGuest();
  const guest = sim.players.m2;
  assert(
    Math.abs(guest.seeks.at(-1) - 600000) < 1000,
    "the target comes from the server clock, not the browser wall clock"
  );
});

test("simulation: official-style remote pause/resume/seek moves the web host", () => {
  const sim = createSimulation();
  sim.startHostPlayback(300);
  sim.joinGuest();
  sim.tick("m1");
  sim.tick("m2");
  const host = sim.players.m1;
  sim.remotePublish("m2", true, 300500, 1);
  sim.tick("m1");
  assert.equal(host.paused, true, "host pauses on a remote pause");
  sim.remotePublish("m2", false, 300500, 1);
  sim.tick("m1");
  assert.equal(host.paused, false, "host resumes on a remote resume");
  sim.remotePublish("m2", false, 420000, 1);
  sim.tick("m1");
  assert(Math.abs(host.video.currentTime - 420) < 2, "host seeks to the remote position");
});

test("simulation: a third member gets the same pause and seek state", () => {
  const sim = createSimulation();
  sim.startHostPlayback(100);
  sim.joinGuest();
  const guest2 = sim.players.m3;
  guest2.paused = true;
  guest2.video.paused = true;
  guest2.video.currentTime = 0;
  sim.tick("m3");
  assert.equal(guest2.paused, false, "third member resumes");
  assert(Math.abs(guest2.video.currentTime - 100) < 1, "third member starts at the position");
  sim.roundAll();
  sim.roundAll();
  guest2.video.currentTime = 40;
  guest2.partySync.lastSeq = `${sim.server.playback.seq}|${sim.server.playback.member_id}`;
  sim.use("m3");
  guest2.partyUserSeekTarget(40000);
  sim.tick("m1");
  sim.tick("m2");
  assert(Math.abs(sim.players.m1.video.currentTime - 40) < 1, "host follows the third member");
  assert(Math.abs(sim.players.m2.video.currentTime - 40) < 1, "first guest follows too");
  sim.players.m1.paused = true;
  sim.players.m1.video.paused = true;
  for (let i = 0; i < 7; i += 1) sim.roundAll();
  assert.equal(sim.server.playback.paused, true);
  assert.equal(sim.players.m2.paused, true, "first guest pauses");
  assert.equal(guest2.paused, true, "third member pauses");
});

test.after(() => {
  Date.now = originalDateNow;
  Object.assign(PartyRepository, originalRepository);
});
