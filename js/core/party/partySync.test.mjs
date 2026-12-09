import assert from "node:assert/strict";
import test from "node:test";
import {
  JOIN_GRACE_MS,
  NUDGE_FACTOR,
  PAUSED_TOLERANCE_MS,
  PartyCorrectionType,
  PartySync,
  REJOIN_GAP_MS,
  SEEK_THRESHOLD_MS,
  SLOW_MEMBER_EPISODES,
  SLOW_MEMBER_WINDOW_MS,
  OwnSeekType,
  READY_REARM_MS,
  SELF_WAIT_MIN_MS,
  SEEK_SETTLE_MS
} from "./partySync.js";
import { PartyAction, PartyMemberStatus } from "./partyModels.js";

function party(overrides = {}) {
  return {
    id: "p1",
    code: "AB23CD",
    hostMemberId: "host",
    hostOnly: false,
    mediaKey: "series|tt1|1|1",
    memberId: "guest",
    members: [
      { id: "host", display_name: "Host" },
      { id: "guest", display_name: "Guest" }
    ],
    presence: {
      host: { member_id: "host", status: "ready", media_key: "series|tt1|1|1" },
      guest: { member_id: "guest", status: "ready", media_key: "series|tt1|1|1" }
    },
    ...overrides
  };
}

test("expected position follows the clock when playing and freezes when paused", () => {
  assert.equal(
    PartySync.expectedPositionMs({ paused: false, position_ms: 1000, at: 5000, rate: 1 }, 8000),
    4000
  );
  assert.equal(
    PartySync.expectedPositionMs({ paused: true, position_ms: 4000, at: 5000, rate: 2 }, 9000),
    4000
  );
  assert.equal(
    PartySync.expectedPositionMs({ paused: false, position_ms: 1000, at: 0, rate: 1 }, 9000, 5000),
    5000
  );
});

test("drift inside tolerance is in sync, small drift nudges, large drift seeks", () => {
  const playing = { paused: false, rate: 1 };
  assert.deepEqual(PartySync.correction(1000, 1000, playing, false), {
    type: PartyCorrectionType.InSync
  });
  const nudge = PartySync.correction(1500, 1000, playing, false);
  assert.equal(nudge.type, PartyCorrectionType.Nudge);
  assert.equal(nudge.rate, 1 - NUDGE_FACTOR);
  const nudgeBack = PartySync.correction(500, 1000, playing, false);
  assert.equal(nudgeBack.rate, 1 + NUDGE_FACTOR);
  const seek = PartySync.correction(1000 + SEEK_THRESHOLD_MS + 1, 1000, playing, false);
  assert.equal(seek.type, PartyCorrectionType.Seek);
  assert.equal(seek.positionMs, 1000);
  const paused = PartySync.correction(1600, 1000, { paused: true, rate: 1 }, false);
  assert.equal(paused.type, PartyCorrectionType.Seek);
  assert.equal(
    PartySync.correction(1000 + PAUSED_TOLERANCE_MS, 1000, { paused: true }, false).type,
    PartyCorrectionType.InSync
  );
});

test("a newer snapshot wins by sequence, then by member id", () => {
  assert.equal(PartySync.isNewer({ seq: 2 }, { seq: 1 }), true);
  assert.equal(PartySync.isNewer({ seq: 1 }, { seq: 1 }), false);
  assert.equal(PartySync.isNewer({ seq: 1, member_id: "b" }, { seq: 1, member_id: "a" }), true);
  assert.equal(PartySync.isNewer({ seq: 1 }, null), true);
});

test("the coordinator is the online host, otherwise the first online member", () => {
  assert.equal(PartySync.coordinatorId(party()), "host");
  assert.equal(
    PartySync.coordinatorId(
      party({
        presence: { guest: party().presence.guest },
        hostOnly: false
      })
    ),
    "guest"
  );
  assert.equal(
    PartySync.coordinatorId(party({ presence: { guest: party().presence.guest }, hostOnly: true })),
    "host"
  );
});

test("playback changes map to the party actions the coordinator broadcasts", () => {
  const previous = {
    paused: false,
    rate: 1,
    position_ms: 1000,
    at: 1000,
    media_key: "series|tt1|1|1"
  };
  assert.equal(
    PartySync.actionOf(previous, { ...previous, paused: true, position_ms: 1000, at: 1000 }),
    PartyAction.Paused
  );
  assert.equal(
    PartySync.actionOf(previous, { ...previous, rate: 1.5, position_ms: 1000, at: 1000 }),
    PartyAction.Speed
  );
  assert.equal(
    PartySync.actionOf(previous, { ...previous, position_ms: 5000, at: 1000 }),
    PartyAction.Seeked
  );
  assert.equal(PartySync.actionOf(previous, { ...previous, media_key: "other" }), null);
  assert.equal(PartySync.actionOf(previous, { ...previous, waiting: true }), null);
});

test("own seeks are blocked unless behind, where they become a catch-up", () => {
  assert.equal(PartySync.ownSeek(1000, 5000, false).type, OwnSeekType.Behind);
  assert.equal(PartySync.ownSeek(4000, 5000, true).type, OwnSeekType.CatchUp);
  assert.equal(PartySync.ownSeek(6000, 5000, false).type, OwnSeekType.Blocked);
  assert.equal(PartySync.shouldRejoin(REJOIN_GAP_MS, true), true);
  assert.equal(PartySync.shouldRejoin(REJOIN_GAP_MS + 1, true), false);
});

test("waiting members are those loading or buffering the same media", () => {
  const waiting = PartySync.waitingMemberIds(
    party({
      presence: {
        host: { member_id: "host", status: PartyMemberStatus.Ready, media_key: "series|tt1|1|1" },
        slow: {
          member_id: "slow",
          status: PartyMemberStatus.Buffering,
          media_key: "series|tt1|1|1"
        },
        other: {
          member_id: "other",
          status: PartyMemberStatus.Buffering,
          media_key: "series|tt1|1|2"
        },
        loading: {
          member_id: "loading",
          status: PartyMemberStatus.Loading,
          media_key: "series|tt1|1|1"
        }
      }
    })
  );
  assert.deepEqual(waiting.sort(), ["loading", "slow"]);
  // Ignored members and members inside their join grace do not pause everyone.
  assert.deepEqual(
    PartySync.waitingMemberIds(
      party({
        presence: {
          slow: {
            member_id: "slow",
            status: PartyMemberStatus.Buffering,
            media_key: "series|tt1|1|1"
          }
        }
      }),
      new Set(["slow"])
    ),
    []
  );
  const joinedAt = new Map([["slow", 1000]]);
  assert.deepEqual(
    PartySync.waitingMemberIds(
      party({
        presence: {
          slow: {
            member_id: "slow",
            status: PartyMemberStatus.Buffering,
            media_key: "series|tt1|1|1"
          }
        }
      }),
      new Set(),
      joinedAt,
      1000 + JOIN_GRACE_MS - 1
    ),
    []
  );
});

test("a seek re-buffer is not reported as buffering to the party", () => {
  assert.equal(
    PartySync.reportableStatus(PartyMemberStatus.Buffering, SEEK_SETTLE_MS - 1),
    PartyMemberStatus.Ready
  );
  assert.equal(
    PartySync.reportableStatus(PartyMemberStatus.Buffering, SEEK_SETTLE_MS + 1),
    PartyMemberStatus.Buffering
  );
  assert.equal(PartySync.shouldRearmWaiting(PartyMemberStatus.Ready, READY_REARM_MS), true);
  assert.equal(PartySync.shouldRearmWaiting(PartyMemberStatus.Ready, READY_REARM_MS - 1), false);
});

test("a repeatedly buffering member is classified as slow", () => {
  assert.equal(PartySync.slowMember([1000, 2000], 3000), true);
  assert.equal(
    PartySync.slowMember([1000, 1000 + SLOW_MEMBER_WINDOW_MS + 1], 3000 + SLOW_MEMBER_WINDOW_MS),
    false
  );
  assert.equal(SLOW_MEMBER_EPISODES, 2);
  assert.equal(PartySync.selfCountsAsWaiting(true, SELF_WAIT_MIN_MS), true);
  assert.equal(PartySync.selfCountsAsWaiting(true, SELF_WAIT_MIN_MS - 1), false);
  assert.equal(PartySync.selfCountsAsWaiting(false, 999999), false);
});
