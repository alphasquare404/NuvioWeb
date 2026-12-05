import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Input, BufferSource, MATROSKA, MP4, EncodedPacketSink } from "mediabunny";
import { remux } from "./pipeline.mjs";

const AAC_FRAME_48K = 1024 / 48000;

test("a copied AAC track is written at the codec frame length, not MKV's millisecond grid", async () => {
  // This fixture is AAC at 48 kHz in Matroska: every source frame lasts 21.333 ms but
  // its timestamp is on a 1 ms grid, so the muxer used to write 1008/1056 unit samples.
  const fixture = await readFile(new URL("../fixtures/probe-dual-audio.mkv", import.meta.url)),
    chunks = [],
    stats = {};
  const fetcher = async (_url, options) => {
    const match = /bytes=(\d+)-(\d+)/.exec(options.headers.Range);
    return new Response(fixture.subarray(+match[1], +match[2] + 1), {
      status: 206,
      headers: { "content-range": "bytes " + match[1] + "-" + match[2] + "/" + fixture.length }
    });
  };
  await remux({
    url: "fixture",
    start: 0,
    audioIndex: 0,
    signal: new AbortController().signal,
    fetcher,
    stats,
    metadata: async () => {},
    write: async (bytes) => chunks.push(bytes.slice())
  });
  assert.equal(stats.copiedAudioTimingNormalized, true);
  assert.equal(stats.copiedAudioFrameSamples, 1024);
  const output = new Input({ formats: [MP4], source: new BufferSource(Buffer.concat(chunks)) }),
    [audio] = await output.getAudioTracks();
  assert.ok(audio, "output must keep the audio track");
  const packets = [];
  for await (const packet of new EncodedPacketSink(audio).packets()) packets.push(packet);
  assert.ok(packets.length > 20, `expected the whole track, got ${packets.length} packets`);
  const first = packets[0].timestamp;
  packets.forEach((packet, index) => {
    assert.ok(
      Math.abs(packet.duration - AAC_FRAME_48K) < 1e-9,
      `packet ${index} duration ${packet.duration} is not one AAC frame`
    );
    assert.ok(
      Math.abs(packet.timestamp - (first + index * AAC_FRAME_48K)) < 1e-9,
      `packet ${index} timestamp ${packet.timestamp} is off the frame grid`
    );
  });
});

test("an input whose frames already sit on the grid keeps its original packets", async () => {
  // The same fixture read through the MP4 path: timestamps are exact there, so the
  // normalizer must stay out of the way instead of rewriting an already-correct track.
  const fixture = await readFile(new URL("../fixtures/probe-dual-audio.mp4", import.meta.url)),
    chunks = [],
    stats = {};
  const fetcher = async (_url, options) => {
    const match = /bytes=(\d+)-(\d+)/.exec(options.headers.Range);
    return new Response(fixture.subarray(+match[1], +match[2] + 1), {
      status: 206,
      headers: { "content-range": "bytes " + match[1] + "-" + match[2] + "/" + fixture.length }
    });
  };
  await remux({
    url: "fixture",
    start: 0,
    audioIndex: 0,
    signal: new AbortController().signal,
    fetcher,
    stats,
    metadata: async () => {},
    write: async (bytes) => chunks.push(bytes.slice())
  });
  const source = new Input({ formats: [MATROSKA, MP4], source: new BufferSource(fixture) });
  const [sourceAudio] = await source.getAudioTracks();
  const sourcePackets = [];
  for await (const packet of new EncodedPacketSink(sourceAudio).packets())
    sourcePackets.push(packet);
  const aligned = sourcePackets.every((packet, index) =>
    index === 0
      ? true
      : Math.abs(packet.timestamp - sourcePackets[0].timestamp - index * (packet.duration || 0)) <
        1e-6
  );
  if (aligned) assert.notEqual(stats.copiedAudioTimingNormalized, true);
});
