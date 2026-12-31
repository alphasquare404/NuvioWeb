import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const entries = new Map();
globalThis.localStorage = {
  getItem: (key) => (entries.has(key) ? entries.get(key) : null),
  setItem: (key, value) => entries.set(key, String(value)),
  removeItem: (key) => entries.delete(key),
  clear: () => entries.clear()
};
globalThis.window ||= {
  addEventListener() {},
  removeEventListener() {},
  location: { origin: "http://127.0.0.1:4174" }
};

const { formatRating, nextRatingValue } = await import("./ratingDialog.js");

test("rating title remains readable until its logo loads and preserves episode subtitle", async () => {
  const source = await readFile(new URL("./ratingDialog.js", import.meta.url), "utf8");
  const titleBlock = source.match(
    / {2}const titleEl = el\("div", "rating-dialog-title"[\s\S]*?(?=\n {2}const score =)/
  )?.[0];
  assert.ok(titleBlock);
  const created = [];
  const el = (tag, className, textContent) => {
    const node = {
      tag,
      className,
      textContent,
      events: {},
      addEventListener(name, callback, options) {
        this.events[name] = callback;
        this.listenerOptions = options;
      },
      replaceWith(replacement) {
        const index = content.children.indexOf(this);
        content.children[index] = replacement;
      }
    };
    created.push(node);
    return node;
  };
  const render = new Function("el", "content", "title", "logoUrl", "subtitle", titleBlock);
  let content = {
    children: [],
    appendChild(node) {
      this.children.push(node);
    }
  };
  render(el, content, "Series", "", "S1E2 - Episode");
  assert.equal(content.children[0].textContent, "Series");
  assert.equal(content.children[1].textContent, "S1E2 - Episode");
  assert.equal(
    created.some((node) => node.tag === "img"),
    false
  );
  content = {
    children: [],
    appendChild(node) {
      this.children.push(node);
    }
  };
  render(el, content, "Series", "https://example.test/logo.png", "S1E2 - Episode");
  const logo = created.find((node) => node.tag === "img");
  assert.equal(logo.alt, "Series");
  assert.equal(logo.src, "https://example.test/logo.png");
  assert.equal(logo.listenerOptions.once, true);
  assert.equal(
    content.children[0].textContent,
    "Series",
    "failed or pending images leave text in place"
  );
  assert.equal(logo.events.error, undefined);
  logo.events.load();
  assert.equal(content.children[0], logo);
  assert.equal(content.children[1].textContent, "S1E2 - Episode");
});

// Android RatingStars select() and formatRating.
test("stars move one point at a time within 1..10, digits jump and 0 means 10", () => {
  assert.equal(nextRatingValue(0, { step: 1 }), 1);
  assert.equal(nextRatingValue(1, { step: -1 }), 1);
  assert.equal(nextRatingValue(10, { step: 1 }), 10);
  assert.equal(nextRatingValue(5, { step: 1 }, true), 4, "RTL reverses Left/Right");
  assert.equal(nextRatingValue(3, { digit: 7 }), 7);
  assert.equal(nextRatingValue(3, { digit: 0 }), 10);
  assert.equal(formatRating(8), "8");
  assert.match(formatRating(7.5), /7[.,]5/);
  assert.equal(formatRating("not a rating"), "");
});
