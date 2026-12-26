import assert from "node:assert/strict";
import test from "node:test";
import {
  downloadSourceDialogSettings,
  filterDownloadSourceStreams,
  getDownloadAutoSourcePolicy,
  mapDownloadSourceDialogChanges,
  normalizeDownloadAutoSourcePriority,
  orderDownloadSourceStreams
} from "./downloadSourcePolicy.js";

const addonStream = (addonName, id = `${addonName}-stream`) => ({
  id,
  addonName,
  streamOrigin: { kind: "addon", addonName }
});

const pluginStream = (addonName, id = `${addonName}-stream`) => ({
  id,
  addonName,
  streamOrigin: { kind: "plugin", addonName }
});

const serverStream = (connectionId, id = `${connectionId}-stream`) => ({
  id,
  addonName: "Media server",
  clientResolve: { mediaServer: { connectionId } },
  streamOrigin: { kind: "mediaServer" }
});

test("download source policy defaults follow add-on priority and mirror Auto-play source defaults", () => {
  assert.deepEqual(getDownloadAutoSourcePolicy({}), {
    groups: ["addons", "plugins", "servers"],
    strategy: "PRIORITY",
    order: { addons: [], plugins: [], servers: [] }
  });
  assert.deepEqual(normalizeDownloadAutoSourcePriority(["plugins", "addons"]), [
    "plugins",
    "addons",
    "servers"
  ]);

  const streams = [addonStream("Cinemeta"), pluginStream("Plugin"), serverStream("server-1")];
  assert.deepEqual(
    filterDownloadSourceStreams(streams, {}).map((stream) => stream.id),
    ["Cinemeta-stream", "Plugin-stream"]
  );
});

test("allowed sources filter groups and individual providers", () => {
  const settings = {
    downloadAutoSourcePolicy: {
      groups: ["addons", "plugins"],
      strategy: "PRIORITY",
      order: { addons: [], plugins: [], servers: [] }
    },
    downloadAutoSourceSelectedAddons: ["Cinemeta"],
    downloadAutoSourceSelectedPlugins: ["Plugin"],
    downloadAutoSourceSelectedServers: ["server-1"]
  };
  const streams = [
    addonStream("Cinemeta"),
    addonStream("Other addon"),
    pluginStream("Plugin"),
    pluginStream("Other plugin"),
    serverStream("server-1")
  ];
  assert.deepEqual(
    filterDownloadSourceStreams(streams, settings).map((stream) => stream.id),
    ["Cinemeta-stream", "Plugin-stream"]
  );

  const includingServers = {
    ...settings,
    downloadAutoSourcePolicy: {
      ...settings.downloadAutoSourcePolicy,
      groups: ["addons", "plugins", "servers"]
    }
  };
  assert.deepEqual(
    filterDownloadSourceStreams(streams, includingServers).map((stream) => stream.id),
    ["Cinemeta-stream", "Plugin-stream", "server-1-stream"]
  );
});

test("priority order follows group order and configured source order", () => {
  const settings = {
    downloadAutoSourcePolicy: {
      groups: ["addons", "plugins", "servers"],
      strategy: "PRIORITY",
      order: {
        addons: ["B", "A"],
        plugins: ["Q", "P"],
        servers: ["server-2", "server-1"]
      }
    },
    downloadAutoSourcePriority: ["plugins", "addons", "servers"]
  };
  const streams = [
    addonStream("A"),
    pluginStream("P"),
    serverStream("server-1"),
    addonStream("B"),
    pluginStream("Q"),
    serverStream("server-2")
  ];
  assert.deepEqual(
    orderDownloadSourceStreams(streams, settings).map((stream) => stream.id),
    ["Q-stream", "P-stream", "B-stream", "A-stream", "server-2-stream", "server-1-stream"]
  );
  assert.deepEqual(
    orderDownloadSourceStreams(streams, {}).map((stream) => stream.id),
    ["A-stream", "B-stream", "P-stream", "Q-stream", "server-1-stream", "server-2-stream"]
  );
});

test("the existing source editor reads and writes only download fields", () => {
  const policy = {
    groups: ["plugins", "addons"],
    strategy: "FIRST_READY",
    order: { addons: ["A"], plugins: ["P"], servers: [] }
  };
  const settings = {
    downloadAutoSourcePolicy: policy,
    downloadAutoSourcePriority: ["plugins", "addons"],
    downloadAutoSourceSelectedAddons: ["A"],
    downloadAutoSourceSelectedPlugins: ["P"],
    downloadAutoSourceSelectedServers: ["server-1"],
    downloadAutoSourceAddonsDisabled: true,
    downloadAutoSourcePluginsDisabled: false
  };
  const view = downloadSourceDialogSettings(settings);
  assert.deepEqual(view, {
    streamAutoPlaySourcePolicy: { ...policy, groups: ["addons", "plugins"] },
    streamAutoPlaySourcePriority: ["plugins", "addons", "servers"],
    streamAutoPlaySelectedAddons: ["A"],
    streamAutoPlaySelectedPlugins: ["P"],
    streamAutoPlaySelectedServers: ["server-1"],
    streamAutoPlayAddonsDisabled: true,
    streamAutoPlayPluginsDisabled: false
  });

  assert.deepEqual(
    mapDownloadSourceDialogChanges({
      streamAutoPlaySourcePolicy: policy,
      streamAutoPlaySourcePriority: ["addons", "plugins"],
      streamAutoPlaySelectedPlugins: ["P"],
      streamAutoPlayPluginsDisabled: true,
      streamAutoPlayRegex: "ignored"
    }),
    {
      downloadAutoSourcePolicy: policy,
      downloadAutoSourcePriority: ["addons", "plugins"],
      downloadAutoSourceSelectedPlugins: ["P"],
      downloadAutoSourcePluginsDisabled: true
    }
  );
});
