import test from "node:test";
import assert from "node:assert/strict";
import { planStreamListUpdate, streamListKey } from "./streamListUpdate.js";

class FakeNode {
  constructor(key, tagName = "DIV") {
    this.key = key;
    this.tagName = tagName;
  }

  getAttribute(name) {
    return name === "data-stream-list-key" ? this.key : null;
  }
}

const row = (key, tagName = "DIV") => new FakeNode(key, tagName);

test("stream list rows are keyed by their explicit list key", () => {
  assert.equal(streamListKey(row("stream:abc")), "stream:abc");
  assert.equal(streamListKey(new FakeNode("", "DIV")), "");
  assert.equal(streamListKey(null), "");
});

test("a new source inserted above existing rows keeps the existing rows", () => {
  const headingB = row("group:B");
  const cardB = row("stream:b");
  const loading = row("loading");
  const headingA = row("group:A");
  const cardA = row("stream:a");
  const nextHeadingB = row("group:B");
  const nextCardB = row("stream:b");
  const nextLoading = row("loading");

  const plan = planStreamListUpdate(
    [headingB, cardB, loading],
    [headingA, cardA, nextHeadingB, nextCardB, nextLoading]
  );

  assert.equal(plan.ok, true);
  assert.deepEqual(plan.next, [headingA, cardA, headingB, cardB, loading]);
  assert.deepEqual(plan.morphs, [
    [headingB, nextHeadingB],
    [cardB, nextCardB],
    [loading, nextLoading]
  ]);
  assert.deepEqual([...plan.reused], [headingB, cardB, loading]);
});

test("changing a row's markup updates that row instead of adding it again", () => {
  const oldCard = row("stream:changed");
  const nextCard = row("stream:changed");
  const plan = planStreamListUpdate([oldCard], [nextCard]);

  assert.equal(plan.ok, true);
  assert.equal(plan.next[0], oldCard);
  assert.deepEqual(plan.morphs, [[oldCard, nextCard]]);
});

test("removed rows are left behind and new rows are not mistaken for them", () => {
  const kept = row("stream:kept");
  const removed = row("stream:removed");
  const added = row("stream:added");
  const plan = planStreamListUpdate([kept, removed], [kept, added]);

  assert.equal(plan.ok, true);
  assert.deepEqual(plan.next, [kept, added]);
  assert.deepEqual([...plan.reused], [kept]);
});

test("rows that would reorder relative to each other fall back to a rewrite", () => {
  const first = row("stream:first");
  const second = row("stream:second");
  const plan = planStreamListUpdate([first, second], [second, first]);

  assert.equal(plan.ok, false);
});

test("two rows with the same key are matched one-for-one", () => {
  const first = row("loading");
  const second = row("loading");
  const third = row("loading");
  const plan = planStreamListUpdate([first, second], [third]);

  assert.equal(plan.ok, true);
  assert.deepEqual(plan.next, [first]);
  assert.deepEqual([...plan.reused], [first]);
});
