import assert from "node:assert/strict";
import test from "node:test";
import { formatCatalogRowTitle } from "./homeUtils.js";

test("a live TV catalog is labelled as channels, not series", () => {
  assert.equal(formatCatalogRowTitle("Live", "tv"), "Live - Channels");
  assert.equal(formatCatalogRowTitle("Popular", "series"), "Popular - Series");
});
