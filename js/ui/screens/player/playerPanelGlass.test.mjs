import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const playerCssUrl = new URL("../../../../css/browser-player.css", import.meta.url);
const desktopCssUrl = new URL("../../../../css/desktop.css", import.meta.url);

test("player panels carry the navigation's glass material with a panel-sized blur", async () => {
  const [playerCss, desktopCss] = await Promise.all([
    readFile(playerCssUrl, "utf8"),
    readFile(desktopCssUrl, "utf8")
  ]);

  assert.match(
    desktopCss,
    /\.desktop-browser \.desktop-navigation \{\s*border-color: rgba\(255, 255, 255, 0\.18\);\s*background: rgba\(18, 18, 20, 0\.46\);\s*box-shadow: 0 10px 30px rgba\(0, 0, 0, 0\.26\);\s*backdrop-filter: blur\(2px\) saturate\(150%\);/
  );
  assert.match(playerCss, /--nv-panel-edge: rgba\(255, 255, 255, 0\.18\);/);
  assert.match(playerCss, /background: rgba\(18, 18, 20, 0\.58\);/);
  assert.match(playerCss, /box-shadow: 0 10px 30px rgba\(0, 0, 0, 0\.26\);/);
  assert.match(playerCss, /backdrop-filter: blur\(18px\) saturate\(150%\);/);
  assert.match(playerCss, /background: #121214;/);
});

test("watch party primary actions turn theme-colored only on hover", async () => {
  const playerCss = await readFile(playerCssUrl, "utf8");
  assert.match(
    playerCss,
    /\.player-party-btn\.is-primary \{\s*border-color: rgba\(255, 255, 255, 0\.18\);\s*background: rgba\(255, 255, 255, 0\.08\);\s*\}/
  );
  assert.match(
    playerCss,
    /\.player-party-btn\.is-primary:hover \{\s*border-color: transparent;\s*background: var\(--player-secondary, var\(--secondary-color\)\);\s*\}/
  );
});
