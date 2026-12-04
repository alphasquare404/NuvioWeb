import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { findAutoSyncTimeline } from "../../../core/player/clientRemux/subtitleAutoSyncEngine.mjs";
import {
  chooseSubtitleAutoSyncReference,
  SUBTITLE_AUTO_SYNC_MIN_CUES,
  SUBTITLE_AUTO_SYNC_TOLERANCE_MS
} from "../../../core/player/subtitleAutoSync.js";

const source = readFileSync(new URL("./playerScreen.js", import.meta.url), "utf8");
const addon = { id: "english", url: "https://addon.example/movie.vtt", lang: "en" };
const selectionId = JSON.stringify([addon.id, addon.url, addon.lang]);

function makeReference(seed = 7) {
  let startMs = 1200;
  return Array.from({ length: 90 }, () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    startMs += 850 + (seed % 11800);
    return { startMs, durationMs: 1000 + (seed % 2300) };
  });
}

function targetFrom(reference, { shift = 0, scale = 1 } = {}) {
  return reference.map(({ startMs, durationMs }) => ({
    start: (startMs * scale + shift) / 1000,
    end: ((startMs + durationMs) * scale + shift) / 1000
  }));
}

function methods(names, globals = {}) {
  const definitions = names.map((name) => {
    const match = source.match(new RegExp("^  (?:async )?" + name + "\\([\\s\\S]*?^  },", "m"));
    assert.ok(match, name);
    return match[0];
  });
  return vm.runInNewContext("({" + definitions.join("\n") + "})", globals);
}

function fixture({ enabled = true, match, reference = makeReference(), relay = false } = {}) {
  const toasts = [];
  const applied = [];
  const read = async (choose) => {
    const trackId = choose([
      { id: 1, language: "en", forced: true },
      { id: 2, language: "en" }
    ]);
    return trackId === 2 ? { trackId, cues: reference } : null;
  };
  const player = {
    ...methods(
      [
        "syncSelectedAddonSubtitle",
        "cancelAddonSubtitleAutoSync",
        "setAddonSubtitleAutoSyncStatus",
        "getAddonSubtitleAutoSyncLabel",
        "applySubtitleCueDelay",
        "renderHtmlSubtitleOverlayAtCurrentTime"
      ],
      {
        AbortController,
        setTimeout,
        clearTimeout,
        URL,
        PlayerSettingsStore: { get: () => ({ subtitleStyle: { autoSyncEnabled: enabled } }) },
        PlayerController: { clientRemux: relay ? null : { readSubtitleTimeline: read } },
        addonSubtitleSelectionId: () => selectionId,
        clientRemuxAssets: () => ({ assetBase: "https://app.example/assets/" }),
        normalizeSubtitleLanguageKey: (value) => value || "",
        chooseSubtitleAutoSyncReference,
        SUBTITLE_AUTO_SYNC_MIN_CUES,
        SUBTITLE_AUTO_SYNC_TOLERANCE_MS,
        matchSubtitleAutoSync:
          match ||
          (({ reference, target }) => {
            const result = findAutoSyncTimeline(reference, target);
            return result?.confident
              ? {
                  scale: result.scale,
                  offsetSeconds: result.interceptMs / 1000,
                  maxShiftMs: result.maxShiftMs
                }
              : null;
          }),
        t: (_key, params, fallback) =>
          fallback.replace(/\{\{(\w+)\}\}/g, (_, key) => params[key] ?? "")
      }
    ),
    activePlaybackUrl: "https://video.example/film.mkv",
    subtitleSelectionToken: 3,
    selectedAddonSubtitleId: selectionId,
    subtitleDelayMs: 0,
    relayTextSubtitles: relay ? { readTimeline: read } : null,
    showAspectToast(label, { durationMs }) {
      toasts.push([label, durationMs]);
    },
    applySubtitlePresentationSettings() {},
    invalidateTrackDialogCaches() {},
    getPlaybackCurrentSeconds: () => 0,
    renderHtmlSubtitleOverlayCue(cues) {
      applied.push(...cues);
    }
  };
  return { player, reference, toasts, applied };
}

test("upstream matcher corrects a fixed offset and frame-rate drift and rejects unrelated timing", () => {
  const reference = makeReference();
  const delay = findAutoSyncTimeline(reference, targetFrom(reference, { shift: 4200 }));
  assert.equal(delay.confident, true);
  assert.equal(delay.interceptMs, -4200);
  const drift = findAutoSyncTimeline(reference, targetFrom(reference, { scale: 25 / 23.976 }));
  assert.equal(drift.confident, true);
  assert.ok(Math.abs(drift.scale - 23.976 / 25) < 0.002);
  assert.equal(findAutoSyncTimeline(reference, targetFrom(makeReference(348)))?.confident, false);
});

test("AutoSync shows progress and success in the audio toast and retimes the add-on overlay", async () => {
  const { player, reference, toasts, applied } = fixture({ relay: true });
  const target = targetFrom(reference, { shift: 4200 });
  const first = { ...target[0], text: "Dialogue", line: 10 };
  player.htmlSubtitleCues = [first];
  player.getPlaybackCurrentSeconds = () => reference[0].startMs / 1000 + 0.05;
  await player.syncSelectedAddonSubtitle(addon, target, { selectionToken: 3 });
  assert.deepEqual(toasts, [
    ["Syncing subtitles…", 3000],
    ["Subtitle synced", 3000]
  ]);
  assert.equal(player.subtitleAutoSyncStatus, "synced");
  assert.deepEqual(applied, [first]);
  assert.equal(player.htmlSubtitleCues[0].start, target[0].start);
});

test("native add-on AutoSync preserves WebVTT cue values and composes with manual delay", async () => {
  const { player, reference } = fixture();
  const track = {};
  const target = targetFrom(reference, { shift: 4200 });
  await player.syncSelectedAddonSubtitle(addon, target, { selectionToken: 3, track });
  assert.equal(player.subtitleAutoSyncAlignment.track, track);
  const snapshot = {
    startTime: target[0].start,
    endTime: target[0].end,
    appliedStartTime: target[0].start,
    appliedEndTime: target[0].end
  };
  const cue = {
    startTime: target[0].start,
    endTime: target[0].end,
    text: "<i>Dialogue</i>",
    line: 10
  };
  player.applySubtitleCueDelay(cue, snapshot, 300, player.subtitleAutoSyncAlignment);
  player.applySubtitleCueDelay(cue, snapshot, 300, player.subtitleAutoSyncAlignment);
  assert.ok(Math.abs(cue.startTime - (reference[0].startMs + 300) / 1000) < 1e-6);
  assert.equal(cue.text, "<i>Dialogue</i>");
  assert.equal(cue.line, 10);
});

test("AutoSync explains unchanged timing in the toast and stays quiet when disabled", async () => {
  const cases = [
    [
      {},
      targetFrom(makeReference(348)),
      "unmatched",
      "Subtitle not synced · No reliable sync match"
    ],
    [{}, targetFrom(makeReference()), "already-synced", "Subtitle already in sync"],
    [
      { reference: [] },
      targetFrom(makeReference()),
      "unavailable",
      "Subtitle not synced · No embedded reference"
    ],
    [
      {
        match: async () => {
          throw Error("worker failed");
        }
      },
      targetFrom(makeReference()),
      "failed",
      "Subtitle not synced · AutoSync unavailable"
    ],
    [{ enabled: false }, targetFrom(makeReference()), undefined, ""]
  ];
  for (const [options, target, expected, label] of cases) {
    const { player, toasts } = fixture(options);
    await player.syncSelectedAddonSubtitle(addon, target, { selectionToken: 3 });
    assert.equal(player.subtitleAutoSyncStatus, expected);
    assert.equal(player.subtitleAutoSyncAlignment, undefined);
    assert.deepEqual(
      toasts,
      label
        ? [
            ["Syncing subtitles…", 3000],
            [label, 3000]
          ]
        : []
    );
  }
});

test("manual timing and changing selections cannot apply an in-flight AutoSync result", async () => {
  for (const resetAlignment of [false, true]) {
    let finish;
    let start;
    const started = new Promise((resolve) => {
      start = resolve;
    });
    const match = () =>
      new Promise((resolve) => {
        finish = resolve;
        start();
      });
    const { player, reference, toasts } = fixture({ match });
    const request = player.syncSelectedAddonSubtitle(
      addon,
      targetFrom(reference, { shift: 4200 }),
      { selectionToken: 3 }
    );
    await started;
    player.cancelAddonSubtitleAutoSync({ resetAlignment });
    finish({ scale: 1, offsetSeconds: -4.2, maxShiftMs: 4200 });
    await request;
    assert.equal(player.subtitleAutoSyncStatus, null);
    assert.ok(!player.subtitleAutoSyncAlignment);
    assert.deepEqual(toasts, [["Syncing subtitles…", 3000]]);
  }
});
