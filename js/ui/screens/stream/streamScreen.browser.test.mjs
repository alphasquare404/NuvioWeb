import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { createOfflineStreamCardSnapshot } from "../../../core/offline/offlineStreamCard.js";

const streamScreenUrl = new URL("./streamScreen.js", import.meta.url);

async function loadStreamScreen(instance = "") {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("./streamScreen.js", import.meta.url))],
    banner: { js: "// test instance: " + instance },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    plugins: [
      {
        name: "stream-screen-browser-mocks",
        setup(buildApi) {
          if (instance === "context-menu") {
            for (const [filter, name] of [
              [/touchActionSheet\.js$/, "openTouchActionSheet"],
              [/desktopContextMenu\.js$/, "openDesktopContextMenu"]
            ]) {
              buildApi.onResolve({ filter }, () => ({ path: name, namespace: "menu-test" }));
            }
            buildApi.onLoad({ filter: /.*/, namespace: "menu-test" }, ({ path }) => ({
              contents:
                "export const " + path + " = (menu) => globalThis.__NUVIO_TEST_MENU__(menu);"
            }));
          }
          if (instance.startsWith("external-")) {
            buildApi.onResolve({ filter: /startupLoadingOverlay\.js$/ }, () => ({
              path: "startup",
              namespace: "external-test"
            }));
            buildApi.onLoad({ filter: /.*/, namespace: "external-test" }, () => ({
              contents:
                "export const usesUnifiedStartup = () => false; export const StartupLoadingOverlay = { begin() {}, setBackHandler() {}, finish() {}, setStage() {} };"
            }));
          }
          buildApi.onResolve({ filter: /pluginManager\.js$/ }, () => ({
            path: "plugin-sources",
            namespace: "plugin-picker-test"
          }));
          if (instance === "plugin-source-picker") {
            buildApi.onResolve({ filter: /streamRepository\.js$/ }, () => ({
              path: "plugin-results",
              namespace: "plugin-picker-test"
            }));
          }
          buildApi.onLoad({ filter: /.*/, namespace: "plugin-picker-test" }, ({ path }) => {
            if (path === "plugin-sources") {
              const names = instance === "plugin-source-picker" ? ["Fixture Repository"] : [];
              return {
                contents:
                  "export const PluginManager = { repositories: { listStreamSourceNames: () => " +
                  JSON.stringify(names) +
                  " } };"
              };
            }
            return {
              contents:
                "export const streamRepository = { getStreamsFromAllAddons: (...args) => globalThis.__NUVIO_TEST_PLUGIN_RESULTS__(...args) };"
            };
          });
          const mockPaths = new Map([
            [
              "router",
              `export const Router = { getCurrent: () => "stream", navigate: async (...args) => globalThis.__NUVIO_TEST_NAVIGATE__?.(...args), back: () => {} };`
            ],
            [
              "player-settings",
              `export const PlayerSettingsStore = { get: () => globalThis.__NUVIO_TEST_PLAYER_SETTINGS__ || ({ streamReuseLastLinkEnabled: false, streamReuseLastLinkCacheHours: 24, streamAutoPlayTimeoutSeconds: 0 }) };`
            ],
            [
              "stream-preferences",
              `export const StreamPreferencesStore = { getValid: () => globalThis.__NUVIO_TEST_REUSABLE_STREAM__ || null, getEntry: () => globalThis.__NUVIO_TEST_STREAM_ENTRY__ || null };`
            ],
            [
              "addon-repository",
              `export const addonRepository = { getCachedInstalledAddons: () => [] };`
            ],
            [
              "badge-settings",
              `export const StreamBadgeSettingsStore = { snapshot: () => globalThis.__NUVIO_TEST_BADGE_SETTINGS__ || ({ showAddonLogo: false }) };`
            ]
          ]);
          for (const [filter, path] of [
            [/router\.js$/, "router"],
            [/playerSettingsStore\.js$/, "player-settings"],
            [/streamPreferencesStore\.js$/, "stream-preferences"],
            [/addonRepository\.js$/, "addon-repository"],
            [/streamBadgeSettingsStore\.js$/, "badge-settings"]
          ]) {
            buildApi.onResolve({ filter }, () => ({ path, namespace: "test" }));
          }
          buildApi.onLoad({ filter: /.*/, namespace: "test" }, (args) => ({
            contents: mockPaths.get(args.path)
          }));
        }
      }
    ]
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString("base64")}`
  );
}

test("the source list reuses existing cards while more sources arrive", async () => {
  const source = await readFile(streamScreenUrl, "utf8");

  assert.match(source, /import \{ reconcileStreamList \} from "\.\/streamListUpdate\.js";/);
  assert.match(
    source,
    /if \(!reconcileStreamList\(listNode, body\)\) \{\s*listNode\.innerHTML = body;\s*\}/
  );
  assert.match(source, /data-stream-list-key="stream:/);
  assert.match(source, /data-stream-list-key="download:/);
  assert.match(source, /data-stream-list-key="group:/);
  assert.match(source, /data-stream-list-key="section:/);
  assert.match(source, /data-stream-list-key="loading"/);
});

test("the stream Source menu redraws only the picker", async () => {
  const source = await readFile(streamScreenUrl, "utf8");

  assert.match(source, /const previousPickerMarkup = this\.renderAddonFilterPicker\(\);/);
  assert.match(
    source,
    /this\.addonPickerOpen = !this\.addonPickerOpen;\s*if \(!this\.renderAddonFilterPickerInPlace\(previousPickerMarkup\)\) \{\s*this\.render\(\);/
  );
  assert.match(
    source,
    /renderAddonFilterPickerInPlace\(previousMarkup\) \{[\s\S]*?\.stream-route-filter-row > \.library-picker[\s\S]*?picker\.outerHTML = nextMarkup;[\s\S]*?ScreenUtils\.indexFocusables\(this\.container\);/
  );
  assert.match(
    source,
    /\/\/ Anywhere else closes it[\s\S]*?this\.addonPickerOpen = false;[\s\S]*?this\.renderAddonFilterPickerInPlace\(previousPickerMarkup\)/
  );
});

test("opening the stream Source menu leaves the rendered list cache in step", async () => {
  const { StreamScreen } = await loadStreamScreen();
  const originalContainer = StreamScreen.container;
  const originalRenderer = StreamScreen.renderAddonFilterPicker;
  const originalMarkup = StreamScreen.renderedMarkup;
  const originalShellMarkup = StreamScreen.renderedShellMarkup;
  const previous = '<div class="library-picker"></div>';
  const next = '<div class="library-picker open"></div>';
  const picker = { outerHTML: previous };

  try {
    StreamScreen.container = {
      querySelector: (selector) =>
        selector === ".stream-route-filter-row > .library-picker" ? picker : null,
      querySelectorAll: () => []
    };
    StreamScreen.renderAddonFilterPicker = () => next;
    StreamScreen.renderedMarkup = `before${previous}after`;
    StreamScreen.renderedShellMarkup = `shell${previous}tail`;

    assert.equal(StreamScreen.renderAddonFilterPickerInPlace(previous), true);
    assert.equal(picker.outerHTML, next);
    assert.equal(StreamScreen.renderedMarkup, `before${next}after`);
    assert.equal(StreamScreen.renderedShellMarkup, `shell${next}tail`);
  } finally {
    StreamScreen.container = originalContainer;
    StreamScreen.renderAddonFilterPicker = originalRenderer;
    StreamScreen.renderedMarkup = originalMarkup;
    StreamScreen.renderedShellMarkup = originalShellMarkup;
  }
});

test("StreamScreen mounts its browser route before loading sources", async () => {
  const { StreamScreen } = await loadStreamScreen();
  const originalDocument = globalThis.document;
  const originalRender = StreamScreen.render;
  const originalLoadStreams = StreamScreen.loadStreams;
  const container = { style: { display: "none" } };
  let rendered = 0;
  let loaded = 0;

  globalThis.document = {
    getElementById(id) {
      return id === "stream" ? container : null;
    }
  };
  StreamScreen.render = () => {
    rendered += 1;
  };
  StreamScreen.loadStreams = async () => {
    loaded += 1;
  };

  try {
    await StreamScreen.mount({ itemId: "movie-id", itemType: "movie" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(container.style.display, "block");
    assert.equal(rendered, 1);
    assert.equal(loaded, 1);
  } finally {
    StreamScreen.render = originalRender;
    StreamScreen.loadStreams = originalLoadStreams;
    if (originalDocument) {
      globalThis.document = originalDocument;
    } else {
      delete globalThis.document;
    }
  }
});

function configureAutoPlayScreen(StreamScreen, { params = {}, streams = [], settings = {} } = {}) {
  StreamScreen.params = params;
  StreamScreen.streams = streams;
  StreamScreen.autoResumeUiActive = false;
  StreamScreen.autoPlayAttempted = false;
  StreamScreen.autoPlayCountdown = null;
  StreamScreen.autoPlaySelectionReady = true;
  StreamScreen.autoPlaySelectionExpired = false;
  StreamScreen.getFilteredStreams = () => streams;
  globalThis.__NUVIO_TEST_PLAYER_SETTINGS__ = {
    streamAutoPlayMode: "FIRST_STREAM",
    streamAutoPlaySource: "ALL_SOURCES",
    streamAutoPlaySelectedAddons: [],
    streamAutoPlaySelectedPlugins: [],
    streamAutoPlayRegex: "",
    streamAutoPlayPreferBingeGroupForNextEpisode: false,
    streamAutoPlayReuseBingeGroup: false,
    ...settings
  };
}

test("Continue Watching movie and episode use the shared auto stream selector", async () => {
  const { StreamScreen } = await loadStreamScreen();
  const originalGetFilteredStreams = StreamScreen.getFilteredStreams;
  const originalPlayStream = StreamScreen.playStream;
  const selected = [];
  StreamScreen.playStream = async function playStream(streamId) {
    selected.push({ streamId, itemId: this.params?.itemId, videoId: this.params?.videoId || null });
  };

  try {
    configureAutoPlayScreen(StreamScreen, {
      params: { itemId: "movie-1", itemType: "movie", continueWatchingBackHome: true },
      streams: [{ id: "movie-stream", url: "https://example.com/movie.m3u8" }]
    });
    StreamScreen.maybeAutoPlayStream({ allLoaded: true });

    configureAutoPlayScreen(StreamScreen, {
      params: {
        itemId: "series-1",
        itemType: "series",
        videoId: "episode-4",
        continueWatchingBackHome: true
      },
      streams: [{ id: "episode-stream", url: "https://example.com/episode.m3u8" }]
    });
    StreamScreen.maybeAutoPlayStream({ allLoaded: true });

    assert.deepEqual(selected, [
      { streamId: "movie-stream", itemId: "movie-1", videoId: null },
      { streamId: "episode-stream", itemId: "series-1", videoId: "episode-4" }
    ]);
  } finally {
    StreamScreen.getFilteredStreams = originalGetFilteredStreams;
    StreamScreen.playStream = originalPlayStream;
    delete globalThis.__NUVIO_TEST_PLAYER_SETTINGS__;
  }
});

test("manual auto-stream mode leaves Continue Watching Stream Selection open", async () => {
  const { StreamScreen } = await loadStreamScreen();
  const originalGetFilteredStreams = StreamScreen.getFilteredStreams;
  const originalPlayStream = StreamScreen.playStream;
  let selected = false;
  StreamScreen.playStream = async () => {
    selected = true;
  };

  try {
    configureAutoPlayScreen(StreamScreen, {
      params: { itemId: "movie-1", itemType: "movie", continueWatchingBackHome: true },
      streams: [{ id: "movie-stream", url: "https://example.com/movie.m3u8" }],
      settings: { streamAutoPlayMode: "MANUAL" }
    });
    StreamScreen.maybeAutoPlayStream({ allLoaded: true });

    assert.equal(selected, false);
    assert.equal(StreamScreen.autoPlayAttempted, false);
  } finally {
    StreamScreen.getFilteredStreams = originalGetFilteredStreams;
    StreamScreen.playStream = originalPlayStream;
    delete globalThis.__NUVIO_TEST_PLAYER_SETTINGS__;
  }
});

test("no eligible auto stream keeps shared Stream Selection behavior for Continue Watching and ordinary Detail", async () => {
  const { StreamScreen } = await loadStreamScreen();
  const originalGetFilteredStreams = StreamScreen.getFilteredStreams;
  const originalPlayStream = StreamScreen.playStream;
  const selected = [];
  StreamScreen.playStream = async (streamId) => {
    selected.push(streamId);
  };

  try {
    for (const params of [
      { itemId: "movie-1", itemType: "movie", continueWatchingBackHome: true },
      { itemId: "movie-2", itemType: "movie" }
    ]) {
      configureAutoPlayScreen(StreamScreen, {
        params,
        streams: [{ id: "not-playable" }]
      });
      StreamScreen.maybeAutoPlayStream({ allLoaded: true });
      assert.equal(StreamScreen.autoPlayAttempted, true);
    }
    assert.deepEqual(selected, []);
  } finally {
    StreamScreen.getFilteredStreams = originalGetFilteredStreams;
    StreamScreen.playStream = originalPlayStream;
    delete globalThis.__NUVIO_TEST_PLAYER_SETTINGS__;
  }
});

test("checking and player handoff share movie identity and backdrop", async () => {
  const { StreamScreen: screen } = await loadStreamScreen("checking-presentation");
  screen.params = {
    itemId: 42,
    itemType: "movie",
    poster: "https://image.test/poster.jpg",
    textlessPoster: "https://image.test/textless.jpg",
    itemTitle: "Movie",
    logo: "https://image.test/logo.png",
    backdrop: "https://image.test/background.jpg"
  };
  assert.deepEqual(screen.getStartupOverlayMeta(), {
    itemKey: "42",
    itemType: "movie",
    posterUrl: "https://image.test/poster.jpg",
    textlessPoster: "https://image.test/textless.jpg",
    title: "Movie",
    logoUrl: "https://image.test/logo.png",
    backdropUrl: "https://image.test/background.jpg"
  });
});

test("stream deadline selects an available result and cannot restart autoplay for late results", async () => {
  const { StreamScreen } = await loadStreamScreen();
  const original = StreamScreen.playStream,
    originalFilter = StreamScreen.getFilteredStreams;
  const played = [];
  try {
    StreamScreen.playStream = async (id) => played.push(id);
    configureAutoPlayScreen(StreamScreen, {
      streams: [{ id: "a", url: "https://fixture.test/a.mp4" }]
    });
    StreamScreen.autoPlaySelectionExpired = true;
    StreamScreen.maybeAutoPlayStream({ deadlineReached: true });
    assert.deepEqual(played, ["a"]);
    configureAutoPlayScreen(StreamScreen, {
      streams: [{ id: "late", url: "https://fixture.test/late.mp4" }]
    });
    StreamScreen.autoPlaySelectionExpired = true;
    StreamScreen.maybeAutoPlayStream({ allLoaded: true });
    assert.deepEqual(played, ["a"]);
  } finally {
    StreamScreen.playStream = original;
    StreamScreen.getFilteredStreams = originalFilter;
    delete globalThis.__NUVIO_TEST_PLAYER_SETTINGS__;
  }
});
test("a prefetched stream rejected by the current filter releases Opening player", async () => {
  const { StreamScreen } = await loadStreamScreen();
  const names = [
    "applyAddonLogos",
    "buildSourceChipsFromStreams",
    "refreshOfflineDownloadMetadata",
    "scheduleDebridPreparation",
    "getFilteredStreams",
    "requestRender"
  ];
  const original = Object.fromEntries(names.map((n) => [n, StreamScreen[n]]));
  try {
    configureAutoPlayScreen(StreamScreen, {
      params: {
        autoResolvedStreams: [{ id: "a", url: "https://fixture.test/a" }],
        autoResolvedStreamId: "a"
      }
    });
    StreamScreen.autoResolvedPlaybackPending = true;
    StreamScreen.applyAddonLogos = (a) => a;
    StreamScreen.buildSourceChipsFromStreams = () => [];
    StreamScreen.refreshOfflineDownloadMetadata = () => {};
    StreamScreen.scheduleDebridPreparation = () => {};
    StreamScreen.getFilteredStreams = () => [];
    StreamScreen.requestRender = () => {};
    assert.equal(StreamScreen.adoptAutoResolvedStreams(), true);
    assert.equal(StreamScreen.autoResolvedPlaybackPending, false);
    assert.equal(StreamScreen.params.autoResolvedStreamId, null);
    assert.equal(StreamScreen.autoPlayAttempted, true);
  } finally {
    Object.assign(StreamScreen, original);
    delete globalThis.__NUVIO_TEST_PLAYER_SETTINGS__;
  }
});

test("stream page waits for the remembered source during partial discovery", async () => {
  const { StreamScreen } = await loadStreamScreen("remembered-partial");
  const early = { id: "early", name: "Early", url: "https://example.com/early" };
  configureAutoPlayScreen(StreamScreen, {
    params: { itemId: "movie" },
    streams: [early],
    settings: { streamReuseLastLinkEnabled: true }
  });
  StreamScreen.loading = true;
  let played = null;
  StreamScreen.playStream = async (id) => {
    played = id;
  };
  StreamScreen.cancelAutoPlaySelectionWait = () => {};
  globalThis.__NUVIO_TEST_REUSABLE_STREAM__ = { streamId: "remembered" };
  try {
    StreamScreen.maybeAutoPlayStream();
    assert.equal(played, null);
    assert.equal(StreamScreen.autoPlayAttempted, false);
    StreamScreen.maybeAutoPlayStream({ allLoaded: true });
    assert.equal(played, "early");
  } finally {
    delete globalThis.__NUVIO_TEST_REUSABLE_STREAM__;
  }
});

test("the stream menu only offers the alternate route and asks which external app to use", async () => {
  const { StreamScreen } = await loadStreamScreen("context-menu");
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userAgent: "iPhone" }
  });
  const node = { dataset: { streamId: "stream-a" } };
  const menus = [];
  const plays = [];
  globalThis.__NUVIO_TEST_MENU__ = (menu) => {
    menus.push(menu);
    return { destroy() {} };
  };
  StreamScreen.streams = [{ id: "stream-a", name: "Stream A" }];
  StreamScreen.playStream = async (...args) => plays.push(args);
  try {
    globalThis.__NUVIO_TEST_PLAYER_SETTINGS__ = { browserExternalPlayer: "disabled" };
    for (const type of ["touch", "pointer"]) {
      assert.equal(StreamScreen.openStreamCardContextMenu(node, { type }), true);
      const firstMenu = menus.at(-1);
      assert.deepEqual(
        firstMenu.items.map(({ action }) => action),
        ["copyLink", "openExternal"]
      );
      firstMenu.onSelect(firstMenu.items[1]);
      assert.notEqual(menus.at(-1), firstMenu);
      assert.equal(plays.length, 0);
      const appMenu = menus.at(-1);
      assert.deepEqual(
        appMenu.items.map(({ player }) => player),
        ["lenna", "outplayer", "infuse", "vlc"]
      );
      appMenu.onSelect(appMenu.items.find(({ player }) => player === "vlc"));
      assert.deepEqual(plays.splice(0), [["stream-a", { playerOverride: "vlc" }]]);
      assert.equal(globalThis.__NUVIO_TEST_PLAYER_SETTINGS__.browserExternalPlayer, "disabled");
    }

    globalThis.__NUVIO_TEST_PLAYER_SETTINGS__ = { browserExternalPlayer: "lenna" };
    StreamScreen.openStreamCardContextMenu(node, { type: "touch" });
    const menu = menus.at(-1);
    assert.deepEqual(
      menu.items.map(({ action }) => action),
      ["copyLink", "openInternal"]
    );
    menu.onSelect(menu.items[1]);
    assert.deepEqual(plays, [["stream-a", { skipExternalRoute: true }]]);
  } finally {
    if (navigatorDescriptor) Object.defineProperty(globalThis, "navigator", navigatorDescriptor);
    else delete globalThis.navigator;
    delete globalThis.__NUVIO_TEST_MENU__;
    delete globalThis.__NUVIO_TEST_PLAYER_SETTINGS__;
  }
});

for (const scenario of ["next", "exhausted", "manual", "cancelled", "throw"]) {
  test("external autoplay handoff: " + scenario, async () => {
    const { StreamScreen } = await loadStreamScreen("external-" + scenario);
    const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { userAgent: "iPhone" }
    });
    const calls = [];
    const navigations = [];
    const messages = [];
    try {
      configureAutoPlayScreen(StreamScreen, {
        params: { itemId: "movie", itemType: "movie", startFromBeginning: true },
        streams: [
          { id: "bad", url: "https://example.com/bad" },
          { id: "good", url: "https://example.com/good" }
        ],
        settings: { browserExternalPlayer: "lenna" }
      });
      globalThis.__NUVIO_TEST_NAVIGATE__ = (...args) => navigations.push(args);
      StreamScreen.getStartupOverlayMeta = () => ({});
      StreamScreen.requestRender = () => {};
      StreamScreen.showStreamToast = (text) => messages.push(text);
      StreamScreen.routeSelectedStream = async (selected) => {
        calls.push(selected.id);
        if (scenario === "cancelled") StreamScreen._playSelectionGeneration++;
        if (scenario === "throw" && selected.id === "bad") throw new Error("resolution failed");
        return scenario !== "exhausted" && selected.id === "good";
      };
      await StreamScreen.playStream("bad", { automatic: scenario !== "manual" });
      assert.deepEqual(
        calls,
        ["manual", "cancelled"].includes(scenario) ? ["bad"] : ["bad", "good"]
      );
      assert.deepEqual(
        navigations,
        [],
        "external selection must never navigate to internal player"
      );
      if (["manual", "exhausted"].includes(scenario)) {
        assert.match(messages.at(-1), /Choose another stream/);
        assert.equal(StreamScreen.autoResolvedPlaybackPending, false);
        assert.equal(StreamScreen._labelProbePaused, false);
      }
    } finally {
      if (navigatorDescriptor) Object.defineProperty(globalThis, "navigator", navigatorDescriptor);
      else delete globalThis.navigator;
      delete globalThis.__NUVIO_TEST_PLAYER_SETTINGS__;
      delete globalThis.__NUVIO_TEST_NAVIGATE__;
    }
  });
}

test("Source picker exposes the plugin repository before and after an empty search", async () => {
  const { StreamScreen } = await loadStreamScreen("plugin-source-picker");
  let finish;
  const completion = new Promise((resolve) => {
    finish = resolve;
  });
  globalThis.__NUVIO_TEST_PLUGIN_RESULTS__ = (type, id, options) => {
    assert.equal(type, "movie");
    assert.equal(id, "tt1234567");
    assert.equal(options.tmdbId, "123");
    return completion;
  };
  const screen = Object.assign(Object.create(StreamScreen), {
    params: { itemType: "movie", itemId: "tt1234567", tmdbId: "123" },
    loadToken: 1,
    requestRender() {},
    refreshOfflineDownloadMetadata() {},
    scheduleDebridPreparation() {},
    maybeAutoResumeStream() {},
    maybeAutoPlayStream() {}
  });
  try {
    const loading = screen.loadStreams();
    assert.ok(screen.hasPendingSourceLoads("Fixture Repository"));
    assert.deepEqual(
      screen.getAddonFilterOptions().map((option) => option.value),
      ["all", "Fixture Repository"]
    );
    finish({ status: "success", data: [] });
    await loading;
    assert.equal(screen.hasPendingSourceLoads("Fixture Repository"), false);
    assert.equal(screen.getAddonFilterOptions()[1]?.value, "Fixture Repository");
    assert.deepEqual(screen.getFilteredStreams("Fixture Repository"), []);
  } finally {
    finish({ status: "success", data: [] });
    delete globalThis.__NUVIO_TEST_PLUGIN_RESULTS__;
  }
});

test("the stream page moves the saved last stream into a top Last Used section", async () => {
  const { StreamScreen } = await loadStreamScreen();
  const source = await readFile(streamScreenUrl, "utf8");
  StreamScreen.params = { itemId: "tt-last-used", itemType: "movie" };
  StreamScreen.addonFilter = "all";
  StreamScreen.addonLogoLookup = {};
  StreamScreen.focusState = { zone: "card", row: 0, action: "play" };
  StreamScreen.sourcesFocus = { zone: "list", index: 0 };
  StreamScreen.offlineLocalCopies = [];
  globalThis.__NUVIO_TEST_STREAM_ENTRY__ = { streamId: "remembered" };
  try {
    const streams = [
      {
        id: "other",
        title: "Other",
        description: "",
        addonName: "Addon",
        url: "https://example.com/other"
      },
      {
        id: "remembered",
        title: "Remembered",
        description: "",
        addonName: "Addon",
        url: "https://example.com/remembered"
      }
    ];
    const top = StreamScreen.renderStreamTopSections(streams, {
      streamBadgesEnabled: false,
      badgeSettings: { showAddonLogo: false }
    });
    assert.equal(top.rowCount, 1);
    assert.equal(top.lastUsedStream, streams[1]);
    assert.match(top.html, /Last Used/);
    assert.doesNotMatch(top.html, /stream-route-last-used|Last used/);
    assert.match(top.html, /data-stream-id="remembered"/);
    assert.match(top.html, /data-stream-row="0"/);

    // It is no longer marked in the ordinary source list; that list starts
    // below the top section's row.
    const normalHtml = StreamScreen.renderStreamListCards(
      [streams[0]],
      false,
      { showAddonLogo: false },
      top.rowCount
    );
    assert.doesNotMatch(normalHtml, /stream-route-last-used/);
    assert.match(normalHtml, /data-stream-row="1"/);
    assert.match(
      source,
      /const normalStreams = filtered\.filter\(\(stream\) => stream !== topSections\.lastUsedStream\);/
    );
    assert.match(
      source,
      /renderStreamListCards\(\s*normalStreams,\s*streamBadgesEnabled,\s*badgeSettings,\s*topSections\.rowCount\s*\)/
    );

    globalThis.__NUVIO_TEST_STREAM_ENTRY__ = { streamId: "server-1:item-2" };
    const server = {
      id: "server-1:item-2",
      title: "Server movie",
      description: "",
      addonName: "Jellyfin",
      url: "https://jellyfin.example/Items/item-2",
      behaviorHints: {},
      streamOrigin: { kind: "mediaServer", addonName: "Jellyfin" },
      clientResolve: { mediaServer: { connectionId: "server-1", itemId: "item-2" } }
    };
    const serverTop = StreamScreen.renderStreamTopSections([server], {
      streamBadgesEnabled: false,
      badgeSettings: { showAddonLogo: false }
    });
    assert.doesNotMatch(serverTop.html, /stream-route-last-used|Last used/);
    assert.equal(serverTop.lastUsedStream, server);

    globalThis.__NUVIO_TEST_STREAM_ENTRY__ = { streamId: "old-url-id", bingeGroup: "plugin-group" };
    assert.equal(
      StreamScreen.isLastUsedStream({
        id: "new-signed-url-id",
        streamOrigin: { kind: "plugin" },
        behaviorHints: { bingeGroup: "plugin-group" }
      }),
      true
    );
  } finally {
    delete globalThis.__NUVIO_TEST_STREAM_ENTRY__;
  }
});

test("downloaded copies get full top cards from their saved source snapshot", async () => {
  const { StreamScreen } = await loadStreamScreen();
  const [source, css] = await Promise.all([
    readFile(streamScreenUrl, "utf8"),
    readFile(new URL("../../../../css/components.css", import.meta.url), "utf8")
  ]);
  StreamScreen.params = { itemId: "tt-downloaded", itemType: "movie" };
  StreamScreen.addonFilter = "all";
  StreamScreen.addonLogoLookup = {};
  StreamScreen.focusState = { zone: "card", row: 0, action: "play" };
  StreamScreen.sourcesFocus = { zone: "list", index: 0 };
  StreamScreen.offlineDownloadsSupported = false;
  StreamScreen.offlineDownloadMetadata = new Map();
  StreamScreen.offlineSubtitleByDownload = new Map();
  globalThis.__NUVIO_TEST_STREAM_ENTRY__ = { streamId: "remembered" };
  try {
    const streams = [
      {
        id: "other",
        title: "Other",
        description: "",
        addonName: "Addon",
        url: "https://example.com/other"
      },
      {
        id: "remembered",
        title: "Remembered",
        description: "",
        addonName: "Addon",
        url: "https://example.com/remembered"
      }
    ];
    StreamScreen.streams = streams;
    StreamScreen.offlineLocalCopies = [
      {
        downloadId: "download-older",
        status: "completed",
        completedAt: 10,
        sourceName: "Old Addon",
        streamCard: {
          id: "saved-older",
          name: "Saved 2160p Source",
          description: "2160p HDR",
          addonName: "Saved Addon",
          quality: "2160p",
          behaviorHints: { filename: "Movie.2160p.mkv" }
        }
      },
      {
        downloadId: "download-newer",
        status: "completed",
        completedAt: 20,
        sourceName: "New Addon",
        streamCard: {
          id: "saved-newer",
          name: "Newest Saved Source",
          description: "1080p",
          addonName: "New Addon",
          quality: "1080p",
          behaviorHints: { filename: "Movie.1080p.mkv" }
        }
      }
    ];

    const top = StreamScreen.renderStreamTopSections(streams, {
      streamBadgesEnabled: false,
      badgeSettings: { showAddonLogo: false }
    });
    assert.equal(top.rowCount, 3);
    assert.equal(top.lastUsedStream, streams[1]);
    assert.ok(top.html.indexOf("Downloaded") < top.html.indexOf("Last Used"));
    assert.ok(top.html.indexOf("Newest Saved Source") < top.html.indexOf("Saved 2160p Source"));
    assert.match(top.html, /Saved 2160p Source/);
    assert.doesNotMatch(top.html, /stream-route-offline-label/);
    assert.match(top.html, /data-action="playOfflineCopy"/);
    assert.match(top.html, /data-download-id="download-newer"/);
    assert.match(top.html, /data-card-action="play"/);
    assert.doesNotMatch(top.html, /data-offline-action="playOfflineCopy"/);
    assert.match(top.html, /data-offline-action="deleteOfflineCopy"/);
    assert.match(
      top.html,
      /data-offline-action="deleteOfflineCopy"[\s\S]*?<span class="material-icons"[^>]*>delete<\/span>/
    );
    assert.match(top.html, /data-stream-id="remembered"/);
    assert.match(top.html, /data-stream-row="2"/);
    assert.doesNotMatch(top.html, /stream-route-last-used|Last used/);

    const normalHtml = StreamScreen.renderStreamListCards(
      [streams[0]],
      false,
      { showAddonLogo: false },
      top.rowCount
    );
    assert.doesNotMatch(normalHtml, /stream-route-last-used/);
    assert.match(normalHtml, /data-stream-row="3"/);
    assert.match(
      source,
      /getDownloadedStreamCards\(\)[\s\S]*resolveDownloadedCardStream\(download\)/
    );
    assert.doesNotMatch(source, /offlineLabel/);
    assert.doesNotMatch(css, /stream-route-offline-label/);
    assert.doesNotMatch(css, /\.stream-route-last-used\s*\{/);
  } finally {
    delete globalThis.__NUVIO_TEST_STREAM_ENTRY__;
  }
});

test("a downloaded card keeps the online card's source content", async () => {
  const { StreamScreen } = await loadStreamScreen();
  StreamScreen.params = { itemId: "tt-card-parity", itemType: "movie" };
  StreamScreen.addonFilter = "all";
  StreamScreen.addonLogoLookup = {};
  StreamScreen.focusState = { zone: "filter", index: 0 };
  StreamScreen.offlineDownloadsSupported = false;
  StreamScreen.offlineDownloadMetadata = new Map();
  StreamScreen.offlineSubtitleByDownload = new Map();
  StreamScreen.offlineLocalCopies = [];
  const onlineStream = {
    id: "online-source",
    name: "Movie.2024.2160p.HDR.mkv",
    title: "Movie 2024",
    description: "2160p HDR\nDolby Vision",
    quality: "2160p",
    addonId: "addon-1",
    addonName: "Example Addon",
    addonLogo: "",
    sourceType: "debrid",
    filename: "Movie.2024.2160p.HDR.mkv",
    url: "https://cdn.example/Movie.2024.2160p.HDR.mkv?token=secret",
    behaviorHints: {
      filename: "Movie.2024.2160p.HDR.mkv",
      videoSize: 21474836480,
      bingeGroup: "group-a"
    },
    streamPresentation: {
      resolution: "2160p",
      visualTags: ["HDR10"],
      audioTags: ["DTS"],
      languages: ["en"]
    },
    clientResolve: {
      filename: "Movie.2024.2160p.HDR.mkv",
      torrentName: "Movie.2024"
    }
  };
  const badgeSettings = { showAddonLogo: false };
  StreamScreen.streams = [];
  StreamScreen.offlineLocalCopies = [
    {
      downloadId: "download-parity",
      status: "completed",
      completedAt: 1,
      sourceName: "Example Addon",
      streamCard: createOfflineStreamCardSnapshot(onlineStream)
    }
  ];
  const onlineHtml = StreamScreen.renderStreamCard(onlineStream, 0, false, badgeSettings, false);
  const top = StreamScreen.renderStreamTopSections([], {
    streamBadgesEnabled: false,
    badgeSettings
  });
  const onlineContent = onlineHtml.match(/<article[^>]*>([\s\S]*?)<\/article>/)?.[1] || "";
  const downloadedPrefix = top.html.split('<div class="stream-route-offline-actions">')[0];
  const downloadedContent = downloadedPrefix.match(/<article[^>]*>([\s\S]*)$/)?.[1] || "";
  assert.ok(onlineContent);
  assert.equal(downloadedContent, onlineContent);
  assert.doesNotMatch(top.html, /stream-route-offline-label/);
  assert.equal(top.rowCount, 1);
  assert.equal(top.lastUsedStream, null);
});

test("completed copies expose offline actions only in Downloaded", async () => {
  const { StreamScreen: screen } = await loadStreamScreen();
  screen.params = { itemId: "tt-completed", itemType: "movie" };
  screen.offlineDownloadsSupported = true;
  screen.addonLogoLookup = {};
  screen.focusState = { zone: "filter", index: 0 };
  screen.offlineSubtitleByDownload = new Map();
  const stream = {
    id: "online",
    title: "Online",
    addonName: "Addon",
    infoHash: "fixture-hash",
    url: "https://example.test/movie.mp4"
  };
  screen.streams = [stream];
  const downloadId = screen.getOfflineDownloadId(stream);
  const download = {
    downloadId,
    status: "completed",
    streamCard: createOfflineStreamCardSnapshot(stream)
  };
  screen.offlineDownloadMetadata = new Map([[downloadId, download]]);
  screen.offlineLocalCopies = [download];
  globalThis.__NUVIO_TEST_STREAM_ENTRY__ = { streamId: stream.id };
  try {
    const top = screen.renderStreamTopSections([stream], { streamBadgesEnabled: false });
    const online = screen.renderStreamCard(stream, 0, false);
    const lastUsed =
      top.html.match(/<article[^>]*data-action="playStream"[\s\S]*?<\/article>/)?.[0] || "";
    for (const html of [online, lastUsed]) {
      assert.match(html, /data-action="playStream"/);
      assert.doesNotMatch(html, /data-offline-action|available offline|stream-route-last-used/);
    }
    assert.match(top.html, /data-action="playOfflineCopy"/);
    assert.match(top.html, /data-offline-action="deleteOfflineCopy"/);
    for (const status of ["downloading", "queued", "paused", "interrupted", "failed"]) {
      screen.offlineDownloadMetadata.set(downloadId, { ...download, status });
      assert.match(screen.renderOfflineDownloadActions(stream), /data-offline-action=/, status);
    }
  } finally {
    delete globalThis.__NUVIO_TEST_STREAM_ENTRY__;
  }
});

test("legacy downloads without a saved card still render in the Downloaded section", async () => {
  const { StreamScreen } = await loadStreamScreen();
  StreamScreen.params = { itemId: "tt-legacy-card", itemType: "movie" };
  StreamScreen.addonFilter = "all";
  StreamScreen.addonLogoLookup = {};
  StreamScreen.focusState = { zone: "filter", index: 0 };
  StreamScreen.offlineDownloadsSupported = false;
  StreamScreen.offlineDownloadMetadata = new Map();
  StreamScreen.offlineSubtitleByDownload = new Map();
  StreamScreen.streams = [];
  StreamScreen.offlineLocalCopies = [
    {
      downloadId: "legacy-download",
      status: "completed",
      completedAt: 1,
      sourceName: "Old Addon",
      filename: "Legacy.Movie.1080p.mkv",
      quality: "1080p",
      title: "Legacy Movie",
      totalBytes: 1024,
      queueRequest: {
        stream: {
          addonName: "Old Addon",
          quality: "1080p",
          behaviorHints: { filename: "Legacy.Movie.1080p.mkv", videoSize: 1024 }
        }
      }
    }
  ];
  delete globalThis.__NUVIO_TEST_STREAM_ENTRY__;
  const top = StreamScreen.renderStreamTopSections([], {
    streamBadgesEnabled: false,
    badgeSettings: { showAddonLogo: false }
  });
  assert.equal(top.rowCount, 1);
  assert.equal(top.lastUsedStream, null);
  assert.match(top.html, /Legacy\.Movie\.1080p\.mkv/);
  assert.doesNotMatch(top.html, /stream-route-offline-label/);
  assert.match(top.html, /data-action="playOfflineCopy"[^>]*data-download-id="legacy-download"/);
  assert.doesNotMatch(top.html, /data-offline-action="playOfflineCopy"/);
});

test("downloaded cards use frameless icon-only subtitle and delete actions", async () => {
  const { StreamScreen } = await loadStreamScreen();
  const desktopCss = await readFile(
    new URL("../../../../css/desktop.css", import.meta.url),
    "utf8"
  );
  const originalDocument = globalThis.document;
  StreamScreen.offlineSubtitleByDownload = new Map([
    ["download-icons", [{ subtitleId: "subtitle-1" }]]
  ]);
  globalThis.document = { createElement: () => ({ download: "" }) };
  try {
    const html = StreamScreen.renderDownloadedStreamActions({ downloadId: "download-icons" });
    assert.match(
      html,
      /data-offline-action="sendOfflineSubtitle"[\s\S]*?<span class="material-icons"[^>]*>subtitles<\/span>/
    );
    assert.match(
      html,
      /data-offline-action="deleteOfflineCopy"[\s\S]*?<span class="material-icons"[^>]*>delete<\/span>/
    );
    assert.match(html, /stream-route-downloaded-action/);
    assert.doesNotMatch(html, /playOfflineCopy/);
    assert.match(
      desktopCss,
      /\.stream-route-offline-action\.stream-route-downloaded-action\s*\{[^}]*width:\s*40px;[^}]*border:\s*0;[^}]*background:\s*transparent;[^}]*\}/s
    );
    assert.match(
      desktopCss,
      /\.stream-route-offline-action\.stream-route-downloaded-action\s*\{[^}]*border-radius:\s*8px;/
    );
  } finally {
    if (originalDocument) {
      globalThis.document = originalDocument;
    } else {
      delete globalThis.document;
    }
  }
});
