import test from "node:test";
import assert from "node:assert/strict";
import { isLowEndDevice } from "./devicePerformance.js";

test("Safari iOS's clamped four-core reading is not treated as low-end", () => {
  assert.equal(isLowEndDevice({ hardwareConcurrency: 4 }), false);
  assert.equal(isLowEndDevice({ hardwareConcurrency: 4, deviceMemory: undefined }), false);
});

test("a known low-memory browser or four-core Chromium device stays constrained", () => {
  assert.equal(isLowEndDevice({ hardwareConcurrency: 4, deviceMemory: 8 }), true);
  assert.equal(isLowEndDevice({ hardwareConcurrency: 8, deviceMemory: 2 }), true);
  assert.equal(isLowEndDevice({ hardwareConcurrency: 8, deviceMemory: 8 }), false);
});

test("a tiny core count without memory information still counts as low-end", () => {
  assert.equal(isLowEndDevice({ hardwareConcurrency: 2 }), true);
  assert.equal(isLowEndDevice({ hardwareConcurrency: 1 }), true);
  assert.equal(isLowEndDevice({}), false);
});
