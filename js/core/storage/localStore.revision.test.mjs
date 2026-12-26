import assert from "node:assert/strict";
import test from "node:test";

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear()
};

const { LocalStore } = await import("./localStore.js");

test("LocalStore revisions move only when a write lands", () => {
  storage.clear();
  assert.equal(LocalStore.revision("calendarSnapshots"), 0);

  assert.equal(LocalStore.set("calendarSnapshots", { series: [] }), true);
  const first = LocalStore.revision("calendarSnapshots");
  assert.ok(first > 0);

  LocalStore.set("calendarSnapshots", { series: [1] });
  const second = LocalStore.revision("calendarSnapshots");
  assert.ok(second > first);

  LocalStore.set("unrelated", true);
  assert.equal(LocalStore.revision("calendarSnapshots"), second);

  LocalStore.remove("calendarSnapshots");
  const removed = LocalStore.revision("calendarSnapshots");
  assert.ok(removed > second);

  LocalStore.clear();
  assert.ok(LocalStore.revision("calendarSnapshots") > removed);
});
