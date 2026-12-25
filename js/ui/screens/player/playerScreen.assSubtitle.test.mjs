import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const playerUrl = new URL("./playerScreen.js", import.meta.url);
const controllerUrl = new URL("../../../core/player/playerController.js", import.meta.url);
const clientRuntimeUrl = new URL(
  "../../../core/player/clientRemux/clientRuntime.mjs",
  import.meta.url
);
const decodePlayerUrl = new URL("../../../core/player/decodePlayer.js", import.meta.url);
const rendererUrl = new URL("../../../core/player/jassub/assSubtitleRenderer.js", import.meta.url);
const cssUrl = new URL("../../../../css/components.css", import.meta.url);
const browserPlayerCssUrl = new URL("../../../../css/browser-player.css", import.meta.url);
const buildUrl = new URL("../../../../scripts/build.mjs", import.meta.url);
const packageUrl = new URL("../../../../package.json", import.meta.url);

test("PlayerScreen owns a JASSUB canvas and routes embedded, relayed, and addon ASS to it", async () => {
  const [source, controller, clientRuntime, decodePlayer] = await Promise.all([
    readFile(playerUrl, "utf8"),
    readFile(controllerUrl, "utf8"),
    readFile(clientRuntimeUrl, "utf8"),
    readFile(decodePlayerUrl, "utf8")
  ]);

  assert.match(
    source,
    /import \{\s*createAssSubtitleRenderer,\s*supportsAssSubtitleRendering\s*\} from "\.\.\/\.\.\/\.\.\/core\/player\/assRenderer\.js";/
  );
  assert.match(source, /id="playerAssSubtitles"/);
  assert.match(source, /assSubtitles: uiRoot\.querySelector\("#playerAssSubtitles"\)/);
  assert.match(source, /async showPlaybackAssScript\(payload\) \{/);
  assert.match(source, /onSubtitleAssScript: \(script\) => this\.showPlaybackAssScript\(script\)/);
  assert.match(
    source,
    /onAssScript: \(script\) => \{\s*if \(!referenceOnly && active\(\)\) this\.showPlaybackAssScript\(script\);/
  );
  assert.match(
    source,
    /onAssScript: \(script\) => \{\s*if \(active\(\)\) this\.showPlaybackAssScript\(script\);/
  );
  assert.match(
    source,
    /await renderer\.show\(\{ content: payload\.content, fonts: payload\.fonts \|\| \[\] \}\)/
  );
  assert.match(source, /this\.clearAssSubtitleOverlay\(\);/);

  assert.match(controller, /onSubtitleAssScript = null/);
  assert.match(
    controller,
    /onAssScript: \(script\) => \{\s*if \(active\(\)\) onSubtitleAssScript\?\.\(script\);/
  );
  assert.match(controller, /onAssScript:\s*onSubtitleAssScript &&/);
  assert.match(decodePlayer, /onAssScript/);
  assert.match(clientRuntime, /onAssScript/);
});

test("PlayerScreen parses addon ASS as a document before flattening it to VTT", async () => {
  const source = await readFile(playerUrl, "utf8");
  assert.match(
    source,
    /import \{ isAssSubtitleContent \} from "\.\.\/\.\.\/\.\.\/core\/player\/assSubtitle\.js";/
  );
  assert.match(
    source,
    /if \(\s*source &&\s*this\.supportsAssSubtitlePlayback\?\.\(\) &&\s*isAssSubtitleContent\(source\.body\)\s*\) \{/
  );
  // Cache controls on the renderer are per player screen.
  assert.match(source, /this\.assSubtitleRenderer = null;/);
  assert.match(
    source,
    /void renderer\.renderAt\(time, \{ width, height \}\)\.catch\(\(\) => \{\}\);/
  );
});

test("Playback > Subtitles can turn the libass renderer off", async () => {
  const [source, settings, store] = await Promise.all([
    readFile(playerUrl, "utf8"),
    readFile(new URL("../settings/settingsScreen.js", import.meta.url), "utf8"),
    readFile(new URL("../../../data/local/playerSettingsStore.js", import.meta.url), "utf8")
  ]);
  const subtitleBodyStart = settings.indexOf("const subtitleBody =");
  const subtitleBodyEnd = settings.indexOf("const p2pBody =", subtitleBodyStart);
  assert.ok(subtitleBodyStart >= 0 && subtitleBodyEnd > subtitleBodyStart);
  const subtitleBody = settings.slice(subtitleBodyStart, subtitleBodyEnd);

  assert.ok(subtitleBody.includes('focusKey: "playback:assSubtitleRendering"'));
  assert.match(subtitleBody, /t\(\s*"sub_libass"/);
  assert.match(subtitleBody, /t\(\s*"sub_libass_sub"/);
  assert.ok(subtitleBody.includes("checked: model.player.assSubtitleRenderingEnabled !== false"));
  assert.match(
    settings,
    /togglePlayerSetting\("playback:assSubtitleRendering", "assSubtitleRenderingEnabled"\)/
  );
  assert.match(store, /assSubtitleRenderingEnabled: true/);
  assert.match(
    store,
    /assSubtitleRenderingEnabled: persistentSettings\.assSubtitleRenderingEnabled !== false/
  );
  assert.match(
    source,
    /supportsAssSubtitlePlayback\(\) \{\s*return \(\s*PlayerSettingsStore\.get\(\)\.assSubtitleRenderingEnabled !== false &&\s*Environment\.isBrowser\(\) &&\s*supportsAssSubtitleRendering\(\)\s*\);\s*\},/
  );
  assert.match(
    source,
    /async showPlaybackAssScript\(payload\) \{[\s\S]*?if \(!this\.supportsAssSubtitlePlayback\(\)\) return;/
  );
});

test("turning libass off makes the player decline ASS playback", async () => {
  const source = await readFile(playerUrl, "utf8");
  const gate = (setting, browser = true, supported = true) => {
    const start = source.indexOf("  supportsAssSubtitlePlayback() {");
    const end = source.indexOf("\n  assSubtitleCanvas()", start);
    assert.ok(start >= 0 && end > start);
    const method = source.slice(start, end).trim().replace(/,$/, "");
    return vm
      .runInNewContext(`({ ${method} })`, {
        Environment: { isBrowser: () => browser },
        supportsAssSubtitleRendering: () => supported,
        PlayerSettingsStore: { get: () => ({ assSubtitleRenderingEnabled: setting }) }
      })
      .supportsAssSubtitlePlayback();
  };

  assert.equal(gate(true), true);
  assert.equal(gate(undefined), true);
  assert.equal(gate(false), false);
  assert.equal(gate(true, false, true), false);
  assert.equal(gate(true, true, false), false);
});

test("the JASSUB runtime and its WASM/worker assets are shipped as a versioned lazy runtime", async () => {
  const [runtime, build, packageJson] = await Promise.all([
    readFile(rendererUrl, "utf8"),
    readFile(buildUrl, "utf8"),
    readFile(packageUrl, "utf8")
  ]);
  assert.equal(JSON.parse(packageJson).dependencies.jassub, "2.5.39");
  assert.match(runtime, /import JASSUB from "jassub";/);
  assert.match(runtime, /workerUrl: assetUrl\("worker\.js"\)/);
  assert.match(runtime, /wasmWorkerUrl: assetUrl\("wasm\/jassub-worker\.js"\)/);
  assert.match(runtime, /modernWasmWorkerUrl: assetUrl\("wasm\/jassub-worker-modern\.js"\)/);
  assert.match(runtime, /defaultFont: "liberation sans"/);
  assert.match(build, /async function buildJassubRuntime\(outputDir\)/);
  assert.match(build, /__NUVIO_JASSUB_ASSET_ID__: JSON\.stringify\(jassubAssetId\)/);
  assert.match(build, /jassub-worker-modern\.wasm/);
});

test("the ASS canvas is positioned above the video without stealing pointer input", async () => {
  const css = await readFile(cssUrl, "utf8");
  assert.match(
    css,
    /\.player-ass-subtitles \{\s*position: absolute;\s*inset: 0;\s*z-index: 12;\s*width: 100%;\s*height: 100%;\s*pointer-events: none;\s*\}/
  );
  assert.match(css, /\.player-ass-subtitles\.hidden \{\s*display: none;\s*\}/);
});

test("ASS subtitles keep the same layer as text subtitles beneath the presentation chrome", async () => {
  const css = await readFile(browserPlayerCssUrl, "utf8");
  assert.match(
    css,
    /#playerUiRoot\.player-presentation\s+:is\(\.player-html-subtitles, \.player-native-subtitles, \.player-ass-subtitles\)\s*\{\s*z-index: 0;\s*\}/
  );
});
