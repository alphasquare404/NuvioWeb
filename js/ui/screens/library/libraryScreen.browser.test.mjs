import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";

// Node 22 has no browser storage. Without it the bundled screen catches a
// localStorage error and logs the whole data-URL stack, which swamps CI logs.
const testStorage = new Map();
globalThis.localStorage = {
  get length() {
    return testStorage.size;
  },
  clear() {
    testStorage.clear();
  },
  getItem(key) {
    return testStorage.has(String(key)) ? testStorage.get(String(key)) : null;
  },
  key(index) {
    return Array.from(testStorage.keys())[Number(index)] ?? null;
  },
  removeItem(key) {
    testStorage.delete(String(key));
  },
  setItem(key, value) {
    testStorage.set(String(key), String(value));
  }
};
beforeEach(() => testStorage.clear());

test("Manage Lists keyboard navigation follows the visible button rows", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const button = (left, top, disabled = false) => ({
    disabled,
    closest: () => ({}),
    getBoundingClientRect: () => ({ left, top, width: 100 })
  });
  const [create, edit, up, down, del, close] = [
    button(0, 0),
    button(112, 0),
    button(0, 60),
    button(112, 60),
    button(0, 120),
    button(112, 120)
  ];
  let focused;
  const screen = {
    controller: { getState: () => ({ showManageDialog: true }) },
    container: {
      querySelectorAll: (selector) =>
        selector.includes("list-button") ? [] : [create, edit, up, down, del, close]
    },
    setFocusedNode: (node) => {
      focused = node;
    }
  };
  const moveDown = (node) =>
    LibraryScreen.handleManageDialogNavigation.call(
      screen,
      { keyCode: 40, preventDefault() {} },
      node
    );
  assert.equal(moveDown(edit), true);
  assert.equal(focused, down);
  moveDown(down);
  assert.equal(focused, close);
  down.disabled = true;
  moveDown(edit);
  assert.equal(focused, up);
});

test("Saved Trakt toolbar sync and list management preserve their actions and states", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const screen = {
    ...LibraryScreen,
    isCalendarView: () => false,
    isDownloadedView: () => false,
    renderPresentationToggle: () => "",
    renderLibrarySearchButton: () => "",
    renderPicker: () => "<button data-type-picker></button>",
    renderDownloadButton: () => "",
    renderCalendarButton: () => "",
    controller: {
      getSelectedTypeLabel: () => "All",
      getSelectedSortLabel: () => "Added",
      getSelectedGenreLabel: () => "All",
      getSelectedYearLabel: () => "All",
      getSelectedListLabel: () => "All",
      getPickerOptions: () => []
    }
  };
  const state = { viewMode: "saved", sourceMode: "trakt", availableGenres: [], availableYears: [] };
  const toolbar = screen.renderPickerGroups(state);
  assert.match(toolbar, /data-action="refreshLibrary"/);
  assert.match(toolbar, /aria-busy="false"/);
  assert.match(
    screen.renderSavedSyncButton({ ...state, isSyncing: true }),
    /disabled[\s\S]*aria-busy="true"/
  );
  assert.doesNotMatch(screen.renderActions(state), /refreshLibrary/);
  assert.match(
    screen.renderActions(state),
    /data-action="openManageLists"[\s\S]*aria-haspopup="dialog"/
  );
  const flat = LibraryScreen.renderPresentationToggle({
    sourceMode: "simkl",
    presentationMode: "flat"
  });
  const grouped = LibraryScreen.renderPresentationToggle({
    sourceMode: "simkl",
    presentationMode: "grouped"
  });
  assert.match(flat, /aria-pressed="false"/);
  assert.match(grouped, /aria-pressed="true"/);
  assert.equal((flat.match(/<rect /g) || []).length, 2);
  assert.equal((grouped.match(/<rect /g) || []).length, 4);
  assert.equal(LibraryScreen.renderPresentationToggle(state), "");
  const dialog = screen.renderManageListsDialog({
    showManageDialog: true,
    listTabs: [{ type: "personal", key: "one", title: "One" }],
    manageSelectedListKey: "one"
  });
  assert.match(dialog, /role="dialog" aria-modal="true" aria-labelledby="libraryManageTitle"/);
  assert.match(dialog, /aria-pressed="true"/);
  assert.match(
    screen.renderListEditorDialog({ listEditorState: { mode: "create" } }),
    /cancelListEditor/
  );
  assert.match(screen.renderDeleteDialog({ showDeleteConfirm: true }), /cancelDeleteList/);
});

test("MDBList uses Saved management controls for owned lists only", async () => {
  const { LibraryScreen: screen } = await loadLibraryScreen();
  const state = {
    sourceMode: "mdblist",
    showManageDialog: true,
    listTabs: [
      { key: "watchlist", type: "watchlist", title: "Watchlist" },
      { key: "list:1", type: "personal", title: "Mine", isMembershipDestination: true },
      {
        key: "mdblist:dynamic:2",
        type: "personal",
        title: "Dynamic",
        isMembershipDestination: false
      }
    ],
    manageSelectedListKey: "list:1"
  };
  assert.match(screen.renderActions(state), /openManageLists/);
  const dialog = screen.renderManageListsDialog(state);
  assert.match(dialog, /Mine/);
  assert.doesNotMatch(dialog, /Dynamic|moveListUp|moveListDown/);
  const editor = screen.renderListEditorDialog({
    ...state,
    listEditorState: { mode: "create", name: "", privacy: "private" }
  });
  assert.match(editor, /data-privacy="private"/);
  assert.match(editor, /data-privacy="public"/);
  assert.doesNotMatch(
    editor,
    /data-editor-field="description"|data-privacy="link"|data-privacy="friends"/
  );
  assert.match(screen.renderDeleteDialog({ ...state, showDeleteConfirm: true }), /MDBList/);
});

test("Saved Sync updates in place during partial renders", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const previousElement = globalThis.HTMLElement;
  class TestElement {
    attributes = {};
    setAttribute(key, value) {
      this.attributes[key] = value;
    }
  }
  globalThis.HTMLElement = TestElement;
  try {
    const button = new TestElement();
    const state = {
      isSyncing: true,
      availableCloudProviders: [],
      availableCloudTypes: [],
      availableCloudLibraries: []
    };
    const screen = {
      ...LibraryScreen,
      container: {
        querySelector: (selector) => (selector.includes(".library-saved-sync") ? button : null)
      },
      controller: {
        state,
        getState: () => state,
        getSelectedListLabel: () => "All",
        getSelectedTypeLabel: () => "All",
        getSelectedSortLabel: () => "Added",
        getSelectedGenreLabel: () => "All",
        getSelectedYearLabel: () => "All"
      }
    };
    screen.syncRenderedPickerValues();
    assert.equal(button.disabled, true);
    assert.equal(button.attributes["aria-busy"], "true");
    state.isSyncing = false;
    screen.syncRenderedPickerValues();
    assert.equal(button.disabled, false);
    assert.equal(button.attributes["aria-busy"], "false");
    assert.equal(button.title, button.attributes["aria-label"]);
  } finally {
    if (previousElement === undefined) delete globalThis.HTMLElement;
    else globalThis.HTMLElement = previousElement;
  }
});

test("Simkl layout cycles in the Saved toolbar with a stable focus action", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const state = {
    viewMode: "saved",
    sourceMode: "simkl",
    presentationMode: "flat",
    availableGenres: [],
    availableYears: []
  };
  const screen = {
    ...LibraryScreen,
    isCalendarView: () => false,
    isDownloadedView: () => false,
    renderLibrarySearchButton: () => "",
    renderPicker: () => "<button data-type-picker></button>",
    renderDownloadButton: () => "",
    renderCalendarButton: () => "",
    controller: {
      getState: () => state,
      getSelectedTypeLabel: () => "All",
      getSelectedSortLabel: () => "Added",
      getSelectedGenreLabel: () => "All",
      getSelectedYearLabel: () => "All",
      getSelectedListLabel: () => "All",
      getPickerOptions: () => [],
      selectPresentationMode: (mode) => {
        state.presentationMode = mode;
      }
    }
  };
  const markup = screen.renderPickerGroups(state);
  assert.equal((markup.match(/data-action="selectLibraryPresentationMode"/g) || []).length, 1);
  assert.match(
    markup,
    /library-saved-picker-row[\s\S]*data-action="selectLibraryPresentationMode"[\s\S]*<\/div>/
  );
  const node = { dataset: { action: "selectLibraryPresentationMode" } };
  assert.match(screen.getMainFocusSelector(node), /selectLibraryPresentationMode/);
  await screen.activateNode(node);
  assert.equal(state.presentationMode, "grouped");
  assert.equal(screen.pendingPresentationModeScroll, true);
  await screen.activateNode(node);
  assert.equal(state.presentationMode, "flat");
});

async function loadLibraryScreen() {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("./libraryScreen.js", import.meta.url))],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    plugins: [
      {
        name: "library-screen-focus-mocks",
        setup(buildApi) {
          const mocks = new Map([
            [
              "router",
              `export const Router = { getCurrent: () => "library", navigate: async (route, params = {}) => { (globalThis.__libraryNavigations ||= []).push({ route, params }); }, back: () => {} };`
            ],
            [
              "calendar",
              `export const CalendarScreen = {
  isEmbeddedMounted: () => Boolean(globalThis.__calendarEmbeddedMounted),
  mountEmbedded: (host, options = {}) => {
    globalThis.__calendarEmbeddedMounted = true;
    globalThis.__calendarMountCalls = (globalThis.__calendarMountCalls || 0) + 1;
    globalThis.__calendarMountArgs = { host, options };
  },
  attachEmbeddedHost: (host) => {
    globalThis.__calendarAttachCalls = (globalThis.__calendarAttachCalls || 0) + 1;
    globalThis.__calendarAttachHost = host;
  },
  renderViewSwitcher: (mode = "month") => \`<div class="calendar-view-switcher" data-test-view-switcher="\${mode}"></div>\`,
  setEmbeddedViewMode: (mode) => {
    globalThis.__calendarViewMode = mode;
  },
  unmountEmbedded: () => {
    globalThis.__calendarEmbeddedMounted = false;
    globalThis.__calendarUnmountCalls = (globalThis.__calendarUnmountCalls || 0) + 1;
  },
  onEmbeddedRouteRevealed: (options) => {
    globalThis.__calendarRevealArgs = options;
  }
};`
            ],
            [
              "screen",
              `export const ensureSpatialFocusVisible = () => { globalThis.__libraryEnsureVisibleCalls = (globalThis.__libraryEnsureVisibleCalls || 0) + 1; }; export const ScreenUtils = { show: () => {}, hide: () => {}, indexFocusables: () => {} };`
            ],
            ["platform", `export const Platform = { isBrowser: () => true };`],
            [
              "layout",
              `export const LayoutPreferences = { get: () => ({ modernSidebar: true }) }; export const normalizeCatalogCardOrientation = () => "source"; export const shouldDrawCardLandscape = () => false;`
            ],
            [
              "sidebar",
              `export const activateLegacySidebarAction = () => {}; export const bindRootSidebarEvents = () => {}; export const focusWithoutAutoScroll = () => {}; export const getRootSidebarNodes = () => []; export const getRootSidebarSelectedNode = () => null; export const getSidebarProfileState = async () => null; export const isSelectedSidebarAction = () => false; export const isRootSidebarNode = () => false; export const renderRootSidebar = () => ""; export const setLegacySidebarExpanded = () => {}; export const setModernSidebarExpanded = () => {}; export const setModernSidebarPillIconOnly = () => {};`
            ]
          ]);
          for (const [filter, path] of [
            [/router\.js$/, "router"],
            [/navigation\/screen\.js$/, "screen"],
            [/platform\/index\.js$/, "platform"],
            [/layoutPreferences\.js$/, "layout"],
            [/sidebarNavigation\.js$/, "sidebar"],
            [/calendarScreen\.js$/, "calendar"]
          ]) {
            buildApi.onResolve({ filter }, () => ({ path, namespace: "test" }));
          }
          buildApi.onLoad({ filter: /.*/, namespace: "test" }, (args) => ({
            contents: mocks.get(args.path)
          }));
        }
      }
    ]
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString("base64")}`
  );
}

function makeCard() {
  const classes = new Set();
  return {
    dataset: { focusKey: "movie:x" },
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name)
    },
    closest: () => null,
    matches: () => false,
    focus() {}
  };
}

function makePassiveRestoreScreen(LibraryScreen, card, state) {
  return {
    container: {
      querySelectorAll: () => [],
      querySelector: (selector) =>
        selector.includes("data-focus-key") || selector.includes(".focusable") ? card : null
    },
    controller: {
      getState: () => state,
      setFocusedPosterKey: () => {}
    },
    layoutPrefs: { modernSidebar: true },
    focusZone: "content",
    lastMainFocus: null,
    pendingActionRestore: null,
    pendingCloudSearchFocus: false,
    pendingPickerRestore: null,
    pendingPresentationModeScroll: false,
    downloadedPickerOpen: false,
    isModalFocusLocked: () => false,
    isSidebarNode: () => false,
    resolveLastMainFocus: () => null,
    setFocusedNode: LibraryScreen.setFocusedNode
  };
}

test("Library passive Genre and Year rerenders retain the card identity without scrolling to it", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  for (const filterState of [
    { selectedGenre: "Thriller", selectedYear: null },
    { selectedGenre: null, selectedYear: "2024" }
  ]) {
    const card = makeCard();
    const screen = makePassiveRestoreScreen(LibraryScreen, card, {
      ...filterState,
      lastFocusedPosterKey: "movie:x",
      listEditorState: null,
      showDeleteConfirm: false,
      showManageDialog: false,
      cloudFilePickerItem: null,
      expandedPicker: null
    });
    globalThis.__libraryEnsureVisibleCalls = 0;

    LibraryScreen.restoreFocus.call(screen);

    assert.equal(card.classList.contains("focused"), true);
    assert.equal(
      globalThis.__libraryEnsureVisibleCalls,
      0,
      "passive filter rendering must not scroll to Movie X"
    );
  }
});

test("Library explicit keyboard focus still keeps its target visible", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const card = makeCard();
  const screen = makePassiveRestoreScreen(LibraryScreen, card, {
    lastFocusedPosterKey: null
  });
  globalThis.__libraryEnsureVisibleCalls = 0;

  LibraryScreen.setFocusedNode.call(screen, card);

  assert.equal(globalThis.__libraryEnsureVisibleCalls, 1);
});

test("Library Saved toggles Calendar in place from a far-right toolbar button", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const makeScreen = (calendarView = false, hideCalendar = false) => ({
    calendarView,
    calendarViewMode: "month",
    layoutPrefs: { hideCalendar },
    libraryFilterMenuOpen: false,
    isCalendarView: LibraryScreen.isCalendarView,
    isDownloadedView: () => false,
    renderPresentationToggle: () => "",
    renderLibrarySearchButton: () => `<span data-search-stub></span>`,
    renderPicker: () => "",
    renderDownloadButton: LibraryScreen.renderDownloadButton,
    renderCalendarButton: LibraryScreen.renderCalendarButton,
    renderCalendarViewSwitcher: LibraryScreen.renderCalendarViewSwitcher,
    controller: {
      getSelectedListLabel: () => "All",
      getSelectedTypeLabel: () => "All",
      getSelectedSortLabel: () => "Added",
      getSelectedGenreLabel: () => "All",
      getSelectedYearLabel: () => "All",
      getPickerOptions: () => []
    }
  });
  const state = {
    viewMode: "saved",
    sourceMode: "local",
    availableGenres: [],
    availableYears: [],
    selectedTypeKey: "__all__"
  };

  const saved = LibraryScreen.renderPickerGroups.call(makeScreen(), state);
  const filterIndex = saved.indexOf('data-action="toggleLibraryFilters"');
  const downloadIndex = saved.indexOf('data-action="toggleDownloadedLibraryView"');
  const calendarIndex = saved.indexOf('data-action="selectCalendarLibraryView"');
  assert.ok(
    filterIndex >= 0 && downloadIndex > filterIndex && calendarIndex > downloadIndex,
    "Downloaded sits beside Calendar, which stays the far-right action"
  );
  assert.match(saved, /aria-label="Calendar"/);
  assert.match(saved, /calendar_month/);
  assert.match(saved, /data-search-stub/);
  assert.match(saved, /library-compact-picker-row/);

  const hidden = LibraryScreen.renderPickerGroups.call(makeScreen(false, true), state);
  assert.doesNotMatch(hidden, /data-action="selectCalendarLibraryView"/);

  const calendar = LibraryScreen.renderPickerGroups.call(makeScreen(true), state);
  assert.match(calendar, /is-calendar-only/);
  assert.match(calendar, /calendar-view-switcher/);
  assert.match(calendar, /data-test-view-switcher="month"/);
  assert.match(calendar, /aria-label="Back to saved"/);
  assert.match(calendar, /aria-pressed="true"/);
  assert.match(calendar, /arrow_back/);
  assert.match(calendar, /data-action="selectCalendarLibraryView"/);
  assert.doesNotMatch(calendar, /data-action="toggleLibraryFilters"/);
  assert.doesNotMatch(calendar, /data-search-stub/);

  const renders = [];
  const context = {
    calendarView: false,
    downloadedView: false,
    controller: { closePicker() {} },
    isCalendarView: LibraryScreen.isCalendarView,
    closeCalendarView: LibraryScreen.closeCalendarView,
    render() {
      renders.push("render");
    }
  };
  const node = { dataset: { action: "selectCalendarLibraryView" } };
  globalThis.__libraryNavigations = [];
  await LibraryScreen.activateNode.call(context, node);
  assert.equal(context.calendarView, true);
  assert.equal(context.calendarViewMode, "month");
  assert.equal(renders.length, 1);
  assert.deepEqual(globalThis.__libraryNavigations, []);

  globalThis.__calendarViewMode = "month";
  await LibraryScreen.activateNode.call(context, {
    dataset: { action: "setCalendarView", viewMode: "agenda" }
  });
  assert.equal(context.calendarViewMode, "agenda");
  assert.equal(globalThis.__calendarViewMode, "agenda");
  assert.equal(renders.length, 2);

  context.calendarView = true;
  globalThis.__calendarUnmountCalls = 0;
  await LibraryScreen.activateNode.call(context, node);
  assert.equal(context.calendarView, false);
  assert.equal(globalThis.__calendarUnmountCalls, 1);
  assert.equal(renders.length, 3);
});

test("Library Saved keeps Type as a picker and folds the other filters into one button", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const screen = {
    calendarView: false,
    layoutPrefs: {},
    libraryFilterMenuOpen: true,
    isCalendarView: LibraryScreen.isCalendarView,
    isDownloadedView: () => false,
    renderPresentationToggle: () => "",
    renderLibrarySearchButton: () => `<span data-search-stub></span>`,
    renderPicker: (picker) => `<span data-picker="${picker}"></span>`,
    renderDownloadButton: () => `<span data-download-stub></span>`,
    renderCalendarButton: () => "",
    controller: {
      getSelectedTypeLabel: () => "All",
      getSelectedSortLabel: () => "Added",
      getSelectedGenreLabel: () => "All",
      getSelectedYearLabel: () => "All",
      getSelectedListLabel: () => "All",
      getPickerOptions: () => []
    }
  };
  const state = {
    viewMode: "saved",
    sourceMode: "local",
    availableGenres: [{ key: "Drama" }],
    availableYears: [{ key: "2024" }],
    selectedTypeKey: "__all__",
    selectedGenre: null,
    selectedYear: null,
    selectedWatchedFilter: "watched",
    selectedListKey: "local:all"
  };

  const html = LibraryScreen.renderPickerGroups.call(screen, state);
  assert.match(html, /data-picker="type"/);
  assert.match(html, /library-compact-picker-row/);
  assert.match(html, /data-action="toggleLibraryFilters"/);
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /is-expanded/);
  assert.match(html, /has-active-filters/);
  assert.doesNotMatch(html, /library-secondary-filter-row/);
  assert.doesNotMatch(html, /library-clear-filters/);
  assert.doesNotMatch(html, /data-picker="(?:list|sort|genre|year|watched)"/);
});

test("Library Cloud and Servers reuse Saved's compact toolbar controls", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const screen = {
    calendarView: false,
    layoutPrefs: {},
    libraryFilterMenuOpen: false,
    isCalendarView: LibraryScreen.isCalendarView,
    isDownloadedView: () => false,
    renderPicker: (picker) => `<span data-picker="${picker}"></span>`,
    renderLibrarySearchButton: () => `<span data-search-stub></span>`,
    renderLibrarySearchField: LibraryScreen.renderLibrarySearchField,
    getLibrarySearchPlaceholder: LibraryScreen.getLibrarySearchPlaceholder,
    renderPresentationToggle: () => "",
    controller: {
      getSelectedListLabel: () => "All",
      getSelectedTypeLabel: () => "All",
      getSelectedSortLabel: () => "Added",
      getSelectedGenreLabel: () => "All",
      getSelectedYearLabel: () => "All",
      getPickerOptions: () => [],
      serverTypesFor: () => ["movie", "series"]
    }
  };

  const serverState = {
    viewMode: "servers",
    mediaServers: [{ id: "server-1", name: "Living Room" }],
    selectedServerId: "server-1",
    selectedServerType: "movie"
  };
  const server = LibraryScreen.renderPickerGroups.call(screen, serverState);
  assert.match(
    server,
    /class="library-picker-row library-server-picker-row library-compact-picker-row/
  );
  assert.match(server, /data-picker="server"/);
  assert.match(server, /data-picker="server_type"/);
  assert.match(server, /data-search-stub/);

  const cloudState = {
    viewMode: "cloud",
    cloudLibrary: {
      providers: [{ id: "debrid-1" }],
      serverSources: [],
      isRefreshing: false
    },
    availableCloudProviders: [{ key: "debrid-1", label: "Debrid" }],
    availableCloudTypes: [],
    availableCloudLibraries: [],
    selectedCloudProviderId: "debrid-1",
    selectedCloudLibraryId: "",
    selectedCloudType: ""
  };
  const cloud = LibraryScreen.renderPickerGroups.call(screen, cloudState);
  assert.match(
    cloud,
    /class="library-picker-row library-cloud-filter-row library-compact-picker-row/
  );
  assert.match(cloud, /data-picker="cloud_provider"/);
  assert.match(cloud, /data-action="refreshCloudLibrary"/);
  assert.match(cloud, /data-search-stub/);

  const originalDocument = globalThis.document;
  globalThis.document = { documentElement: { dataset: { device: "desktop" } } };
  try {
    const inlineServer = LibraryScreen.renderPickerGroups.call(screen, serverState);
    const inlineCloud = LibraryScreen.renderPickerGroups.call(screen, cloudState);
    for (const markup of [inlineServer, inlineCloud]) {
      assert.match(markup, /library-inline-search-toolbar/);
      assert.match(markup, /class="library-search-row"/);
      assert.match(markup, /data-library-search/);
    }
  } finally {
    globalThis.document = originalDocument;
  }

  const css = await readFile(new URL("../../../../css/desktop.css", import.meta.url), "utf8");
  assert.match(css, /#library \.library-compact-picker-row \.library-search-row/);
  assert.match(
    css,
    /\.desktop-browser #library \.library-compact-picker-row \.library-cloud-refresh-button \{/
  );
  assert.match(
    css,
    /#library \.library-compact-picker-row \.library-cloud-refresh-button \.material-icons \{/
  );
});

test("Cloud items render as text-first list cards without poster artwork", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const file = { stableKey: "file-1", name: "Cliff.Booth.2026.2160p.NF.WEB-DL.FLUX.mkv" };
  const item = {
    stableKey: "torbox:Torrent:1",
    name: "THE FURTHER MIS-ADVENTURES OF CLIFF BOOTH 2026 2160p FLUX",
    providerName: "Torbox",
    type: "Torrent",
    status: "cached",
    sizeBytes: 19500000000,
    progressFraction: 1,
    files: [file]
  };
  const screen = {
    controller: { playableFilesForCloudItem: (target) => target.files },
    formatCloudSize: LibraryScreen.formatCloudSize,
    formatCloudStatus: LibraryScreen.formatCloudStatus,
    formatCloudProgress: LibraryScreen.formatCloudProgress,
    cloudTypeLabel: LibraryScreen.cloudTypeLabel
  };

  const html = LibraryScreen.renderCloudItemCard.call(screen, item, {
    resolvingCloudFileKey: ""
  });
  assert.match(html, /class="library-grid-card library-cloud-list-card focusable"/);
  assert.match(html, /library-cloud-list-title/);
  assert.match(html, /Torbox.*Torrents.*Cliff\.Booth\.2026\.2160p\.NF\.WEB-DL\.FLUX\.mkv/);
  assert.match(html, /Cached.*19\.5 GB.*100%/);
  assert.match(html, /library-cloud-list-play/);
  assert.match(html, /play_arrow/);
  assert.doesNotMatch(html, /library-grid-poster|background-image|<img/);

  const manyFilesHtml = LibraryScreen.renderCloudItemCard.call(
    screen,
    {
      ...item,
      stableKey: "torbox:Torrent:2",
      files: Array.from({ length: 20 }, (_, index) => ({
        stableKey: `file-${index + 1}`,
        name: `Episode-${index + 1}.mkv`
      }))
    },
    { resolvingCloudFileKey: "" }
  );
  assert.match(manyFilesHtml, /20 playable files/);
  assert.doesNotMatch(manyFilesHtml, /library-grid-poster/);

  const content = LibraryScreen.renderCloudLibraryContent.call(
    { renderCloudItemCard: () => `<article data-cloud-row></article>` },
    {
      visibleCloudItems: [item],
      cloudLibrary: {
        isRefreshing: false,
        isEnabled: true,
        providers: [{}],
        serverSources: []
      }
    }
  );
  assert.match(content, /class="library-grid library-cloud-list"/);
  assert.match(content, /data-cloud-row/);
  assert.doesNotMatch(content, /library-grid-poster/);
});

test("Library Saved filter panel lists five filters with their current values", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const state = {
    sourceMode: "local",
    selectedListKey: "local:status:watching",
    selectedTypeKey: "__all__",
    selectedGenre: "Drama",
    selectedYear: "2024",
    selectedWatchedFilter: "watched",
    selectedSortKey: "title_asc",
    availableGenres: [{ key: "Drama", count: 2 }],
    availableYears: [{ key: "2024", count: 2 }]
  };
  const controller = {
    getState: () => state,
    getPickerOptions: (picker) =>
      ({
        list: [
          { value: "local:all", label: "All" },
          { value: "local:status:watching", label: "Watching" }
        ],
        sort: [{ value: "title_asc", label: "Title A-Z" }],
        genre: [{ value: "__all__", label: "All" }],
        year: [{ value: "__all__", label: "All" }],
        watched: [
          { value: "all", label: "All" },
          { value: "watched", label: "Watched" }
        ]
      })[picker] || []
  };
  const screen = { controller };

  const menu = LibraryScreen.getSavedFilterMenuState.call(screen);
  assert.deepEqual(
    menu.sections.map((section) => section.key),
    ["list", "sort", "genre", "year", "watched"]
  );
  assert.equal(menu.sections[0].selected, "local:status:watching");
  assert.equal(menu.sections[4].selected, "watched");
  assert.equal(menu.canClear, true);
});

test("Library mounts Calendar into its own page and unmounts it when leaving Saved", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const host = {};
  const context = {
    calendarView: true,
    isCalendarView: LibraryScreen.isCalendarView,
    container: { querySelector: (selector) => (selector === "#libraryCalendarHost" ? host : null) }
  };
  globalThis.__calendarEmbeddedMounted = false;
  globalThis.__calendarMountCalls = 0;
  globalThis.__calendarAttachCalls = 0;

  LibraryScreen.syncEmbeddedCalendar.call(context);
  assert.equal(globalThis.__calendarMountCalls, 1);
  assert.equal(globalThis.__calendarMountArgs.host, host);

  LibraryScreen.syncEmbeddedCalendar.call(context);
  assert.equal(globalThis.__calendarAttachCalls, 1);

  globalThis.__calendarUnmountCalls = 0;
  LibraryScreen.syncEmbeddedCalendar.call({ ...context, calendarView: false });
  assert.equal(globalThis.__calendarUnmountCalls, 1);
  assert.equal(globalThis.__calendarEmbeddedMounted, false);
});

test("the library list re-reads when Back uncovers it", async () => {
  // Remove a title from its Detail page, press Back, and the title was still
  // listed with the old count until a pull to refresh. A revealed layer never
  // re-runs mount, and this screen was the one left without the hook that Home
  // and Detail already had.
  const source = await readFile(new URL("./libraryScreen.js", import.meta.url), "utf8");

  const onReveal = source.match(/^ {2}onRouteRevealed\([^\n]*\) \{[\s\S]*?^ {2}\},/m)?.[0] || "";
  assert.match(onReveal, /this\.controller\.reload\(/);
  // Not the pull-to-refresh path: that one owns a spinner and a "synced"
  // message, and neither belongs to walking back into a screen.
  assert.doesNotMatch(onReveal, /refreshNow\(/);
});

test("Library no longer exposes Downloaded as a top-level tab and keeps Saved selected inside it", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const tabs = LibraryScreen.renderViewModeTabs.call(
    { isDownloadedView: () => true },
    { viewMode: "saved" }
  );

  assert.doesNotMatch(tabs, /data-view-mode="downloaded"/);
  assert.match(
    tabs,
    /class="library-view-mode-button focusable selected"[\s\S]*?data-action="selectLibraryViewMode" data-view-mode="saved"/
  );
});

test("Library Downloaded sits beside Calendar in the Saved toolbar and toggles the offline view", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const job = {
    downloadId: "download-1",
    status: "downloading",
    title: "Offline Movie",
    downloadedBytes: 10,
    totalBytes: 20
  };
  const screen = {
    downloadedView: true,
    downloadedPickerOpen: false,
    downloadedPickerFocusIndex: 0,
    downloadManagerJobs: [job],
    isDownloadedView: LibraryScreen.isDownloadedView,
    isCalendarView: () => false,
    renderDownloadedTypePicker: () => `<span data-downloaded-type></span>`,
    renderLibrarySearchButton: () => `<span data-search-stub></span>`,
    renderDownloadButton: LibraryScreen.renderDownloadButton,
    renderCalendarButton: LibraryScreen.renderCalendarButton
  };
  const html = LibraryScreen.renderPickerGroups.call(screen, { viewMode: "saved" });
  const downloadIndex = html.indexOf('data-action="toggleDownloadedLibraryView"');
  const calendarIndex = html.indexOf('data-action="selectCalendarLibraryView"');

  assert.ok(downloadIndex >= 0 && calendarIndex > downloadIndex, "Download sits beside Calendar");
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /library-download-toggle-count/);
  assert.match(html, /data-downloaded-type/);
  assert.match(html, /data-search-stub/);
  assert.match(html, /library-compact-picker-row/);
  assert.doesNotMatch(html, /toggleLibraryFilters/);

  const renders = [];
  const context = {
    calendarView: false,
    downloadedView: false,
    downloadedPickerOpen: true,
    downloadedPickerFocusIndex: 2,
    downloadManagerCollapsed: true,
    controller: { closePicker() {} },
    isCalendarView: LibraryScreen.isCalendarView,
    closeCalendarView: LibraryScreen.closeCalendarView,
    requestRender() {
      renders.push("render");
    }
  };
  await LibraryScreen.activateNode.call(context, {
    dataset: { action: "toggleDownloadedLibraryView" }
  });
  assert.equal(context.downloadedView, true);
  assert.equal(context.downloadedPickerOpen, false);
  assert.equal(context.downloadManagerCollapsed, false);
  assert.equal(renders.length, 1);

  await LibraryScreen.activateNode.call(context, {
    dataset: { action: "toggleDownloadManagerPanel" }
  });
  assert.equal(context.downloadManagerCollapsed, true);
  assert.equal(renders.length, 2);

  context.downloadedPickerFocusIndex = 0;
  await LibraryScreen.activateNode.call(context, {
    dataset: { action: "toggleDownloadedLibraryView" }
  });
  assert.equal(context.downloadedView, false);
  assert.equal(renders.length, 3);
});

test("Library Downloaded keeps active jobs above results and hides the manager when idle", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const screen = {
    downloadManagerJobs: [],
    downloadManagerCollapsed: false,
    isDownloadedView: () => true,
    isCalendarView: () => false,
    renderDownloadActivity: LibraryScreen.renderDownloadActivity,
    renderDownloadedLibraryContent: () => `<div data-downloaded-results></div>`,
    renderDownloadManagerContent: LibraryScreen.renderDownloadManagerContent,
    renderDownloadManagerCard: LibraryScreen.renderDownloadManagerCard,
    applyLibrarySearch: () => {
      throw new Error("download manager jobs must not follow the result search");
    }
  };

  assert.equal(LibraryScreen.renderDownloadActivity.call(screen), "");

  screen.downloadManagerJobs = [
    {
      downloadId: "download-1",
      status: "downloading",
      title: "Offline Movie",
      downloadedBytes: 10,
      totalBytes: 20
    }
  ];
  const html = LibraryScreen.renderLibraryContentArea.call(screen, { viewMode: "saved" });

  assert.match(html, /Download manager/);
  assert.match(html, /library-download-manager-card/);
  assert.match(html, /aria-expanded="true"/);
  assert.ok(
    html.indexOf("library-download-activity") < html.indexOf("data-downloaded-results"),
    "active jobs sit above the completed results"
  );

  screen.downloadManagerCollapsed = true;
  const collapsed = LibraryScreen.renderDownloadActivity.call(screen);
  assert.match(collapsed, /aria-expanded="false"/);
  assert.doesNotMatch(collapsed, /library-download-manager-card/);
  assert.doesNotMatch(collapsed, /pauseOfflineDownload/);
});

test("Saved Manage Lists uses a compact trigger and scoped dialog layout", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  for (const sourceMode of ["trakt", "mdblist"]) {
    const actions = LibraryScreen.renderActions({ sourceMode });
    assert.match(actions, /data-action="openManageLists"/);
    assert.doesNotMatch(actions, /library-manage-chevron/);
    const dialog = LibraryScreen.renderManageListsDialog({
      sourceMode,
      showManageDialog: true,
      listTabs: [],
      manageSelectedListKey: null
    });
    assert.match(dialog, /data-action="createList"/);
    assert.match(dialog, /data-action="deleteList"/);
    assert.match(dialog, /data-action="closeManageLists"/);
    assert.equal(dialog.includes('data-action="moveListUp"'), sourceMode === "trakt");
  }
  const css = await readFile(new URL("../../../../css/desktop.css", import.meta.url), "utf8");
  assert.match(
    css,
    /\.library-saved-picker-row > \.library-picker:has\(> \[data-picker="type"\]\)/
  );
  assert.match(
    css,
    /\.library-manage-dialog \.library-manage-actions-row\s*\{[^}]*repeat\(2, minmax\(0, 1fr\)\)/
  );
});

test("only the main Manage Lists backdrop dismisses when no operation is pending", async () => {
  const { LibraryScreen } = await loadLibraryScreen();
  const backdrop = { matches: (selector) => selector === ".library-manage-overlay" };
  const inside = { matches: () => false };
  const other = { matches: () => false };
  const state = { showManageDialog: true, pendingOperation: false };
  let closes = 0;
  const screen = {
    ...LibraryScreen,
    container: { contains: (node) => [backdrop, inside, other].includes(node) },
    controller: { getState: () => state, closeManageLists: () => closes++ }
  };
  assert.equal(screen.handleManageBackdropClick({ target: inside }), false);
  assert.equal(screen.handleManageBackdropClick({ target: other }), false);
  state.pendingOperation = true;
  assert.equal(screen.handleManageBackdropClick({ target: backdrop }), false);
  state.pendingOperation = false;
  state.listEditorState = {};
  assert.equal(screen.handleManageBackdropClick({ target: backdrop }), false);
  state.listEditorState = null;
  assert.equal(screen.handleManageBackdropClick({ target: backdrop }), true);
  assert.equal(closes, 1);
  assert.equal(screen.pendingActionRestore, "openManageLists");
  assert.equal(screen.lastActionsRowAction, "openManageLists");
});
