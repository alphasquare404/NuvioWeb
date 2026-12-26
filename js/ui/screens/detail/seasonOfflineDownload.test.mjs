import test from "node:test";
import assert from "node:assert/strict";
import {
  enqueueSeasonDownloadSelections,
  firstEligibleSeasonDownloadStream,
  getMissingSeasonEpisodes,
  prepareAutomaticSeasonDownloads,
  resolveAutomaticDownloadSource,
  selectAutomaticDownloadSource
} from "./seasonOfflineDownload.js";

const episodes = [
  { id: "s1e3", season: 1, episode: 3 },
  { id: "s1e1", season: 1, episode: 1 },
  { id: "s1e2", season: 1, episode: 2 }
];
const mediaId = (episode) => `episode-series-s${episode.season}-e${episode.episode}`;

test("season downloads skip completed episodes and retain episode order", () => {
  assert.deepEqual(
    getMissingSeasonEpisodes({
      episodes,
      completedMediaIds: new Set([mediaId(episodes[1])]),
      createMediaId: mediaId
    }).map((episode) => episode.id),
    ["s1e2", "s1e3"]
  );
});

test("automatic season download chooses the first eligible normal source and skips unavailable episodes", async () => {
  const prepared = await prepareAutomaticSeasonDownloads({
    episodes,
    concurrency: 2,
    resolveStreams: async (episode) => ({
      status: "success",
      data: [{ addonName: "A", streams: episode.id === "s1e2" ? [{ id: "hls" }] : [{ id: "bad" }, { id: "good" }] }]
    }),
    buildContext: (episode, stream) => ({ episode, stream }),
    canQueue: (context) => context.stream.id === "good"
  });
  assert.deepEqual(prepared.map((entry) => [entry.episode.id, entry.status, entry.stream?.id]), [
    ["s1e1", "selected", "good"],
    ["s1e2", "unavailable", undefined],
    ["s1e3", "selected", "good"]
  ]);
});

test("manual selections enqueue sequentially after existing queue jobs", async () => {
  const queued = ["movie-a", "movie-b"];
  await enqueueSeasonDownloadSelections(
    [
      { context: { id: "s1e1" } },
      { context: { id: "s1e3" } }
    ],
    async (context) => queued.push(context.id)
  );
  assert.deepEqual(queued, ["movie-a", "movie-b", "s1e1", "s1e3"]);
  assert.equal(firstEligibleSeasonDownloadStream([{ id: "no" }, { id: "yes" }], (stream) => stream, (stream) => stream.id === "yes").stream.id, "yes");
});

test("automatic download follows configured group and source order in priority mode", async () => {
  const settings = {
    filenameStreamFilter: ["all"],
    downloadAutoSourcePolicy: {
      groups: ["plugins", "addons"],
      strategy: "PRIORITY",
      order: {
        addons: ["Addon B", "Addon A"],
        plugins: ["Plugin B", "Plugin A"],
        servers: []
      }
    },
    downloadAutoSourcePriority: ["plugins", "addons"],
    downloadAutoSourceSelectedAddons: ["Addon B", "Addon A"],
    downloadAutoSourceSelectedPlugins: ["Plugin B", "Plugin A"]
  };
  const groups = [
    {
      addonName: "Addon A",
      streamOrigin: { kind: "addon", addonName: "Addon A" },
      streams: [{ id: "addon-a" }]
    },
    {
      addonName: "Addon B",
      streamOrigin: { kind: "addon", addonName: "Addon B" },
      streams: [{ id: "addon-b" }]
    },
    {
      addonName: "Plugin A",
      streamOrigin: { kind: "plugin", addonName: "Plugin A" },
      streams: [{ id: "plugin-a" }]
    },
    {
      addonName: "Plugin B",
      streamOrigin: { kind: "plugin", addonName: "Plugin B" },
      streams: [{ id: "plugin-b" }]
    }
  ];
  const selected = await resolveAutomaticDownloadSource({
    loadStreams: async () => ({ status: "success", data: groups }),
    buildContext: (stream) => ({ stream }),
    canQueue: () => true,
    settings
  });
  assert.equal(selected.stream.id, "plugin-b");
  assert.deepEqual(
    selectAutomaticDownloadSource(
      groups.flatMap((group) =>
        group.streams.map((stream) => ({
          ...stream,
          addonName: group.addonName,
          streamOrigin: group.streamOrigin
        }))
      ),
      { buildContext: (stream) => ({ stream }), canQueue: () => true, settings }
    ).stream.id,
    "plugin-b"
  );
});

test("first-available automatic download resolves on the first allowed eligible chunk", async () => {
  let resolveStarted;
  let resolveFull;
  const started = new Promise((resolve) => {
    resolveStarted = resolve;
  });
  const settings = {
    filenameStreamFilter: ["all"],
    downloadAutoSourcePolicy: {
      groups: ["addons"],
      strategy: "FIRST_READY",
      order: { addons: [], plugins: [], servers: [] }
    },
    downloadAutoSourceSelectedAddons: ["Allowed"]
  };
  const pending = resolveAutomaticDownloadSource({
    loadStreams: ({ onChunk }) => {
      resolveStarted(onChunk);
      return new Promise((resolve) => {
        resolveFull = resolve;
      });
    },
    buildContext: (stream) => ({ stream }),
    canQueue: () => true,
    settings
  });
  const onChunk = await started;
  let settled = false;
  pending.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    }
  );
  onChunk({
    status: "success",
    data: [
      {
        addonName: "Blocked",
        streamOrigin: { kind: "addon", addonName: "Blocked" },
        streams: [{ id: "blocked" }]
      }
    ]
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(settled, false);
  onChunk({
    status: "success",
    data: [
      {
        addonName: "Allowed",
        streamOrigin: { kind: "addon", addonName: "Allowed" },
        streams: [{ id: "allowed" }]
      }
    ]
  });
  const selected = await pending;
  assert.equal(selected.stream.id, "allowed");
  resolveFull({ status: "success", data: [] });
});

test("automatic season preparation can use the shared source resolver", async () => {
  const prepared = await prepareAutomaticSeasonDownloads({
    episodes: [episodes[1]],
    resolveSource: async (episode) => ({
      stream: { id: "fast" },
      context: { episode, stream: { id: "fast" } }
    })
  });
  assert.deepEqual(
    prepared.map((entry) => [entry.episode.id, entry.status, entry.stream.id]),
    [["s1e1", "selected", "fast"]]
  );
});

test("automatic season contexts preserve all-subtitle descriptors per episode", async () => {
  const prepared = await prepareAutomaticSeasonDownloads({
    episodes: [episodes[1]],
    resolveStreams: async () => ({ status: "success", data: [{ streams: [{ id: "good" }] }] }),
    buildContext: (episode, stream) => ({
      episode,
      stream,
      offlineSubtitleMode: "all",
      offlineSubtitleDescriptors: [{ fingerprint: `${episode.id}-en` }, { fingerprint: `${episode.id}-id` }]
    }),
    canQueue: () => true
  });
  assert.equal(prepared[0].context.offlineSubtitleMode, "all");
  assert.equal(prepared[0].context.offlineSubtitleDescriptors.length, 2);
});
