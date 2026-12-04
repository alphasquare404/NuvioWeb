import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { remuxLibraryPolicy } from "../../../../scripts/remuxLibraryPolicy.mjs";

test("HLS exposes source audio metadata and remuxes the selected track", async () => {
  const segment = await readFile(
    new URL("../fixtures/hls-audio-languages.mpegts", import.meta.url)
  );
  const { outputFiles } = await build({
    stdin: {
      contents: `
        export { BufferSource, EncodedPacketSink, Input, MP4 } from "mediabunny";
        export { openAdaptiveInput } from "./adaptiveInput.mjs";
        export { remux } from "./pipeline.mjs";
      `,
      resolveDir: fileURLToPath(new URL("./", import.meta.url))
    },
    bundle: true,
    format: "esm",
    minify: true,
    write: false,
    plugins: [remuxLibraryPolicy()]
  });
  const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`;
  const { BufferSource, EncodedPacketSink, Input, MP4, openAdaptiveInput, remux } = await import(
    moduleUrl
  );
  const master = [
    "#EXTM3U",
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="English",LANGUAGE="en",DEFAULT=NO,AUTOSELECT=YES,URI="en.m3u8"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Hindi",LANGUAGE="hi",DEFAULT=YES,AUTOSELECT=YES,URI="hi.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=400000,CODECS="avc1.64001f,mp4a.40.2",AUDIO="audio"',
    "video.m3u8",
    ""
  ].join("\n");
  const masterUrl = "https://fixture.invalid/master.m3u8";
  const masterInput = await openAdaptiveInput({
    url: masterUrl,
    kind: "hls",
    fetcher: async (resource) => {
      assert.equal(resource, masterUrl);
      return new Response(master, {
        headers: { "Content-Type": "application/vnd.apple.mpegurl" }
      });
    }
  });
  try {
    const dispositions = await Promise.all(
      (await masterInput.getAudioTracks()).map((track) => track.getDisposition())
    );
    assert.deepEqual(
      dispositions.map(({ default: autoselect }) => autoselect),
      [true, true]
    );
    assert.deepEqual(
      dispositions.map(({ sourceDefault }) => sourceDefault),
      [false, true]
    );
  } finally {
    masterInput.dispose();
  }

  const url = "https://fixture.invalid/media.m3u8";
  const playlist =
    "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-PLAYLIST-TYPE:VOD\n" +
    "#EXTINF:1.0,\nsegment.ts\n#EXT-X-ENDLIST\n";
  const fetcher = async (resource, options) => {
    if (resource === url)
      return new Response(playlist, {
        headers: { "Content-Type": "application/vnd.apple.mpegurl" }
      });
    assert.equal(resource, new URL("segment.ts", url).href);
    const headers = { "Content-Type": "image/jpeg" };
    const range = new Headers(options.headers).get("range");
    if (!range) return new Response(segment, { headers });
    const [, first, last] = /^bytes=(\d+)-(\d*)$/.exec(range);
    const start = Number(first);
    const end = last ? Math.min(Number(last), segment.length - 1) : segment.length - 1;
    if (start > end)
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${segment.length}` }
      });
    return new Response(segment.subarray(start, end + 1), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${segment.length}` }
    });
  };
  const languages = ["eng", "hin", "kor"];
  const input = await openAdaptiveInput({ url, kind: "hls", fetcher });
  let selectedAudioPacket;
  try {
    const tracks = await input.getAudioTracks();
    assert.deepEqual(await Promise.all(tracks.map((track) => track.getLanguageCode())), languages);
    selectedAudioPacket = (await new EncodedPacketSink(tracks[2]).getFirstPacket()).data.slice();
  } finally {
    input.dispose();
  }

  const chunks = [];
  let info;
  await remux({
    url,
    adaptiveKind: "hls",
    signal: new AbortController().signal,
    fetcher,
    audioIndex: 2,
    metadata: (value) => {
      info = value;
    },
    write: (bytes) => chunks.push(bytes.slice())
  });
  assert.equal(info.audioIndex, 2);
  assert.equal(info.video, "avc");
  assert.equal(info.audio, "aac");
  assert.deepEqual(
    info.audioTracks.map((track) => track.language),
    languages
  );
  assert.ok(info.audioTracks.every((track) => track.supported));

  const output = new Input({ formats: [MP4], source: new BufferSource(Buffer.concat(chunks)) });
  try {
    assert.equal(await (await output.getPrimaryVideoTrack()).getCodec(), "avc");
    const audio = await output.getPrimaryAudioTrack();
    assert.equal(await audio.getCodec(), "aac");
    // The MPEG-TS fixture wraps each AAC packet in a seven-byte ADTS header.
    assert.deepEqual(
      (await new EncodedPacketSink(audio).getFirstPacket()).data,
      selectedAudioPacket.subarray(7)
    );
  } finally {
    output.dispose();
  }
});
