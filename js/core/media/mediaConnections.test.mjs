import assert from "node:assert/strict";
import test from "node:test";
import {
  connectMediaServer,
  connectSeerr,
  findMediaServerStreams,
  listSeerrRequests,
  mediaServerPlaybackUrl,
  mediaServerStreamEntries,
  reportMediaServerSession,
  requestSeerrMedia,
  resolveMediaServerPlayback
} from "./mediaConnections.js";

test("Seerr request rows resolve movie and series titles by type and reuse duplicate lookups", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    const { pathname } = new URL(url);
    switch (pathname) {
      case "/api/v1/auth/me":
        return Response.json({ id: 7 });
      case "/api/v1/user/7/requests":
        return Response.json({
          results: [
            { id: 1, type: "movie", media: { tmdbId: 10 } },
            { id: 2, type: "tv", media: { tmdbId: 10 } },
            { id: 3, type: "movie", media: { tmdbId: 10 } },
            { id: 4, type: "movie", media: { tmdbId: 11 } }
          ]
        });
      case "/api/v1/movie/10":
        return Response.json({ title: "Fixture Movie" });
      case "/api/v1/tv/10":
        return Response.json({ name: "Fixture Series" });
      default:
        return new Response(null, { status: 404 });
    }
  });
  const rows = await listSeerrRequests({ url: "https://requests.example.test", userId: 7 });
  assert.deepEqual(
    rows.map(({ title }) => title),
    ["Fixture Movie", "Fixture Series", "Fixture Movie", ""]
  );
  assert.equal(fetch.mock.callCount(), 5);
});

test("Emby login, catalog matching and playback preserve the configured base path", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(options.redirect, "error");
    if (pathname.endsWith("/AuthenticateByName")) {
      assert.equal(pathname, "/home/emby/Users/AuthenticateByName");
      assert.deepEqual(JSON.parse(options.body), { Username: "guest", Pw: "pass" });
      return Response.json({ User: { Id: "viewer" }, AccessToken: "fixture" });
    }
    assert.equal(options.headers["X-Emby-Token"], "fixture");
    assert.equal(searchParams.get("AnyProviderIdEquals"), "imdb.tt12345");
    assert.ok(searchParams.get("Fields")?.includes("MediaSources"));
    return Response.json({
      Items: [
        { Id: "other", ProviderIds: { Imdb: "tt98765" } },
        { Id: "movie", ProviderIds: { Imdb: "tt12345" } }
      ]
    });
  });
  const server = await connectMediaServer({
    kind: "emby",
    name: "",
    url: "https://media.example.test/home",
    username: "guest",
    password: "pass"
  });
  assert.deepEqual(
    (await findMediaServerStreams(server, "movie", "tt12345", {})).map((row) => row.Id),
    ["movie"]
  );
  assert.equal(
    new URL(mediaServerPlaybackUrl(server, "movie")).pathname,
    "/home/emby/Videos/movie/stream"
  );
  const sourceUrl = new URL(mediaServerPlaybackUrl(server, "movie", "source-1"));
  assert.equal(sourceUrl.pathname, "/home/emby/Videos/movie/stream");
  assert.equal(sourceUrl.searchParams.get("mediaSourceId"), "source-1");
  assert.equal(fetch.mock.callCount(), 2);
});

test("media server cards use the source file name and fall back to metadata", () => {
  const entries = mediaServerStreamEntries({
    Id: "movie",
    Name: "Film",
    Container: "mkv",
    MediaSources: [
      {
        Id: "bluray",
        Name: "1080p",
        Path: "D:\\Movies\\Film.2024.1080p.BluRay.mkv",
        Container: "mkv",
        Size: 1024,
        MediaStreams: [
          { Type: "Video", DisplayTitle: "1080p HEVC" },
          { Type: "Audio", DisplayTitle: "DTS-HD MA 5.1" }
        ]
      },
      { Id: "placeholder", Type: "Placeholder", Path: "D:\\Movies\\Trailer.mkv" }
    ]
  });
  assert.deepEqual(entries, [
    {
      sourceId: "bluray",
      title: "1080p",
      description: "1080p HEVC • DTS-HD MA 5.1 • MKV",
      filename: "Film.2024.1080p.BluRay.mkv",
      videoSize: 1024
    }
  ]);
  assert.deepEqual(
    mediaServerStreamEntries({ Id: "movie-2", Name: "Fallback", Container: "mp4" }),
    [{ sourceId: "", title: "Fallback.mp4", description: "", filename: "Fallback.mp4" }]
  );
  assert.deepEqual(
    mediaServerStreamEntries({
      Id: "movie-3",
      Name: "Film",
      Container: "mkv",
      MediaSources: [{ Id: "hidden", Name: "Director's Cut" }]
    }),
    [
      {
        sourceId: "hidden",
        title: "Director's Cut",
        description: "",
        filename: "Film.mkv"
      }
    ]
  );
});

const playbackServer = {
  id: "home",
  kind: "emby",
  url: "https://playback.example.test/home/emby",
  userId: "viewer",
  token: "fixture"
};
const playbackVersion = { itemId: "movie", mediaSourceId: "version-2" };

test("PlaybackInfo negotiates only the chosen version with the browser profile", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).pathname, "/home/emby/Items/movie/PlaybackInfo");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["X-Emby-Token"], "fixture");
    const request = JSON.parse(options.body);
    assert.equal(request.MediaSourceId, "version-2");
    assert.equal(request.UserId, "viewer");
    assert.equal(request.EnableDirectStream, true);
    assert.equal(request.AllowVideoStreamCopy, true);
    assert.equal(request.AllowAudioStreamCopy, true);
    assert.deepEqual(request.DeviceProfile.DirectPlayProfiles[0], {
      Container: "mp4,mov",
      Type: "Video",
      VideoCodec: "h264",
      AudioCodec: "aac,mp3"
    });
    assert.equal(request.DeviceProfile.TranscodingProfiles[0].Protocol, "hls");
    return Response.json({
      PlaySessionId: "direct-session",
      MediaSources: [{ Id: "version-1" }, { Id: "version-2", SupportsDirectPlay: true }]
    });
  });
  const direct = await resolveMediaServerPlayback(playbackServer, playbackVersion);
  assert.equal(direct.url, mediaServerPlaybackUrl(playbackServer, "movie", "version-2"));
  assert.equal(direct.playMethod, "DirectPlay");
  assert.equal(direct.playSessionId, "direct-session");
  assert.equal(fetch.mock.callCount(), 1);
});

test("PlaybackInfo respects returned direct stream and HLS URLs and keeps credentials on the server", async (t) => {
  let source;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ PlaySessionId: "session", MediaSources: [{ Id: "version-2", ...source }] })
  );
  source = { SupportsDirectStream: true, DirectStreamUrl: "Videos/movie/stream.mp4" };
  const direct = await resolveMediaServerPlayback(playbackServer, playbackVersion);
  assert.equal(direct.playMethod, "DirectStream");
  assert.equal(direct.hls, false);
  assert.equal(new URL(direct.url).pathname, "/home/emby/Videos/movie/stream.mp4");
  assert.equal(new URL(direct.url).searchParams.get("api_key"), "fixture");

  source = { TranscodingUrl: "/emby/Videos/movie/master.m3u8?api_key=returned" };
  const transcoded = await resolveMediaServerPlayback(playbackServer, playbackVersion);
  assert.equal(transcoded.playMethod, "Transcode");
  assert.equal(transcoded.hls, true);
  assert.equal(new URL(transcoded.url).pathname, "/home/emby/Videos/movie/master.m3u8");
  assert.equal(new URL(transcoded.url).searchParams.get("api_key"), "returned");
  assert.equal(new URL(transcoded.url).searchParams.get("PlaySessionId"), "session");

  source = { SupportsDirectStream: true, TranscodingUrl: "/emby/Videos/movie/master.m3u8" };
  const remuxed = await resolveMediaServerPlayback(playbackServer, playbackVersion);
  assert.equal(remuxed.playMethod, "DirectStream");
  assert.equal(remuxed.hls, true);

  source = { TranscodingUrl: "//other.example.test/movie/master.m3u8" };
  await assert.rejects(resolveMediaServerPlayback(playbackServer, playbackVersion), /playable URL/);
  source = {};
  await assert.rejects(resolveMediaServerPlayback(playbackServer, playbackVersion), /playable URL/);
});

test("OFF skips PlaybackInfo and HTTP failures fall back to the static URL only in ON mode", async (t) => {
  let response = () => new Response(null, { status: 503 });
  const fetch = t.mock.method(globalThis, "fetch", async () => response());
  const off = await resolveMediaServerPlayback(
    { ...playbackServer, useServerTranscoding: false },
    playbackVersion
  );
  assert.equal(off.processLocally, true);
  assert.equal(off.url, mediaServerPlaybackUrl(playbackServer, "movie", "version-2"));
  assert.equal(fetch.mock.callCount(), 0);
  const fallback = await resolveMediaServerPlayback(playbackServer, playbackVersion);
  assert.equal(fallback.processLocally, false);
  assert.equal(fallback.url, off.url);
  assert.equal(fetch.mock.callCount(), 1);
  response = () => new Response("not JSON");
  await assert.rejects(resolveMediaServerPlayback(playbackServer, playbackVersion), /playable URL/);
});

test("media server reports preserve the negotiated source, session and play method", async (t) => {
  const reports = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    reports.push([new URL(url).pathname, JSON.parse(options.body)]);
    return new Response(null, { status: 204 });
  });
  for (const event of ["start", "progress", "stop"]) {
    await reportMediaServerSession(playbackServer, {
      ...playbackVersion,
      playMethod: "Transcode",
      playSessionId: "session",
      seconds: 12,
      event
    });
  }
  assert.deepEqual(
    reports.map(([path]) => path),
    [
      "/home/emby/Sessions/Playing",
      "/home/emby/Sessions/Playing/Progress",
      "/home/emby/Sessions/Playing/Stopped"
    ]
  );
  for (const [, report] of reports) {
    assert.equal(report.MediaSourceId, "version-2");
    assert.equal(report.PlaySessionId, "session");
    assert.equal(report.PlayMethod, "Transcode");
    assert.equal(report.PositionTicks, 120000000);
  }
});

test("Seerr uses the browser session and refuses to submit as a different account", async (t) => {
  let currentId = 7;
  let submissions = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.credentials, "include");
    assert.equal(options.headers["X-Api-Key"], undefined);
    if (url.endsWith("/request")) {
      submissions++;
      assert.deepEqual(JSON.parse(options.body), { mediaType: "tv", mediaId: 123, seasons: "all" });
    }
    return Response.json({ id: currentId });
  });
  const connection = await connectSeerr({
    url: "https://requests.example.test",
    username: "viewer@example.test",
    password: "pass"
  });
  await requestSeerrMedia(connection, "tv", 123, "all");
  currentId = 8;
  await assert.rejects(requestSeerrMedia(connection, "tv", 123, "all"), /again/);
  assert.equal(submissions, 1);
});

test("Seerr Jellyfin sign-in posts a username to Seerr and checks the resulting session", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, options]);
    return Response.json({ id: 7, displayName: "Viewer" });
  });
  const connection = await connectSeerr({
    url: "https://requests.example.test",
    method: "jellyfin",
    username: " Viewer ",
    password: "fixture"
  });
  assert.deepEqual(connection, { url: "https://requests.example.test", userId: 7, name: "Viewer" });
  assert.deepEqual(
    calls.map(([url]) => url),
    [
      "https://requests.example.test/api/v1/auth/jellyfin",
      "https://requests.example.test/api/v1/auth/me"
    ]
  );
  assert.deepEqual(JSON.parse(calls[0][1].body), { username: "Viewer", password: "fixture" });
  assert.ok(calls.every(([, options]) => options.credentials === "include"));
});
