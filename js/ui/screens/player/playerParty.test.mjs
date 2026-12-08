import assert from "node:assert/strict";
import test from "node:test";
import { createPlayerPartyMethods } from "./playerParty.js";

function party(overrides = {}) {
  return {
    id: "p1",
    code: "AB23CD",
    memberId: "m1",
    hostMemberId: "m1",
    maxMembers: 8,
    hostOnly: false,
    sharing: false,
    mediaKey: "series|tt123|2|3",
    media: {
      type: "series",
      meta_id: "tt123",
      meta_type: "series",
      video_id: "tt123:2:3",
      season: 2,
      episode: 3,
      title: "Show",
      episode_title: "Episode"
    },
    members: [
      { id: "m1", display_name: "Host" },
      { id: "m2", display_name: "Guest" }
    ],
    presence: {},
    ...overrides
  };
}

function makePlayer(overrides = {}) {
  const methods = createPlayerPartyMethods({
    t: (_key, params, fallback) => {
      const text = String(fallback ?? "");
      return text.replace(/%(\d+)\$[a-z]/gi, (_match, index) =>
        String(params?.[Number(index) - 1] ?? "")
      );
    },
    escapeHtml: (value) => String(value ?? ""),
    escapeAttribute: (value) => String(value ?? ""),
    PlayerController: {
      video: null,
      currentPlaybackUrl: "",
      currentPlaybackHeaders: {}
    }
  });
  const player = {
    ...methods,
    params: {
      itemId: "tt123",
      itemType: "series",
      videoId: "tt123:2:3",
      season: 2,
      episode: 3,
      playerTitle: "Show",
      episodeTitle: "Episode",
      itemPoster: "https://img.example/poster.jpg"
    },
    buildPlaybackIdentityContext: () => ({
      itemType: "series",
      imdbId: "tt123",
      tmdbId: 0,
      traktId: 0,
      season: 2,
      episode: 3
    }),
    partySession: { party: party() },
    partyAvailability: true,
    partyDialogMessage: "",
    partySharedStream: null,
    partyDialogVisible: false,
    ...overrides
  };
  return player;
}

test("party media carries the episode identity and artwork", () => {
  const player = makePlayer();
  const media = player.partyMedia();
  assert.equal(media.type, "series");
  assert.equal(media.meta_id, "tt123");
  assert.equal(media.meta_type, "series");
  assert.equal(media.video_id, "tt123:2:3");
  assert.equal(media.season, 2);
  assert.equal(media.episode, 3);
  assert.equal(media.title, "Show");
  assert.equal(media.episode_title, "Episode");
  assert.equal(media.poster, "https://img.example/poster.jpg");
});

test("a movie party media has no season or episode", () => {
  const player = makePlayer({
    params: { itemId: "tt900", itemType: "movie", playerTitle: "Film" },
    buildPlaybackIdentityContext: () => ({
      itemType: "movie",
      imdbId: "tt900",
      tmdbId: 0,
      traktId: 0,
      season: null,
      episode: null
    })
  });
  const media = player.partyMedia();
  assert.equal(media.type, "movie");
  assert.equal(media.season, null);
  assert.equal(media.episode, null);
});

test("only a shareable http stream is offered to the party", () => {
  const player = makePlayer({
    activePlaybackUrl: "https://cdn.example/video.mkv",
    getCurrentStreamCandidate: () => ({
      url: "https://cdn.example/video.mkv",
      name: "1080p",
      behaviorHints: { filename: "video.mkv", videoSize: 1234 }
    })
  });
  const stream = player.partyCurrentStream();
  assert.equal(stream.url, "https://cdn.example/video.mkv");
  assert.equal(stream.media_key, "series|tt123|2|3");
  assert.equal(stream.name, "1080p");
  assert.equal(stream.filename, "video.mkv");
  assert.equal(stream.video_size, 1234);

  const blobPlayer = makePlayer({
    activePlaybackUrl: "blob:https://app.example/123",
    getCurrentStreamCandidate: () => ({ url: "blob:https://app.example/123" })
  });
  assert.equal(blobPlayer.partyCurrentStream(), null);
});

test("the party panel shows the server seat count, code and members", () => {
  const player = makePlayer();
  const markup = player.partyDialogMarkup();
  assert.match(markup, /AB2 3CD/);
  assert.match(markup, /2 of 8 seats/);
  assert.match(markup, /Host/);
  assert.match(markup, /Guest/);
  assert.match(markup, /data-party-action="end"/);
});

test("party media uses the player itemId and carries the native source block", () => {
  const player = makePlayer({
    params: {
      itemId: "tt777",
      itemType: "movie",
      videoId: "tt777",
      playerTitle: "Film"
    },
    buildPlaybackIdentityContext: () => ({
      itemType: "movie",
      imdbId: "tt999",
      tmdbId: 0,
      traktId: 0,
      season: null,
      episode: null
    }),
    getCurrentStreamCandidate: () => ({
      name: "1080p",
      behaviorHints: { filename: "film.mkv", videoSize: 4321, bingeGroup: "binge" }
    })
  });
  const media = player.partyMedia();
  assert.equal(media.meta_id, "tt777");
  assert.equal(media.source.filename, "film.mkv");
  assert.equal(media.source.video_size, 4321);
  assert.equal(media.source.binge_group, "binge");
  assert.equal(media.source.name, "1080p");
});

test("the shared stream matches the native app payload, including header fallbacks", () => {
  const player = makePlayer({
    activePlaybackUrl: "https://cdn.example/live.m3u8",
    getCurrentStreamCandidate: () => ({
      url: "https://cdn.example/live.m3u8",
      name: "HD",
      description: "Live",
      addonName: "Addon",
      addonId: "addon-1",
      addonLogo: "https://img.example/logo.png",
      behaviorHints: {
        filename: "live.m3u8",
        videoSize: 999,
        bingeGroup: "bg",
        proxyHeaders: {
          request: { Referer: "https://ref.example" },
          response: { "X-Test": "value" }
        }
      }
    })
  });
  const stream = player.partyCurrentStream();
  assert.equal(stream.media_key, "series|tt123|2|3");
  assert.equal(stream.url, "https://cdn.example/live.m3u8");
  assert.deepEqual(stream.headers, { Referer: "https://ref.example" });
  assert.deepEqual(stream.response_headers, { "X-Test": "value" });
  assert.equal(stream.addon_name, "Addon");
  assert.equal(stream.addon_id, "addon-1");
  assert.equal(stream.addon_logo, "https://img.example/logo.png");
  assert.equal(stream.filename, "live.m3u8");
  assert.equal(stream.video_size, 999);
  assert.equal(stream.binge_group, "bg");
  assert.deepEqual(stream.badges, []);

  const torrentPlayer = makePlayer({
    activePlaybackUrl: "https://cdn.example/file.mkv",
    getCurrentStreamCandidate: () => ({
      url: "https://cdn.example/file.mkv",
      engineFs: { infoHash: "abc" }
    })
  });
  assert.equal(torrentPlayer.partyCurrentStream(), null, "device-local torrents are not shared");

  const serverPlayer = makePlayer({
    activePlaybackUrl: "https://cdn.example/file.mkv",
    getCurrentStreamCandidate: () => ({
      url: "https://cdn.example/file.mkv",
      serverPlayback: true
    })
  });
  assert.equal(serverPlayer.partyCurrentStream(), null, "server-local playback is not shared");
});
test("a guest panel offers leaving but not host controls", () => {
  const player = makePlayer({
    partySession: { party: party({ memberId: "m2", hostMemberId: "m1" }) }
  });
  const markup = player.partyDialogMarkup();
  assert.match(markup, /data-party-action="leave"/);
  assert.equal(markup.includes('data-party-action="end"'), false);
});
