import test from "node:test";
import assert from "node:assert/strict";
import { offlineDeviceSupportsOutput } from "../player/clientRemux/conversionFormat.mjs";
import {
  OFFLINE_CONVERSION_METHODS,
  OFFLINE_CONVERSION_ROUTES,
  chooseOfflineConversionRoute,
  classifyOfflineDownloadForDevice,
  offlineConversionFileName,
  offlineConversionNeedsRun
} from "./offlineConversionPolicy.js";

const iphoneCapabilities = {
  h264: true,
  hevc: true,
  av1: false,
  vp9: false,
  vp8: false,
  aac: true,
  eac3: true,
  ac3: true,
  opus: false,
  flac: false,
  vorbis: false,
  containers: {
    mp4: true,
    webm: false,
    mkv: false,
    ts: false,
    avi: false
  }
};

function probe(formatMimeType, videoCodec, audioCodec = "aac", extra = {}) {
  return {
    formatMimeType,
    videoCodec,
    audioCodec,
    hasAudio: audioCodec !== "",
    audioChannels: 2,
    audioStreams: audioCodec ? [{ index: 0, codec: audioCodec, channels: 2 }] : [],
    ...extra
  };
}

test("local classification uses the playback ladder for direct, remux, audio and full transcode", () => {
  assert.equal(
    classifyOfflineDownloadForDevice({
      probe: probe("video/mp4", "h264", "aac"),
      capabilities: iphoneCapabilities
    }).method,
    OFFLINE_CONVERSION_METHODS.DIRECT
  );
  assert.equal(
    classifyOfflineDownloadForDevice({
      probe: probe("video/x-matroska", "h264", "aac"),
      capabilities: iphoneCapabilities
    }).method,
    OFFLINE_CONVERSION_METHODS.REMUX
  );
  assert.equal(
    classifyOfflineDownloadForDevice({
      probe: probe("video/x-matroska", "h264", "eac3"),
      capabilities: { ...iphoneCapabilities, eac3: false }
    }).method,
    OFFLINE_CONVERSION_METHODS.AUDIO_TRANSCODE
  );
  assert.equal(
    classifyOfflineDownloadForDevice({
      probe: probe("video/x-matroska", "hevc", "aac"),
      capabilities: { ...iphoneCapabilities, hevc: false }
    }).method,
    OFFLINE_CONVERSION_METHODS.TRANSCODE
  );
});

test("unknown file facts resolve to full transcode rather than a silent pass-through", () => {
  assert.equal(
    classifyOfflineDownloadForDevice({
      probe: probe("video/mp4", "weird-codec", "aac"),
      capabilities: iphoneCapabilities
    }).method,
    OFFLINE_CONVERSION_METHODS.TRANSCODE
  );
});

test("a remux follows the configured remux route, and falls back to transcode only when remux is unavailable", () => {
  const remuxServer = chooseOfflineConversionRoute({
    method: OFFLINE_CONVERSION_METHODS.REMUX,
    remuxMode: "server",
    transcodeMode: "client",
    serverRemuxAvailable: true,
    clientAvailable: true
  });
  assert.deepEqual(remuxServer, {
    route: OFFLINE_CONVERSION_ROUTES.SERVER,
    method: OFFLINE_CONVERSION_METHODS.REMUX
  });

  const remuxClient = chooseOfflineConversionRoute({
    method: OFFLINE_CONVERSION_METHODS.REMUX,
    remuxMode: "client",
    transcodeMode: "server",
    serverTranscodeAvailable: true,
    clientAvailable: true
  });
  assert.deepEqual(remuxClient, {
    route: OFFLINE_CONVERSION_ROUTES.CLIENT,
    method: OFFLINE_CONVERSION_METHODS.REMUX
  });

  const fallback = chooseOfflineConversionRoute({
    method: OFFLINE_CONVERSION_METHODS.REMUX,
    remuxMode: "server",
    transcodeMode: "client",
    serverRemuxAvailable: false,
    clientAvailable: true
  });
  assert.deepEqual(fallback, {
    route: OFFLINE_CONVERSION_ROUTES.CLIENT,
    method: OFFLINE_CONVERSION_METHODS.TRANSCODE
  });
});

test("audio and full transcode follow the configured transcode route only", () => {
  assert.deepEqual(
    chooseOfflineConversionRoute({
      method: OFFLINE_CONVERSION_METHODS.AUDIO_TRANSCODE,
      remuxMode: "client",
      transcodeMode: "server",
      serverTranscodeAvailable: true,
      clientAvailable: true
    }),
    {
      route: OFFLINE_CONVERSION_ROUTES.SERVER,
      method: OFFLINE_CONVERSION_METHODS.AUDIO_TRANSCODE
    }
  );
  assert.deepEqual(
    chooseOfflineConversionRoute({
      method: OFFLINE_CONVERSION_METHODS.TRANSCODE,
      remuxMode: "server",
      transcodeMode: "client",
      serverRemuxAvailable: true,
      clientAvailable: true
    }),
    {
      route: OFFLINE_CONVERSION_ROUTES.CLIENT,
      method: OFFLINE_CONVERSION_METHODS.TRANSCODE
    }
  );
  assert.deepEqual(
    chooseOfflineConversionRoute({
      method: OFFLINE_CONVERSION_METHODS.TRANSCODE,
      remuxMode: "server",
      transcodeMode: "server",
      serverRemuxAvailable: true,
      serverTranscodeAvailable: false,
      clientAvailable: true
    }),
    { route: null, method: OFFLINE_CONVERSION_METHODS.TRANSCODE }
  );
});

test("conversion output support is limited to MP4 and the requested codec profile", () => {
  const capabilities = {
    ...iphoneCapabilities,
    hevc: false
  };
  assert.equal(
    offlineDeviceSupportsOutput({
      mime: 'video/mp4; codecs="avc1.4d401f,mp4a.40.2"',
      capabilities
    }),
    true
  );
  assert.equal(
    offlineDeviceSupportsOutput({
      mime: 'video/mp4; codecs="avc1.4d401f,mp4a.40.2"',
      capabilities,
      profile: "h264-aac"
    }),
    true
  );
  assert.equal(
    offlineDeviceSupportsOutput({
      mime: 'video/mp4; codecs="hvc1.1.6.L120.90,mp4a.40.2"',
      capabilities
    }),
    false
  );
  assert.equal(
    offlineDeviceSupportsOutput({
      mime: 'video/webm; codecs="vp9,opus"',
      capabilities
    }),
    false
  );
  assert.equal(
    offlineDeviceSupportsOutput({
      mime: 'video/mp4; codecs="avc1.4d401f"',
      capabilities: { ...capabilities, containers: { mp4: false } }
    }),
    false
  );
});

test("conversion bookkeeping only retries complete downloads that asked for it", () => {
  assert.equal(
    offlineConversionNeedsRun({ status: "completed", convertToSupportedFormat: true }),
    true
  );
  assert.equal(
    offlineConversionNeedsRun({
      status: "completed",
      convertToSupportedFormat: true,
      offlineConversionStatus: "processing"
    }),
    true
  );
  assert.equal(
    offlineConversionNeedsRun({
      status: "completed",
      convertToSupportedFormat: true,
      offlineConversionStatus: "completed"
    }),
    false
  );
  assert.equal(
    offlineConversionNeedsRun({
      status: "completed",
      convertToSupportedFormat: true,
      offlineConversionStatus: "failed"
    }),
    false
  );
  assert.equal(
    offlineConversionNeedsRun({ status: "downloading", convertToSupportedFormat: true }),
    false
  );
  assert.equal(offlineConversionNeedsRun({ status: "completed" }), false);
  assert.equal(offlineConversionFileName("episode:abc/123"), "episode-abc-123-converted.mp4");
});
