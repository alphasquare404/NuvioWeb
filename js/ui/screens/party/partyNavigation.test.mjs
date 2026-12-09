// The party's "open media" route: a shared source goes straight to the player,
// anything else must go through the source picker first.
import assert from "node:assert/strict";
import test from "node:test";
import { Router } from "../../navigation/router.js";
import { mediaKeyOf } from "../../../core/party/partyModels.js";
import { openPartyMedia, partyMediaParams } from "./partyNavigation.js";

const media = {
  type: "series",
  meta_type: "series",
  meta_id: "tt1",
  video_id: "tt9",
  title: "The Show",
  season: 2,
  episode: 5,
  episode_title: "Chapter Five",
  poster: "https://img.example/p.jpg",
  background: "https://img.example/b.jpg"
};
const KEY = "series|tt1|2|5";

const originalNavigate = Router.navigate;

test("party media params carry the episode identity and the resume hint", () => {
  const params = partyMediaParams(media, null, 125000);
  assert.equal(params.itemId, "tt1", "the party meta id, not the video id");
  assert.equal(params.videoId, "tt9", "the episode video id stays separate");
  assert.equal(params.itemType, "series");
  assert.equal(params.season, 2);
  assert.equal(params.episode, 5);
  assert.equal(params.resumePositionMs, 125000);
  assert.equal(params.imdbId, "tt1");
  assert.equal(params.streamCandidates, undefined, "no shared source by default");
});

test("the player derives the same media key as the party", () => {
  const params = partyMediaParams(media, null, 0);
  const playerMedia = {
    type: params.itemType,
    meta_type: params.itemType,
    meta_id: params.itemId,
    video_id: params.videoId,
    season: params.season,
    episode: params.episode
  };
  assert.equal(mediaKeyOf(playerMedia), KEY);
});

test("a shared source becomes the preferred candidate", () => {
  const params = partyMediaParams(
    media,
    { media_key: KEY, url: "https://cdn.example/x.m3u8", name: "1080p" },
    0
  );
  assert.equal(params.streamCandidates.length, 1);
  assert.equal(params.streamCandidates[0].url, "https://cdn.example/x.m3u8");
  assert.equal(params.preferredStreamId, params.streamCandidates[0].id);
});

test("a shared source for another media is ignored", () => {
  const params = partyMediaParams(
    media,
    { media_key: "movie|tt2||", url: "https://cdn.example/y.m3u8" },
    0
  );
  assert.equal(params.streamCandidates, undefined);
});

test("without a shared source the party opens the source picker", async () => {
  const calls = [];
  Router.navigate = async (route, params) => {
    calls.push({ route, params });
    return true;
  };
  try {
    await openPartyMedia(media, null, 1000);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].route, "stream", "the player would hang without a source");
    assert.equal(calls[0].params.itemId, "tt1");
  } finally {
    Router.navigate = originalNavigate;
  }
});

test("with a shared source the party opens the player directly", async () => {
  const calls = [];
  Router.navigate = async (route, params) => {
    calls.push({ route, params });
    return true;
  };
  try {
    await openPartyMedia(media, { media_key: KEY, url: "https://cdn.example/x.m3u8" }, 0);
    assert.equal(calls[0].route, "player");
    assert.equal(calls[0].params.streamCandidates.length, 1);
  } finally {
    Router.navigate = originalNavigate;
  }
});
