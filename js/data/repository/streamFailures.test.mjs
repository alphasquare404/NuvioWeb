import assert from "node:assert/strict";
import test from "node:test";

globalThis.__NUVIO_INCLUDE_TRAKT_CLIENT_SECRET__ = false;
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: () => null, setItem: () => {} }
});
const { addonRepository } = await import("./addonRepository.js");
const { streamRepository } = await import("./streamRepository.js");

const addon = {
  id: "addon",
  baseUrl: "https://addon.example.test",
  displayName: "Add-on",
  resources: [{ name: "stream", types: ["movie"] }]
};

for (const [name, answer, failedAddons] of [
  ["an add-on that errors is reported as failed", { status: "error" }, 1],
  ["an add-on that answers with nothing is not a failure", { status: "success", data: [] }, 0]
]) {
  test(name, async (t) => {
    t.mock.method(addonRepository, "getInstalledAddons", async () => [addon]);
    t.mock.method(streamRepository, "getPluginStreams", async () => []);
    t.mock.method(streamRepository, "getStreamsFromAddon", async () => answer);
    t.mock.method(streamRepository, "fetchInlineStreamsFromMeta", async () => []);
    const result = await streamRepository.getStreamsFromAllAddons("movie", "tt1");
    assert.deepEqual(result.data, []);
    assert.equal(result.failedAddons || 0, failedAddons);
  });
}
