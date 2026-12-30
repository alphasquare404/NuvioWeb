import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./homeScreen.js", import.meta.url), "utf8");
function method(name, dependencies) {
  const start = source.search(new RegExp(`^  (?:async )?${name}\\(`, "m"));
  assert.notEqual(start, -1);
  const end = source.indexOf("\n  },", start) + 5;
  return new Function(...Object.keys(dependencies), "return ({" + source.slice(start, end) + "})")(
    ...Object.values(dependencies)
  )[name];
}

test("a catalog that fails its retry leaves Home instead of staying a skeleton", async () => {
  const retry = method("retryPendingCatalogRows", {
    Router: { getCurrent: () => "home" },
    catalogRepository: {
      getCatalog: async ({ catalogId }) =>
        catalogId === "down" ? { status: "error" } : { status: "success", data: { items: [{}] } }
    },
    withTimeout: (promise) => promise,
    HOME_ROW_RETRY_TIMEOUT_MS: 1
  });
  const row = (catalogId) => ({
    catalogId,
    homeCatalogKey: catalogId,
    result: { status: "loading" }
  });
  let renders = 0;
  const screen = {
    rows: [row("down"), row("up")],
    homeLoadToken: 1,
    retryPendingCatalogRows: retry,
    getDeferredCatalogBatchSize: () => 0,
    shouldProgressivelyRenderDeferredRows: () => true,
    filterUnreleasedResult: (result) => result,
    sortAndFilterRows: (rows) => rows,
    refreshHeroCandidates() {},
    pickInitialHero: () => null,
    requestBackgroundRender: () => renders++
  };

  screen.retryPendingCatalogRows();
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.deepEqual(
    screen.rows.map((entry) => [entry.catalogId, entry.result.status]),
    [["up", "success"]]
  );
  assert.equal(screen.failedCatalogCount, 1);
  assert.equal(renders, 1);
});

test("an unexpected error during the retry does not start it again", async () => {
  let calls = 0;
  const retry = method("retryPendingCatalogRows", {
    Router: { getCurrent: () => "home" },
    catalogRepository: { getCatalog: async () => ({ status: "error" }) },
    withTimeout: (promise) => promise,
    HOME_ROW_RETRY_TIMEOUT_MS: 1,
    console: { warn() {} }
  });
  const screen = {
    rows: [{ homeCatalogKey: "a", result: { status: "loading" } }],
    homeLoadToken: 1,
    retryPendingCatalogRows() {
      calls += 1;
    },
    getDeferredCatalogBatchSize: () => 0,
    shouldProgressivelyRenderDeferredRows() {
      return true;
    },
    filterUnreleasedResult: (result) => result,
    sortAndFilterRows() {
      throw new Error("broken row");
    }
  };

  retry.call(screen);
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(calls, 0);
  assert.equal(screen.catalogRetryInFlight, false);
});
