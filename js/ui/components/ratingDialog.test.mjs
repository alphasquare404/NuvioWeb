import assert from "node:assert/strict";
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
