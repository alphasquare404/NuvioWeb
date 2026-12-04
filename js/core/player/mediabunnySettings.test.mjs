import assert from "node:assert/strict";
import test from "node:test";
import { normalizePlayerSettings } from "../../data/local/playerSettingsStore.js";
import { shouldRouteToDecodePlayback } from "./mediabunnySettings.js";
import { adaptivePlaybackPlan, nextAdaptiveFallback } from "./adaptivePlayback.js";

test("Mediabunny preserves existing playback and migrates an explicit movi selection", () => {
  assert.equal(normalizePlayerSettings({}).mediabunnyEnabled, true);
  assert.equal(normalizePlayerSettings({ playerEngine: "native" }).mediabunnyMode, "process");
  assert.equal(normalizePlayerSettings({ playerEngine: "movi" }).mediabunnyMode, "decode");
  const updated = normalizePlayerSettings({
    playerEngine: "movi",
    mediabunnyEnabled: false,
    mediabunnyMode: "process",
    preferredAudioLanguage: "ja"
  });
  assert.equal(updated.mediabunnyMode, "process");
  assert.equal(updated.mediabunnyEnabled, false);
  assert.equal(updated.preferredAudioLanguage, "ja");
});

test("Decode & Play is opt-in and fallback does not route back to Decode & Play", () => {
  const source = { streamUrl: "https://media.example/video.mkv" };
  const scope = { isSecureContext: true, AudioContext: function AudioContext() {} };
  const settings = { mediabunnyEnabled: true, mediabunnyMode: "decode" };
  assert.equal(shouldRouteToDecodePlayback(source, settings, scope), true);
  assert.equal(
    shouldRouteToDecodePlayback(source, { ...settings, mediabunnyMode: "process" }, scope),
    false
  );
  assert.equal(
    shouldRouteToDecodePlayback(source, { ...settings, mediabunnyEnabled: false }, scope),
    false
  );
  assert.equal(
    shouldRouteToDecodePlayback({ ...source, skipMediabunnyDecode: true }, settings, scope),
    false
  );
  assert.equal(
    shouldRouteToDecodePlayback(
      { ...source, externalFrameUrl: "https://example.test" },
      settings,
      scope
    ),
    false
  );
  assert.equal(
    shouldRouteToDecodePlayback(source, settings, { ...scope, isSecureContext: false }),
    false
  );
});

test("fallback on the current file leaves other eligible sources on Decode Only", () => {
  const source = { streamUrl: "https://media.example/video.mkv" };
  const scope = { isSecureContext: true, AudioContext: function AudioContext() {} };
  const settings = { mediabunnyEnabled: true, mediabunnyMode: "decode" };
  assert.equal(
    shouldRouteToDecodePlayback({ ...source, skipMediabunnyDecode: true }, settings, scope),
    false
  );
  assert.equal(
    shouldRouteToDecodePlayback({ streamUrl: "https://media.example/B.mkv" }, settings, scope),
    true
  );
});

test("HLS and DASH follow Decode Only unless the streaming player is selected", () => {
  const scope = { isSecureContext: true, AudioContext: function AudioContext() {} };
  const settings = normalizePlayerSettings({ mediabunnyMode: "decode" });
  const streaming = normalizePlayerSettings({ ...settings, useStreamingPlayerForAdaptive: true });
  for (const source of [
    { streamUrl: "https://media.test/movie.m3u8?key=signed" },
    { streamUrl: "https://media.test/movie.mpd" },
    { streamUrl: "https://media.test/movie", mediaSourceType: "application/dash+xml" }
  ]) {
    assert.equal(shouldRouteToDecodePlayback(source, settings, scope), true);
    assert.equal(shouldRouteToDecodePlayback(source, streaming, scope), false);
  }
  assert.equal(
    shouldRouteToDecodePlayback({ streamUrl: "https://media.test/file.mkv" }, streaming, scope),
    true
  );
  assert.equal(
    shouldRouteToDecodePlayback(
      { streamUrl: "https://media.test/api/transcode/result.m3u8" },
      settings,
      scope
    ),
    false
  );
});

test("adaptive processing retries the same source with client conversion and exits on transport errors", () => {
  const attempt = {
    sourceUrl: "https://media.test/movie.mpd",
    adaptiveKind: "dash",
    route: "remux"
  };
  assert.equal(
    nextAdaptiveFallback(attempt, { detail: "client-output-audio-codec-unsupported" }),
    "audio-transcode"
  );
  assert.equal(
    nextAdaptiveFallback(attempt, { detail: "client-output-video-codec-unsupported" }),
    "transcode"
  );
  assert.equal(nextAdaptiveFallback(attempt, { detail: "adaptive-source-read-failed" }), "direct");
  assert.equal(nextAdaptiveFallback({ ...attempt, route: "direct" }), null);
  const converted = adaptivePlaybackPlan({ ...attempt, route: "transcode" });
  assert.equal(converted.adaptiveKind, "dash");
  assert.equal(converted.route, "client");
  assert.equal(converted.sourceUrl, attempt.sourceUrl);
});
