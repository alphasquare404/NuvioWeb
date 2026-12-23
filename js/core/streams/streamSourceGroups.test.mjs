import test from "node:test";
import assert from "node:assert/strict";
import { groupStreamsBySource, resolveStreamSourceGroup } from "./streamSourceGroups.js";

test("addon streams are grouped by addon", () => {
  const streams = [
    {
      addonName: "AIOStreams",
      streamOrigin: { kind: "addon", addonId: "aio", addonName: "AIOStreams" }
    },
    {
      addonName: "AIOStreams",
      streamOrigin: { kind: "addon", addonId: "aio", addonName: "AIOStreams" }
    },
    {
      addonName: "Torrentio",
      streamOrigin: { kind: "addon", addonId: "tor", addonName: "Torrentio" }
    }
  ];
  const groups = groupStreamsBySource(streams);
  assert.deepEqual(
    groups.map((group) => [group.kind, group.name, group.streams.length]),
    [
      ["addon", "AIOStreams", 2],
      ["addon", "Torrentio", 1]
    ]
  );
});

test("plugin streams form one group per plugin source", () => {
  const streams = [
    {
      addonName: "Scraper X",
      streamOrigin: { kind: "plugin", sourceProviderId: "plugin-a", addonName: "Scraper X" }
    },
    {
      addonName: "Scraper X",
      streamOrigin: { kind: "plugin", sourceProviderId: "plugin-b", addonName: "Scraper X" }
    },
    {
      addonName: "Scraper X",
      streamOrigin: { kind: "plugin", sourceProviderId: "plugin-a", addonName: "Scraper X" }
    }
  ];
  const groups = groupStreamsBySource(streams);
  assert.deepEqual(
    groups.map((group) => [group.key, group.streams.length]),
    [
      ["plugin:plugin-a", 2],
      ["plugin:plugin-b", 1]
    ]
  );
});

test("media server streams group per server, including fallback detection", () => {
  const streams = [
    {
      addonName: "Jellyfin",
      streamOrigin: {
        kind: "mediaServer",
        addonId: "s1",
        sourceProviderId: "s1",
        addonName: "Jellyfin"
      }
    },
    { addonName: "Jellyfin", clientResolve: { mediaServer: { connectionId: "s1" } } },
    { addonName: "Plex", clientResolve: { mediaServer: { connectionId: "s2" } } }
  ];
  const groups = groupStreamsBySource(streams);
  assert.deepEqual(
    groups.map((group) => [group.kind, group.name, group.streams.length]),
    [
      ["mediaServer", "Jellyfin", 2],
      ["mediaServer", "Plex", 1]
    ]
  );
});

test("streams without origin information fall back to addon groups", () => {
  const group = resolveStreamSourceGroup({ addonName: "Legacy Addon" });
  assert.equal(group.kind, "addon");
  assert.equal(group.name, "Legacy Addon");
  assert.equal(group.key, "addon:Legacy Addon");
});
