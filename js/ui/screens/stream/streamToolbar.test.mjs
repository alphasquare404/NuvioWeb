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

test("Stream screen source picker and reload action use the compact Library toolbar", async () => {
  const source = await readFile(new URL("./streamScreen.js", import.meta.url), "utf8");
  assert.match(source, /class="stream-route-filter-row"/);
  assert.match(source, /class="stream-route-refresh focusable"/);

  const anchor = ruleBodiesFor(
    ".desktop-browser #stream .stream-route-filter-row .library-picker-anchor"
  ).find((body) => /border-radius:\s*999px;/.test(body));
  assert.ok(anchor, "expected a compact Source picker pill");
  assert.match(anchor, /min-height:\s*40px;/);
  assert.match(anchor, /height:\s*40px;/);
  assert.match(anchor, /padding:\s*0 10px 0 16px;/);
  assert.match(anchor, /gap:\s*6px;/);
  assert.match(anchor, /background:\s*rgba\(255, 255, 255, 0\.06\);/);

  const copy = ruleBodiesFor(
    ".desktop-browser #stream .stream-route-filter-row .library-picker-copy"
  ).find((body) => /flex-direction:\s*row;/.test(body));
  assert.ok(copy, "expected picker label and value on one line");
  assert.match(copy, /align-items:\s*baseline;/);

  const title = ruleBodiesFor(
    ".desktop-browser #stream .stream-route-filter-row .library-picker-title"
  ).find((body) => /font-size:\s*12px;/.test(body));
  assert.ok(title, "expected compact picker label type");
  assert.match(title, /line-height:\s*1;/);

  const value = ruleBodiesFor(
    ".desktop-browser #stream .stream-route-filter-row .library-picker-value"
  ).find((body) => /font-size:\s*15px;/.test(body) && /font-weight:\s*600;/.test(body));
  assert.ok(value, "expected compact picker value type");
  assert.match(value, /line-height:\s*1;/);

  const focus = ruleBodiesFor(
    ".desktop-browser #stream .stream-route-filter-row .library-picker.open .library-picker-anchor"
  ).find((body) => /background:\s*rgba\(255, 255, 255, 0\.06\) !important;/.test(body));
  assert.ok(focus, "expected the compact focus/open treatment");
  assert.match(focus, /border-color:\s*var\(--focus-color\);/);

  const refresh = ruleBodiesFor(".desktop-browser #stream .stream-route-refresh").find((body) =>
    /width:\s*40px;/.test(body)
  );
  assert.ok(refresh, "expected a bare 40px reload icon");
  assert.match(refresh, /height:\s*40px;/);
  assert.match(refresh, /border:\s*0;/);
  assert.match(refresh, /border-radius:\s*999px;/);
  assert.match(refresh, /background:\s*transparent;/);
});
