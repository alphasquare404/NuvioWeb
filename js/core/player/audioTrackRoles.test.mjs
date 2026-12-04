import assert from "node:assert/strict";
import test from "node:test";
import { audioTrackRoles, rankPreferredAudioOptions } from "./audioTrackRoles.js";
import {
  isForcedAddonSubtitle,
  normalizeSubtitleForDisplay
} from "../../ui/components/browserSubtitleDisplay.js";

test("an original-language preference ranks main audio ahead of commentary and accessibility audio", () => {
  const tracks = [
    { id: "dub", languageKey: "en", disposition: { default: true, dub: true } },
    { id: "comment", languageKey: "ja", disposition: { default: true, comment: true } },
    {
      id: "description",
      languageKey: "ja",
      raw: { characteristics: "public.accessibility.describes-video" }
    },
    { id: "main", languageKey: "ja", disposition: { original: true } }
  ];
  const options = tracks.map((track) => ({
    languageKey: track.languageKey,
    supported: true,
    entry: { track }
  }));
  const select = (targets) =>
    rankPreferredAudioOptions(options, targets, (opt, lang) => opt.languageKey === lang);
  assert.equal(select(["ja", "en"]).entry.track.id, "main");
  assert.equal(select(["original", "en"]).entry.track.id, "main");
  assert.equal(audioTrackRoles(tracks[2]).description, true);
  options[3].supported = false;
  assert.equal(select(["original", "en"]).entry.track.id, "dub");
});

test("HLS autoselect does not make a track the source default", () => {
  assert.equal(
    audioTrackRoles({ default: true, disposition: { default: true, sourceDefault: false } })
      .default,
    false
  );
  assert.equal(
    audioTrackRoles({ disposition: { default: true, sourceDefault: true } }).default,
    true
  );
  assert.equal(audioTrackRoles({ disposition: { default: true } }).default, true);
  assert.equal(audioTrackRoles({ raw: { attrs: { DEFAULT: "YES" } } }).default, true);
});

test("the add-on Forced badge and automatic flags use the same source metadata", () => {
  for (const [subtitle, expected] of [
    [{ id: "1", forced: true }, true],
    [{ id: "1", url: "https://example.test/unforced.vtt" }, false],
    [{ id: "1", name: "English Forced", forced: false }, false],
    [{ id: "1", name: "English Forced" }, true]
  ]) {
    assert.equal(isForcedAddonSubtitle(subtitle), expected);
    assert.equal(normalizeSubtitleForDisplay(subtitle).flags.includes("Forced"), expected);
  }
});
