import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const desktopCss = (
  await readFile(new URL("../../../../css/desktop.css", import.meta.url), "utf8")
).replace(/\r\n/g, "\n");

function ruleBodiesFor(selector) {
  return [...desktopCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) => selectors.includes(selector))
    .map(([, , body]) => body);
}

test("Collection Folder category dropdown uses the compact toolbar pill", () => {
  const anchor = ruleBodiesFor(
    ".desktop-browser #folderDetail .folder-detail-tab-picker .library-picker-anchor"
  ).find((body) => /border-radius:\s*999px;/.test(body));
  assert.ok(anchor, "expected a compact folder picker anchor");
  assert.match(anchor, /width:\s*fit-content;/);
  assert.match(anchor, /min-height:\s*40px;/);
  assert.match(anchor, /padding:\s*0 10px 0 16px;/);
  assert.match(anchor, /gap:\s*6px;/);

  const copy = ruleBodiesFor(
    ".desktop-browser #folderDetail .folder-detail-tab-picker .library-picker-copy"
  ).find((body) => /flex-direction:\s*row;/.test(body));
  assert.ok(copy, "expected picker label and value on one line");
  assert.match(copy, /align-items:\s*baseline;/);

  const title = ruleBodiesFor(
    ".desktop-browser #folderDetail .folder-detail-tab-picker .library-picker-title"
  ).find((body) => /font-size:\s*12px;/.test(body));
  assert.ok(title, "expected compact picker label type");
  assert.match(title, /line-height:\s*1;/);

  const value = ruleBodiesFor(
    ".desktop-browser #folderDetail .folder-detail-tab-picker .library-picker-value"
  ).find((body) => /font-size:\s*15px;/.test(body) && /font-weight:\s*600;/.test(body));
  assert.ok(value, "expected compact picker value type");
  assert.match(value, /line-height:\s*1;/);

  const icon = ruleBodiesFor(
    ".desktop-browser #folderDetail .folder-detail-tab-picker .library-picker-icon"
  ).find((body) => /flex:\s*0 0 20px;/.test(body));
  assert.ok(icon, "expected a visible folder picker chevron");
  assert.match(icon, /color:\s*var\(--text-color\);/);
  assert.match(icon, /opacity:\s*1;/);
});
