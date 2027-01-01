import {
  MediaConnectionsStore,
  hasConfiguredMediaServer,
  selectedMediaLibraries
} from "../../../core/media/mediaConnections.js";
import {
  loadMediaCatalog,
  mediaCatalogLibraries
} from "../../../data/repository/mediaServerCatalogRepository.js";
import {
  LibraryListPrivacy,
  LibrarySortOptionKey,
  LibrarySourceMode,
  libraryRepository,
  libraryTypeLabel
} from "../../../data/repository/libraryRepository.js";
import { AuthManager } from "../../../core/auth/authManager.js";
import { watchedItemsRepository } from "../../../data/repository/watchedItemsRepository.js";
import { watchProgressRepository } from "../../../data/repository/watchProgressRepository.js";
import { I18n } from "../../../i18n/index.js";
import { buildWatchedTitleIdSet, isTitleItemWatched } from "../../components/watchedTitleBadge.js";
import {
  LOCAL_LIBRARY_ALL_KEY,
  LIBRARY_STATUSES,
  fullyWatchedSeriesIdsFrom,
  initialLibraryStatus,
  libraryStatusFromWire,
  localLibraryStatusKey
} from "../../../core/library/libraryStatusRules.js";
import {
  cloudLibraryRepository,
  cloudLibrarySettingsSignature,
  hasCloudLibraryConfiguration
} from "../../../data/repository/cloudLibraryRepository.js";
import {
  CLOUD_LIBRARY_ITEM_TYPES,
  playableCloudFiles
} from "../../../core/cloud/cloudLibraryModels.js";
import { DebridSettingsStore } from "../../../data/local/debridSettingsStore.js";
import { LibraryPreferencesStore } from "../../../data/local/libraryPreferencesStore.js";
import { SavedLibraryStore } from "../../../data/local/savedLibraryStore.js";
import { ProfileManager } from "../../../core/profile/profileManager.js";
import { Platform } from "../../../platform/index.js";
import { SimklSyncService } from "../../../data/repository/simklSyncService.js";
import { TraktSettingsStore } from "../../../data/local/traktSettingsStore.js";

const ALL_KEY = "__all__";
const MESSAGE_CLEAR_MS = 2400;
const SYNC_LOADING_MIN_MS = 700;
const LEADING_ARTICLE_REGEX = /^(the|an|a)\s+/i;
export const LIBRARY_VIEW_MODE = { SAVED: "saved", CLOUD: "cloud", SERVERS: "servers" };
export const LIBRARY_WATCHED_FILTER = {
  ALL: "all",
  WATCHED: "watched",
  UNWATCHED: "unwatched"
};
export const LIBRARY_PRESENTATION_MODE = { FLAT: "flat", GROUPED: "grouped" };
const SIMKL_GROUP_STATUS_ORDER = ["watching", "plantowatch", "completed", "hold", "dropped"];
export const isManageablePersonalList = (item) =>
  item?.type === "personal" && item.isMembershipDestination !== false;

export const LIBRARY_SORT_OPTIONS = [
  {
    key: LibrarySortOptionKey.DEFAULT,
    labelKey: "library_sort_trakt_order",
    fallback: "Trakt Order"
  },
  {
    key: LibrarySortOptionKey.ADDED_DESC,
    labelKey: "library_sort_added_desc",
    fallback: "Added ↓"
  },
  { key: LibrarySortOptionKey.ADDED_ASC, labelKey: "library_sort_added_asc", fallback: "Added ↑" },
  {
    key: LibrarySortOptionKey.TITLE_ASC,
    labelKey: "library_sort_title_asc",
    fallback: "Title A-Z"
  },
  {
    key: LibrarySortOptionKey.TITLE_DESC,
    labelKey: "library_sort_title_desc",
    fallback: "Title Z-A"
  }
];

export const LIBRARY_PRIVACY_OPTIONS = [
  LibraryListPrivacy.PRIVATE,
  LibraryListPrivacy.LINK,
  LibraryListPrivacy.FRIENDS,
  LibraryListPrivacy.PUBLIC
];

let persistedPosterFocusKey = null;
let persistedLibraryViewMode = LIBRARY_VIEW_MODE.SAVED;

function makeInitialState() {
  return {
    viewMode: persistedLibraryViewMode,
    presentationMode: Platform.isBrowser()
      ? LibraryPreferencesStore.getBrowserPresentationMode()
      : LIBRARY_PRESENTATION_MODE.FLAT,
    sourceMode: LibrarySourceMode.LOCAL,
    allItems: [],
    visibleItems: [],
    listTabs: [],
    availableTypeTabs: [{ key: ALL_KEY, label: "All" }],
    availableGenres: [],
    availableYears: [],
    availableSortOptions: LIBRARY_SORT_OPTIONS.filter(
      (option) => option.key !== LibrarySortOptionKey.DEFAULT
    ),
    selectedListKey: null,
    selectedTypeKey: ALL_KEY,
    selectedGenre: null,
    selectedYear: null,
    selectedWatchedFilter: LIBRARY_WATCHED_FILTER.ALL,
    selectedSortKey: LibrarySortOptionKey.ADDED_DESC,
    expandedPicker: null,
    pickerFocusIndex: 0,
    isLoading: true,
    isSyncing: false,
    transientMessage: null,
    errorMessage: null,
    showManageDialog: false,
    manageSelectedListKey: null,
    listEditorState: null,
    showDeleteConfirm: false,
    pendingOperation: false,
    lastFocusedPosterKey: persistedPosterFocusKey,
    isNuvioAccount: false,
    isTraktAuthenticated: false,
    watchedTitleIds: new Set(),
    cloudLibrary: {
      isLoaded: false,
      isEnabled: true,
      isRefreshing: false,
      providers: [],
      items: [],
      serverSources: []
    },
    visibleCloudItems: [],
    availableCloudProviders: [],
    availableCloudTypes: [],
    availableCloudLibraries: [],
    selectedCloudProviderId: null,
    selectedCloudType: null,
    selectedCloudLibraryId: null,
    cloudSearchQuery: "",
    resolvingCloudFileKey: null,
    cloudFilePickerItem: null,
    mediaServers: [],
    mediaServersLoaded: false,
    selectedServerId: null,
    selectedServerType: null,
    serverItems: [],
    serverItemsLoading: false,
    serverItemsError: ""
  };
}

function cloudTypeLabel(type) {
  const labels = {
    [CLOUD_LIBRARY_ITEM_TYPES.TORRENT]: ["cloud_library_type_torrents", "Torrents"],
    [CLOUD_LIBRARY_ITEM_TYPES.USENET]: ["cloud_library_type_usenet", "Usenet"],
    [CLOUD_LIBRARY_ITEM_TYPES.WEB_DOWNLOAD]: ["cloud_library_type_web", "Web"],
    [CLOUD_LIBRARY_ITEM_TYPES.FILE]: ["cloud_library_type_files", "Files"]
  };
  const [key, fallback] = labels[type] || ["cloud_library_type_files", String(type || "")];
  return t(key, {}, fallback);
}

function withVisibleCloudItems(state) {
  const allItems = Array.isArray(state.cloudLibrary?.items) ? state.cloudLibrary.items : [];
  const providerItems = state.selectedCloudProviderId
    ? allItems.filter((item) => item.providerId === state.selectedCloudProviderId)
    : allItems;
  const libraryItems = state.selectedCloudLibraryId
    ? providerItems.filter((item) => item.libraryId === state.selectedCloudLibraryId)
    : providerItems;
  const typeItems = state.selectedCloudType
    ? libraryItems.filter((item) => item.type === state.selectedCloudType)
    : libraryItems;
  const query = String(state.cloudSearchQuery || "")
    .trim()
    .toLowerCase();
  const visibleCloudItems = query
    ? typeItems.filter(
        (item) =>
          String(item.name || "")
            .toLowerCase()
            .includes(query) ||
          (item.files || []).some((file) =>
            String(file.name || "")
              .toLowerCase()
              .includes(query)
          )
      )
    : typeItems;
  const providerMap = new Map();
  allItems.forEach((item) => {
    const current = providerMap.get(item.providerId) || {
      key: item.providerId,
      label: item.providerName,
      count: 0
    };
    current.count += 1;
    providerMap.set(item.providerId, current);
  });
  const typeMap = new Map();
  providerItems.forEach((item) => typeMap.set(item.type, (typeMap.get(item.type) || 0) + 1));
  const availableCloudProviders = [...providerMap.values()].sort((left, right) =>
    left.label.localeCompare(right.label)
  );
  const availableCloudLibraries = [];
  const availableCloudTypes = Object.values(CLOUD_LIBRARY_ITEM_TYPES)
    .filter((type) => typeMap.has(type))
    .map((type) => ({ key: type, label: cloudTypeLabel(type), count: typeMap.get(type) }));
  return {
    ...state,
    visibleCloudItems,
    availableCloudProviders,
    availableCloudTypes,
    availableCloudLibraries,
    selectedCloudProviderId:
      !state.cloudLibrary.isLoaded ||
      availableCloudProviders.some((option) => option.key === state.selectedCloudProviderId)
        ? state.selectedCloudProviderId
        : null,
    selectedCloudType:
      !state.cloudLibrary.isLoaded ||
      availableCloudTypes.some((option) => option.key === state.selectedCloudType)
        ? state.selectedCloudType
        : null,
    selectedCloudLibraryId: null
  };
}

function t(key, params = {}, fallback = key) {
  return I18n.t(key, params, { fallback });
}

function localLibraryFilterTabs() {
  return [
    {
      key: LOCAL_LIBRARY_ALL_KEY,
      title: t("library_type_all", {}, "All"),
      type: "status",
      status: null
    },
    ...LIBRARY_STATUSES.map((entry) => ({
      key: localLibraryStatusKey(entry.status),
      title: t(entry.labelKey, {}, entry.label),
      type: entry.status === "plantowatch" ? "watchlist" : "status",
      supportedContentTypes: entry.types,
      isMembershipDestination: true,
      status: entry.status
    }))
  ];
}

// Local saved rows can arrive with a status from the cloud library. Rows that
// were saved before that field existed (or saved on this device) take the
// status the watch history implies, matching Android's initialStatus rule.
function withLocalStatusListKeys(allItems, watchedItems, watchProgressItems) {
  const fullyWatchedSeriesIds = fullyWatchedSeriesIdsFrom(watchedItems);
  return allItems.map((item) => {
    const storedStatus = libraryStatusFromWire(item.status);
    const derivedStatus = initialLibraryStatus(
      { contentId: item.id, contentType: item.type },
      watchProgressItems,
      watchedItems,
      fullyWatchedSeriesIds
    );
    // Manual pause/drop states are never inferred away. Watching/completed on
    // this device is fresher than a status another client may have stored, but
    // an untouched title keeps the stored status (it may be an explicit hold or
    // drop set by another Nuvio client).
    const status =
      storedStatus === "hold" || storedStatus === "dropped"
        ? storedStatus
        : derivedStatus !== "plantowatch"
          ? derivedStatus
          : storedStatus || "plantowatch";
    const listKeys = new Set(Array.isArray(item.listKeys) ? item.listKeys : []);
    listKeys.add(LOCAL_LIBRARY_ALL_KEY);
    listKeys.add(localLibraryStatusKey(status));
    return {
      ...item,
      status,
      listKeys: [...listKeys]
    };
  });
}

function normalizeWatchedFilter(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  return Object.values(LIBRARY_WATCHED_FILTER).includes(normalized)
    ? normalized
    : LIBRARY_WATCHED_FILTER.ALL;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextAnimationFrame() {
  if (typeof globalThis.requestAnimationFrame !== "function") {
    return delay(0);
  }
  return new Promise((resolve) => globalThis.requestAnimationFrame(() => resolve()));
}

async function allowLoadingFrame() {
  await nextAnimationFrame();
  await nextAnimationFrame();
}

function optionLabel(option = {}) {
  return option.labelKey
    ? t(option.labelKey, {}, option.fallback || option.key)
    : String(option.label || option.key || "");
}

function stripCountSuffix(value) {
  return String(value || "").replace(/\s+\(\d+\)$/, "");
}

function typeLabelForEmptyState(key) {
  if (!key || key === ALL_KEY) {
    return t("library_type_all", {}, "All").toLowerCase();
  }
  return libraryTypeLabel(key)
    .replace(/\s+\(\d+\)$/, "")
    .toLowerCase();
}

function normalizeTypeTabs(items) {
  const byKey = new Map();
  items.forEach((item) => {
    const key = String(item.type || "")
      .trim()
      .toLowerCase();
    if (!key || byKey.has(key)) {
      return;
    }
    byKey.set(key, libraryTypeLabel(key));
  });
  return [
    { key: ALL_KEY, label: `${t("library_type_all", {}, "All")} (${items.length})` },
    ...Array.from(byKey.entries()).map(([key, label]) => ({
      key,
      label: `${label} (${
        items.filter(
          (item) =>
            String(item.type || "")
              .trim()
              .toLowerCase() === key
        ).length
      })`
    }))
  ];
}

function extractYear(item = {}) {
  const value = String(item.releaseInfo || item.releaseDate || item.released || item.year || "");
  return value.match(/\b(19|20)\d{2}\b/)?.[0] || null;
}

function titleSortKey(value) {
  return String(value || "")
    .trim()
    .replace(LEADING_ARTICLE_REGEX, "")
    .toLowerCase();
}

function buildFilterOptions(items = [], field) {
  const counts = new Map();
  items.forEach((item) => {
    const values =
      field === "genre"
        ? Array.isArray(item.genres)
          ? item.genres
          : []
        : [extractYear(item)].filter(Boolean);
    values.forEach((value) => {
      const key = String(value || "").trim();
      if (key) {
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    });
  });
  return Array.from(counts.entries())
    .sort((left, right) =>
      field === "year"
        ? String(right[0]).localeCompare(String(left[0]))
        : String(left[0]).localeCompare(String(right[0]), undefined, { sensitivity: "base" })
    )
    .map(([key, count]) => ({ key, label: key, count }));
}

function itemMatchesGenre(item, genre) {
  if (!genre) {
    return true;
  }
  return (Array.isArray(item.genres) ? item.genres : []).some(
    (entry) => String(entry).toLowerCase() === String(genre).toLowerCase()
  );
}

function itemMatchesYear(item, year) {
  return !year || extractYear(item) === year;
}

function buildFacets(allItems, state) {
  const listFiltered = state.selectedListKey
    ? allItems.filter(
        (item) => Array.isArray(item.listKeys) && item.listKeys.includes(state.selectedListKey)
      )
    : allItems;
  const selectedTypeKey = state.selectedTypeKey;
  const typeFiltered = listFiltered.filter((item) => {
    return (
      selectedTypeKey === ALL_KEY ||
      String(item.type || "")
        .trim()
        .toLowerCase() === selectedTypeKey
    );
  });
  const itemsForTypeCounts = listFiltered.filter(
    (item) =>
      itemMatchesGenre(item, state.selectedGenre) && itemMatchesYear(item, state.selectedYear)
  );
  const itemsForGenreCounts = state.selectedYear
    ? typeFiltered.filter((item) => itemMatchesYear(item, state.selectedYear))
    : typeFiltered;
  const itemsForYearCounts = state.selectedGenre
    ? typeFiltered.filter((item) => itemMatchesGenre(item, state.selectedGenre))
    : typeFiltered;
  return {
    availableTypeTabs: normalizeTypeTabs(itemsForTypeCounts),
    availableGenres: buildFilterOptions(itemsForGenreCounts, "genre"),
    availableYears: buildFilterOptions(itemsForYearCounts, "year")
  };
}

function sortForState(items, state) {
  const selectedTypeKey = state.selectedTypeKey;
  const typeFiltered = items.filter((item) => {
    return (
      selectedTypeKey === ALL_KEY ||
      String(item.type || "")
        .trim()
        .toLowerCase() === selectedTypeKey
    );
  });

  const listFiltered = state.selectedListKey
    ? typeFiltered.filter(
        (item) => Array.isArray(item.listKeys) && item.listKeys.includes(state.selectedListKey)
      )
    : typeFiltered;

  const genreFiltered = state.selectedGenre
    ? listFiltered.filter((item) => itemMatchesGenre(item, state.selectedGenre))
    : listFiltered;

  const yearFiltered = state.selectedYear
    ? genreFiltered.filter((item) => itemMatchesYear(item, state.selectedYear))
    : genreFiltered;

  const watchedFiltered =
    state.selectedWatchedFilter === LIBRARY_WATCHED_FILTER.WATCHED
      ? yearFiltered.filter((item) => isTitleItemWatched(item, state.watchedTitleIds))
      : state.selectedWatchedFilter === LIBRARY_WATCHED_FILTER.UNWATCHED
        ? yearFiltered.filter((item) => !isTitleItemWatched(item, state.watchedTitleIds))
        : yearFiltered;

  const listMetaValue = (item, field) => {
    if (!state.selectedListKey) {
      return field === "listedAt" ? Number(item.listedAt || 0) : item.traktRank;
    }
    return (
      item.listMeta?.[state.selectedListKey]?.[field] ??
      (field === "listedAt" ? Number(item.listedAt || 0) : item.traktRank)
    );
  };

  const byNameAsc = (left, right) => {
    const nameResult = String(left.name || left.id).localeCompare(
      String(right.name || right.id),
      undefined,
      { sensitivity: "base" }
    );
    if (nameResult !== 0) {
      return nameResult;
    }
    return String(left.id).localeCompare(String(right.id), undefined, { sensitivity: "base" });
  };

  const byTitleSortAsc = (left, right) => {
    const nameResult = titleSortKey(left.name || left.id).localeCompare(
      titleSortKey(right.name || right.id),
      undefined,
      { sensitivity: "base" }
    );
    if (nameResult !== 0) {
      return nameResult;
    }
    return String(left.id).localeCompare(String(right.id), undefined, { sensitivity: "base" });
  };

  const sorted = [...watchedFiltered];
  sorted.sort((left, right) => {
    switch (state.selectedSortKey) {
      case LibrarySortOptionKey.DEFAULT: {
        const rankDiff =
          Number(listMetaValue(left, "traktRank") ?? Number.MAX_SAFE_INTEGER) -
          Number(listMetaValue(right, "traktRank") ?? Number.MAX_SAFE_INTEGER);
        if (rankDiff !== 0) {
          return rankDiff;
        }
        const addedDiff =
          Number(listMetaValue(right, "listedAt") || 0) -
          Number(listMetaValue(left, "listedAt") || 0);
        if (addedDiff !== 0) {
          return addedDiff;
        }
        return byNameAsc(left, right);
      }
      case LibrarySortOptionKey.ADDED_ASC: {
        const addedDiff =
          Number(listMetaValue(left, "listedAt") || 0) -
          Number(listMetaValue(right, "listedAt") || 0);
        if (addedDiff !== 0) {
          return addedDiff;
        }
        return byNameAsc(left, right);
      }
      case LibrarySortOptionKey.TITLE_ASC:
        return byTitleSortAsc(left, right);
      case LibrarySortOptionKey.TITLE_DESC:
        return byTitleSortAsc(right, left);
      case LibrarySortOptionKey.ADDED_DESC:
      default: {
        const addedDiff =
          Number(listMetaValue(right, "listedAt") || 0) -
          Number(listMetaValue(left, "listedAt") || 0);
        if (addedDiff !== 0) {
          return addedDiff;
        }
        return byNameAsc(left, right);
      }
    }
  });
  return sorted;
}

function copyEditorState(state) {
  return state
    ? {
        mode: state.mode,
        listId: state.listId || null,
        name: state.name || "",
        description: state.description || "",
        privacy: state.privacy || LibraryListPrivacy.PRIVATE
      }
    : null;
}

// The Servers tab needs the whole connection, not just its label: loading a
// server's libraries reads url/token, and narrowing them reads libraryIds.
export async function serverLibraryGroups(servers = [], loadLibraries = mediaCatalogLibraries) {
  return Promise.all(
    servers.map(async (server) => {
      const libraries = await loadLibraries(server).catch(() => []);
      return {
        id: server.id,
        name: server.name,
        kind: server.kind,
        libraries: selectedMediaLibraries(server, libraries).filter(
          ({ kind }) => kind && kind !== "collection"
        )
      };
    })
  );
}

export class LibraryController {
  constructor(onChange = () => {}) {
    this.onChange = onChange;
    this.state = makeInitialState();
    this.messageTimer = null;
    this.reloadToken = 0;
    this.disposed = false;
    this.unsubscribeSavedLibrary = null;
    this.unsubscribeLibrarySource = null;
    this.savedLibraryReloadPending = false;
    this.pendingRouteState = null;
    this.pendingFacetRouteState = null;
    this.cloudSettingsSignature = cloudLibrarySettingsSignature();
    this.unsubscribeDebridSettings = DebridSettingsStore.subscribe(() => {
      if (this.disposed) return;
      if (this.ensureViewModeAvailable()) return;
      this.onChange(this.getState(), { reason: "settings" });
      void this.refreshCloudLibraryIfSettingsChanged();
    });
    this.unsubscribeMediaConnections = MediaConnectionsStore.subscribe(() => {
      if (this.disposed) return;
      if (this.ensureViewModeAvailable()) return;
      if (this.state.viewMode === LIBRARY_VIEW_MODE.SERVERS) {
        void this.refreshServerConnections();
      }
      this.onChange(this.getState(), { reason: "settings" });
      void this.refreshCloudLibraryIfSettingsChanged();
    });
  }

  // Cloud and Servers only make sense with a configuration behind them; the
  // tabs are hidden otherwise, and a persisted selection falls back to Saved.
  availableViewModes() {
    const modes = [LIBRARY_VIEW_MODE.SAVED];
    if (hasCloudLibraryConfiguration()) modes.push(LIBRARY_VIEW_MODE.CLOUD);
    if (hasConfiguredMediaServer()) modes.push(LIBRARY_VIEW_MODE.SERVERS);
    return modes;
  }

  ensureViewModeAvailable() {
    if (this.availableViewModes().includes(this.state.viewMode)) {
      return false;
    }
    persistedLibraryViewMode = LIBRARY_VIEW_MODE.SAVED;
    this.setState({
      viewMode: LIBRARY_VIEW_MODE.SAVED,
      expandedPicker: null,
      cloudFilePickerItem: null
    });
    return true;
  }

  async init() {
    this.disposed = false;
    if (!this.unsubscribeSavedLibrary) {
      this.unsubscribeSavedLibrary = SavedLibraryStore.subscribe((change) => {
        this.handleSavedLibraryChange(change);
      });
    }
    if (Platform.isBrowser() && !this.unsubscribeLibrarySource) {
      this.unsubscribeLibrarySource = TraktSettingsStore.subscribeLibrarySource(() => {
        if (!this.disposed) {
          void this.reload({ preserveOverlay: true });
        }
      });
    }
    await this.reload();
    this.ensureViewModeAvailable();
    if (this.state.viewMode === LIBRARY_VIEW_MODE.CLOUD && !this.state.cloudLibrary.isLoaded) {
      await this.refreshCloudLibrary();
    }
    if (this.state.viewMode === LIBRARY_VIEW_MODE.SERVERS) {
      await this.refreshServerConnections();
    }
  }

  captureRouteState() {
    const state = this.state;
    return {
      viewMode: state.viewMode,
      presentationMode: state.presentationMode,
      sourceMode: state.sourceMode,
      selectedListKey: state.selectedListKey,
      selectedTypeKey: state.selectedTypeKey,
      selectedGenre: state.selectedGenre,
      selectedYear: state.selectedYear,
      selectedWatchedFilter: state.selectedWatchedFilter,
      selectedSortKey: state.selectedSortKey,
      selectedCloudProviderId: state.selectedCloudProviderId,
      selectedCloudType: state.selectedCloudType,
      cloudSearchQuery: state.cloudSearchQuery
    };
  }

  hydrateFromRouteState(snapshot = null) {
    if (!snapshot || typeof snapshot !== "object") return false;
    const viewMode =
      snapshot.viewMode === LIBRARY_VIEW_MODE.CLOUD
        ? LIBRARY_VIEW_MODE.CLOUD
        : snapshot.viewMode === LIBRARY_VIEW_MODE.SERVERS
          ? LIBRARY_VIEW_MODE.SERVERS
          : LIBRARY_VIEW_MODE.SAVED;
    const availableViewMode = this.availableViewModes().includes(viewMode)
      ? viewMode
      : LIBRARY_VIEW_MODE.SAVED;
    const presentationMode =
      snapshot.presentationMode === LIBRARY_PRESENTATION_MODE.GROUPED
        ? LIBRARY_PRESENTATION_MODE.GROUPED
        : LIBRARY_PRESENTATION_MODE.FLAT;
    const stringOrNull = (value) => {
      const normalized = String(value || "").trim();
      return normalized || null;
    };
    const pendingRouteState = {
      viewMode: availableViewMode,
      presentationMode,
      selectedListKey: stringOrNull(snapshot.selectedListKey),
      selectedTypeKey: stringOrNull(snapshot.selectedTypeKey) || ALL_KEY,
      selectedGenre: stringOrNull(snapshot.selectedGenre),
      selectedYear: stringOrNull(snapshot.selectedYear),
      selectedWatchedFilter: normalizeWatchedFilter(snapshot.selectedWatchedFilter),
      selectedSortKey: stringOrNull(snapshot.selectedSortKey) || this.state.selectedSortKey,
      selectedCloudProviderId: stringOrNull(snapshot.selectedCloudProviderId),
      selectedCloudType: stringOrNull(snapshot.selectedCloudType),
      cloudSearchQuery: String(snapshot.cloudSearchQuery || "")
    };
    this.pendingRouteState = pendingRouteState;
    this.pendingRouteSourceMode = snapshot.sourceMode;
    this.pendingFacetRouteState = {
      selectedGenre: pendingRouteState.selectedGenre,
      selectedYear: pendingRouteState.selectedYear
    };
    this.state = {
      ...this.state,
      ...pendingRouteState
    };
    persistedLibraryViewMode = availableViewMode;
    return true;
  }

  dispose() {
    this.disposed = true;
    this.reloadToken += 1;
    this.unsubscribeSavedLibrary?.();
    this.unsubscribeSavedLibrary = null;
    this.unsubscribeLibrarySource?.();
    this.unsubscribeLibrarySource = null;
    this.savedLibraryReloadPending = false;
    this.unsubscribeDebridSettings?.();
    this.unsubscribeDebridSettings = null;
    this.unsubscribeMediaConnections?.();
    this.unsubscribeMediaConnections = null;
    if (this.messageTimer) {
      clearTimeout(this.messageTimer);
      this.messageTimer = null;
    }
  }

  handleSavedLibraryChange(change = {}) {
    const changedProfileId = String(change.profileId || "1");
    const activeProfileId = String(ProfileManager.getActiveProfileId() || "1");
    if (
      this.disposed ||
      this.savedLibraryReloadPending ||
      changedProfileId !== activeProfileId ||
      this.state.viewMode !== LIBRARY_VIEW_MODE.SAVED ||
      this.state.sourceMode !== LibrarySourceMode.LOCAL
    ) {
      return;
    }

    this.savedLibraryReloadPending = true;
    void Promise.resolve()
      .then(async () => {
        this.savedLibraryReloadPending = false;
        if (
          this.disposed ||
          String(ProfileManager.getActiveProfileId() || "1") !== changedProfileId ||
          this.state.viewMode !== LIBRARY_VIEW_MODE.SAVED ||
          this.state.sourceMode !== LibrarySourceMode.LOCAL
        ) {
          return;
        }
        await this.reload({ preserveOverlay: true });
      })
      .catch((error) => {
        if (!this.disposed) {
          console.warn("Saved library refresh failed", error);
        }
      });
  }

  getState() {
    return {
      ...this.state,
      listTabs: [...this.state.listTabs],
      availableTypeTabs: [...this.state.availableTypeTabs],
      availableGenres: [...this.state.availableGenres],
      availableYears: [...this.state.availableYears],
      availableSortOptions: [...this.state.availableSortOptions],
      allItems: [...this.state.allItems],
      visibleItems: [...this.state.visibleItems],
      visibleCloudItems: [...this.state.visibleCloudItems],
      availableCloudProviders: [...this.state.availableCloudProviders],
      availableCloudTypes: [...this.state.availableCloudTypes],
      cloudLibrary: {
        ...this.state.cloudLibrary,
        providers: [...(this.state.cloudLibrary?.providers || [])],
        items: [...(this.state.cloudLibrary?.items || [])]
      },
      watchedTitleIds: new Set(this.state.watchedTitleIds || []),
      listEditorState: copyEditorState(this.state.listEditorState)
    };
  }

  setState(patch, options = {}) {
    this.state = {
      ...this.state,
      ...patch
    };
    const facets = buildFacets(this.state.allItems, this.state);
    const selectedGenre =
      this.state.selectedGenre &&
      facets.availableGenres.some((item) => item.key === this.state.selectedGenre)
        ? this.state.selectedGenre
        : null;
    const selectedYear =
      this.state.selectedYear &&
      facets.availableYears.some((item) => item.key === this.state.selectedYear)
        ? this.state.selectedYear
        : null;
    this.state = {
      ...this.state,
      ...facets,
      selectedTypeKey: facets.availableTypeTabs.some(
        (item) => item.key === this.state.selectedTypeKey
      )
        ? this.state.selectedTypeKey
        : ALL_KEY,
      selectedGenre,
      selectedYear
    };
    this.state.visibleItems = sortForState(this.state.allItems, this.state);
    this.state = withVisibleCloudItems(this.state);
    const hasFocusedPoster =
      this.state.viewMode === LIBRARY_VIEW_MODE.CLOUD
        ? this.state.visibleCloudItems.some(
            (item) => `cloud:${item.stableKey}` === this.state.lastFocusedPosterKey
          )
        : this.state.visibleItems.some(
            (item) => `${item.type}:${item.id}` === this.state.lastFocusedPosterKey
          );
    if (!hasFocusedPoster) {
      const firstItem =
        this.state.viewMode === LIBRARY_VIEW_MODE.CLOUD
          ? this.state.visibleCloudItems[0] || null
          : this.state.visibleItems[0] || null;
      this.state.lastFocusedPosterKey = firstItem
        ? this.state.viewMode === LIBRARY_VIEW_MODE.CLOUD
          ? `cloud:${firstItem.stableKey}`
          : `${firstItem.type}:${firstItem.id}`
        : null;
      persistedPosterFocusKey = this.state.lastFocusedPosterKey;
    }
    if (options.notify !== false) {
      this.onChange(this.getState(), {
        reason: options.reason || "state"
      });
    }
  }

  getPendingFacetRouteStatePatch(items = []) {
    const pending = this.pendingFacetRouteState;
    if (!pending) {
      return null;
    }
    const validationFacets = buildFacets(items, {
      ...this.state,
      allItems: items,
      selectedGenre: null,
      selectedYear: null
    });
    const patch = {
      selectedGenre:
        pending.selectedGenre &&
        validationFacets.availableGenres.some((item) => item.key === pending.selectedGenre)
          ? pending.selectedGenre
          : null,
      selectedYear:
        pending.selectedYear &&
        validationFacets.availableYears.some((item) => item.key === pending.selectedYear)
          ? pending.selectedYear
          : null
    };
    this.pendingFacetRouteState = null;
    return patch;
  }

  async reload(options = {}) {
    const reloadToken = this.reloadToken + 1;
    this.reloadToken = reloadToken;
    const profileId = String(ProfileManager.getActiveProfileId() || "1");
    const isCurrentProfile = () => String(ProfileManager.getActiveProfileId() || "1") === profileId;
    const preserveOverlay = options.preserveOverlay === true;
    if (!preserveOverlay) {
      this.state = {
        ...this.state,
        isLoading: true
      };
      this.onChange(this.getState());
    }

    const sourceMode = await libraryRepository.getSourceMode();
    if (this.disposed || reloadToken !== this.reloadToken || !isCurrentProfile()) {
      return;
    }
    const localBrowserLibrary = Platform.isBrowser() && sourceMode === LibrarySourceMode.LOCAL;
    let listTabs, allItems, watchedItems, watchProgressItems;
    try {
      [listTabs, allItems, watchedItems, watchProgressItems] = await Promise.all([
        libraryRepository.getListTabs({ sourceMode }),
        libraryRepository.getItems({ hydrate: false, sourceMode }),
        watchedItemsRepository.getAll().catch(() => []),
        localBrowserLibrary ? watchProgressRepository.getAll().catch(() => []) : Promise.resolve([])
      ]);
    } catch (error) {
      if (this.disposed || reloadToken !== this.reloadToken || !isCurrentProfile()) return;
      if (sourceMode !== LibrarySourceMode.MDBLIST) throw error;
      const keepItems = this.state.sourceMode === sourceMode && this.loadedProfileId === profileId;
      const message =
        error?.message || t("library_error_refresh_failed", {}, "Failed to refresh library");
      this.setState({
        sourceMode,
        ...(!keepItems
          ? {
              allItems: [],
              visibleItems: [],
              listTabs: [],
              selectedListKey: null,
              manageSelectedListKey: null,
              showManageDialog: false,
              listEditorState: null,
              showDeleteConfirm: false
            }
          : {}),
        isLoading: false,
        isSyncing: false,
        pendingOperation: false,
        errorMessage: message,
        transientMessage: message
      });
      this.scheduleMessageClear();
      return;
    }
    if (this.disposed || reloadToken !== this.reloadToken || !isCurrentProfile()) {
      return;
    }
    if (localBrowserLibrary) {
      listTabs = localLibraryFilterTabs();
      allItems = withLocalStatusListKeys(allItems, watchedItems, watchProgressItems);
    }

    // Genre and year are metadata-derived. On a history restoration, wait for
    // that metadata before publishing the first content state so the restored
    // filters are never painted as defaults and then applied a second time.
    const waitForPendingFacetMetadata = Boolean(
      this.pendingFacetRouteState?.selectedGenre || this.pendingFacetRouteState?.selectedYear
    );
    if (waitForPendingFacetMetadata) {
      allItems = await libraryRepository.hydrateItems(allItems, {
        shouldContinue: () => !this.disposed && reloadToken === this.reloadToken
      });
      if (this.disposed || reloadToken !== this.reloadToken || !isCurrentProfile()) {
        return;
      }
    }

    const pendingRouteState = this.pendingRouteState;
    const restoredStateApplies = Boolean(pendingRouteState);
    const selectedListCandidate = restoredStateApplies
      ? pendingRouteState.selectedListKey
      : this.state.selectedListKey;
    const persistedListKey = LibraryPreferencesStore.getLastSelectedListKey();
    const persistedSimklStatusKey = LibraryPreferencesStore.getBrowserSimklStatusKey();
    const nextSelectedListKey =
      sourceMode === LibrarySourceMode.LOCAL && Platform.isBrowser()
        ? selectedListCandidate && listTabs.some((item) => item.key === selectedListCandidate)
          ? selectedListCandidate
          : listTabs.some((item) => item.key === persistedListKey)
            ? persistedListKey
            : listTabs[0]?.key || null
        : sourceMode === LibrarySourceMode.MDBLIST
          ? (restoredStateApplies
              ? this.pendingRouteSourceMode === sourceMode
              : this.state.sourceMode === sourceMode && this.loadedProfileId === profileId) &&
            selectedListCandidate &&
            listTabs.some((item) => item.key === selectedListCandidate)
            ? selectedListCandidate
            : Platform.isBrowser() &&
                listTabs.some((item) => item.key === LibraryPreferencesStore.getBrowserMdbListKey())
              ? LibraryPreferencesStore.getBrowserMdbListKey()
              : listTabs[0]?.key || null
          : sourceMode === LibrarySourceMode.TRAKT ||
              (sourceMode === LibrarySourceMode.SIMKL && !Platform.isBrowser())
            ? selectedListCandidate && listTabs.some((item) => item.key === selectedListCandidate)
              ? selectedListCandidate
              : listTabs.some((item) => item.key === persistedListKey)
                ? persistedListKey
                : listTabs[0]?.key || null
            : sourceMode === LibrarySourceMode.SIMKL
              ? selectedListCandidate && listTabs.some((item) => item.key === selectedListCandidate)
                ? selectedListCandidate
                : listTabs.some((item) => item.key === persistedSimklStatusKey)
                  ? persistedSimklStatusKey
                  : null
              : null;

    const availableSortOptions =
      sourceMode === LibrarySourceMode.MDBLIST
        ? LIBRARY_SORT_OPTIONS.map((option) =>
            option.key === LibrarySortOptionKey.DEFAULT
              ? { ...option, labelKey: "library_sort_provider_order", fallback: "Provider Order" }
              : option
          )
        : sourceMode !== LibrarySourceMode.LOCAL
          ? LIBRARY_SORT_OPTIONS
          : LIBRARY_SORT_OPTIONS.filter((option) => option.key !== LibrarySortOptionKey.DEFAULT);
    const restoredSelection = restoredStateApplies
      ? {
          selectedTypeKey: pendingRouteState.selectedTypeKey,
          selectedGenre: pendingRouteState.selectedGenre,
          selectedYear: pendingRouteState.selectedYear,
          selectedWatchedFilter: pendingRouteState.selectedWatchedFilter,
          selectedSortKey: pendingRouteState.selectedSortKey
        }
      : this.state;
    const validationFacets = buildFacets(allItems, {
      ...this.state,
      sourceMode,
      selectedListKey: nextSelectedListKey,
      selectedTypeKey: ALL_KEY,
      selectedGenre: null,
      selectedYear: null
    });
    const selectedTypeKey = validationFacets.availableTypeTabs.some(
      (item) => item.key === restoredSelection.selectedTypeKey
    )
      ? restoredSelection.selectedTypeKey
      : ALL_KEY;
    const selectedGenre =
      restoredSelection.selectedGenre &&
      validationFacets.availableGenres.some((item) => item.key === restoredSelection.selectedGenre)
        ? restoredSelection.selectedGenre
        : null;
    const selectedYear =
      restoredSelection.selectedYear &&
      validationFacets.availableYears.some((item) => item.key === restoredSelection.selectedYear)
        ? restoredSelection.selectedYear
        : null;
    const selectedWatchedFilter = normalizeWatchedFilter(restoredSelection.selectedWatchedFilter);
    const selectedSortKey = availableSortOptions.some(
      (item) => item.key === restoredSelection.selectedSortKey
    )
      ? sourceMode === LibrarySourceMode.MDBLIST &&
        this.state.sourceMode !== sourceMode &&
        !restoredStateApplies
        ? LibrarySortOptionKey.DEFAULT
        : restoredSelection.selectedSortKey
      : sourceMode !== LibrarySourceMode.LOCAL
        ? LibrarySortOptionKey.DEFAULT
        : LibrarySortOptionKey.ADDED_DESC;
    const facets = buildFacets(allItems, {
      ...this.state,
      sourceMode,
      selectedListKey: nextSelectedListKey,
      selectedTypeKey,
      selectedGenre,
      selectedYear
    });
    const manageSelectedListKey =
      this.state.manageSelectedListKey &&
      listTabs.some(
        (item) => item.key === this.state.manageSelectedListKey && isManageablePersonalList(item)
      )
        ? this.state.manageSelectedListKey
        : listTabs.find(isManageablePersonalList)?.key || null;

    this.state = {
      ...this.state,
      sourceMode,
      ...(this.state.sourceMode !== sourceMode
        ? {
            showManageDialog: false,
            listEditorState: null,
            showDeleteConfirm: false,
            pendingOperation: false
          }
        : {}),
      allItems,
      listTabs,
      availableTypeTabs: facets.availableTypeTabs,
      availableGenres: facets.availableGenres,
      availableYears: facets.availableYears,
      availableSortOptions,
      selectedListKey: nextSelectedListKey,
      selectedTypeKey,
      selectedGenre,
      selectedYear,
      selectedWatchedFilter,
      selectedSortKey,
      manageSelectedListKey,
      isNuvioAccount: sourceMode === LibrarySourceMode.LOCAL && AuthManager.isAuthenticated,
      isTraktAuthenticated: sourceMode === LibrarySourceMode.TRAKT,
      isSimklAuthenticated: sourceMode === LibrarySourceMode.SIMKL,
      watchedTitleIds: buildWatchedTitleIdSet(watchedItems),
      isLoading: false,
      isSyncing: false,
      expandedPicker: preserveOverlay ? this.state.expandedPicker : null,
      pickerFocusIndex: 0
    };
    this.loadedProfileId = profileId;
    this.pendingRouteState = null;
    if (waitForPendingFacetMetadata) {
      this.pendingFacetRouteState = null;
    }
    this.state.visibleItems = sortForState(this.state.allItems, this.state);
    this.onChange(this.getState());
    this.ensureViewModeAvailable();

    if (waitForPendingFacetMetadata) {
      return;
    }

    let hydrationChanged = false;
    void libraryRepository
      .hydrateItems(allItems, {
        shouldContinue: () => !this.disposed && reloadToken === this.reloadToken,
        onBatch: (enrichedItems) => {
          if (this.disposed || reloadToken !== this.reloadToken) {
            return;
          }
          hydrationChanged = true;
          this.setState({ allItems: enrichedItems }, { notify: false });
        }
      })
      .then((enrichedItems) => {
        if (this.disposed || reloadToken !== this.reloadToken) {
          return;
        }
        const pendingFacetPatch = this.getPendingFacetRouteStatePatch(enrichedItems);
        if (hydrationChanged || pendingFacetPatch) {
          this.setState(
            { allItems: enrichedItems, ...(pendingFacetPatch || {}) },
            { reason: "metadataHydration" }
          );
        }
      })
      .catch((error) => {
        if (!this.disposed && reloadToken === this.reloadToken) {
          console.warn("Library metadata enrichment failed", error);
        }
      });
  }

  getSourceLabel() {
    if (this.state.viewMode === LIBRARY_VIEW_MODE.CLOUD) {
      return t("library_source_cloud", {}, "CLOUD").toUpperCase();
    }
    if (this.state.sourceMode === LibrarySourceMode.TRAKT) {
      return t("library_source_trakt", {}, "TRAKT");
    }
    if (this.state.sourceMode === LibrarySourceMode.SIMKL) {
      return "SIMKL";
    }
    if (this.state.sourceMode === LibrarySourceMode.MDBLIST) {
      return "MDBLIST";
    }
    if (this.state.isNuvioAccount) {
      return t("library_source_nuvio", {}, "NUVIO");
    }
    return t("library_source_local", {}, "LOCAL");
  }

  getSelectedTypeLabel() {
    const label =
      this.state.availableTypeTabs.find((item) => item.key === this.state.selectedTypeKey)?.label ||
      t("library_type_all", {}, "All");
    return stripCountSuffix(label);
  }

  getSelectedSortLabel() {
    return (
      optionLabel(
        this.state.availableSortOptions.find((item) => item.key === this.state.selectedSortKey)
      ) || t("library_sort_added_desc", {}, "Added ↓")
    );
  }

  getSelectedListLabel() {
    if (
      Platform.isBrowser() &&
      this.state.sourceMode === LibrarySourceMode.SIMKL &&
      !this.state.selectedListKey
    ) {
      return t("library_type_all", {}, "All");
    }
    return (
      this.state.listTabs.find((item) => item.key === this.state.selectedListKey)?.title || "Select"
    );
  }

  getSelectedGenreLabel() {
    return this.state.selectedGenre || t("library_type_all", {}, "All");
  }

  getSelectedYearLabel() {
    return this.state.selectedYear || t("library_type_all", {}, "All");
  }

  getSelectedWatchedLabel() {
    return (
      this.getPickerOptions("watched").find(
        (option) => option.value === this.state.selectedWatchedFilter
      )?.label || t("library_watched_filter_all", {}, "All")
    );
  }

  getEmptyStateTitle() {
    const selectedTypeLabel = typeLabelForEmptyState(this.state.selectedTypeKey);
    if (this.state.sourceMode === LibrarySourceMode.TRAKT && !this.state.isTraktAuthenticated) {
      return t("library_empty_trakt_not_auth_title", {}, "Trakt not connected");
    }
    if (this.state.sourceMode === LibrarySourceMode.TRAKT) {
      return t(
        "library_empty_trakt_title",
        [selectedTypeLabel],
        `No ${selectedTypeLabel} in this list`
      );
    }
    if (this.state.sourceMode === LibrarySourceMode.SIMKL) {
      return t(
        "library_empty_simkl_title",
        [selectedTypeLabel],
        `No ${selectedTypeLabel} in this Simkl status`
      );
    }
    return t("library_empty_local_title", [selectedTypeLabel], `No ${selectedTypeLabel} yet`);
  }

  getEmptyStateSubtitle() {
    if (this.state.sourceMode === LibrarySourceMode.TRAKT && !this.state.isTraktAuthenticated) {
      return t(
        "library_empty_trakt_not_auth_subtitle",
        {},
        "Connect your Trakt account in Settings to view your Trakt library"
      );
    }
    if (this.state.sourceMode === LibrarySourceMode.TRAKT) {
      return t(
        "library_empty_trakt_subtitle",
        {},
        "Use + in details to add items to watchlist or lists"
      );
    }
    if (this.state.sourceMode === LibrarySourceMode.SIMKL) {
      return t(
        "library_empty_simkl_subtitle",
        {},
        "Use + in details to move items between Simkl statuses"
      );
    }
    return t("library_empty_local_subtitle", {}, "Start saving your favorites to see them here");
  }

  getPickerOptions(picker) {
    if (picker === "cloud_provider") {
      return [
        { value: ALL_KEY, label: t("cloud_library_provider_all", {}, "All") },
        ...this.state.availableCloudProviders.map((item) => ({
          value: item.key,
          label: `${item.label} (${item.count})`
        }))
      ];
    }
    if (picker === "cloud_type") {
      return [
        { value: ALL_KEY, label: t("cloud_library_type_all", {}, "All") },
        ...this.state.availableCloudTypes.map((item) => ({
          value: item.key,
          label: `${item.label} (${item.count})`
        }))
      ];
    }
    if (picker === "cloud_library") {
      return [
        { value: ALL_KEY, label: t("cloud_library_library_all", {}, "All") },
        ...this.state.availableCloudLibraries.map((item) => ({
          value: item.id,
          label: item.name
        }))
      ];
    }
    if (picker === "server") {
      return [
        { value: ALL_KEY, label: t("servers_all", {}, "All") },
        ...this.state.mediaServers.map((server) => ({ value: server.id, label: server.name }))
      ];
    }
    if (picker === "server_type") {
      const kinds = new Set(
        this.state.mediaServers.flatMap((server) => this.serverTypesFor(server))
      );
      const labels = {
        movie: t("servers_type_movies", {}, "Movies"),
        series: t("servers_type_shows", {}, "Shows")
      };
      return [
        { value: ALL_KEY, label: t("servers_all", {}, "All") },
        ...["movie", "series"]
          .filter((kind) => kinds.has(kind))
          .map((kind) => ({ value: kind, label: labels[kind] }))
      ];
    }
    if (picker === "list") {
      if (Platform.isBrowser() && this.state.sourceMode === LibrarySourceMode.SIMKL) {
        return [
          { value: ALL_KEY, label: t("library_type_all", {}, "All") },
          ...this.state.listTabs.map((item) => ({ value: item.key, label: item.title }))
        ];
      }
      return this.state.listTabs.map((item) => ({ value: item.key, label: item.title }));
    }
    if (picker === "type") {
      return this.state.availableTypeTabs.map((item) => ({ value: item.key, label: item.label }));
    }
    if (picker === "sort") {
      return this.state.availableSortOptions.map((item) => ({
        value: item.key,
        label: optionLabel(item)
      }));
    }
    if (picker === "genre") {
      return [
        { value: ALL_KEY, label: t("library_type_all", {}, "All") },
        ...this.state.availableGenres.map((item) => ({
          value: item.key,
          label: `${item.label} (${item.count})`
        }))
      ];
    }
    if (picker === "year") {
      return [
        { value: ALL_KEY, label: t("library_type_all", {}, "All") },
        ...this.state.availableYears.map((item) => ({
          value: item.key,
          label: `${item.label} (${item.count})`
        }))
      ];
    }
    if (picker === "watched") {
      return [
        {
          value: LIBRARY_WATCHED_FILTER.ALL,
          label: t("library_watched_filter_all", {}, "All")
        },
        {
          value: LIBRARY_WATCHED_FILTER.WATCHED,
          label: t("library_watched_filter_watched", {}, "Watched")
        },
        {
          value: LIBRARY_WATCHED_FILTER.UNWATCHED,
          label: t("library_watched_filter_unwatched", {}, "Unwatched")
        }
      ];
    }
    return [];
  }

  togglePicker(picker) {
    const nextExpanded = this.state.expandedPicker === picker ? null : picker;
    const options = this.getPickerOptions(picker);
    let pickerFocusIndex = 0;
    if (nextExpanded) {
      const currentValue =
        picker === "cloud_provider"
          ? this.state.selectedCloudProviderId || ALL_KEY
          : picker === "cloud_type"
            ? this.state.selectedCloudType || ALL_KEY
            : picker === "cloud_library"
              ? this.state.selectedCloudLibraryId || ALL_KEY
              : picker === "server"
                ? this.state.selectedServerId || ALL_KEY
                : picker === "server_type"
                  ? this.state.selectedServerType || ALL_KEY
                  : picker === "list"
                    ? this.state.selectedListKey || ALL_KEY
                    : picker === "type"
                      ? this.state.selectedTypeKey
                      : picker === "genre"
                        ? this.state.selectedGenre || ALL_KEY
                        : picker === "year"
                          ? this.state.selectedYear || ALL_KEY
                          : picker === "watched"
                            ? this.state.selectedWatchedFilter
                            : this.state.selectedSortKey;
      const optionIndex = Math.max(
        0,
        options.findIndex((item) => item.value === currentValue)
      );
      pickerFocusIndex = optionIndex;
    }
    this.setState({
      expandedPicker: nextExpanded,
      pickerFocusIndex
    });
  }

  closePicker() {
    if (!this.state.expandedPicker) {
      return false;
    }
    this.setState({
      expandedPicker: null,
      pickerFocusIndex: 0
    });
    return true;
  }

  movePickerFocus(direction, config = {}) {
    const pickerOptions = this.getPickerOptions(this.state.expandedPicker);
    if (!pickerOptions.length) {
      return;
    }
    const delta = direction === "up" ? -1 : 1;
    const nextIndex = Math.max(
      0,
      Math.min(pickerOptions.length - 1, Number(this.state.pickerFocusIndex || 0) + delta)
    );
    if (config.silent === true) {
      this.state.pickerFocusIndex = nextIndex;
      return;
    }
    this.setState({ pickerFocusIndex: nextIndex });
  }

  selectOpenPickerOption() {
    const picker = this.state.expandedPicker;
    if (!picker) {
      return;
    }
    const options = this.getPickerOptions(picker);
    const option = options[Number(this.state.pickerFocusIndex || 0)];
    if (!option) {
      return;
    }
    if (picker === "cloud_provider") {
      this.selectCloudProvider(option.value === ALL_KEY ? null : option.value);
      return;
    }
    if (picker === "cloud_type") {
      this.selectCloudType(option.value === ALL_KEY ? null : option.value);
      return;
    }
    if (picker === "cloud_library") {
      this.selectCloudLibrary(option.value);
      return;
    }
    if (picker === "server") {
      void this.selectServer(option.value === ALL_KEY ? null : option.value);
      return;
    }
    if (picker === "server_type") {
      void this.selectServerType(option.value === ALL_KEY ? null : option.value);
      return;
    }
    if (picker === "list") {
      this.selectList(
        this.state.sourceMode === LibrarySourceMode.SIMKL && option.value === ALL_KEY
          ? null
          : option.value
      );
      return;
    }
    if (picker === "type") {
      this.selectType(option.value);
      return;
    }
    if (picker === "sort") {
      this.selectSort(option.value);
      return;
    }
    if (picker === "genre") {
      this.selectGenre(option.value === ALL_KEY ? null : option.value);
      return;
    }
    if (picker === "year") {
      this.selectYear(option.value === ALL_KEY ? null : option.value);
    }
    if (picker === "watched") {
      this.selectWatchedFilter(option.value);
    }
  }

  async selectViewMode(mode) {
    const requested =
      mode === LIBRARY_VIEW_MODE.CLOUD
        ? LIBRARY_VIEW_MODE.CLOUD
        : mode === LIBRARY_VIEW_MODE.SERVERS
          ? LIBRARY_VIEW_MODE.SERVERS
          : LIBRARY_VIEW_MODE.SAVED;
    const normalized = this.availableViewModes().includes(requested)
      ? requested
      : LIBRARY_VIEW_MODE.SAVED;
    persistedLibraryViewMode = normalized;
    this.setState({
      viewMode: normalized,
      expandedPicker: null,
      cloudFilePickerItem: null,
      ...(normalized === LIBRARY_VIEW_MODE.SERVERS
        ? {}
        : { serverItems: [], serverItemsLoading: false, serverItemsError: "" })
    });
    if (normalized === LIBRARY_VIEW_MODE.CLOUD && !this.state.cloudLibrary.isLoaded) {
      await this.refreshCloudLibrary();
    }
    if (normalized === LIBRARY_VIEW_MODE.SERVERS) {
      await this.refreshServerConnections();
    }
  }

  // Servers are catalog sources, not transfer files. One dropdown chooses the
  // connection, the other the kind; both default to All.
  async refreshServerConnections() {
    const servers = MediaConnectionsStore.get().servers.filter(({ enabled }) => enabled !== false);
    const mediaServers = await serverLibraryGroups(servers);
    if (this.disposed) return false;
    const serverId = mediaServers.some(({ id }) => id === this.state.selectedServerId)
      ? this.state.selectedServerId
      : null;
    const type = ["movie", "series"].includes(this.state.selectedServerType)
      ? this.state.selectedServerType
      : null;
    this.setState({
      mediaServers,
      mediaServersLoaded: true,
      selectedServerId: serverId,
      selectedServerType: type,
      serverItems: [],
      serverItemsError: ""
    });
    return this.loadServerTitles(serverId, type);
  }

  // Library names are the person's own ("Films", "Kids"); the dropdown asks for
  // the kind, which is what decides the catalog query.
  serverTypesFor(server) {
    const kinds = new Set((server?.libraries || []).map(({ kind }) => kind));
    const types = [];
    if (kinds.has("movie") || kinds.has("mixed")) types.push("movie");
    if (kinds.has("series") || kinds.has("mixed")) types.push("series");
    return types;
  }

  async selectServer(serverId) {
    const id = this.state.mediaServers.some(({ id }) => id === serverId) ? serverId : null;
    this.setState({ selectedServerId: id, serverItems: [], serverItemsError: "" });
    return this.loadServerTitles(id, this.state.selectedServerType || null);
  }

  async selectServerType(type) {
    const kind = ["movie", "series"].includes(type) ? type : null;
    const serverId = String(this.state.selectedServerId || "");
    this.setState({ selectedServerType: kind, serverItems: [], serverItemsError: "" });
    return this.loadServerTitles(serverId || null, kind);
  }

  async loadServerTitles(serverId = null, type = null) {
    const servers = serverId
      ? this.state.mediaServers.filter(({ id }) => id === serverId)
      : this.state.mediaServers;
    const scopes = servers.flatMap((server) =>
      (server.libraries || [])
        .filter(({ kind }) => (type ? kind === type || kind === "mixed" : kind !== "collection"))
        .map((library) => ({ server, library }))
    );
    if (!scopes.length) {
      this.setState({ serverItems: [], serverItemsLoading: false });
      return false;
    }
    this.setState({ serverItemsLoading: true, serverItemsError: "" });
    try {
      const items = [];
      const seen = new Set();
      for (const { server, library } of scopes) {
        let skip = 0;
        for (;;) {
          const result = await loadMediaCatalog({
            addonBaseUrl: `nuvio-server://${encodeURIComponent(server.id)}`,
            addonId: server.id,
            addonName: server.name,
            catalogId: `library-${library.id}`,
            catalogName: library.name,
            type: library.kind === "mixed" && type ? type : library.kind,
            skip,
            extraArgs: {}
          });
          if (this.disposed) return false;
          const page = (Array.isArray(result?.items) ? result.items : []).filter(
            (item) => !type || library.kind !== "mixed" || item.type === type
          );
          for (const item of page) {
            if (!item?.id || seen.has(item.id)) continue;
            seen.add(item.id);
            items.push(item);
          }
          if (result?.hasMore !== true || !page.length || items.length >= 1000) break;
          skip += Array.isArray(result?.items) ? result.items.length : page.length;
        }
      }
      this.setState({ serverItems: items, serverItemsLoading: false });
      return true;
    } catch (error) {
      if (this.disposed) return false;
      this.setState({
        serverItemsLoading: false,
        serverItemsError:
          String(error?.message || "") ||
          t("servers_failure_unreachable", {}, "Could not reach this library.")
      });
      return false;
    }
  }

  async refreshCloudLibrary() {
    if (this.state.cloudLibrary.isRefreshing) return false;
    this.setState({
      cloudLibrary: { ...this.state.cloudLibrary, isRefreshing: true },
      cloudFilePickerItem: null
    });
    try {
      const cloudLibrary = await cloudLibraryRepository.refresh();
      if (this.disposed) return false;
      this.cloudSettingsSignature = cloudLibrarySettingsSignature();
      this.setState({ cloudLibrary });
      return true;
    } catch (error) {
      if (this.disposed) return false;
      this.setTransientMessage(
        String(error?.message || "") ||
          t("cloud_library_load_failed", { provider: "" }, "Could not load cloud library")
      );
      this.setState({
        cloudLibrary: { ...this.state.cloudLibrary, isLoaded: true, isRefreshing: false }
      });
      return false;
    }
  }

  async refreshCloudLibraryIfSettingsChanged() {
    if (this.state.viewMode !== LIBRARY_VIEW_MODE.CLOUD) return false;
    const signature = cloudLibrarySettingsSignature();
    if (signature === this.cloudSettingsSignature) return false;
    this.cloudSettingsSignature = signature;
    return this.refreshCloudLibrary();
  }

  selectCloudProvider(providerId) {
    this.setState({
      selectedCloudProviderId: providerId,
      selectedCloudLibraryId: null,
      expandedPicker: null
    });
  }

  selectCloudType(type) {
    this.setState({ selectedCloudType: type, expandedPicker: null });
  }

  selectCloudLibrary(libraryId) {
    this.setState({
      selectedCloudLibraryId: libraryId && libraryId !== ALL_KEY ? libraryId : null,
      expandedPicker: null
    });
  }

  setCloudSearchQuery(query, options) {
    this.setState({ cloudSearchQuery: String(query || "") }, options);
  }

  openCloudFilePicker(item) {
    this.setState({ cloudFilePickerItem: item || null, resolvingCloudFileKey: null });
  }

  closeCloudFilePicker() {
    if (!this.state.cloudFilePickerItem) return false;
    this.setState({ cloudFilePickerItem: null, resolvingCloudFileKey: null });
    return true;
  }

  cloudItemByKey(stableKey) {
    return this.state.visibleCloudItems.find((item) => item.stableKey === stableKey) || null;
  }

  async resolveCloudPlayback(item, file) {
    if (!item || !file) return null;
    const resolveKey = `${item.stableKey}:${file.stableKey}`;
    if (this.state.resolvingCloudFileKey === resolveKey) return null;
    const request = (this.cloudPlaybackRequest = {});
    const current = () =>
      !this.disposed &&
      request === this.cloudPlaybackRequest &&
      this.state.resolvingCloudFileKey === resolveKey;
    this.setState({ resolvingCloudFileKey: resolveKey });
    try {
      const result = await cloudLibraryRepository.resolvePlayback(item, file);
      if (!current()) return null;
      this.setState({ resolvingCloudFileKey: null });
      if (result?.status === "success") return result;
      const fallback =
        result?.status === "missingCredentials"
          ? t("cloud_library_connect_message", {}, "Connect a cloud account in Settings.")
          : result?.status === "notPlayable"
            ? t("cloud_library_no_playable_files", {}, "No playable files")
            : result?.status === "disabled"
              ? t("cloud_library_error_disabled", {}, "Cloud library is disabled.")
              : t("cloud_library_play_failed", {}, "Could not play this cloud file.");
      this.setTransientMessage(result?.message || fallback);
      return null;
    } catch (error) {
      if (current()) {
        this.setState({ resolvingCloudFileKey: null });
        this.setTransientMessage(
          String(error?.message || "") ||
            t("cloud_library_play_failed", {}, "Could not play this cloud file.")
        );
      }
      return null;
    }
  }

  playableFilesForCloudItem(item) {
    return playableCloudFiles(item);
  }

  selectList(key) {
    if (Platform.isBrowser() && this.state.sourceMode === LibrarySourceMode.SIMKL) {
      const selectedListKey = String(key || "").trim() || null;
      LibraryPreferencesStore.setBrowserSimklStatusKey(selectedListKey);
      this.setState({
        selectedListKey,
        expandedPicker: null,
        pickerFocusIndex: 0
      });
      return;
    }
    if (Platform.isBrowser() && this.state.sourceMode === LibrarySourceMode.LOCAL) {
      LibraryPreferencesStore.setLastSelectedListKey(key);
      this.setState({
        selectedListKey: key,
        expandedPicker: null,
        pickerFocusIndex: 0
      });
      return;
    }
    if (this.state.sourceMode === LibrarySourceMode.MDBLIST) {
      if (Platform.isBrowser()) LibraryPreferencesStore.setBrowserMdbListKey(key);
    } else {
      LibraryPreferencesStore.setLastSelectedListKey(key);
    }
    this.setState({
      selectedListKey: key,
      selectedTypeKey: ALL_KEY,
      expandedPicker: null,
      pickerFocusIndex: 0
    });
  }

  selectType(key) {
    this.setState({
      selectedTypeKey: key,
      expandedPicker: null,
      pickerFocusIndex: 0
    });
  }

  selectGenre(key) {
    this.setState({
      selectedGenre: key || null,
      expandedPicker: null,
      pickerFocusIndex: 0
    });
  }

  selectYear(key) {
    this.setState({
      selectedYear: key || null,
      expandedPicker: null,
      pickerFocusIndex: 0
    });
  }

  selectWatchedFilter(key) {
    this.setState({
      selectedWatchedFilter: normalizeWatchedFilter(key),
      expandedPicker: null,
      pickerFocusIndex: 0
    });
  }

  selectPresentationMode(mode) {
    if (!Platform.isBrowser()) return;
    const presentationMode =
      mode === LIBRARY_PRESENTATION_MODE.GROUPED
        ? LIBRARY_PRESENTATION_MODE.GROUPED
        : LIBRARY_PRESENTATION_MODE.FLAT;
    LibraryPreferencesStore.setBrowserPresentationMode(presentationMode);
    this.setState({ presentationMode, expandedPicker: null });
  }

  getGroupedItems() {
    if (this.state.sourceMode !== LibrarySourceMode.SIMKL) return [];
    const definitions = SimklSyncService.statusDefinitions || [];
    return SIMKL_GROUP_STATUS_ORDER.map((status) =>
      definitions.find((definition) => definition.status === status)
    )
      .filter(Boolean)
      .map((definition) => ({
        key: definition.key,
        title: definition.title,
        items: this.state.visibleItems.filter((item) => item.listKeys?.includes(definition.key))
      }))
      .filter((group) => group.items.length);
  }

  hasActiveFilters() {
    const state = this.state;
    const localStatusFilter =
      state.sourceMode === LibrarySourceMode.LOCAL &&
      state.selectedListKey &&
      state.selectedListKey !== LOCAL_LIBRARY_ALL_KEY;
    const simklStatusFilter =
      Platform.isBrowser() &&
      state.sourceMode === LibrarySourceMode.SIMKL &&
      Boolean(state.selectedListKey);
    const mdbListFilter =
      state.sourceMode === LibrarySourceMode.MDBLIST &&
      Boolean(state.selectedListKey && state.selectedListKey !== "watchlist");
    return (
      state.selectedTypeKey !== ALL_KEY ||
      Boolean(state.selectedGenre) ||
      Boolean(state.selectedYear) ||
      state.selectedWatchedFilter !== LIBRARY_WATCHED_FILTER.ALL ||
      Boolean(localStatusFilter) ||
      Boolean(simklStatusFilter) ||
      mdbListFilter
    );
  }

  clearFilters() {
    if (!this.hasActiveFilters()) {
      return false;
    }
    const patch = {
      selectedTypeKey: ALL_KEY,
      selectedGenre: null,
      selectedYear: null,
      selectedWatchedFilter: LIBRARY_WATCHED_FILTER.ALL,
      expandedPicker: null,
      pickerFocusIndex: 0
    };
    if (Platform.isBrowser() && this.state.sourceMode === LibrarySourceMode.LOCAL) {
      patch.selectedListKey = LOCAL_LIBRARY_ALL_KEY;
      LibraryPreferencesStore.setLastSelectedListKey(LOCAL_LIBRARY_ALL_KEY);
    }
    if (Platform.isBrowser() && this.state.sourceMode === LibrarySourceMode.SIMKL) {
      patch.selectedListKey = null;
      LibraryPreferencesStore.setBrowserSimklStatusKey(null);
    }
    if (this.state.sourceMode === LibrarySourceMode.MDBLIST) {
      patch.selectedListKey = this.state.listTabs.find((tab) => tab.key === "watchlist")?.key || null;
      if (Platform.isBrowser()) LibraryPreferencesStore.setBrowserMdbListKey(patch.selectedListKey);
    }
    this.setState(patch);
    return true;
  }

  selectSort(key) {
    this.state = {
      ...this.state,
      selectedSortKey: key,
      expandedPicker: null,
      pickerFocusIndex: 0
    };
    this.state.visibleItems = sortForState(this.state.allItems, this.state);
    const firstItem = this.state.visibleItems[0] || null;
    this.state.lastFocusedPosterKey = firstItem ? `${firstItem.type}:${firstItem.id}` : null;
    persistedPosterFocusKey = this.state.lastFocusedPosterKey;
    this.onChange(this.getState());
  }

  setFocusedPosterKey(key) {
    this.state.lastFocusedPosterKey = key || null;
    persistedPosterFocusKey = this.state.lastFocusedPosterKey;
  }

  openManageLists() {
    this.setState({
      showManageDialog: true,
      errorMessage: null,
      expandedPicker: null,
      manageSelectedListKey:
        this.state.manageSelectedListKey ||
        this.state.listTabs.find(isManageablePersonalList)?.key ||
        null
    });
  }

  closeManageLists() {
    this.setState({
      showManageDialog: false,
      listEditorState: null,
      showDeleteConfirm: false,
      errorMessage: null
    });
  }

  selectManageList(key) {
    this.setState({
      manageSelectedListKey: key
    });
  }

  startCreateList() {
    this.setState({
      listEditorState: {
        mode: "create",
        listId: null,
        name: "",
        description: "",
        privacy: LibraryListPrivacy.PRIVATE
      },
      errorMessage: null
    });
  }

  startEditList() {
    const selected = this.state.listTabs.find(
      (item) => item.key === this.state.manageSelectedListKey && isManageablePersonalList(item)
    );
    if (!selected) {
      return;
    }
    this.setState({
      listEditorState: {
        mode: "edit",
        listId:
          this.state.sourceMode === LibrarySourceMode.MDBLIST
            ? selected.key
            : selected.traktListId || selected.key.replace("personal:", ""),
        name: selected.title,
        description: selected.description || "",
        privacy: selected.privacy || LibraryListPrivacy.PRIVATE
      },
      errorMessage: null
    });
  }

  updateEditorField(field, value, options = {}) {
    if (!this.state.listEditorState) {
      return;
    }
    this.state.listEditorState = {
      ...this.state.listEditorState,
      [field]: value
    };
    if (options.silent === true) {
      return;
    }
    this.onChange(this.getState());
  }

  closeEditor() {
    this.setState({
      listEditorState: null
    });
  }

  promptDeleteList() {
    this.setState({
      showDeleteConfirm: true
    });
  }

  closeDeleteConfirm() {
    this.setState({
      showDeleteConfirm: false
    });
  }

  async submitEditor() {
    const editor = this.state.listEditorState;
    if (!editor) {
      return;
    }
    const name = String(editor.name || "").trim();
    if (!name) {
      this.setError("List name is required");
      return;
    }

    const sourceMode = this.state.sourceMode;
    const profileId = String(ProfileManager.getActiveProfileId() || "1");
    const isCurrent = () =>
      String(ProfileManager.getActiveProfileId() || "1") === profileId &&
      this.state.sourceMode === sourceMode &&
      !this.disposed;
    this.setState({ pendingOperation: true, errorMessage: null });
    try {
      if (editor.mode === "create") {
        const newKey = await libraryRepository.createPersonalList(
          name,
          editor.description.trim() || null,
          editor.privacy,
          { sourceMode }
        );
        if (!isCurrent()) return;
        this.setTransientMessage("List created");
        await this.reload({ preserveOverlay: true });
        if (!isCurrent()) return;
        this.setState({
          pendingOperation: false,
          listEditorState: null,
          manageSelectedListKey: newKey
        });
      } else {
        await libraryRepository.updatePersonalList(
          editor.listId,
          name,
          editor.description.trim() || null,
          editor.privacy,
          { sourceMode }
        );
        if (!isCurrent()) return;
        this.setTransientMessage("List updated");
        await this.reload({ preserveOverlay: true });
        if (!isCurrent()) return;
        this.setState({
          pendingOperation: false,
          listEditorState: null
        });
      }
    } catch (error) {
      if (!isCurrent()) return;
      this.setState({ pendingOperation: false });
      this.setError(error?.message || "Failed to save list");
    }
  }

  async deleteSelectedList() {
    const selected = this.state.listTabs.find(
      (item) => item.key === this.state.manageSelectedListKey && isManageablePersonalList(item)
    );
    if (!selected) {
      return;
    }
    this.setState({ pendingOperation: true, errorMessage: null });
    const sourceMode = this.state.sourceMode;
    const profileId = String(ProfileManager.getActiveProfileId() || "1");
    const isCurrent = () =>
      String(ProfileManager.getActiveProfileId() || "1") === profileId &&
      this.state.sourceMode === sourceMode &&
      !this.disposed;
    try {
      await libraryRepository.deletePersonalList(
        sourceMode === LibrarySourceMode.MDBLIST
          ? selected.key
          : selected.traktListId || selected.key.replace("personal:", ""),
        { sourceMode }
      );
      if (!isCurrent()) return;
      this.setTransientMessage("List deleted");
      await this.reload({ preserveOverlay: true });
      if (!isCurrent()) return;
      this.setState({
        pendingOperation: false,
        showDeleteConfirm: false
      });
    } catch (error) {
      if (!isCurrent()) return;
      this.setState({ pendingOperation: false });
      this.setError(error?.message || "Failed to delete list");
    }
  }

  async moveSelectedList(direction) {
    if (this.state.sourceMode !== LibrarySourceMode.TRAKT) return;
    const personalTabs = this.state.listTabs.filter(isManageablePersonalList);
    const currentIndex = personalTabs.findIndex(
      (item) => item.key === this.state.manageSelectedListKey
    );
    if (currentIndex < 0) {
      return;
    }
    const nextIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
    if (nextIndex < 0 || nextIndex >= personalTabs.length) {
      return;
    }
    const reordered = [...personalTabs];
    const [selected] = reordered.splice(currentIndex, 1);
    reordered.splice(nextIndex, 0, selected);

    this.setState({ pendingOperation: true, errorMessage: null });
    try {
      await libraryRepository.reorderPersonalLists(
        reordered.map((item) => item.traktListId || item.key.replace("personal:", ""))
      );
      this.setTransientMessage("List order updated");
      await this.reload({ preserveOverlay: true });
      this.setState({
        pendingOperation: false,
        manageSelectedListKey: selected.key
      });
    } catch (error) {
      this.setState({ pendingOperation: false });
      this.setError(error?.message || "Failed to reorder lists");
    }
  }

  async refreshNow() {
    const startedAt = Date.now();
    const sourceMode = this.state.sourceMode;
    const profileId = String(ProfileManager.getActiveProfileId() || "1");
    const isCurrent = () =>
      String(ProfileManager.getActiveProfileId() || "1") === profileId &&
      this.state.sourceMode === sourceMode &&
      !this.disposed;
    this.setState({ isSyncing: true, errorMessage: null });
    try {
      await allowLoadingFrame();
      if (!isCurrent()) return;
      const refreshed = await libraryRepository.refreshNow({
        sourceMode,
        throwOnError: sourceMode === LibrarySourceMode.MDBLIST
      });
      if (!isCurrent()) return;
      if (sourceMode === LibrarySourceMode.MDBLIST && !refreshed) {
        throw new Error(t("library_error_refresh_failed", {}, "Failed to refresh library"));
      }
      const elapsed = Date.now() - startedAt;
      if (elapsed < SYNC_LOADING_MIN_MS) {
        await delay(SYNC_LOADING_MIN_MS - elapsed);
      }
      if (!isCurrent()) return;
      await this.reload({ preserveOverlay: true });
      if (!isCurrent()) return;
      this.setTransientMessage(t("library_message_synced", {}, "Library synced"));
      this.setState({ isSyncing: false });
    } catch (error) {
      if (!isCurrent()) return;
      this.setState({ isSyncing: false });
      this.setError(
        error?.message || t("library_error_refresh_failed", {}, "Failed to refresh library")
      );
    }
  }

  setError(message) {
    this.setState({
      errorMessage: message,
      transientMessage: message
    });
    this.scheduleMessageClear();
  }

  setTransientMessage(message) {
    this.setState({
      transientMessage: message,
      errorMessage: null
    });
    this.scheduleMessageClear();
  }

  clearTransientMessage() {
    this.setState({
      transientMessage: null
    });
  }

  scheduleMessageClear() {
    if (this.messageTimer) {
      clearTimeout(this.messageTimer);
    }
    this.messageTimer = setTimeout(() => {
      this.messageTimer = null;
      this.clearTransientMessage();
    }, MESSAGE_CLEAR_MS);
  }
}
