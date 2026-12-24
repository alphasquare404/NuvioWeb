import assert from "node:assert/strict";
import test from "node:test";
import { supportsAssSubtitleRendering, createAssSubtitleRenderer } from "./assRenderer.js";

test("ASS canvas rendering is unavailable without browser worker and offscreen canvas APIs", () => {
  assert.equal(supportsAssSubtitleRendering(), false);
});

test("the ASS renderer loader reports a callable async factory", () => {
  assert.equal(typeof createAssSubtitleRenderer, "function");
});
