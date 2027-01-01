import assert from "node:assert/strict";
import test from "node:test";
import { mergePulledLibraryItems } from "./savedLibrarySyncService.js";

test("pull preserves membership edits made while fetching", () => {
  const row = (contentId, status = "plantowatch", statusUpdatedAt = 1) => ({
    contentId,
    contentType: "movie",
    status,
    statusUpdatedAt
  });
  const removed = row("removed");
  const changed = row("changed");
  const updated = row("changed", "completed", 5);
  const added = row("added");
  const result = mergePulledLibraryItems(
    [removed, changed, row("remote")],
    [removed, changed],
    [updated, added]
  );
  assert.deepEqual(result.map((item) => item.contentId).sort(), ["added", "changed", "remote"]);
  assert.equal(result.find((item) => item.contentId === "changed").status, "completed");
});
