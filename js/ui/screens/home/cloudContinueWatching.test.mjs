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

test("cloud Home only opens the latest request and Start from beginning suppresses server resume", async () => {
  const calls = [];
  const requests = [];
  const errors = [];
  const screen = { showCloudPlaybackError: (status) => errors.push(status) };
  const open = method("resumeCloudContinueWatching", {
    CloudLibraryPlaybackProgressStore: {
      findForContinueWatching: (id) => ({
        itemId: id,
        videoId: id,
        providerId: "server",
        positionMs: 12345
      })
    },
    cloudLibraryRepository: {
      resolvePlayback: (item) => new Promise((resolve) => requests.push({ item, resolve }))
    },
    Router: { getCurrent: () => "home", navigate: (route, params) => calls.push({ route, params }) }
  });
  const older = open.call(screen, { contentId: "A" });
  const newer = open.call(screen, { contentId: "B" }, true);
  assert.equal(requests[1].item.resumePositionMs, 0);
  requests[1].resolve({ status: "success", url: "https://example.test/B", resumePositionMs: 555 });
  assert.equal(await newer, true);
  requests[0].resolve({ status: "missingCredentials" });
  assert.equal(await older, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].params.itemId, "B");
  assert.equal(calls[0].params.startFromBeginning, true);
  assert.equal(calls[0].params.resumePositionMs, 0);
  assert.deepEqual(errors, []);
  const resume = open.call(screen, { contentId: "C" });
  requests[2].resolve({ status: "success", url: "https://example.test/C", resumePositionMs: 555 });
  await resume;
  assert.equal(calls[1].params.resumePositionMs, 555);
  const fail = open.call(screen, { contentId: "D" });
  requests[3].resolve({ status: "missingCredentials" });
  await fail;
  assert.deepEqual(errors, ["missingCredentials"]);
  const cancelled = open.call(screen, { contentId: "E" });
  method("consumeBackRequest", {}).call(screen);
  requests[4].resolve({ status: "success", url: "https://example.test/E" });
  assert.equal(await cancelled, false);
  assert.equal(calls.length, 2);
});

test("Choose stream is only offered for Continue Watching cards that can discover alternative sources", () => {
  const options = method("getContinueWatchingMenuOptions", { t: (key) => key });
  const actions = (contentType) =>
    options.call({ getContinueWatchingMenuItem: () => ({ contentType }) }).map((row) => row.action);
  assert.ok(!actions("cloud").includes("chooseStream"));
  assert.ok(actions("cloud").includes("startOver"));
  assert.ok(actions("movie").includes("chooseStream"));
});
