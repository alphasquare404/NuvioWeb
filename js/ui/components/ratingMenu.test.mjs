import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("../../../css/components.css", import.meta.url), "utf8");

test("the episode context-menu rating is centered with larger stars", () => {
  assert.match(
    css,
    /\.rating-menu \{\s*display: flex;\s*flex-direction: column;\s*align-items: center;[\s\S]*?text-align: center;\s*\}/
  );
  assert.match(
    css,
    /\.rating-menu-head \{\s*display: flex;\s*align-items: center;\s*justify-content: center;[\s\S]*?width: 100%;/
  );
  assert.match(css, /\.rating-menu \.rating-stars \{\s*align-self: center;/);
  assert.match(css, /\.rating-menu \.rating-star \{\s*width: 44px;\s*height: 44px;/);
  assert.match(
    css,
    /\.rating-menu \.rating-star-empty,\s*\.rating-menu \.rating-star-filled \{\s*width: 44px;\s*height: 44px;\s*\}/
  );
});
