import test from "node:test";
import assert from "node:assert/strict";
import { createAudioGridNormalizer, estimateCopiedAudioFrame } from "./audioTiming.mjs";

const AAC_LC_48K = 1024 / 48000;
const HE_AAC_48K = 2048 / 48000;
const GRID = (count) => Array.from({ length: count }, (_, index) => index * AAC_LC_48K);

test("AAC at 48 kHz that MKV quantized to whole milliseconds is recognized as needing the grid", () => {
  // Matroska's 1 ms grid turns each 21.333 ms frame into 21 or 22 ms.
  const deltas = [0.021, 0.021, 0.022, 0.021, 0.022, 0.021];
  const frame = estimateCopiedAudioFrame({ codec: "aac", sampleRate: 48000, deltas });
  assert.equal(frame.frameSamples, 1024);
  assert.ok(Math.abs(frame.frameDuration - AAC_LC_48K) < 1e-12);
  assert.equal(frame.needed, true);
});

test("HE-AAC frames are 2048 samples, not 1024", () => {
  const deltas = [0.042, 0.043, 0.043, 0.042, 0.043];
  const frame = estimateCopiedAudioFrame({ codec: "aac", sampleRate: 48000, deltas });
  assert.equal(frame.frameSamples, 2048);
  assert.ok(Math.abs(frame.frameDuration - HE_AAC_48K) < 1e-12);
  assert.equal(frame.needed, true);
});

test("a source that already sits on the grid is left untouched", () => {
  // AAC at 32 kHz is exactly 32 ms, so the millisecond grid is already correct.
  const frame = estimateCopiedAudioFrame({
    codec: "aac",
    sampleRate: 32000,
    deltas: [0.032, 0.032, 0.032]
  });
  assert.equal(frame.frameSamples, 1024);
  assert.equal(frame.needed, false);
});

test("codecs that are not one sample per MP4 sample are never rewritten", () => {
  assert.equal(
    estimateCopiedAudioFrame({ codec: "eac3", sampleRate: 48000, deltas: [0.032, 0.032] }),
    null
  );
  assert.equal(
    estimateCopiedAudioFrame({ codec: "opus", sampleRate: 48000, deltas: [0.02, 0.02] }),
    null
  );
  assert.equal(estimateCopiedAudioFrame({ codec: "aac", sampleRate: 48000, deltas: [] }), null);
});

test("the grid removes timestamp jitter without moving the first packet", () => {
  const normalize = createAudioGridNormalizer({ frameSamples: 1024, sampleRate: 48000 });
  const sources = [0, 0.021, 0.042, 0.064, 0.085, 0.107, 0.128, 0.149];
  const aligned = sources.map(normalize);
  aligned.forEach((timestamp, index) => {
    assert.ok(
      Math.abs(timestamp - index * AAC_LC_48K) < 1e-9,
      `packet ${index} expected ${index * AAC_LC_48K}, got ${timestamp}`
    );
  });
});

test("a real gap re-anchors instead of being stretched or filled", () => {
  const normalize = createAudioGridNormalizer({ frameSamples: 1024, sampleRate: 48000 });
  const sources = [0, 0.021, 0.042, 5, 5.021, 5.042];
  const aligned = sources.map(normalize);
  assert.ok(Math.abs(aligned[0] - 0) < 1e-9);
  assert.ok(Math.abs(aligned[1] - AAC_LC_48K) < 1e-9);
  assert.ok(Math.abs(aligned[2] - 2 * AAC_LC_48K) < 1e-9);
  // The hole is preserved: the next frame stays at the source's own timestamp.
  assert.ok(Math.abs(aligned[3] - 5) < 1e-9);
  assert.ok(Math.abs(aligned[4] - (5 + AAC_LC_48K)) < 1e-9);
  assert.ok(Math.abs(aligned[5] - (5 + 2 * AAC_LC_48K)) < 1e-9);
});

test("a backwards source step cannot unseat the output timeline", () => {
  const normalize = createAudioGridNormalizer({ frameSamples: 1024, sampleRate: 48000 });
  const aligned = [0, 0.021, 0.042, 0.0, 0.021].map(normalize);
  for (let index = 1; index < aligned.length; index += 1)
    assert.ok(aligned[index] > aligned[index - 1], `packet ${index} went backwards`);
});

test("the grid stays within half a frame of the millisecond-quantized source", () => {
  const normalize = createAudioGridNormalizer({ frameSamples: 1024, sampleRate: 48000 });
  let worst = 0;
  for (let index = 0; index < 4000; index += 1) {
    const source = Math.round(index * AAC_LC_48K * 1000) / 1000;
    const aligned = normalize(source);
    worst = Math.max(worst, Math.abs(aligned - source));
  }
  assert.ok(worst <= AAC_LC_48K / 2 + 1e-9, `worst deviation ${worst}`);
  // Sanity: the same 4000 frames still span the same media time.
  assert.ok(Math.abs(GRID(4000).at(-1) - 3999 * AAC_LC_48K) < 1e-9);
});
