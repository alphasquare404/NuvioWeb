import assert from "node:assert/strict";
import test from "node:test";
import { openDashPlaylist } from "./dashPlaylist.mjs";

const manifestUrl = "https://media.test/streams/master.mpd";
const adaptation = (id, type, language, bandwidth, role = "") => `
  <AdaptationSet mimeType="${type}/mp4" lang="${language}">
    ${role ? `<Role schemeIdUri="urn:mpeg:dash:role:2011" value="${role}"/>` : ""}
    <Representation id="${id}" bandwidth="${bandwidth}" codecs="${type === "video" ? "avc1.64001f" : "mp4a.40.2"}">
      <SegmentTemplate timescale="1000" initialization="$RepresentationID$/init.m4s" media="$RepresentationID$/$Number$.m4s" startNumber="10">
        <SegmentTimeline><S t="0" d="1500" r="1"/></SegmentTimeline>
      </SegmentTemplate>
    </Representation>
  </AdaptationSet>`;

test("DASH exposes a video rendition and separate audio tracks without downloading their data", async () => {
  const manifest = `<MPD type="static" mediaPresentationDuration="PT3S" xmlns="urn:mpeg:dash:schema:mpd:2011">
    <Period start="PT0S">
      ${adaptation("video-low", "video", "und", 500000)}
      ${adaptation("video-hi", "video", "und", 1300000)}
      ${adaptation("audio-id", "audio", "id", 96000)}
      ${adaptation("audio-en", "audio", "en", 96000)}
    </Period>
  </MPD>`;
  const requests = [];
  const { inputUrl, fetchSource } = await openDashPlaylist(manifestUrl, async (url) => {
    requests.push(url);
    const response = new Response(manifest);
    Object.defineProperty(response, "url", { value: "https://cdn.test/redirected/master.mpd" });
    return response;
  });
  const master = await (await fetchSource(inputUrl)).text();
  assert.match(master, /TYPE=AUDIO.*LANGUAGE="id",DEFAULT=NO,AUTOSELECT=YES/);
  assert.match(master, /TYPE=AUDIO.*LANGUAGE="en",DEFAULT=NO,AUTOSELECT=YES/);
  assert.match(master, /#EXT-X-STREAM-INF:BANDWIDTH=1300000/);
  const videoUrl = master.split("\n").find((line) => line.endsWith("/video.m3u8"));
  const video = await (await fetchSource(videoUrl)).text();
  assert.match(video, /URI="https:\/\/cdn\.test\/redirected\/video-hi\/init\.m4s"/);
  assert.match(video, /#EXTINF:1.5,\nhttps:\/\/cdn\.test\/redirected\/video-hi\/10\.m4s/);
  assert.match(video, /#EXTINF:1.5,\nhttps:\/\/cdn\.test\/redirected\/video-hi\/11\.m4s/);
  assert.deepEqual(requests, [manifestUrl]);
});

test("DASH preserves the MPD's main audio role as the default", async () => {
  const manifest = `<MPD type="static" mediaPresentationDuration="PT3S" xmlns="urn:mpeg:dash:schema:mpd:2011">
    <Period start="PT0S">
      ${adaptation("video", "video", "und", 1000000)}
      ${adaptation("audio-id", "audio", "id", 96000)}
      ${adaptation("audio-en", "audio", "en", 96000, "main")}
    </Period>
  </MPD>`;
  const { inputUrl, fetchSource } = await openDashPlaylist(
    manifestUrl,
    async () => new Response(manifest)
  );
  const master = await (await fetchSource(inputUrl)).text();
  assert.match(master, /TYPE=AUDIO.*LANGUAGE="id",DEFAULT=NO,AUTOSELECT=YES/);
  assert.match(master, /TYPE=AUDIO.*LANGUAGE="en",DEFAULT=YES,AUTOSELECT=YES/);
});

test("live DASH and unreadable manifests report a processing failure for fallback", async () => {
  const live = `<MPD type="dynamic" xmlns="urn:mpeg:dash:schema:mpd:2011"><Period>${adaptation("video", "video", "und", 100)}</Period></MPD>`;
  await assert.rejects(
    openDashPlaylist(manifestUrl, async () => new Response(live)),
    /adaptive-dash-live-unsupported/
  );
  await assert.rejects(
    openDashPlaylist(manifestUrl, async () => new Response(null, { status: 403 })),
    {
      message: "adaptive-dash-manifest-http-error",
      httpStatus: 403
    }
  );
});
