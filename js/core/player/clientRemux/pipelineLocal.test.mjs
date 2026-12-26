import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Input, BufferSource, ALL_FORMATS, EncodedPacketSink } from "mediabunny";
import { remux } from "./pipeline.mjs";

for (const [file, container, videoCodec, audioCodec] of [
  ["probe-dual-audio.mp4", "MP4", "avc", "aac"],
  ["remux-hevc-eac3.mkv", "Matroska", "hevc", "eac3"]
])
  test(`an offline ${file} remuxes from its stored bytes without a network fetch`, async () => {
    const bytes = await readFile(new URL("../fixtures/" + file, import.meta.url));
    const chunks = [];
    let info;
    await remux({
      url: "blob:offline-download",
      sourceFile: new Blob([bytes], {
        type: container === "Matroska" ? "video/x-matroska" : "video/mp4"
      }),
      signal: new AbortController().signal,
      fetcher: () => assert.fail("an offline source must not use fetch"),
      metadata: async (value) => {
        info = value;
      },
      write: async (data) => chunks.push(data.slice())
    });
    assert.equal(info.sourceContainer, container);
    assert.equal(info.sourceSizeBytes, bytes.length);
    assert.equal(info.video, videoCodec);
    assert.equal(info.audio, audioCodec);
    const source = new Input({ formats: ALL_FORMATS, source: new BufferSource(bytes) });
    const output = new Input({
      formats: ALL_FORMATS,
      source: new BufferSource(Buffer.concat(chunks))
    });
    const hashes = async (track) => {
      const result = [];
      for await (const packet of new EncodedPacketSink(track).packets())
        result.push(createHash("sha256").update(packet.data).digest("hex"));
      return result;
    };
    try {
      assert.match(info.mime, /^video\/mp4;/);
      assert.deepEqual(
        await hashes(await output.getPrimaryVideoTrack()),
        await hashes(await source.getPrimaryVideoTrack())
      );
      assert.deepEqual(
        await hashes((await output.getAudioTracks())[0]),
        await hashes((await source.getAudioTracks())[0])
      );
    } finally {
      source.dispose();
      output.dispose();
    }
  });
