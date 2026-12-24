import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAssDialogue,
  buildAssScript,
  buildAssScriptFromMkvEvents,
  formatAssTimestamp,
  isAssSubtitleCodec,
  isAssSubtitleContent,
  isSubtitleFontAttachment,
  parseMkvAssDialogue
} from "./assSubtitle.js";

const HEADER = `[Script Info]
Title: Fixture
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Gandhi Sans,75,&H00FFFFFF,&H000000FF,&H00000000,&HA0000000,-1,0,0,0,100,100,0,0,1,3.6,1.5,2,225,225,60,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:01.00,Default,Old,0,0,0,,Stale line
`;

test("ASS codec and document detection do not confuse SRT with ASS", () => {
  assert.equal(isAssSubtitleCodec("S_TEXT/ASS"), true);
  assert.equal(isAssSubtitleCodec("S_TEXT/SSA"), true);
  assert.equal(isAssSubtitleCodec("S_TEXT/UTF8"), false);
  assert.equal(isAssSubtitleContent(HEADER), true);
  assert.equal(isAssSubtitleContent("1\n00:00:01,000 --> 00:00:02,000\nHello"), false);
});

test("only font attachments are offered to libass", () => {
  assert.equal(isSubtitleFontAttachment({ name: "Signs.Bold.ttf" }), true);
  assert.equal(
    isSubtitleFontAttachment({ name: "notes", mime: "application/x-truetype-font" }),
    true
  );
  assert.equal(isSubtitleFontAttachment({ name: "cover.jpg", mime: "image/jpeg" }), false);
  assert.equal(isSubtitleFontAttachment({ name: "info.txt" }), false);
});

test("ASS timestamps retain centiseconds and hours", () => {
  assert.equal(formatAssTimestamp(0), "0:00:00.00");
  assert.equal(formatAssTimestamp(92.345), "0:01:32.35");
  assert.equal(formatAssTimestamp(3661.999), "1:01:02.00");
  assert.equal(formatAssTimestamp(-2), "0:00:00.00");
});

test("Matroska ASS packets keep every comma in the dialogue text", () => {
  assert.deepEqual(parseMkvAssDialogue("7,2,Signs,Name,10,20,30,fx,{\\an5}Hi, there, again"), {
    readOrder: "7",
    layer: "2",
    style: "Signs",
    name: "Name",
    marginL: "10",
    marginR: "20",
    marginV: "30",
    effect: "fx",
    text: "{\\an5}Hi, there, again"
  });
  assert.equal(
    buildAssDialogue({
      start: 1.2,
      end: 2.4,
      raw: "7,2,Signs,Name,10,20,30,fx,{\\an5}Hi, there, again"
    }),
    "Dialogue: 2,0:00:01.20,0:00:02.40,Signs,Name,10,20,30,fx,{\\an5}Hi, there, again"
  );
});

test("rolling ASS scripts keep styles and discard stale or duplicate dialogue", () => {
  const script = buildAssScript(HEADER, [
    buildAssDialogue({
      start: 92.4,
      end: 95.8,
      raw: "1,3,Signs,,0,0,0,fx,{\\an5\\pos(960,240)}Opening sign"
    }),
    buildAssDialogue({
      start: 93,
      end: 94,
      raw: "2,0,Default,Narrator,0,0,0,,{\\i1}Line, one"
    })
  ]);
  assert.match(script, /Style: Default,Gandhi Sans,75/);
  assert.equal(script.match(/^\[Events\]$/gm)?.length, 1);
  assert.equal(script.match(/^Format: Layer, Start, End,/gm)?.length, 1);
  assert.doesNotMatch(script, /Stale line/);
  assert.match(
    script,
    /^Dialogue: 3,0:01:32\.40,0:01:35\.80,Signs,,0,0,0,fx,\{\\an5\\pos\(960,240\)\}Opening sign$/m
  );
  assert.match(
    script,
    /^Dialogue: 0,0:01:33\.00,0:01:34\.00,Default,Narrator,0,0,0,,\{\\i1\}Line, one$/m
  );
  // The [Events] section stays before a later [Fonts] section even when one exists.
  const withFonts = buildAssScript(`${HEADER}\n[Fonts]\nfontname: fixture\n`, []);
  assert.ok(withFonts.indexOf("[Events]") < withFonts.indexOf("[Fonts]"));
});

test("Matroska events become complete libass input and bad packets are skipped", () => {
  const script = buildAssScriptFromMkvEvents(HEADER, [
    { start: 1, end: 2, text: "plain", ass: "0,0,Default,,0,0,0,,{\\b1}Bold" },
    { start: 3, end: 4, text: "invalid", ass: "not,an,event" }
  ]);
  assert.match(script, /^Dialogue: 0,0:00:01\.00,0:00:02\.00,Default,,0,0,0,,\{\\b1\}Bold$/m);
  assert.doesNotMatch(script, /not,an,event/);
  assert.equal(script.match(/^Dialogue:/gm)?.length, 1);
});
