import assert from "node:assert/strict";
import test from "node:test";
import {
  PARTY_DEFAULT_MAX_MEMBERS,
  compactJson,
  decodePartyPlayback,
  decodePartyPresence,
  decodePartyPreview,
  decodePartySnapshot,
  formatPartyCode,
  isValidPartyCode,
  isShareableStreamUrl,
  mediaKeyOf,
  normalizePartyCode,
  partyMediaKey,
  partySourceMatches,
  partyStreamToEntry
} from "./partyModels.js";

function media(overrides = {}) {
  return {
    type: "series",
    meta_id: "tt0000001",
    meta_type: "series",
    video_id: "tt0000001:1:2",
    season: 1,
    episode: 2,
    title: "Show",
    ...overrides
  };
}

test("room codes ignore ambiguous characters and keep the server alphabet", () => {
  assert.equal(normalizePartyCode(" ab2-3cD "), "AB23CD");
  assert.equal(isValidPartyCode("AB23CD"), true);
  assert.equal(isValidPartyCode("AB2"), false);
  assert.equal(isValidPartyCode("ABI23D"), false);
  assert.equal(formatPartyCode("AB23CD"), "AB2 3CD");
  assert.equal(formatPartyCode(""), "");
});

// Guards against the upstream 3-seat fallback returning for a self-hosted backend
// that omits max_members: the UI shows 8 seats, so the model must match.
test("the snapshot keeps the server room size and falls back to eight seats", () => {
  assert.equal(PARTY_DEFAULT_MAX_MEMBERS, 8);
  const withServerSize = decodePartySnapshot({
    party: { id: "p", code: "AB23CD", media: media(), max_members: 8 },
    members: []
  });
  assert.equal(withServerSize.party.max_members, 8);
  const withoutSize = decodePartySnapshot({
    party: { id: "p", code: "AB23CD", media: media() },
    members: []
  });
  assert.equal(withoutSize.party.max_members, 8);
});

test("media key identifies the exact episode", () => {
  assert.equal(mediaKeyOf(media()), "series|tt0000001|1|2");
  assert.equal(partyMediaKey("movie", "tt9", null, null), "movie|tt9||");
  assert.equal(mediaKeyOf(null), "");
});

test("playback snapshots require sequence, position, clock and paused", () => {
  const playback = decodePartyPlayback({
    seq: 4,
    member_id: "m1",
    paused: false,
    position_ms: 1200.7,
    rate: 1.5,
    at: 990,
    media_key: "series|tt1|1|1",
    waiting: true
  });
  assert.deepEqual(playback, {
    seq: 4,
    member_id: "m1",
    paused: false,
    position_ms: 1200,
    rate: 1.5,
    at: 990,
    media_key: "series|tt1|1|1",
    waiting: true
  });
  assert.equal(decodePartyPlayback({ seq: 1 }), null);
  assert.equal(decodePartyPlayback(null), null);
});

test("presence status is validated and unknown status is rejected", () => {
  assert.equal(decodePartyPresence({ member_id: "m1", status: "buffering" }).status, "buffering");
  assert.equal(decodePartyPresence({ member_id: "m1" }).status, "browsing");
  assert.equal(decodePartyPresence({ member_id: "m1", status: "nonsense" }), null);
  assert.equal(decodePartyPresence({}), null);
});

test("preview exposes the seat limit and host", () => {
  const preview = decodePartyPreview({
    media: media(),
    host: { id: "m1", display_name: "Host" },
    members: 2,
    max_members: 8
  });
  assert.equal(preview.max_members, 8);
  assert.equal(preview.members, 2);
  assert.equal(preview.host.display_name, "Host");
});

test("only non-local http stream URLs are shareable", () => {
  assert.equal(isShareableStreamUrl("https://cdn.example/video.mkv"), true);
  assert.equal(isShareableStreamUrl("http://192.168.1.2:8080/a.mkv"), true);
  assert.equal(isShareableStreamUrl("http://localhost:8080/a.mkv"), false);
  assert.equal(isShareableStreamUrl("http://127.0.0.1/a.mkv"), false);
  assert.equal(isShareableStreamUrl("ftp://cdn.example/a.mkv"), false);
  assert.equal(isShareableStreamUrl(""), false);
});

test("party source matching prefers torrent hash and falls back to file name", () => {
  assert.equal(
    partySourceMatches({ info_hash: "ABC", file_idx: 3 }, { infoHash: "abc", fileIdx: 3 }),
    true
  );
  assert.equal(
    partySourceMatches({ info_hash: "abc", file_idx: 3 }, { infoHash: "abc", fileIdx: 4 }),
    false
  );
  assert.equal(
    partySourceMatches(
      { filename: "Show.S01E02.mkv" },
      { behaviorHints: { filename: "show.s01e02.mkv" } }
    ),
    true
  );
  assert.equal(partySourceMatches({}, { infoHash: "abc" }), false);
});

test("a shared stream becomes a playable stream entry", () => {
  const entry = partyStreamToEntry({
    media_key: "series|tt1|1|1",
    url: "https://cdn.example/video.mkv",
    headers: { Authorization: "Bearer x" },
    response_headers: {},
    name: "1080p",
    addon_name: "Addon",
    addon_id: "a1",
    filename: "video.mkv",
    video_size: 1234
  });
  assert.equal(entry.url, "https://cdn.example/video.mkv");
  assert.equal(entry.partyShared, true);
  assert.equal(entry.behaviorHints.proxyHeaders.request.Authorization, "Bearer x");
  assert.equal(entry.behaviorHints.filename, "video.mkv");
  assert.equal(entry.streamOrigin.kind, "party");
});

test("compactJson drops nulls so the RPC payload stays small", () => {
  assert.deepEqual(compactJson({ a: 1, b: null, c: undefined, d: { e: null, f: 2 } }), {
    a: 1,
    d: { f: 2 }
  });
});
