import assert from "node:assert/strict";
import test from "node:test";

globalThis.__NUVIO_PLATFORM__ = "browser";
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {}
};

const { libraryRepository, LibrarySourceMode } =
  await import("../../../data/repository/libraryRepository.js");
const { watchedItemsRepository } =
  await import("../../../data/repository/watchedItemsRepository.js");
const { watchProgressRepository } =
  await import("../../../data/repository/watchProgressRepository.js");
const { LibraryController, LIBRARY_PRESENTATION_MODE, LIBRARY_VIEW_MODE } =
  await import("./libraryController.js");
const { LibraryPreferencesStore } = await import("../../../data/local/libraryPreferencesStore.js");
const { MdbListLibraryService } = await import("../../../data/repository/mdbListLibraryService.js");

async function withLibraryFixture(fixture, run) {
  const originals = {
    getSourceMode: libraryRepository.getSourceMode,
    getListTabs: libraryRepository.getListTabs,
    getItems: libraryRepository.getItems,
    hydrateItems: libraryRepository.hydrateItems,
    getWatchedItems: watchedItemsRepository.getAll,
    getWatchProgress: watchProgressRepository.getAll
  };
  libraryRepository.getSourceMode = async () => fixture.sourceMode;
  libraryRepository.getListTabs = async () => fixture.listTabs || [];
  libraryRepository.getItems = async () => fixture.items || [];
  libraryRepository.hydrateItems = fixture.hydrateItems || (async (items) => items);
  watchedItemsRepository.getAll = async () => fixture.watchedItems || [];
  watchProgressRepository.getAll = async () => fixture.watchProgress || [];
  try {
    await run();
  } finally {
    libraryRepository.getSourceMode = originals.getSourceMode;
    libraryRepository.getListTabs = originals.getListTabs;
    libraryRepository.getItems = originals.getItems;
    libraryRepository.hydrateItems = originals.hydrateItems;
    watchedItemsRepository.getAll = originals.getWatchedItems;
    watchProgressRepository.getAll = originals.getWatchProgress;
  }
}

test("MDBList restores its own list, filters entries and routes list management", async () => {
  const tabs = [
    { key: "watchlist", type: "watchlist", title: "Watchlist" },
    {
      key: "list:1",
      type: "personal",
      title: "Mine",
      isMembershipDestination: true,
      privacy: "private"
    },
    { key: "mdblist:dynamic:2", type: "external", title: "Dynamic", isMembershipDestination: false }
  ];
  const items = [
    { id: "a", type: "movie", name: "A", listKeys: ["watchlist"] },
    { id: "b", type: "movie", name: "B", listKeys: ["mdblist:dynamic:2"] }
  ];
  const getKey = LibraryPreferencesStore.getBrowserMdbListKey;
  const setKey = LibraryPreferencesStore.setBrowserMdbListKey;
  const calls = [];
  let savedKey = "mdblist:dynamic:2";
  LibraryPreferencesStore.getBrowserMdbListKey = () => savedKey;
  LibraryPreferencesStore.setBrowserMdbListKey = (key) => {
    savedKey = key;
  };
  const originals = Object.fromEntries(
    ["createList", "updateList", "deleteList"].map((key) => [key, MdbListLibraryService[key]])
  );
  MdbListLibraryService.createList = async (...args) => {
    calls.push(["create", ...args]);
    return "list:1";
  };
  MdbListLibraryService.updateList = async (...args) => {
    calls.push(["update", ...args]);
  };
  MdbListLibraryService.deleteList = async (...args) => {
    calls.push(["delete", ...args]);
  };
  const controller = new LibraryController();
  try {
    await withLibraryFixture(
      { sourceMode: LibrarySourceMode.MDBLIST, listTabs: tabs, items },
      async () => {
        await controller.reload();
        assert.equal(controller.getState().selectedListKey, "mdblist:dynamic:2");
        assert.deepEqual(
          controller.getState().visibleItems.map((item) => item.id),
          ["b"]
        );
        controller.selectList("watchlist");
        assert.equal(savedKey, "watchlist");
        controller.openManageLists();
        assert.equal(controller.getState().manageSelectedListKey, "list:1");
        controller.startEditList();
        assert.equal(controller.getState().listEditorState.listId, "list:1");
        controller.updateEditorField("name", "Renamed");
        await controller.submitEditor();
        await controller.deleteSelectedList();
        controller.startCreateList();
        controller.updateEditorField("name", "New");
        await controller.submitEditor();
        await controller.moveSelectedList("up");
        assert.deepEqual(calls, [
          ["update", "list:1", "Renamed", null, "private"],
          ["delete", "list:1"],
          ["create", "New", null, "private"]
        ]);
      }
    );
  } finally {
    controller.dispose();
    LibraryPreferencesStore.getBrowserMdbListKey = getKey;
    LibraryPreferencesStore.setBrowserMdbListKey = setKey;
    Object.assign(MdbListLibraryService, originals);
  }
});

test("MDBList load and sync failures preserve the last loaded shelf", async () => {
  const tabs = [{ key: "watchlist", type: "watchlist", title: "Watchlist" }];
  const items = [{ id: "a", type: "movie", name: "A", listKeys: ["watchlist"] }];
  const refresh = libraryRepository.refreshNow;
  const controller = new LibraryController();
  try {
    await withLibraryFixture(
      { sourceMode: LibrarySourceMode.MDBLIST, listTabs: tabs, items },
      async () => {
        await controller.reload();
        libraryRepository.getListTabs = async () => {
          throw new Error("MDBList rate limited (429)");
        };
        await controller.reload();
        assert.equal(controller.getState().isLoading, false);
        assert.deepEqual(
          controller.getState().visibleItems.map((item) => item.id),
          ["a"]
        );
        assert.match(controller.getState().errorMessage, /429/);
        libraryRepository.refreshNow = async () => {
          throw new Error("MDBList rate limited (429)");
        };
        await controller.refreshNow();
        assert.equal(controller.getState().isSyncing, false);
        assert.match(controller.getState().errorMessage, /429/);
        assert.notEqual(controller.getState().transientMessage, "Library synced");
      }
    );
  } finally {
    controller.dispose();
    libraryRepository.refreshNow = refresh;
  }
});

test("Trakt list reordering remains available", async () => {
  const tabs = [
    { key: "personal:1", type: "personal", title: "One", traktListId: 1 },
    { key: "personal:2", type: "personal", title: "Two", traktListId: 2 }
  ];
  const reorder = libraryRepository.reorderPersonalLists;
  let ordered;
  libraryRepository.reorderPersonalLists = async (ids) => {
    ordered = ids;
  };
  const controller = new LibraryController();
  try {
    await withLibraryFixture({ sourceMode: LibrarySourceMode.TRAKT, listTabs: tabs }, async () => {
      await controller.reload();
      controller.openManageLists();
      controller.selectManageList("personal:2");
      await controller.moveSelectedList("up");
      assert.deepEqual(ordered, [2, 1]);
    });
  } finally {
    controller.dispose();
    libraryRepository.reorderPersonalLists = reorder;
  }
});

test("LibraryController captures and hydrates serializable route-level selections", () => {
  const controller = new LibraryController();
  try {
    const restored = controller.hydrateFromRouteState({
      viewMode: LIBRARY_VIEW_MODE.CLOUD,
      presentationMode: LIBRARY_PRESENTATION_MODE.GROUPED,
      sourceMode: "simkl",
      selectedListKey: "watching",
      selectedTypeKey: "series",
      selectedGenre: "drama",
      selectedYear: "2024",
      selectedWatchedFilter: "all",
      selectedSortKey: "title_asc",
      selectedCloudProviderId: "provider-a",
      selectedCloudType: "video",
      cloudSearchQuery: "moana"
    });
    assert.equal(restored, true);
    assert.deepEqual(controller.captureRouteState(), {
      viewMode: LIBRARY_VIEW_MODE.SAVED,
      presentationMode: LIBRARY_PRESENTATION_MODE.GROUPED,
      sourceMode: "local",
      selectedListKey: "watching",
      selectedTypeKey: "series",
      selectedGenre: "drama",
      selectedYear: "2024",
      selectedWatchedFilter: "all",
      selectedSortKey: "title_asc",
      selectedCloudProviderId: "provider-a",
      selectedCloudType: "video",
      cloudSearchQuery: "moana"
    });
  } finally {
    controller.dispose();
  }
});

test("LibraryController safely normalizes malformed route state", () => {
  const controller = new LibraryController();
  try {
    assert.equal(controller.hydrateFromRouteState(null), false);
    assert.equal(
      controller.hydrateFromRouteState({
        viewMode: "unexpected",
        presentationMode: "unexpected",
        selectedTypeKey: "",
        selectedSortKey: ""
      }),
      true
    );
    const state = controller.captureRouteState();
    assert.equal(state.viewMode, LIBRARY_VIEW_MODE.SAVED);
    assert.equal(state.presentationMode, LIBRARY_PRESENTATION_MODE.FLAT);
    assert.equal(state.selectedTypeKey, "__all__");
    assert.equal(state.selectedSortKey, "added_desc");
  } finally {
    controller.dispose();
  }
});

test("LibraryController keeps the watched filter through route state", () => {
  const controller = new LibraryController();
  try {
    controller.hydrateFromRouteState({ selectedWatchedFilter: "unwatched" });
    assert.equal(controller.captureRouteState().selectedWatchedFilter, "unwatched");
    controller.hydrateFromRouteState({ selectedWatchedFilter: "not-a-filter" });
    assert.equal(controller.captureRouteState().selectedWatchedFilter, "all");
  } finally {
    controller.dispose();
  }
});

test("LibraryController filters Nuvio local titles by status and watched state", async () => {
  await withLibraryFixture(
    {
      sourceMode: LibrarySourceMode.LOCAL,
      items: [
        {
          id: "movie-watched",
          itemId: "movie-watched",
          type: "movie",
          title: "Watched Movie",
          releaseInfo: "2024",
          genres: ["Drama"],
          listedAt: 30
        },
        {
          id: "series-progress",
          itemId: "series-progress",
          type: "series",
          title: "In Progress",
          releaseInfo: "2024",
          genres: ["Drama"],
          listedAt: 20
        },
        {
          id: "movie-plan",
          itemId: "movie-plan",
          type: "movie",
          title: "Untouched",
          releaseInfo: "2024",
          genres: ["Drama"],
          listedAt: 10
        }
      ],
      watchedItems: [
        { contentId: "movie-watched", contentType: "movie", title: "Watched Movie", watchedAt: 5 }
      ],
      watchProgress: [
        {
          contentId: "series-progress",
          contentType: "series",
          positionMs: 20000,
          durationMs: 100000,
          updatedAt: 10,
          season: 1,
          episode: 1
        }
      ]
    },
    async () => {
      const controller = new LibraryController();
      try {
        await controller.init();
        assert.deepEqual(
          controller.state.listTabs.map((tab) => tab.key),
          [
            "local:all",
            "local:status:watching",
            "local:status:plantowatch",
            "local:status:hold",
            "local:status:completed",
            "local:status:dropped"
          ]
        );
        assert.equal(controller.state.selectedListKey, "local:all");
        assert.equal(controller.state.selectedWatchedFilter, "all");
        assert.deepEqual(
          Object.fromEntries(controller.state.allItems.map((item) => [item.id, item.status])),
          {
            "movie-watched": "completed",
            "series-progress": "watching",
            "movie-plan": "plantowatch"
          }
        );

        controller.selectWatchedFilter("watched");
        assert.deepEqual(
          controller.state.visibleItems.map((item) => item.id),
          ["movie-watched"]
        );

        controller.selectWatchedFilter("all");
        controller.selectList("local:status:watching");
        assert.deepEqual(
          controller.state.visibleItems.map((item) => item.id),
          ["series-progress"]
        );

        controller.selectList("local:status:completed");
        assert.deepEqual(
          controller.state.visibleItems.map((item) => item.id),
          ["movie-watched"]
        );
        assert.equal(controller.hasActiveFilters(), true);

        assert.equal(controller.clearFilters(), true);
        assert.equal(controller.state.selectedListKey, "local:all");
        assert.equal(controller.state.selectedWatchedFilter, "all");
        assert.deepEqual(controller.state.visibleItems.map((item) => item.id).sort(), [
          "movie-plan",
          "movie-watched",
          "series-progress"
        ]);
      } finally {
        controller.dispose();
      }
    }
  );
});

test("LibraryController applies a restored logical state only after its first loaded options exist", async () => {
  await withLibraryFixture(
    {
      sourceMode: LibrarySourceMode.TRAKT,
      listTabs: [
        { key: "watchlist", title: "Watchlist", type: "watchlist" },
        { key: "favorites", title: "Favorites", type: "personal" }
      ],
      items: [
        {
          id: "movie-1",
          itemId: "movie-1",
          type: "movie",
          title: "Example",
          year: 2024,
          genres: ["Drama"],
          listKeys: ["favorites"]
        }
      ]
    },
    async () => {
      const controller = new LibraryController();
      try {
        controller.hydrateFromRouteState({
          viewMode: LIBRARY_VIEW_MODE.SAVED,
          presentationMode: LIBRARY_PRESENTATION_MODE.GROUPED,
          selectedListKey: "favorites",
          selectedTypeKey: "movie",
          selectedGenre: "Drama",
          selectedYear: "2024",
          selectedSortKey: "title_asc"
        });
        await controller.init();
        assert.deepEqual(controller.captureRouteState(), {
          viewMode: LIBRARY_VIEW_MODE.SAVED,
          presentationMode: LIBRARY_PRESENTATION_MODE.GROUPED,
          sourceMode: LibrarySourceMode.TRAKT,
          selectedListKey: "favorites",
          selectedTypeKey: "movie",
          selectedGenre: "Drama",
          selectedYear: "2024",
          selectedWatchedFilter: "all",
          selectedSortKey: "title_asc",
          selectedCloudProviderId: null,
          selectedCloudType: null,
          cloudSearchQuery: ""
        });
      } finally {
        controller.dispose();
      }
    }
  );
});

test("LibraryController falls back safely when restored loaded-state selections are no longer available", async () => {
  await withLibraryFixture(
    {
      sourceMode: LibrarySourceMode.TRAKT,
      listTabs: [{ key: "watchlist", title: "Watchlist", type: "watchlist" }],
      items: [{ id: "movie-1", itemId: "movie-1", type: "movie", title: "Example", year: 2024 }]
    },
    async () => {
      const controller = new LibraryController();
      try {
        controller.hydrateFromRouteState({
          selectedListKey: "removed-list",
          selectedTypeKey: "missing-type",
          selectedGenre: "Missing",
          selectedYear: "1999",
          selectedSortKey: "missing-sort"
        });
        await controller.init();
        const state = controller.captureRouteState();
        assert.equal(state.selectedListKey, "watchlist");
        assert.equal(state.selectedTypeKey, "__all__");
        assert.equal(state.selectedGenre, null);
        assert.equal(state.selectedYear, null);
        assert.equal(state.selectedSortKey, "default");
      } finally {
        controller.dispose();
      }
    }
  );
});

test("LibraryController validates restored genre and year after metadata hydration supplies their options", async () => {
  const rawItems = [
    { id: "movie-1", itemId: "movie-1", type: "movie", title: "Example", listKeys: ["watchlist"] }
  ];
  const enrichedItems = [
    {
      ...rawItems[0],
      genres: ["Action"],
      year: 2024,
      releaseInfo: "2024",
      imdbRating: 8
    }
  ];
  await withLibraryFixture(
    {
      sourceMode: LibrarySourceMode.TRAKT,
      listTabs: [{ key: "watchlist", title: "Watchlist", type: "watchlist" }],
      items: rawItems,
      hydrateItems: async (items, { onBatch }) => {
        onBatch?.(enrichedItems);
        return enrichedItems;
      }
    },
    async () => {
      const controller = new LibraryController();
      try {
        controller.hydrateFromRouteState({
          selectedTypeKey: "movie",
          selectedGenre: "Action",
          selectedYear: "2024",
          selectedSortKey: "title_asc"
        });
        await controller.init();
        await Promise.resolve();
        await Promise.resolve();
        const state = controller.captureRouteState();
        assert.equal(state.selectedTypeKey, "movie");
        assert.equal(state.selectedGenre, "Action");
        assert.equal(state.selectedYear, "2024");
        assert.equal(state.selectedSortKey, "title_asc");
      } finally {
        controller.dispose();
      }
    }
  );
});

test("LibraryController clears active facets without changing ordinary filter state mechanics", () => {
  const controller = new LibraryController();
  try {
    controller.state = {
      ...controller.state,
      selectedTypeKey: "movie",
      selectedGenre: "Thriller",
      selectedYear: "2024",
      expandedPicker: "genre",
      pickerFocusIndex: 3
    };

    assert.equal(controller.clearFilters(), true);
    assert.equal(controller.state.selectedTypeKey, "__all__");
    assert.equal(controller.state.selectedGenre, null);
    assert.equal(controller.state.selectedYear, null);
    assert.equal(controller.state.expandedPicker, null);
    assert.equal(controller.state.pickerFocusIndex, 0);
  } finally {
    controller.dispose();
  }
});
