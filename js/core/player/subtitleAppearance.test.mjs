import assert from "node:assert/strict";
import test from "node:test";
import {
  hasVisibleSubtitleBackground,
  normalizeSubtitleAppearance,
  subtitleBackgroundRadiusCss,
  subtitleDropShadowCss,
  subtitleFontFamilyCss,
  SUBTITLE_APPEARANCE_DEFAULTS
} from "./subtitleAppearance.js";
import { stripSubtitleSdh } from "./subtitleSdhFilter.js";
import {
  normalizeSubtitleHdrBrightness,
  resolveHdrSubtitleStyle,
  subtitleHdrBrightnessFactor
} from "./hdrSubtitleStyle.js";

test("subtitle appearance normalizes font, roundness and shadow", () => {
  assert.deepEqual(normalizeSubtitleAppearance({}), SUBTITLE_APPEARANCE_DEFAULTS);
  const style = normalizeSubtitleAppearance({
    fontId: "mono",
    backgroundRadius: 999,
    shadowEnabled: true,
    shadowOpacity: -5,
    shadowSize: 99
  });
  assert.equal(style.fontId, "mono");
  assert.equal(style.backgroundRadius, 24);
  assert.equal(style.shadowOpacity, 0);
  assert.equal(style.shadowSize, 8);
  assert.equal(normalizeSubtitleAppearance({ fontId: "comic" }).fontId, "default");
});

test("font stacks, shadow and roundness reach CSS", () => {
  assert.equal(subtitleFontFamilyCss("serif"), 'Georgia, "Times New Roman", serif');
  assert.equal(subtitleFontFamilyCss("default"), null);
  assert.equal(subtitleDropShadowCss({ shadowEnabled: false }), "none");
  assert.match(
    subtitleDropShadowCss({ shadowEnabled: true, shadowSize: 2, shadowOpacity: 50 }),
    /^0\.0833em 0\.0833em 0\.1667em rgba\(0, 0, 0, 0\.5\)$/
  );
  assert.equal(subtitleBackgroundRadiusCss({ backgroundRadius: 12 }), "0.5000em");
  assert.equal(hasVisibleSubtitleBackground("#00000000"), false);
  assert.equal(hasVisibleSubtitleBackground("#00000080"), true);
  assert.equal(hasVisibleSubtitleBackground("rgba(0,0,0,0)"), false);
});

test("SDH filter removes sound cues, brackets and speaker labels", () => {
  assert.equal(stripSubtitleSdh("[door slams] Hello there."), "Hello there.");
  assert.equal(stripSubtitleSdh("JOHN: Hello there."), "Hello there.");
  assert.equal(stripSubtitleSdh("(laughing) Hello."), "Hello.");
  assert.equal(stripSubtitleSdh(">> Hello."), "Hello.");
  assert.equal(stripSubtitleSdh("Hello, how are you?"), "Hello, how are you?");
  assert.equal(stripSubtitleSdh("[music]"), "");
});

test("SDH filter keeps ASS override tags and strips the description", () => {
  const ass = [
    "[Script Info]",
    "Title: x",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    "Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\i1}[door slams] Hello{\\i0}"
  ].join("\n");
  const filtered = stripSubtitleSdh(ass, { ass: true });
  assert.ok(filtered.includes("{\\i1}Hello{\\i0}"));
  assert.ok(!filtered.includes("door slams"));
});

test("HDR subtitle style only applies on an HDR display and when enabled", () => {
  assert.equal(normalizeSubtitleHdrBrightness(999), 50);
  assert.equal(normalizeSubtitleHdrBrightness(-999), -50);
  assert.equal(normalizeSubtitleHdrBrightness("x"), 0);
  assert.equal(subtitleHdrBrightnessFactor(20), 1.2);
  const off = resolveHdrSubtitleStyle({ hdrStyleEnabled: false }, { hdrDisplay: true });
  assert.equal(off.active, false);
  assert.equal(off.textColor, null);
  const sdr = resolveHdrSubtitleStyle({ hdrStyleEnabled: true }, { hdrDisplay: false });
  assert.equal(sdr.active, false);
  const on = resolveHdrSubtitleStyle(
    { hdrStyleEnabled: true, hdrTextColor: "#FFE8C0", hdrBrightness: 20 },
    { hdrDisplay: true }
  );
  assert.equal(on.active, true);
  assert.equal(on.textColor, "#FFE8C0");
  assert.equal(on.brightness, 1.2);
});
