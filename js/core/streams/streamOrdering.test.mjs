import assert from "node:assert/strict";
import test from "node:test";

import { orderSourceNames, orderStreamsByAddonOrder } from "./streamOrdering.js";

function addon(id, name, order, streamId) {
  return {
    id: streamId,
    addonName: name,
    addonOrderIndex: order,
    streamOrigin: { kind: "addon", addonId: id, addonName: name, addonOrderIndex: order }
  };
}

test("ordering keeps managed groups first and preserves each source's stable internal order", () => {
  const streams = [
    addon("second", "Second", 1, "second-a"),
    addon("first", "First", 0, "first-a"),
    { ...addon("first", "First", 0, "first-b"), managed: true },
    addon("second", "Second", 1, "second-b"),
    {
      id: "plugin",
      addonName: "Plugin",
      streamOrigin: { kind: "plugin", sourceProviderId: "plugin" }
    }
  ];
  const ordered = orderStreamsByAddonOrder(
    streams,
    [
      { name: "First", orderIndex: 0 },
      { name: "Second", orderIndex: 1 }
    ],
    { isDirectDebrid: (stream) => stream.managed === true }
  );

  assert.deepEqual(
    ordered.map((stream) => stream.id),
    ["first-a", "first-b", "second-a", "second-b", "plugin"]
  );
});

test("source names and raw streams retain deterministic configured ordering when resolving is off", () => {
  const streams = [
    addon("second", "Second", 1, "raw-uncached"),
    addon("first", "First", 0, "raw-unknown")
  ];
  const chips = [
    { name: "First", orderIndex: 0 },
    { name: "Second", orderIndex: 1 },
    { name: "Empty", orderIndex: 2 }
  ];
  assert.deepEqual(
    orderStreamsByAddonOrder(streams, chips).map((stream) => stream.id),
    ["raw-unknown", "raw-uncached"]
  );
  assert.deepEqual(orderSourceNames(streams, chips), ["First", "Second", "Empty"]);
});

test("source names keep their configured positions while one source is still loading", () => {
  const streams = [
    addon("charlie", "Charlie", 2, "charlie-a"),
    { ...addon("bravo", "Bravo", 1, "bravo-a"), managed: true }
  ];
  const chips = [
    { name: "Alpha", orderIndex: 0 },
    { name: "Bravo", orderIndex: 1 },
    { name: "Charlie", orderIndex: 2 }
  ];

  // Alpha has not answered yet, and Bravo already has a direct-debrid group.
  // Neither may pull that group ahead of the configured source order.
  assert.deepEqual(orderSourceNames(streams, chips), ["Alpha", "Bravo", "Charlie"]);
  assert.deepEqual(
    orderSourceNames(streams, chips, { isDirectDebrid: (stream) => stream.managed === true }),
    ["Alpha", "Bravo", "Charlie"]
  );
});

test("a source that only exists on a stream follows the configured sources", () => {
  const chips = [
    { name: "Alpha", orderIndex: 0 },
    { name: "Bravo", orderIndex: 1 }
  ];
  const streams = [
    addon("alpha", "Alpha", 0, "alpha-a"),
    addon("unknown", "Unknown", undefined, "unknown-a")
  ];

  assert.deepEqual(orderSourceNames(streams, chips), ["Alpha", "Bravo", "Unknown"]);
});
