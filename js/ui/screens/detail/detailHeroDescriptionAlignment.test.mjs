import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const css = (
  await readFile(new URL("../../../../css/browser-hero.css", import.meta.url), "utf8")
).replace(/\r\n/g, "\n");

test("the compact centered Detail hero centers its description", () => {
  const compactStart = css.indexOf("/* Compact composition:");
  assert.ok(compactStart >= 0, "compact hero block should be present");
  const compactCss = css.slice(compactStart);

  // The description sits inside its toggle shell, so centering direct children
  // of the meta stack does not reach it. The desktop card rule sets text-align
  // left, which the compact rule must override.
  assert.match(
    compactCss,
    /\.desktop-browser #detail \.detail-hero-meta-section \.series-detail-description\s*\{\s*text-align:\s*center;\s*\}/
  );
});
