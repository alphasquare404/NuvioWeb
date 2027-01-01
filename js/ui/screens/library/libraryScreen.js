import { Router } from "../../navigation/router.js";
import { CalendarScreen } from "../calendar/calendarScreen.js";
import {
  MediaConnectionsStore,
  hasConfiguredMediaServer
} from "../../../core/media/mediaConnections.js";
import { ProfileManager } from "../../../core/profile/profileManager.js";
import { ensureSpatialFocusVisible, ScreenUtils } from "../../navigation/screen.js";
import {
  getBrowserVerticalScrollOwner,
  getBrowserVerticalScrollTop,
  setBrowserVerticalScrollTop
} from "../../navigation/browserScrollPosition.js";
import { Environment } from "../../../platform/environment.js";
import { Platform } from "../../../platform/index.js";
import { isBrowserOfflineNow } from "../../../core/offline/browserOnlineState.js";
import {
  LayoutPreferences,
  normalizeCatalogCardOrientation,
  shouldDrawCardLandscape
} from "../../../data/local/layoutPreferences.js";
import { I18n } from "../../../i18n/index.js";
import { CloudLibraryPlaybackSessionStore } from "../../../data/local/cloudLibraryPlaybackStore.js";
import { hasCloudLibraryConfiguration } from "../../../data/repository/cloudLibraryRepository.js";
import {
  LibraryController,
  isManageablePersonalList,
  LIBRARY_PRIVACY_OPTIONS,
  LIBRARY_PRESENTATION_MODE,
  LIBRARY_VIEW_MODE
} from "./libraryController.js";
import { renderContentFilterPicker } from "../../components/filterPicker.js";
import {
  DOWNLOADED_LIBRARY_TYPE_OPTIONS,
  filterDownloadedLibraryItems,
  normalizeDownloadedLibraryType
} from "./downloadedLibraryFilter.js";
import {
  PosterOptionsDialogController,
  posterItemFromNode
} from "../../components/posterOptionsMenu.js";
import { isTitleItemWatched, renderTitleWatchedBadge } from "../../components/watchedTitleBadge.js";
import { mediaServerCollectionRoute } from "../../components/mediaServerCollectionRoute.js";
import { openLibraryFilterMenu } from "../../components/libraryFilterMenu.js";
import {
  activateLegacySidebarAction,
  bindRootSidebarEvents,
  getRootSidebarNodes,
  getRootSidebarSelectedNode,
  getSidebarProfileState,
  focusWithoutAutoScroll,
  isSelectedSidebarAction,
  isRootSidebarNode,
  renderRootSidebar,
  setModernSidebarExpanded,
  setModernSidebarPillIconOnly,
  setLegacySidebarExpanded
} from "../../components/sidebarNavigation.js";
import {
  bindDesktopNavigationEvents,
  deferUntilNavigationSearchIdle,
  renderDesktopNavigation,
  renderNavigationRevealButton
} from "../../components/desktopNavigation.js";
import { bindPageHeadingCollapse } from "../../components/pageHeadingCollapse.js";
import { renderLoadingIndicator } from "../../components/loadingIndicator.js";
import { bindBrowserCardTouchIntent } from "../../components/browserCardTouchIntent.js";
import { bindMediaContextMenu } from "../../components/mediaContextActions.js";
import { bindBrowserHorizontalTabScroll } from "../../components/browserHorizontalTabScroll.js";
import { bindHorizontalRailDragScroll } from "../../components/horizontalRailDragScroll.js";
import { createDesktopMediaHoverPreview } from "../../components/desktopMediaHoverPreview.js";
import {
  getDesktopMediaLibraryMembership,
  openDesktopMediaLibraryDestinationMenu,
  subscribeDesktopMediaLibrarySource,
  toggleDesktopMediaLibraryMembership
} from "../../components/desktopMediaLibraryActions.js";
import {
  resolveDesktopMediaPreviewMetadata,
  resolveDesktopMediaTrailerSource
} from "../../components/desktopMediaPreviewData.js";
import {
  isBrowserOfflineDownloadSupported,
  listOfflineDownloads,
  listDownloadedMovies,
  listDownloadedSeries,
  subscribeToOfflineDownloads
} from "../../../core/offline/browserOfflineDownloads.js";
import { createBrowserOfflineArtworkResolver } from "../../../core/offline/browserOfflineArtworkResolver.js";
import {
  cancelQueuedBrowserOfflineDownload,
  moveBrowserOfflineDownloadDown,
  moveBrowserOfflineDownloadToBottom,
  moveBrowserOfflineDownloadToTop,
  moveBrowserOfflineDownloadUp,
  pauseQueuedBrowserOfflineDownload,
  resumeQueuedBrowserOfflineDownload
} from "../../../core/offline/browserOfflineDownloadQueue.js";
import {
  listManageableBrowserOfflineDownloads,
  orderQueuedBrowserOfflineDownloads
} from "../../../core/offline/browserOfflineDownloadQueueState.js";
import { retryOfflineDownloadConversion } from "../../../core/offline/offlineDownloadConversion.js";

const POSTER_HOLD_DELAY_MS = 650;
const PICKER_MENU_EXIT_MS = 160;

function libraryUsesInlineSearch() {
  return (
    Platform.isBrowser() && globalThis.document?.documentElement?.dataset?.device === "desktop"
  );
}

// On touch layouts the search button reveals the field and opens the keyboard.
function libraryUsesTouchLayout() {
  if (!Platform.isBrowser()) return true;
  try {
    return Boolean(globalThis.matchMedia?.("(any-pointer: coarse)")?.matches);
  } catch (_) {
    return true;
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function t(key, params = {}, fallback = key) {
  return I18n.t(key, params, { fallback });
}

function bookmarkOutlineSvg() {
  return `
    <svg viewBox="0 0 80 80" class="library-empty-icon" aria-hidden="true" focusable="false">
      <path d="M25 15h30c3.3 0 6 2.7 6 6v40L40 51 19 61V21c0-3.3 2.7-6 6-6z"
            fill="none"
            stroke="currentColor"
            stroke-width="5.5"
            stroke-linecap="round"
            stroke-linejoin="round" />
    </svg>
  `;
}

function isTextField(node) {
  const tagName = String(node?.tagName || "").toLowerCase();
  return tagName === "input" || tagName === "textarea" || tagName === "select";
}

function selectorValue(value) {
  const raw = String(value || "");
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(raw);
  }
  return raw.replace(/["\\]/g, "\\$&");
}

function findNearestNodeByCenterX(referenceNode, nodes = []) {
  if (!referenceNode || !nodes.length) {
    return nodes[0] || null;
  }
  const referenceRect = referenceNode.getBoundingClientRect();
  const referenceCenter = referenceRect.left + referenceRect.width / 2;
  let bestNode = nodes[0] || null;
  let bestDistance = Number.POSITIVE_INFINITY;
  nodes.forEach((node) => {
    const rect = node.getBoundingClientRect();
    const center = rect.left + rect.width / 2;
    const distance = Math.abs(center - referenceCenter);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestNode = node;
    }
  });
  return bestNode;
}

function groupNodesByRow(nodes = [], tolerance = 28) {
  const rows = [];
  nodes.forEach((node) => {
    const rect = node.getBoundingClientRect();
    const top = rect.top;
    const existingRow = rows.find((row) => Math.abs(row.top - top) <= tolerance);
    if (existingRow) {
      existingRow.nodes.push(node);
      return;
    }
    rows.push({
      top,
      nodes: [node]
    });
  });
  rows.sort((left, right) => left.top - right.top);
  rows.forEach((row) => {
    row.nodes.sort(
      (left, right) => left.getBoundingClientRect().left - right.getBoundingClientRect().left
    );
  });
  return rows;
}

function filterStructureSignature(state = {}) {
  return [
    state.sourceMode || "local",
    state.presentationMode || LIBRARY_PRESENTATION_MODE.FLAT,
    Array.isArray(state.availableGenres) && state.availableGenres.length ? "genre" : "no-genre",
    Array.isArray(state.availableYears) && state.availableYears.length ? "year" : "no-year",
    state.selectedTypeKey !== "__all__" ? "type-filtered" : "type-all",
    state.selectedGenre ? "genre-filtered" : "genre-all",
    state.selectedYear ? "year-filtered" : "year-all",
    // Choosing a server swaps the Type picker for the Library picker, so the
    // row has to be rebuilt rather than kept during a partial refresh.
    state.selectedCloudProviderId || "cloud-provider-all",
    state.selectedCloudLibraryId || "cloud-library-none"
  ].join("|");
}

function hasActiveSavedFilters(state = {}) {
  return (
    Boolean(state.selectedTypeKey && state.selectedTypeKey !== "__all__") ||
    Boolean(state.selectedGenre) ||
    Boolean(state.selectedYear) ||
    Boolean(state.selectedWatchedFilter && state.selectedWatchedFilter !== "all") ||
    (state.sourceMode === "local" &&
      state.selectedListKey &&
      state.selectedListKey !== "local:all") ||
    (state.sourceMode === "simkl" && Boolean(state.selectedListKey)) ||
    (state.sourceMode === "mdblist" &&
      Boolean(state.selectedListKey && state.selectedListKey !== "watchlist"))
  );
}

function libraryCardTypeLabel(value) {
  const key = String(value || "")
    .trim()
    .toLowerCase();
  const labels = {
    movie: "Movie",
    series: "Series",
    show: "Series",
    tv: "Series",
    anime: "Anime"
  };
  return labels[key] || "";
}

function libraryCardYear(item = {}) {
  const normalizedYear = Number(item.year);
  if (Number.isInteger(normalizedYear) && normalizedYear >= 1800 && normalizedYear <= 3000) {
    return String(normalizedYear);
  }
  return (
    String(item.releaseInfo || item.releaseDate || item.released || "").match(
      /\b(19|20)\d{2}\b/
    )?.[0] || ""
  );
}

// The grid draws one column width for everything in it, so the whole grid
// takes one orientation. A forced choice settles it outright; following the
// addon has to settle it by vote, because saved items can come from catalogs
// that disagree about which way round their artwork is.
function gridDrawsLandscape(items = [], orientation = "source") {
  const mode = normalizeCatalogCardOrientation(orientation);
  if (mode !== "source") {
    return shouldDrawCardLandscape(mode, "");
  }
  const wide = items.filter((item) => shouldDrawCardLandscape("source", item?.posterShape)).length;
  return wide * 2 > items.length;
}

function libraryCardMetadata(item = {}) {
  return [
    libraryCardTypeLabel(item.type),
    item.offlineEpisodeCount
      ? `${item.offlineEpisodeCount} downloaded ${item.offlineEpisodeCount === 1 ? "episode" : "episodes"}`
      : "",
    libraryCardYear(item)
  ]
    .filter(Boolean)
    .join(" • ");
}

function offlineDetailId(download = {}) {
  const directId = String(
    download.mediaId || download.movieId || download.seriesId || download.itemId || ""
  ).trim();
  if (directId) return directId;
  const mediaIdentity = String(download.mediaIdentity || "").trim();
  const match = mediaIdentity.match(/^(?:movie|episode)-(.+?)(?:-s\d+-e\d+)?$/);
  return match?.[1] || String(download.downloadId || "").trim();
}

function canUseRemoteArtwork() {
  return !Platform.isBrowser() || globalThis.navigator?.onLine !== false;
}

function offlineMovieCard(download = {}) {
  const itemId = offlineDetailId(download);
  return {
    id: itemId,
    type: "movie",
    name: String(download.title || itemId || "Downloaded movie").trim(),
    poster: String(
      download.localPosterUrl || (canUseRemoteArtwork() ? download.poster : "") || ""
    ).trim(),
    background: String(download.backdrop || "").trim(),
    year: download.year,
    offlineItem: true
  };
}

function offlineSeriesCard(group = {}) {
  const representative = group.episodes?.[0] || {};
  const itemId = String(group.seriesId || offlineDetailId(representative)).trim();
  return {
    id: itemId,
    type: "series",
    name: String(group.title || representative.seriesTitle || itemId || "Downloaded series").trim(),
    poster: String(
      group.localPosterUrl || (canUseRemoteArtwork() ? group.poster : "") || ""
    ).trim(),
    background: String(group.backdrop || "").trim(),
    year: representative.year,
    offlineItem: true,
    offlineEpisodeCount: Array.isArray(group.episodes) ? group.episodes.length : 0
  };
}

function formatOfflineBytes(value) {
  const bytes = Number(value || 0);
  if (!(bytes > 0)) return "0 B";
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.round(bytes / 1e3)} KB`;
}

function managerEpisodeLabel(download = {}) {
  const season = download.seasonNumber ?? download.season;
  const episode = download.episodeNumber ?? download.episode;
  if (season == null || episode == null) return "";
  const code = `S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`;
  const episodeTitle = download.episodeTitle || download.title;
  return [code, episodeTitle].filter(Boolean).join(" · ");
}

function managerSourceLabel(download = {}) {
  return [
    download.quality || download.resolution || "",
    download.sourceName || download.addonName || ""
  ]
    .filter(Boolean)
    .join(" · ");
}

// The sliders the filter button shows. Drawn here rather than pulled from a
// set, because it is the only icon this screen adds.
const LIBRARY_FILTER_ICON =
  '<path d="M4 7h10"></path><path d="M18 7h2"></path><circle cx="16" cy="7" r="2"></circle>' +
  '<path d="M4 17h6"></path><path d="M14 17h6"></path><circle cx="12" cy="17" r="2"></circle>';

function iconSvg(path, className) {
  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${path}</svg>`;
}
export const LibraryScreen = {
  getRouteStateKey() {
    return "library";
  },

  captureRouteState({ nextRoute } = {}) {
    if (nextRoute && this.controller?.state.resolvingCloudFileKey) {
      this.controller.setState({ resolvingCloudFileKey: null });
    }
    const controllerState = this.controller?.captureRouteState?.() || null;
    if (!controllerState) {
      return null;
    }
    return {
      ...controllerState,
      cloudItemKey: this.controller.state.cloudFilePickerItem?.stableKey || null,
      cloudPosterKey: this.controller.state.lastFocusedPosterKey || null,
      cloudFileKey: this.lastMainFocus?.dataset?.cloudFileKey || null,
      cloudFileScrollTop: this.container?.querySelector(".library-cloud-file-list")?.scrollTop || 0,
      verticalScrollTop: Platform.isBrowser() ? getBrowserVerticalScrollTop(this.container) : 0
    };
  },

  clearClosingPicker() {
    if (this.closingPickerTimer) {
      clearTimeout(this.closingPickerTimer);
      this.closingPickerTimer = null;
    }
    this.closingPicker = null;
  },

  startClosingPicker(picker) {
    const pickerKey = String(picker || "");
    if (!pickerKey) {
      this.clearClosingPicker();
      return;
    }
    if (this.closingPicker === pickerKey && this.closingPickerTimer) {
      clearTimeout(this.closingPickerTimer);
    }
    this.closingPicker = pickerKey;
    this.closingPickerTimer = setTimeout(() => {
      this.closingPickerTimer = null;
      if (this.closingPicker === pickerKey) {
        this.closingPicker = null;
        this.requestRender();
      }
    }, PICKER_MENU_EXIT_MS);
  },

  cancelScheduledRender() {
    if (this.renderFrame) {
      cancelAnimationFrame(this.renderFrame);
      this.renderFrame = null;
    }
  },

  requestRender() {
    if (!this.container || Router.getCurrent() !== "library") {
      return;
    }
    if (this.isCalendarView()) {
      return;
    }
    if (this.renderFrame) {
      return;
    }
    this.renderFrame = requestAnimationFrame(() => {
      this.renderFrame = null;
      if (!this.container || Router.getCurrent() !== "library") {
        return;
      }
      this.render();
    });
  },

  handleControllerChange(state = null, change = null) {
    if (this.isCalendarView()) {
      this.pendingHydrationState = null;
      return;
    }
    const nextState = state || this.controller?.getState?.() || null;
    if (this.libraryFilterMenuHandle && nextState?.viewMode !== LIBRARY_VIEW_MODE.SAVED) {
      this.closeSavedFilterMenu({ restoreFocus: false });
    }
    const canRefreshLibraryContent =
      nextState &&
      !nextState.isLoading &&
      !nextState.isSyncing &&
      !nextState.showManageDialog &&
      !nextState.listEditorState &&
      !nextState.showDeleteConfirm;

    if (change?.reason === "metadataHydration" && canRefreshLibraryContent) {
      if (this.focusZone === "sidebar") {
        this.pendingHydrationState = nextState;
        return;
      }
      this.pendingHydrationState = null;
      this.updateRenderedLibraryContent(nextState, { preservePickerRow: false });
      return;
    }

    this.pendingHydrationState = null;
    const partialRefresh = this.partialContentRefresh;
    if (partialRefresh && canRefreshLibraryContent) {
      this.partialContentRefresh = null;
      this.updateRenderedLibraryContent(nextState, {
        preservePickerRow: partialRefresh.structureSignature === filterStructureSignature(nextState)
      });
      return;
    }
    this.partialContentRefresh = null;
    this.requestRender();
  },

  async mount(params = {}, navigationContext = {}) {
    this.container = document.getElementById("library");
    ScreenUtils.show(this.container);
    const controller = new LibraryController((state, change) =>
      this.handleControllerChange(state, change)
    );
    this.controller = controller;
    this.pendingCloudFileKey = null;
    this.unsubscribeMediaServerChanges?.();
    this.unsubscribeMediaServerChanges = MediaConnectionsStore.subscribe(
      ({ profileId, syncSource }) => {
        if (
          syncSource === "media-server-cloud" &&
          String(profileId) === String(ProfileManager.getActiveProfileId()) &&
          Router.getCurrent() === "library"
        ) {
          this.onRouteRevealed();
        }
      }
    );
    this.pendingVerticalScrollTop = null;
    const returnState =
      navigationContext.restoreRouteState &&
      (params.playbackReturnState || navigationContext.restoredState);
    if (returnState) {
      controller.hydrateFromRouteState(returnState);
      const restoredScrollTop = Number(returnState.verticalScrollTop);
      if (Platform.isBrowser() && Number.isFinite(restoredScrollTop) && restoredScrollTop > 0) {
        this.pendingVerticalScrollTop = restoredScrollTop;
      }
    }
    this.libraryRouteEnterPending = true;
    this.sidebarProfile = await getSidebarProfileState();
    this.layoutPrefs = LayoutPreferences.get();
    this.sidebarExpanded = false;
    this.pillIconOnly = false;
    this.focusZone = "content";
    this.lastMainFocus = null;
    this.lastActionsRowAction = "openManageLists";
    this.pendingActionRestore = null;
    this.pendingCloudSearchFocus = false;
    this.libraryFilterMenuOpen = false;
    this.libraryFilterMenuHandle = null;
    this.librarySearchOpen = false;
    this.librarySearchQuery = "";
    this.pendingPickerRestore = null;
    this.closingPicker = null;
    this.closingPickerTimer = null;
    this.lastRenderedExpandedPicker = null;
    this.posterOptionsMenu = null;
    this.posterOptionsController = null;
    this.pendingPosterOptionsFocusKey = "";
    this.pendingPosterHoldTarget = null;
    this.pendingPosterHoldTimer = null;
    this.gridRows = [];
    this.lastPrivacyFocus = "private";
    this.partialContentRefresh = null;
    this.pendingHydrationState = null;
    this.pendingPresentationModeScroll = false;
    this.downloadedView =
      Platform.isBrowser() &&
      (String(params?.initialTab || "").toLowerCase() === "downloaded" ||
        Boolean(params?.downloadManager));
    this.downloadedType = "all";
    this.downloadedPickerOpen = false;
    this.downloadedPickerFocusIndex = 0;
    this.downloadedLibrary = { supported: false, loading: false, movies: [], series: [] };
    this.offlineArtworkResolver = Platform.isBrowser()
      ? createBrowserOfflineArtworkResolver()
      : null;
    this.downloadManagerJobs = [];
    this.downloadManagerCollapsed = false;
    this.calendarView = false;
    this.calendarViewMode = this.layoutPrefs?.calendarViewMode === "agenda" ? "agenda" : "month";
    this.offlineDownloadsUnsubscribe = null;

    this.render();
    this.bindEvents();
    this.pageHeadingCollapseCleanup?.();
    this.pageHeadingCollapseCleanup = bindPageHeadingCollapse({ container: this.container });
    if (Platform.isBrowser()) {
      this.offlineDownloadsUnsubscribe = subscribeToOfflineDownloads(() => {
        void this.refreshOfflineLibraryViews();
      });
      void this.refreshOfflineLibraryViews();
    }
    await controller.init();
    if (this.controller !== controller || Router.getCurrent() !== "library") {
      return;
    }
    if (params.playbackFailureMessage)
      controller.setTransientMessage(params.playbackFailureMessage);
    if (returnState?.cloudPosterKey?.startsWith("cloud:")) {
      controller.setFocusedPosterKey(returnState.cloudPosterKey);
      const item = controller.cloudItemByKey(returnState.cloudItemKey);
      if (item) controller.openCloudFilePicker(item);
      this.pendingCloudFileKey = returnState.cloudFileKey;
      this.pendingVerticalScrollTop = Number(returnState.verticalScrollTop) || 0;
      this.render();
      const list = this.container.querySelector(".library-cloud-file-list");
      if (list) list.scrollTop = Number(returnState.cloudFileScrollTop) || 0;
    }
    controller.closePicker();
  },

  bindEvents() {
    if (!this.container) {
      return;
    }
    // These three are torn down in cleanup(), so they have to be put back on
    // every mount. They sat behind the once-only guard below, which meant that
    // after the first cleanup they were removed and never rebound: right-click
    // and long-press opened the poster menu until the first time Library was
    // left, and silently did nothing afterwards. Each binder runs its own
    // previous cleanup first, so binding again is safe.
    if (Platform.isBrowser()) {
      this.browserCardTouchIntentCleanup?.();
      this.browserCardTouchIntentCleanup = bindBrowserCardTouchIntent(this.container, {
        cardSelector: ".library-grid-card[data-action='openDetail']",
        onLongPress: (node) =>
          void this.openPosterOptionsMenu(node, { invocation: { type: "touch" } })
      });
      this.mediaContextMenuCleanup?.();
      this.mediaContextMenuCleanup = bindMediaContextMenu(this.container, {
        cardSelector: ".library-grid-card[data-action='openDetail']",
        onInvoke: (node, pointer) =>
          void this.openPosterOptionsMenu(node, {
            invocation: { type: "pointer", x: pointer.x, y: pointer.y }
          })
      });
      this.browserHorizontalTabScrollCleanup?.();
      this.browserHorizontalTabScrollCleanup = bindBrowserHorizontalTabScroll(this.container, [
        { rowSelector: ".library-view-mode-row", tabSelector: ".library-view-mode-button" }
      ]);
      this.libraryRailDragCleanup?.();
      this.libraryRailDragCleanup = bindHorizontalRailDragScroll({
        container: this.container,
        trackSelector: ".library-view-mode-row, .library-actions-row"
      });
    }

    // The listeners below are anonymous and never removed, so they are added
    // exactly once for this container and the guard stays with them.
    if (this.container.__libraryEventsBound) {
      return;
    }
    this.container.__libraryEventsBound = true;

    this.container.addEventListener("click", async (event) => {
      if (this.handleManageBackdropClick(event)) return;
      const target = event.target?.closest?.(
        ".focusable, .library-dialog-input, .library-dialog-textarea"
      );
      if (!target || !this.container.contains(target)) {
        return;
      }
      if (this.isSidebarNode(target)) {
        return;
      }
      if (target.closest?.(".library-calendar-host")) {
        return;
      }
      if (target.classList.contains("focusable")) {
        this.setFocusedNode(target);
      }
      await this.activateNode(target);
    });

    this.container.addEventListener("input", (event) => {
      const target = event.target;
      if (!target) {
        return;
      }
      if (
        target.matches(
          ".library-dialog-input[data-editor-field], .library-dialog-textarea[data-editor-field]"
        )
      ) {
        this.controller.updateEditorField(String(target.dataset.editorField || ""), target.value, {
          silent: true
        });
      } else if (target.matches(".library-cloud-search-input[data-cloud-search]")) {
        this.controller.setCloudSearchQuery(target.value);
      } else if (target.matches(".library-search-input[data-library-search]")) {
        this.librarySearchQuery = target.value;
        if (this.controller?.getState?.()?.viewMode === LIBRARY_VIEW_MODE.CLOUD) {
          this.controller.setCloudSearchQuery(target.value, { notify: false });
        }
        this.refreshLibraryContentAndCount();
      }
    });
  },

  isDownloadedView() {
    return Platform.isBrowser() && this.downloadedView === true;
  },

  isCalendarView() {
    return Platform.isBrowser() && this.calendarView === true;
  },

  closeCalendarView() {
    const active = this.isCalendarView();
    this.calendarView = false;
    CalendarScreen.unmountEmbedded?.();
    return active;
  },

  syncEmbeddedCalendar() {
    const host = this.container?.querySelector?.("#libraryCalendarHost") || null;
    const mounted = Boolean(CalendarScreen.isEmbeddedMounted?.());
    if (!this.isCalendarView()) {
      if (mounted) CalendarScreen.unmountEmbedded?.();
      return;
    }
    if (!host) return;
    if (mounted) {
      CalendarScreen.attachEmbeddedHost?.(host);
    } else {
      void CalendarScreen.mountEmbedded?.(host);
    }
  },

  async refreshOfflineLibraryViews() {
    if (!Platform.isBrowser() || !this.container) return;
    const jobs = await listOfflineDownloads().catch(() => []);
    if (!this.container || Router.getCurrent() !== "library") return;
    const conversionJobs = jobs.filter(
      (job) =>
        job.status === "completed" &&
        ["pending", "processing", "failed"].includes(String(job.offlineConversionStatus || ""))
    );
    this.downloadManagerJobs = [...listManageableBrowserOfflineDownloads(jobs), ...conversionJobs];
    void this.refreshDownloadedLibrary();
  },

  async refreshDownloadedLibrary() {
    if (!Platform.isBrowser() || !this.container) return;
    const request = (this.downloadedLibraryRequest || 0) + 1;
    this.downloadedLibraryRequest = request;
    this.downloadedLibrary = { ...this.downloadedLibrary, loading: true };
    this.requestRender();
    const supported = isBrowserOfflineDownloadSupported();
    const [movies, series] = supported
      ? await Promise.all([listDownloadedMovies(), listDownloadedSeries()]).catch(() => [[], []])
      : [[], []];
    if (
      this.downloadedLibraryRequest !== request ||
      !this.container ||
      Router.getCurrent() !== "library"
    ) {
      return;
    }
    const hydrated = await this.hydrateDownloadedArtwork(movies, series);
    if (
      this.downloadedLibraryRequest !== request ||
      !this.container ||
      Router.getCurrent() !== "library"
    ) {
      return;
    }
    this.downloadedLibrary = { supported, loading: false, ...hydrated };
    this.requestRender();
    requestAnimationFrame(() => this.offlineArtworkResolver?.releaseExcept(hydrated.artworkKeys));
  },

  async hydrateDownloadedArtwork(movies = [], series = []) {
    const resolver = this.offlineArtworkResolver;
    if (!resolver) return { movies, series, artworkKeys: [] };
    const artworkKeys = [];
    const resolve = async (downloadId, kind) => {
      if (!downloadId) return "";
      const key = resolver.keyFor(downloadId, kind);
      const url = await resolver.resolve(downloadId, kind);
      if (url) artworkKeys.push(key);
      return url;
    };
    const [nextMovies, nextSeries] = await Promise.all([
      Promise.all(
        (movies || []).map(async (download) => ({
          ...download,
          localPosterUrl: await resolve(download.downloadId, "poster")
        }))
      ),
      Promise.all(
        (series || []).map(async (group) => ({
          ...group,
          localPosterUrl: await resolve(group.seriesPosterDownloadId, "seriesPoster")
        }))
      )
    ]);
    return { movies: nextMovies, series: nextSeries, artworkKeys };
  },

  getDownloadedTypeOptions() {
    return DOWNLOADED_LIBRARY_TYPE_OPTIONS;
  },

  renderDownloadedTypePicker() {
    const options = this.getDownloadedTypeOptions();
    const selectedIndex = Math.max(
      0,
      options.findIndex((option) => option.value === this.downloadedType)
    );
    return renderContentFilterPicker({
      picker: "downloaded_type",
      title: t("library_filter_type", {}, "Type"),
      value: options[selectedIndex]?.label || "All",
      options: this.downloadedPickerOpen ? options : [],
      open: this.downloadedPickerOpen,
      focusIndex: this.downloadedPickerFocusIndex,
      selectedIndex,
      widthClass: "library-picker-flex",
      targetOptionClass: "library-picker-option-target",
      anchorAction: "toggleDownloadedTypePicker",
      optionAction: "selectDownloadedTypeOption",
      optionFocusable: true
    });
  },

  setFocusedNode(target, { ensureVisible = true } = {}) {
    this.container?.querySelectorAll(".focusable.focused").forEach((node) => {
      if (node !== target) {
        node.classList.remove("focused");
      }
    });
    target.classList.add("focused");
    focusWithoutAutoScroll(target);
    const sidebarFocused = this.isSidebarNode(target);
    this.focusZone = sidebarFocused ? "sidebar" : "content";
    if (!this.layoutPrefs?.modernSidebar) {
      setLegacySidebarExpanded(this.container, sidebarFocused);
    }
    if (!sidebarFocused) {
      this.lastMainFocus = target;
      this.pendingCloudFileKey = target.dataset.cloudFileKey || null;
      if (ensureVisible) {
        ensureSpatialFocusVisible(target);
      }
      if (target.closest?.(".library-actions-row") && target.dataset.action) {
        this.lastActionsRowAction = String(target.dataset.action);
      }
      if (target.closest?.(".library-privacy-row") && target.dataset.privacy) {
        this.lastPrivacyFocus = String(target.dataset.privacy);
      }
    }
    if (target.dataset.focusKey) {
      this.controller.setFocusedPosterKey(target.dataset.focusKey);
    }
  },

  isModalFocusLocked() {
    return Boolean(this.posterOptionsController?.dialog || this.libraryFilterMenuHandle);
  },

  renderLoading() {
    const useDesktopNavigation = Platform.isBrowser();
    this.desktopMediaHoverPreview?.cancelForDrag?.();
    this.container.innerHTML = `
      <div class="home-shell library-shell${useDesktopNavigation ? " desktop-navigation-enabled" : ""}${this.libraryRouteEnterPending ? " library-route-enter" : ""}">
        ${
          useDesktopNavigation
            ? renderDesktopNavigation({ selectedRoute: "library", profile: this.sidebarProfile })
            : this.renderSidebar()
        }
        <main class="home-main library-main">
          <section class="library-loading-state">
            ${renderLoadingIndicator({ className: "library-loading-spinner" })}
            <div class="library-loading-label">${escapeHtml(t("library_syncing_library", {}, "Loading library"))}</div>
          </section>
        </main>
      </div>
    `;
    this.libraryRouteEnterPending = false;
    if (useDesktopNavigation) {
      bindDesktopNavigationEvents(this.container);
    }
  },

  renderSidebar() {
    return renderRootSidebar({
      selectedRoute: "library",
      profile: this.sidebarProfile,
      layout: this.layoutPrefs,
      expanded: Boolean(this.sidebarExpanded),
      pillIconOnly: Boolean(this.pillIconOnly)
    });
  },

  renderPicker(picker, title, value, options, widthClass = "") {
    const state = this.controller.getState();
    const isOpen = state.expandedPicker === picker;
    const isClosing = this.closingPicker === picker;
    const currentValue =
      picker === "cloud_provider"
        ? state.selectedCloudProviderId || "__all__"
        : picker === "cloud_type"
          ? state.selectedCloudType || "__all__"
          : picker === "server"
            ? state.selectedServerId || "__all__"
            : picker === "server_type"
              ? state.selectedServerType || "__all__"
              : picker === "list"
                ? state.selectedListKey || "__all__"
                : picker === "type"
                  ? state.selectedTypeKey
                  : picker === "genre"
                    ? state.selectedGenre || "__all__"
                    : picker === "year"
                      ? state.selectedYear || "__all__"
                      : state.selectedSortKey;
    const selectedIndex = Math.max(
      0,
      options.findIndex((option) => option.value === currentValue)
    );
    return renderContentFilterPicker({
      variant: "library",
      picker,
      title,
      value,
      options: isOpen || isClosing ? options : [],
      open: isOpen,
      closing: isClosing,
      focusIndex: Number(state.pickerFocusIndex || 0),
      selectedIndex,
      widthClass,
      targetOptionClass: "library-picker-option-target",
      optionFocusable: isOpen
    });
  },

  renderPickerGroups(state) {
    const inlineSearch = libraryUsesInlineSearch();
    const toolbarClass = inlineSearch ? " library-inline-search-toolbar" : "";
    const search = inlineSearch
      ? this.renderLibrarySearchField(state)
      : this.renderLibrarySearchButton();
    if (this.isCalendarView()) {
      return `
        <section class="library-picker-groups library-saved-picker-groups" id="libraryPickerGroupsMount">
          <div class="library-picker-row library-saved-picker-row library-compact-picker-row library-primary-filter-row is-calendar-only${toolbarClass}">
            ${this.renderCalendarViewSwitcher()}
            ${this.renderCalendarButton()}
          </div>
        </section>
      `;
    }
    if (this.isDownloadedView()) {
      return `
        <section class="library-picker-groups library-saved-picker-groups library-downloaded-picker-groups" id="libraryPickerGroupsMount">
          <div class="library-picker-row library-saved-picker-row library-compact-picker-row library-primary-filter-row library-downloaded-filter-row${toolbarClass}">
            ${this.renderDownloadedTypePicker()}
            ${search}
            ${this.renderDownloadButton()}
            ${this.renderCalendarButton()}
          </div>
        </section>
      `;
    }
    if (state.viewMode === LIBRARY_VIEW_MODE.SERVERS) {
      const servers = Array.isArray(state.mediaServers) ? state.mediaServers : [];
      const allLabel = t("servers_all", {}, "All");
      const typeLabels = {
        movie: t("servers_type_movies", {}, "Movies"),
        series: t("servers_type_shows", {}, "Shows")
      };
      const serverName = servers.find(({ id }) => id === state.selectedServerId)?.name || allLabel;
      const serverOptions = [
        { value: "__all__", label: allLabel },
        ...servers.map((server) => ({ value: server.id, label: server.name }))
      ];
      const kinds = new Set(
        servers.flatMap((server) => this.controller?.serverTypesFor?.(server) || [])
      );
      const typeOptions = [
        { value: "__all__", label: allLabel },
        ...["movie", "series"]
          .filter((kind) => kinds.has(kind))
          .map((kind) => ({ value: kind, label: typeLabels[kind] }))
      ];
      return `
        <section class="library-picker-groups" id="libraryPickerGroupsMount">
          <div class="library-picker-row library-server-picker-row library-compact-picker-row${toolbarClass}">
            ${servers.length ? this.renderPicker("server", t("servers_server_label", {}, "Server"), serverName, serverOptions, "library-server-picker") : ""}
            ${
              servers.length && typeOptions.length > 1
                ? this.renderPicker(
                    "server_type",
                    t("servers_type_label", {}, "Type"),
                    state.selectedServerType ? typeLabels[state.selectedServerType] : allLabel,
                    typeOptions,
                    "library-server-picker"
                  )
                : ""
            }
            ${search}
          </div>
        </section>`;
    }
    if (state.viewMode === LIBRARY_VIEW_MODE.CLOUD) {
      // A connected server is a provider. Its libraries are places inside that
      // provider, not item types, so they get their own picker that narrows the
      // same inline grid instead of opening another screen.
      const serverSources = state.cloudLibrary.serverSources || [];
      const hasDebridProviders = (state.cloudLibrary.providers || []).length > 0;
      const hasProvider = hasDebridProviders || serverSources.length > 0;
      const selectedServer = serverSources.find(
        (source) => source.id === state.selectedCloudProviderId
      );
      const providerLabel =
        state.availableCloudProviders.find((option) => option.key === state.selectedCloudProviderId)
          ?.label || t("cloud_library_provider_all", {}, "All");
      const typeLabel =
        state.availableCloudTypes.find((option) => option.key === state.selectedCloudType)?.label ||
        t("cloud_library_type_all", {}, "All");
      const libraryLabel =
        state.availableCloudLibraries.find((library) => library.id === state.selectedCloudLibraryId)
          ?.name || t("cloud_library_library_all", {}, "All");
      return `
        <section class="library-picker-groups" id="libraryPickerGroupsMount">
          <div class="library-picker-row library-cloud-filter-row library-compact-picker-row${toolbarClass}">
            ${
              hasProvider
                ? this.renderPicker(
                    "cloud_provider",
                    t("cloud_library_provider_label", {}, "Provider"),
                    providerLabel,
                    this.controller.getPickerOptions("cloud_provider"),
                    "library-picker-flex"
                  )
                : ""
            }
            ${
              selectedServer
                ? this.renderPicker(
                    "cloud_library",
                    t("cloud_library_library_label", {}, "Library"),
                    libraryLabel,
                    this.controller.getPickerOptions("cloud_library"),
                    "library-picker-flex"
                  )
                : state.selectedCloudProviderId
                  ? this.renderPicker(
                      "cloud_type",
                      t("cloud_library_type_label", {}, "Type"),
                      typeLabel,
                      this.controller.getPickerOptions("cloud_type"),
                      "library-picker-flex"
                    )
                  : ""
            }
            ${search}
            <button class="library-cloud-refresh-button library-toolbar-icon focusable"
                    type="button"
                    data-action="refreshCloudLibrary"
                    ${state.cloudLibrary.isRefreshing ? "disabled" : ""}
                    aria-label="${escapeHtml(t("cloud_library_refresh", {}, "Refresh cloud library"))}">
              <span class="material-icons" aria-hidden="true">refresh</span>
            </button>
          </div>
        </section>
      `;
    }
    const listPickerMarkup =
      state.sourceMode === "trakt" ||
      state.sourceMode === "mdblist" ||
      (Platform.isBrowser() && state.sourceMode === "simkl")
        ? this.renderPicker(
            "list",
            state.sourceMode === "simkl"
              ? t("library_filter_status", {}, "Status")
              : t("library_filter_list", {}, "List"),
            this.controller.getSelectedListLabel(),
            this.controller.getPickerOptions("list"),
            "library-picker-flex"
          )
        : "";
    const typePickerMarkup = this.renderPicker(
      "type",
      t("library_filter_type", {}, "Type"),
      this.controller.getSelectedTypeLabel(),
      this.controller.getPickerOptions("type"),
      "library-picker-flex"
    );
    const sortPickerMarkup = this.renderPicker(
      "sort",
      t("library_filter_sort", {}, "Sort"),
      this.controller.getSelectedSortLabel(),
      this.controller.getPickerOptions("sort"),
      "library-picker-flex"
    );
    const primaryPickerMarkup = [listPickerMarkup, typePickerMarkup, sortPickerMarkup]
      .filter(Boolean)
      .join("");

    const secondaryPickerMarkup = [
      state.availableGenres.length
        ? this.renderPicker(
            "genre",
            t("library_filter_genre", {}, "Genre"),
            this.controller.getSelectedGenreLabel(),
            this.controller.getPickerOptions("genre"),
            "library-picker-flex"
          )
        : "",
      state.availableYears.length
        ? this.renderPicker(
            "year",
            t("library_filter_year", {}, "Year"),
            this.controller.getSelectedYearLabel(),
            this.controller.getPickerOptions("year"),
            "library-picker-flex"
          )
        : ""
    ]
      .filter(Boolean)
      .join("");

    if (Platform.isBrowser()) {
      const hasActiveFilters = hasActiveSavedFilters(state);
      // Type stays visible because it is the one filter chosen most often. The
      // other five are one panel behind the button: opening it must not push
      // the grid down or re-render five pickers in a second row.
      const expanded = Boolean(this.libraryFilterMenuOpen);
      return `
        <section class="library-picker-groups library-saved-picker-groups" id="libraryPickerGroupsMount">
          <div class="library-picker-row library-saved-picker-row library-compact-picker-row library-primary-filter-row${toolbarClass}">
            ${typePickerMarkup}
            ${search}
            <button class="library-filter-toggle library-toolbar-icon focusable${expanded ? " is-expanded" : ""}${
              hasActiveFilters ? " has-active-filters" : ""
            }"
                    type="button"
                    data-action="toggleLibraryFilters"
                    aria-expanded="${expanded}"
                    aria-haspopup="dialog"
                    aria-label="${escapeHtml(t("library_filter_toggle", {}, "Filters"))}">
              ${iconSvg(LIBRARY_FILTER_ICON, "library-filter-toggle-icon")}
            </button>
            ${this.renderPresentationToggle(state)}
            ${["trakt", "mdblist"].includes(state.sourceMode) ? this.renderSavedSyncButton(state) : ""}
            ${this.renderDownloadButton()}
            ${this.renderCalendarButton()}
          </div>
        </section>
      `;
    }

    return `
      <section class="library-picker-groups" id="libraryPickerGroupsMount">
        <div class="library-picker-row">
          ${primaryPickerMarkup}
        </div>
        ${secondaryPickerMarkup ? `<div class="library-picker-row">${secondaryPickerMarkup}</div>` : ""}
      </section>
    `;
  },

  getSavedFilterMenuState() {
    const state = this.controller?.getState?.();
    if (!state) {
      return { sections: [], canClear: false };
    }
    const listOptions = this.controller.getPickerOptions("list");
    const listSelected =
      state.selectedListKey ||
      listOptions.find((option) => option.value === "__all__")?.value ||
      listOptions[0]?.value;
    const sections = [];
    if (listOptions.length) {
      sections.push({
        key: "list",
        label: t("library_filter_list", {}, "List"),
        selected: listSelected,
        options: listOptions
      });
    }
    sections.push({
      key: "sort",
      label: t("library_filter_sort", {}, "Sort"),
      selected: state.selectedSortKey,
      options: this.controller.getPickerOptions("sort")
    });
    if (state.availableGenres?.length) {
      sections.push({
        key: "genre",
        label: t("library_filter_genre", {}, "Genre"),
        selected: state.selectedGenre || "__all__",
        options: this.controller.getPickerOptions("genre")
      });
    }
    if (state.availableYears?.length) {
      sections.push({
        key: "year",
        label: t("library_filter_year", {}, "Year"),
        selected: state.selectedYear || "__all__",
        options: this.controller.getPickerOptions("year")
      });
    }
    sections.push({
      key: "watched",
      label: t("library_filter_watched", {}, "Watched"),
      selected: state.selectedWatchedFilter || "all",
      options: this.controller.getPickerOptions("watched")
    });
    return { sections, canClear: hasActiveSavedFilters(state) };
  },

  selectSavedFilterValue(sectionKey, value) {
    if (sectionKey === "list") {
      const sourceMode = this.controller.getState()?.sourceMode;
      this.controller.selectList(sourceMode === "simkl" && value === "__all__" ? null : value);
      return;
    }
    if (sectionKey === "sort") {
      this.controller.selectSort(value);
      return;
    }
    if (sectionKey === "genre") {
      this.controller.selectGenre(value === "__all__" ? null : value);
      return;
    }
    if (sectionKey === "year") {
      this.controller.selectYear(value === "__all__" ? null : value);
      return;
    }
    if (sectionKey === "watched") {
      this.controller.selectWatchedFilter(value);
    }
  },

  openSavedFilterMenu(anchor = null) {
    if (
      !Platform.isBrowser() ||
      !this.controller ||
      this.isCalendarView() ||
      this.isDownloadedView()
    ) {
      return;
    }
    const state = this.controller.getState?.();
    if (!state || state.viewMode !== LIBRARY_VIEW_MODE.SAVED || this.libraryFilterMenuHandle) {
      return;
    }
    if (state.expandedPicker) {
      this.controller.closePicker?.();
    }
    const trigger = anchor || this.container?.querySelector('[data-action="toggleLibraryFilters"]');
    this.libraryFilterMenuOpen = true;
    trigger?.classList?.add("is-expanded");
    trigger?.setAttribute?.("aria-expanded", "true");
    const handle = openLibraryFilterMenu({
      getAnchor: () => this.container?.querySelector('[data-action="toggleLibraryFilters"]'),
      getState: () => this.getSavedFilterMenuState(),
      onSelect: (sectionKey, value) => this.selectSavedFilterValue(sectionKey, value),
      onClear: () => this.controller.clearFilters(),
      onDismiss: () => this.handleSavedFilterMenuDismissed(),
      title: t("library_filter_toggle", {}, "Filters"),
      clearLabel: t("library_clear_filters", {}, "Clear filters")
    });
    if (!handle) {
      this.libraryFilterMenuOpen = false;
      trigger?.classList?.remove("is-expanded");
      trigger?.setAttribute?.("aria-expanded", "false");
      return;
    }
    this.libraryFilterMenuHandle = handle;
  },

  handleSavedFilterMenuDismissed() {
    this.libraryFilterMenuHandle = null;
    this.libraryFilterMenuOpen = false;
    const trigger = this.container?.querySelector('[data-action="toggleLibraryFilters"]');
    if (!trigger) {
      return;
    }
    trigger.classList.remove("is-expanded");
    trigger.setAttribute("aria-expanded", "false");
    this.setFocusedNode?.(trigger, { ensureVisible: false });
  },

  closeSavedFilterMenu({ restoreFocus = true } = {}) {
    const handle = this.libraryFilterMenuHandle;
    this.libraryFilterMenuHandle = null;
    this.libraryFilterMenuOpen = false;
    if (handle?.destroy) {
      handle.destroy({ restoreFocus: false });
    }
    const trigger = this.container?.querySelector('[data-action="toggleLibraryFilters"]');
    if (!trigger) {
      return;
    }
    trigger.classList.remove("is-expanded");
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      this.setFocusedNode?.(trigger, { ensureVisible: false });
    }
  },

  renderCalendarViewSwitcher() {
    const mode = this.calendarViewMode === "agenda" ? "agenda" : "month";
    return CalendarScreen.renderViewSwitcher?.(mode) || "";
  },

  renderCalendarButton() {
    if (!Platform.isBrowser() || this.layoutPrefs?.hideCalendar) return "";
    const active = this.isCalendarView();
    const label = active
      ? t("library_calendar_back", {}, "Back to saved")
      : t("nav_calendar", {}, "Calendar");
    return `
      <button class="library-calendar-button library-toolbar-icon focusable${active ? " is-active" : ""}"
              type="button"
              data-action="selectCalendarLibraryView"
              data-view-mode="calendar"
              aria-pressed="${active ? "true" : "false"}"
              aria-label="${escapeHtml(label)}">
        <span class="material-icons" aria-hidden="true">${active ? "arrow_back" : "calendar_month"}</span>
      </button>
    `;
  },

  renderPresentationToggle(state) {
    if (state.sourceMode !== "simkl") return "";
    const grouped = state.presentationMode === LIBRARY_PRESENTATION_MODE.GROUPED;
    const label = t("library_layout_grouped", {}, "Grouped layout");
    const current = grouped ? label : t("library_layout_flat", {}, "Flat layout");
    const icon = grouped
      ? '<rect x="2" y="2" width="9" height="9" rx="2.5" fill="currentColor"/><rect x="13" y="2" width="9" height="9" rx="2.5" fill="currentColor"/><rect x="2" y="13" width="9" height="9" rx="2.5" fill="currentColor"/><rect x="13" y="13" width="9" height="9" rx="2.5" fill="currentColor"/>'
      : '<rect x="2" y="3" width="20" height="8" rx="3" fill="currentColor"/><rect x="2" y="13" width="20" height="8" rx="3" fill="currentColor"/>';
    return `<button class="library-layout-toggle library-toolbar-icon focusable" type="button"
      data-action="selectLibraryPresentationMode" aria-label="${escapeHtml(label)}"
      aria-pressed="${grouped}" title="${escapeHtml(current)}">
      ${iconSvg(icon, "library-layout-icon")}
    </button>`;
  },

  renderLibraryContentArea(state) {
    if (this.isCalendarView()) {
      return `<div id="libraryContentAreaMount" class="library-calendar-view"><div id="libraryCalendarHost" class="library-calendar-host"></div></div>`;
    }
    if (this.isDownloadedView()) {
      return `<div id="libraryContentAreaMount">
        ${this.renderDownloadActivity()}
        <section class="library-downloaded-section">
          <h2 class="library-downloaded-heading">${escapeHtml(t("library_downloaded", {}, "Downloaded"))}</h2>
          ${this.renderDownloadedLibraryContent()}
        </section>
      </div>`;
    }
    // Saved and Cloud are both lists of things that live elsewhere. Offline,
    // their artwork cannot load and none of them can be opened, so the shelf
    // filled with grey rectangles is worse than an empty one: it offers
    // seventeen titles and delivers none. Downloaded is untouched -- that shelf
    // is exactly what still works.
    if (isBrowserOfflineNow()) {
      return `<div id="libraryContentAreaMount">${this.renderOfflineEmptyState()}</div>`;
    }
    if (state.viewMode === LIBRARY_VIEW_MODE.SERVERS) {
      return `<div id="libraryContentAreaMount">${this.renderServersContent(state)}</div>`;
    }
    if (state.viewMode === LIBRARY_VIEW_MODE.CLOUD) {
      return `
        <div id="libraryContentAreaMount">
          ${this.renderCloudActions(state)}
          ${this.renderCloudLibraryContent(state)}
          ${state.transientMessage ? `<div class="library-toast">${escapeHtml(state.transientMessage)}</div>` : ""}
        </div>
      `;
    }
    return `
      <div id="libraryContentAreaMount">
        ${this.renderActions(state)}
        ${
          this.getVisibleSavedItems(state).length
            ? Platform.isBrowser() &&
              state.sourceMode === "simkl" &&
              state.presentationMode === LIBRARY_PRESENTATION_MODE.GROUPED
              ? this.renderGroupedLibraryContent()
              : this.renderGrid(this.getVisibleSavedItems(state))
            : this.renderEmptyState()
        }
        ${state.transientMessage ? `<div class="library-toast">${escapeHtml(state.transientMessage)}</div>` : ""}
      </div>
    `;
  },

  // Searching the saved shelf is a filter over what is already on screen, not
  // a second trip to the provider.
  // One field, but it only ever searches the shelf that is open.
  applyLibrarySearch(items = []) {
    const query = String(this.librarySearchQuery || "")
      .trim()
      .toLowerCase();
    if (!query) {
      return items;
    }
    return items.filter((item) =>
      String(item?.name || item?.title || "")
        .toLowerCase()
        .includes(query)
    );
  },

  getVisibleSavedItems(state) {
    return this.applyLibrarySearch(state.visibleItems);
  },

  // Typing must not cost the caret, so only the grid and the count are
  // rewritten -- never the field itself.
  refreshLibraryContentAndCount() {
    if (this.isCalendarView()) {
      return;
    }
    const state = this.controller?.getState?.();
    if (!state || !this.container) {
      return;
    }
    const mount = this.container.querySelector("#libraryContentAreaMount");
    if (mount instanceof HTMLElement) {
      mount.outerHTML = this.renderLibraryContentArea(state);
    }
    this.buildGridRows();
    ScreenUtils.indexFocusables(this.container);
  },

  getLibrarySearchPlaceholder(state) {
    if (this.isDownloadedView()) {
      return t("library_search_downloads", {}, "Search downloads");
    }
    if (state?.viewMode === LIBRARY_VIEW_MODE.CLOUD) {
      return t("cloud_library_search_placeholder", {}, "Search cloud files");
    }
    return t("library_search_placeholder", {}, "Search your library");
  },

  renderLibrarySearchButton() {
    return `
      <button class="library-search-button library-toolbar-icon focusable${this.librarySearchOpen ? " is-open" : ""}"
              type="button"
              data-action="toggleLibrarySearch"
              aria-expanded="${this.librarySearchOpen ? "true" : "false"}"
              aria-label="${escapeHtml(this.librarySearchOpen ? t("common.close", {}, "Close") : t("library_search_action", {}, "Search library"))}">
        <span class="material-icons" aria-hidden="true">${this.librarySearchOpen ? "close" : "search"}</span>
      </button>
    `;
  },

  renderLibrarySearchField(state) {
    if (!libraryUsesInlineSearch() && !this.librarySearchOpen && libraryUsesTouchLayout()) {
      return "";
    }
    return `
      <div class="library-search-row">
        <span class="material-icons library-search-row-icon" aria-hidden="true">search</span>
        <input class="library-search-input focusable" type="search" data-library-search
               value="${escapeHtml(this.librarySearchQuery || "")}"
               placeholder="${escapeHtml(this.getLibrarySearchPlaceholder(state))}"
               aria-label="${escapeHtml(t("library_search_action", {}, "Search library"))}" />
      </div>
    `;
  },

  renderViewModeTabs(state) {
    const showCloudTab = hasCloudLibraryConfiguration();
    const showServersTab = hasConfiguredMediaServer();
    return `
      <div class="library-view-mode-row">
        <button class="library-view-mode-button focusable${this.isDownloadedView() || state.viewMode === LIBRARY_VIEW_MODE.SAVED ? " selected" : ""}"
                data-action="selectLibraryViewMode" data-view-mode="saved">
          ${escapeHtml(t("library_source_saved", {}, "Saved"))}
        </button>
        ${
          showCloudTab
            ? `<button class="library-view-mode-button focusable${!this.isDownloadedView() && state.viewMode === LIBRARY_VIEW_MODE.CLOUD ? " selected" : ""}"
                data-action="selectLibraryViewMode" data-view-mode="cloud">
          ${escapeHtml(t("library_source_cloud", {}, "Cloud"))}
        </button>`
            : ""
        }
        ${
          showServersTab
            ? `<button class="library-view-mode-button focusable${!this.isDownloadedView() && state.viewMode === LIBRARY_VIEW_MODE.SERVERS ? " selected" : ""}"
                data-action="selectLibraryViewMode" data-view-mode="servers">
          ${escapeHtml(t("library_source_servers", {}, "Servers"))}
        </button>`
            : ""
        }
      </div>
    `;
  },

  renderDownloadButton() {
    if (!Platform.isBrowser()) {
      return "";
    }
    const count = (this.downloadManagerJobs || []).length;
    const active = this.isDownloadedView();
    return `
      <button class="library-download-toggle library-toolbar-icon focusable${active ? " is-active" : ""}"
              type="button"
              data-action="toggleDownloadedLibraryView"
              aria-pressed="${active ? "true" : "false"}"
              aria-label="${escapeHtml(t("library_downloaded", {}, "Downloaded"))}">
        <span class="material-icons" aria-hidden="true">${active ? "download_done" : "download"}</span>
        ${count ? `<span class="library-download-toggle-count" aria-hidden="true">${count}</span>` : ""}
      </button>
    `;
  },

  renderDownloadActivity() {
    const jobs = this.downloadManagerJobs || [];
    if (!jobs.length) {
      return "";
    }
    const collapsed = Boolean(this.downloadManagerCollapsed);
    return `
      <section class="library-download-activity${collapsed ? " is-collapsed" : ""}" aria-label="${escapeHtml(
        t("library_download_manager", {}, "Download manager")
      )}">
        <button class="library-download-activity-toggle focusable${collapsed ? "" : " is-expanded"}"
                type="button"
                data-action="toggleDownloadManagerPanel"
                aria-expanded="${collapsed ? "false" : "true"}">
          <span class="library-download-activity-title">${escapeHtml(
            t("library_download_manager", {}, "Download manager")
          )}</span>
          <span class="library-download-activity-count">${jobs.length}</span>
          <span class="material-icons" aria-hidden="true">${collapsed ? "expand_more" : "expand_less"}</span>
        </button>
        ${collapsed ? "" : this.renderDownloadManagerContent()}
      </section>
    `;
  },

  renderDownloadManagerContent() {
    const jobs = this.downloadManagerJobs || [];
    if (!jobs.length) {
      return "";
    }
    const queued = orderQueuedBrowserOfflineDownloads(jobs);
    const groups = [
      ["Downloading", jobs.filter((job) => job.status === "downloading")],
      ["Queued", queued],
      [
        "Converting",
        jobs.filter(
          (job) =>
            job.status === "completed" &&
            ["pending", "processing"].includes(String(job.offlineConversionStatus || ""))
        )
      ],
      [
        "Conversion failed",
        jobs.filter(
          (job) =>
            job.status === "completed" && String(job.offlineConversionStatus || "") === "failed"
        )
      ],
      [
        "Paused / Interrupted",
        jobs.filter((job) => ["paused", "interrupted"].includes(job.status))
      ],
      ["Failed", jobs.filter((job) => job.status === "failed")]
    ];
    return `<section class="library-download-manager" aria-label="Download Manager">${groups
      .filter(([, entries]) => entries.length)
      .map(
        ([title, entries]) =>
          `<section class="library-download-manager-section"><h2>${title}</h2>${entries
            .map((job, index) =>
              this.renderDownloadManagerCard(job, title === "Queued" ? index + 1 : null)
            )
            .join("")}</section>`
      )
      .join("")}</section>`;
  },

  renderDownloadManagerCard(download = {}, queuePosition = null) {
    const total = Number(download.totalBytes || 0);
    const current = Number(download.downloadedBytes || 0);
    const progress =
      total > 0 ? Math.max(0, Math.min(100, Math.round((current / total) * 100))) : 0;
    const title = download.seriesTitle || download.title || "Offline download";
    const episode = managerEpisodeLabel(download);
    const source = managerSourceLabel(download);
    const action = (name, icon, label) =>
      `<button class="library-download-manager-action focusable" data-action="${name}" data-download-id="${escapeHtml(download.downloadId)}" aria-label="${label}" title="${label}"><span class="material-icons" aria-hidden="true">${icon}</span></button>`;
    const status = String(download.status || "");
    const conversionStatus = String(download.offlineConversionStatus || "");
    const converting =
      status === "completed" && ["pending", "processing"].includes(conversionStatus);
    const conversionFailed = status === "completed" && conversionStatus === "failed";
    let actions = "";
    if (status === "downloading")
      actions =
        action("pauseOfflineDownload", "pause", "Pause") +
        action("cancelOfflineDownload", "close", "Cancel");
    if (status === "queued")
      actions =
        action("moveOfflineDownloadTop", "vertical_align_top", "Move to top") +
        action("moveOfflineDownloadUp", "keyboard_arrow_up", "Move up") +
        action("moveOfflineDownloadDown", "keyboard_arrow_down", "Move down") +
        action("moveOfflineDownloadBottom", "vertical_align_bottom", "Move to bottom") +
        action("cancelOfflineDownload", "close", "Cancel");
    if (["paused", "interrupted", "failed"].includes(status))
      actions =
        action(
          "resumeOfflineDownload",
          status === "failed" ? "refresh" : "play_arrow",
          status === "failed" ? "Retry" : "Resume"
        ) + action("cancelOfflineDownload", "delete", "Delete partial download");
    if (conversionFailed) actions = action("retryOfflineConversion", "refresh", "Retry conversion");
    return `<article class="library-download-manager-card">
      ${download.poster ? `<img class="library-download-manager-poster" src="${escapeHtml(download.poster)}" alt="" />` : `<div class="library-download-manager-poster library-download-manager-poster-placeholder" aria-hidden="true"><span class="material-icons">download</span></div>`}
      <div class="library-download-manager-copy"><strong>${escapeHtml(title)}</strong>${episode ? `<span>${escapeHtml(episode)}</span>` : ""}${source ? `<span>${escapeHtml(source)}</span>` : ""}${status === "queued" ? `<span>Queued #${queuePosition}</span>` : `<span>${escapeHtml(converting ? "Converting for this device" : conversionFailed ? "Conversion failed · original kept" : status)}${!converting && !conversionFailed && total ? ` · ${formatOfflineBytes(current)} / ${formatOfflineBytes(total)} (${progress}%)` : ""}</span>`}${status === "downloading" ? `<div class="library-download-manager-progress" aria-label="${progress}% downloaded"><i style="width:${progress}%"></i></div>` : ""}${conversionFailed && download.offlineConversionError ? `<small>${escapeHtml(download.offlineConversionError)}</small>` : download.error ? `<small>${escapeHtml(download.error)}</small>` : ""}</div>
      <div class="library-download-manager-actions">${actions}</div>
    </article>`;
  },

  renderDownloadedLibraryContent() {
    const downloads = this.downloadedLibrary || {};
    if (downloads.loading) {
      return `<section class="library-empty-state">${renderLoadingIndicator({ size: "medium" })}<p class="library-empty-subtitle">Loading downloads</p></section>`;
    }
    if (!downloads.supported) {
      return `<section class="library-empty-state">${bookmarkOutlineSvg()}<h3 class="library-empty-title">Downloads unavailable</h3><p class="library-empty-subtitle">This browser does not support local offline downloads.</p></section>`;
    }
    this.downloadedType = normalizeDownloadedLibraryType(this.downloadedType);
    const items = this.applyLibrarySearch(
      filterDownloadedLibraryItems(
        this.downloadedType,
        (downloads.movies || []).map(offlineMovieCard),
        (downloads.series || []).map(offlineSeriesCard)
      )
    );
    if (!items.length) {
      const title =
        this.downloadedType === "all" ? "No downloads yet" : `No downloaded ${this.downloadedType}`;
      return `<section class="library-empty-state">${bookmarkOutlineSvg()}<h3 class="library-empty-title">${title}</h3><p class="library-empty-subtitle">Completed downloads will appear here and remain available offline.</p></section>`;
    }
    return this.renderGrid(items, "library-downloaded-grid");
  },

  renderServersContent(state) {
    const servers = Array.isArray(state.mediaServers) ? state.mediaServers : [];
    if (!servers.length) {
      return `<section class="library-empty-state"><h3 class="library-empty-title">${escapeHtml(
        t("servers_empty_title", {}, "No media servers")
      )}</h3><p class="library-empty-subtitle">${escapeHtml(
        t("servers_empty_message", {}, "Connect a Jellyfin or Emby server in Settings.")
      )}</p></section>`;
    }
    if (state.serverItemsLoading) {
      return `<section class="library-empty-state"><p class="library-empty-subtitle">${escapeHtml(
        t("servers_loading", {}, "Loading titles…")
      )}</p></section>`;
    }
    if (state.serverItemsError) {
      return `<section class="library-empty-state"><p class="library-empty-subtitle">${escapeHtml(
        state.serverItemsError
      )}</p></section>`;
    }
    const items = this.applyLibrarySearch(
      Array.isArray(state.serverItems) ? state.serverItems : []
    );
    if (!items.length) {
      return `<section class="library-empty-state"><p class="library-empty-subtitle">${escapeHtml(
        this.librarySearchQuery
          ? t("search_no_results_title", {}, "No results")
          : t("servers_empty_library", {}, "This library has no titles.")
      )}</p></section>`;
    }
    return this.renderGrid(items);
  },

  renderCloudActions() {
    // The refresh control lives in the filter row now, beside the two pickers.
    return "";
  },

  formatCloudSize(sizeBytes) {
    const bytes = Number(sizeBytes || 0);
    if (!(bytes > 0)) return "";
    if (bytes >= 1000000000) return `${(bytes / 1000000000).toFixed(1)} GB`;
    return `${Math.round(bytes / 1000000)} MB`;
  },

  cloudTypeLabel(type) {
    const labels = {
      Torrent: ["cloud_library_type_torrents", "Torrents"],
      Usenet: ["cloud_library_type_usenet", "Usenet"],
      WebDownload: ["cloud_library_type_web", "Web"],
      File: ["cloud_library_type_files", "Files"]
    };
    const [key, fallback] = labels[type] || ["cloud_library_type_files", String(type || "")];
    return t(key, {}, fallback);
  },

  formatCloudStatus(status) {
    const value = String(status || "").trim();
    return value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : "";
  },

  formatCloudProgress(progressFraction) {
    if (progressFraction == null || progressFraction === "") return "";
    const value = Number(progressFraction);
    if (!Number.isFinite(value)) return "";
    return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
  },

  renderCloudLibraryContent(state) {
    if (state.cloudLibrary.isRefreshing && !state.visibleCloudItems.length) {
      return `<section class="library-empty-state">${renderLoadingIndicator({ size: "medium" })}<p class="library-empty-subtitle">${escapeHtml(t("library_syncing_library", {}, "Loading library"))}</p></section>`;
    }
    const serverSources = Array.isArray(state.cloudLibrary.serverSources)
      ? state.cloudLibrary.serverSources
      : [];
    const hasDebridProviders = (state.cloudLibrary.providers || []).length > 0;
    let emptyTitle = "";
    let emptySubtitle = "";
    if (!state.cloudLibrary.isEnabled) {
      emptyTitle = t("cloud_library_disabled_title", {}, "Cloud library is off");
      emptySubtitle = t(
        "cloud_library_disabled_message",
        {},
        "Turn on Cloud library in Connected Services settings."
      );
    } else if (!hasDebridProviders && !serverSources.length) {
      emptyTitle = t("cloud_library_connect_title", {}, "No cloud account connected");
      emptySubtitle = t(
        "cloud_library_connect_message",
        {},
        "Connect an account in Settings to browse cloud files."
      );
    } else if (!state.visibleCloudItems.length) {
      emptyTitle = t("cloud_library_empty_title", {}, "Nothing here yet");
      emptySubtitle = t(
        "cloud_library_empty_message",
        {},
        "No playable cloud files match the current filters."
      );
    }
    if (emptyTitle) {
      return `<section class="library-empty-state">${bookmarkOutlineSvg()}<h3 class="library-empty-title">${escapeHtml(emptyTitle)}</h3><p class="library-empty-subtitle">${escapeHtml(emptySubtitle)}</p></section>`;
    }
    return `
      <section class="library-grid-wrap library-cloud-grid-wrap">
        <div class="library-grid library-cloud-list">
          ${state.visibleCloudItems.map((item) => this.renderCloudItemCard(item, state)).join("")}
        </div>
      </section>
    `;
  },

  renderCloudItemCard(item, state) {
    const playableFiles = this.controller.playableFilesForCloudItem(item);
    const resolving = String(state.resolvingCloudFileKey || "").startsWith(item.stableKey);
    const kindLabel = item.libraryId
      ? item.kind === "series"
        ? "Series"
        : "Movie"
      : this.cloudTypeLabel(item.type);
    const fileSummary =
      playableFiles.length === 1
        ? playableFiles[0]?.name || item.name || ""
        : playableFiles.length > 1
          ? t(
              "cloud_library_playable_file_count",
              [playableFiles.length],
              `${playableFiles.length} playable files`
            )
          : t("cloud_library_no_playable_files", {}, "No playable files");
    const sourceLine = resolving
      ? t("cloud_library_opening", {}, "Opening…")
      : [item.providerName, kindLabel, fileSummary].filter(Boolean).join(" • ");
    const statusLine = [
      this.formatCloudStatus(item.status),
      this.formatCloudSize(item.sizeBytes),
      this.formatCloudProgress(item.progressFraction)
    ]
      .filter(Boolean)
      .join(" • ");
    return `
      <article class="library-grid-card library-cloud-list-card focusable${playableFiles.length ? "" : " is-unplayable"}${resolving ? " is-resolving" : ""}"
               data-action="openCloudItem"
               data-cloud-item-key="${escapeHtml(item.stableKey)}"
               data-focus-key="cloud:${escapeHtml(item.stableKey)}">
        <div class="library-cloud-list-copy">
          <div class="library-cloud-list-title">${escapeHtml(item.name)}</div>
          <div class="library-cloud-list-meta">${escapeHtml(sourceLine)}</div>
          ${statusLine ? `<div class="library-cloud-list-status">${escapeHtml(statusLine)}</div>` : ""}
        </div>
        <span class="material-icons library-cloud-list-play" aria-hidden="true">${resolving ? "hourglass_top" : "play_arrow"}</span>
      </article>
    `;
  },

  syncRenderedPickerValues() {
    const syncButton = this.container?.querySelector(
      '[data-action="refreshLibrary"].library-saved-sync'
    );
    const state = this.controller?.getState?.();
    if (syncButton instanceof HTMLElement && state) {
      const label = state.isSyncing
        ? t("library_syncing_btn", {}, "Syncing")
        : t("library_sync_btn", {}, "Sync");
      syncButton.disabled = Boolean(state.pendingOperation || state.isSyncing);
      syncButton.setAttribute("aria-busy", String(Boolean(state.isSyncing)));
      syncButton.setAttribute("aria-label", label);
      syncButton.title = label;
    }
    const valueByPicker = {
      list: this.controller.getSelectedListLabel(),
      type: this.controller.getSelectedTypeLabel(),
      sort: this.controller.getSelectedSortLabel(),
      genre: this.controller.getSelectedGenreLabel(),
      year: this.controller.getSelectedYearLabel(),
      cloud_provider:
        this.controller.state.availableCloudProviders.find(
          (option) => option.key === this.controller.state.selectedCloudProviderId
        )?.label || t("cloud_library_provider_all", {}, "All"),
      cloud_type:
        this.controller.state.availableCloudTypes.find(
          (option) => option.key === this.controller.state.selectedCloudType
        )?.label || t("cloud_library_type_all", {}, "All"),
      cloud_library:
        this.controller.state.availableCloudLibraries.find(
          (library) => library.id === this.controller.state.selectedCloudLibraryId
        )?.name || t("cloud_library_library_all", {}, "All")
    };
    Object.entries(valueByPicker).forEach(([picker, value]) => {
      const node = this.container?.querySelector(
        `.library-picker-anchor[data-picker="${selectorValue(picker)}"] .library-picker-value`
      );
      if (node instanceof HTMLElement) {
        node.textContent = value;
      }
    });
  },

  closePickerMenuInDom(picker = "") {
    if (!this.container) {
      return;
    }
    this.lastRenderedExpandedPicker = null;
    this.clearClosingPicker();
    Array.from(this.container.querySelectorAll(".library-picker-groups .library-picker")).forEach(
      (node) => {
        node.classList.remove("open", "closing");
        const menu = node.querySelector(".library-picker-menu");
        if (menu) {
          menu.remove();
        }
      }
    );
    Array.from(
      this.container.querySelectorAll(".library-picker-groups .library-picker-anchor")
    ).forEach((node) => {
      node.setAttribute("aria-expanded", "false");
    });
    this.syncRenderedPickerValues(this.controller.getState());
    const target = picker
      ? this.container.querySelector(
          `.library-picker-anchor[data-picker="${selectorValue(picker)}"]`
        )
      : null;
    if (target instanceof HTMLElement) {
      this.container.querySelectorAll(".focusable.focused").forEach((node) => {
        if (node !== target) {
          node.classList.remove("focused");
        }
      });
      this.setFocusedNode(target);
    }
  },

  updateRenderedLibraryContent(state, { preservePickerRow = true } = {}) {
    if (this.isCalendarView()) {
      return;
    }
    if (!this.container || !this.container.querySelector(".library-shell")) {
      this.requestRender();
      return;
    }

    const pickerMount = this.container.querySelector("#libraryPickerGroupsMount");
    if (pickerMount instanceof HTMLElement) {
      if (preservePickerRow) {
        this.syncRenderedPickerValues(state);
      } else {
        pickerMount.outerHTML = this.renderPickerGroups(state);
      }
    }

    const contentMount = this.container.querySelector("#libraryContentAreaMount");
    if (contentMount instanceof HTMLElement) {
      this.desktopMediaHoverPreview?.cancelForDrag?.();
      contentMount.outerHTML = this.renderLibraryContentArea(state);
    }

    this.buildGridRows();
    ScreenUtils.indexFocusables(this.container);
    if (Platform.isBrowser()) {
      bindDesktopNavigationEvents(this.container);
    } else {
      bindRootSidebarEvents(this.container, {
        currentRoute: "library",
        onSelectedAction: () => this.focusMainNode(),
        onExpandSidebar: () => this.focusSidebarNode()
      });
    }
    this.bindDesktopMediaHoverPreview();
    if (this.isModalFocusLocked()) {
      return;
    }

    if (this.pendingPickerRestore) {
      const target = this.container.querySelector(
        `.library-picker-anchor[data-picker="${selectorValue(this.pendingPickerRestore)}"]`
      );
      if (target instanceof HTMLElement) {
        this.setFocusedNode(target, { ensureVisible: false });
        this.pendingPickerRestore = null;
        return;
      }
    }

    this.restoreFocus();
  },

  renderGrid(items, gridClass = "") {
    const state = this.controller.getState();
    const landscape =
      Platform.isBrowser() && gridDrawsLandscape(items, this.layoutPrefs?.catalogCardOrientation);
    return `
      <section class="library-grid-wrap">
        <div class="library-grid${gridClass ? ` ${gridClass}` : ""}${landscape ? " is-landscape-cards" : ""}">
          ${items
            .map((item) => {
              const focusKey = `${item.type}:${item.id}`;
              const isWatched = isTitleItemWatched(item, state.watchedTitleIds);
              const metadata = Platform.isBrowser() ? libraryCardMetadata(item) : "";
              // Wide art for a wide card: a portrait poster cropped to 16:9
              // loses the faces it was composed around.
              const art = landscape
                ? item.background || item.backdrop || item.poster || ""
                : item.poster || "";
              return `
              <article class="library-grid-card focusable${landscape ? " is-landscape" : ""}"
                       data-action="openDetail"
                       data-item-id="${escapeHtml(item.id)}"
                       data-item-type="${escapeHtml(item.type || "movie")}"
                       data-item-title="${escapeHtml(item.name || item.id || "Untitled")}"
                       data-poster-src="${escapeHtml(item.poster || "")}"
                       data-backdrop-src="${escapeHtml(item.background || "")}"
                       data-addon-base-url="${escapeHtml(item.addonBaseUrl || "")}"
                       data-offline-item="${item.offlineItem ? "true" : "false"}"
                       data-focus-key="${escapeHtml(focusKey)}">
                <div class="library-grid-poster${art ? "" : " placeholder"}"${art ? ` style="background-image:url('${escapeHtml(art)}')"` : ""}>
                  ${isWatched ? renderTitleWatchedBadge({ className: "library-watched-badge", iconClassName: "library-watched-badge-svg" }) : ""}
                </div>
                <div class="library-grid-title">${escapeHtml(item.name || item.id || "Untitled")}</div>
                ${metadata ? `<div class="library-grid-meta">${escapeHtml(metadata)}</div>` : ""}
              </article>
            `;
            })
            .join("")}
        </div>
      </section>
    `;
  },

  getDesktopHoverPreviewItem(node) {
    if (!node?.matches?.(".library-grid-card.focusable[data-action='openDetail']")) {
      return null;
    }
    return {
      id: String(node.dataset.itemId || "").trim(),
      type: node.dataset.itemType || "movie",
      name: node.dataset.itemTitle || "Untitled",
      poster: node.dataset.posterSrc || "",
      background: node.dataset.backdropSrc || "",
      backdrop: node.dataset.backdropSrc || "",
      skipRemotePreviewMetadata: node.dataset.offlineItem === "true",
      allowTrailer: node.dataset.offlineItem !== "true",
      allowLibraryActions: node.dataset.offlineItem !== "true"
    };
  },

  bindDesktopMediaHoverPreview() {
    if (!Platform.isBrowser() || !this.container) {
      return;
    }
    this.desktopMediaHoverPreview ||= createDesktopMediaHoverPreview({
      getItem: (node) => this.getDesktopHoverPreviewItem(node),
      openDetail: (node) => this.activateNode(node),
      resolveTrailer: resolveDesktopMediaTrailerSource,
      resolveMetadata: resolveDesktopMediaPreviewMetadata,
      getLibraryMembership: getDesktopMediaLibraryMembership,
      toggleLibrary: toggleDesktopMediaLibraryMembership,
      openLibraryDestinationMenu: openDesktopMediaLibraryDestinationMenu,
      subscribeLibrarySource: subscribeDesktopMediaLibrarySource,
      cardSelector: ".library-grid-card.focusable[data-action='openDetail']",
      subtitleSelector: ".library-grid-meta"
    });
    this.desktopMediaHoverPreview.bind(this.container);
  },

  renderOfflineEmptyState() {
    return `
      <section class="library-empty-state">
        <span class="material-icons library-empty-icon" aria-hidden="true">cloud_off</span>
        <h3 class="library-empty-title">${escapeHtml(
          t("library_offline_title", {}, "You're offline")
        )}</h3>
        <p class="library-empty-subtitle">${escapeHtml(
          t(
            "library_offline_subtitle",
            {},
            "Saved and Cloud need a connection. Downloaded titles are still here."
          )
        )}</p>
      </section>
    `;
  },

  renderEmptyState() {
    // The shelf is not empty when a search simply matched nothing, and the
    // filter's wording ("No all yet") reads as nonsense there.
    const query = String(this.librarySearchQuery || "").trim();
    if (query) {
      return `
        <section class="library-empty-state">
          ${bookmarkOutlineSvg()}
          <h3 class="library-empty-title">${escapeHtml(t("library_search_empty_title", {}, "No matches"))}</h3>
          <p class="library-empty-subtitle">${escapeHtml(
            t("library_search_empty_subtitle", { query }, "Nothing in your library matches that.")
          )}</p>
        </section>
      `;
    }
    const state = this.controller.getState();
    if (state.sourceMode === "mdblist" && state.errorMessage && !state.listTabs.length) {
      return `<section class="library-empty-state">
        ${bookmarkOutlineSvg()}
        <p class="library-empty-subtitle">${escapeHtml(state.errorMessage)}</p>
      </section>`;
    }
    return `
      <section class="library-empty-state">
        ${bookmarkOutlineSvg()}
        <h3 class="library-empty-title">${escapeHtml(this.controller.getEmptyStateTitle())}</h3>
        <p class="library-empty-subtitle">${escapeHtml(this.controller.getEmptyStateSubtitle())}</p>
      </section>
    `;
  },

  applyOpenPickerOptionFocus() {
    const state = this.controller.getState();
    const picker = state.expandedPicker;
    if (!picker) {
      return false;
    }
    const options = Array.from(
      this.container?.querySelectorAll(
        `.library-picker.open .library-picker-option.focusable[data-picker="${selectorValue(picker)}"]`
      ) || []
    );
    if (!options.length) {
      return false;
    }
    const focusIndex = Math.max(
      0,
      Math.min(options.length - 1, Number(state.pickerFocusIndex || 0))
    );
    options.forEach((node, index) => {
      const focused = index === focusIndex;
      node.classList.toggle("focused", focused);
      node.classList.toggle("library-picker-option-target", focused);
    });
    const target = options[focusIndex] || options[0] || null;
    if (!target) {
      return false;
    }
    this.setFocusedNode(target);
    return true;
  },

  renderSavedSyncButton(state) {
    const label = state.isSyncing
      ? t("library_syncing_btn", {}, "Syncing")
      : t("library_sync_btn", {}, "Sync");
    return `<button class="library-saved-sync library-toolbar-icon focusable" type="button"
      data-action="refreshLibrary" ${state.pendingOperation || state.isSyncing ? "disabled" : ""}
      aria-busy="${Boolean(state.isSyncing)}"
      aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
      <span class="material-icons" aria-hidden="true">refresh</span>
    </button>`;
  },

  renderActions(state) {
    if (!["trakt", "mdblist"].includes(state.sourceMode)) {
      return "";
    }
    return `
      <section class="library-actions-row">
        <button class="library-action-button focusable library-primary${Platform.isBrowser() ? " library-manage-trigger" : ""}${state.showManageDialog ? " background-focused" : ""}"
                data-action="openManageLists"
                ${Platform.isBrowser() ? `type="button" aria-haspopup="dialog" aria-expanded="${Boolean(state.showManageDialog)}"` : ""}
                ${state.pendingOperation || state.isSyncing ? "disabled" : ""}>
          ${escapeHtml(t("library_manage_lists", {}, "Manage Lists"))}
        </button>
        ${
          Platform.isBrowser()
            ? ""
            : `<button class="library-action-button focusable library-primary"
                data-action="refreshLibrary"
                ${state.pendingOperation || state.isSyncing ? "disabled" : ""}>
          ${escapeHtml(state.isSyncing ? t("library_syncing_btn", {}, "Syncing") : t("library_sync_btn", {}, "Sync"))}
        </button>`
        }
      </section>
    `;
  },

  renderManageListsDialog(state) {
    if (!state.showManageDialog || state.listEditorState || state.showDeleteConfirm) {
      return "";
    }
    const personalTabs = state.listTabs.filter(isManageablePersonalList);
    return `
      <div class="library-overlay library-manage-overlay">
        <section class="library-dialog library-manage-dialog" role="dialog" aria-modal="true" aria-labelledby="libraryManageTitle">
          <div class="library-manage-stack">
            <h3 id="libraryManageTitle" class="library-dialog-title library-manage-title">${escapeHtml(state.sourceMode === "mdblist" ? t("library_manage_mdblist_lists", {}, "Manage MDBList Lists") : t("library_manage_trakt_lists", {}, "Manage Trakt Lists"))}</h3>
            ${state.errorMessage ? `<p class="library-dialog-error library-manage-error">${escapeHtml(state.errorMessage)}</p>` : ""}
            <div class="library-manage-list${personalTabs.length ? " has-items" : ""}">
              ${
                personalTabs.length
                  ? personalTabs
                      .map(
                        (tab) => `
                    <button class="library-manage-list-button focusable${tab.key === state.manageSelectedListKey ? " selected" : ""}"
                            data-action="selectManageList"
                            aria-pressed="${tab.key === state.manageSelectedListKey}"
                            data-list-key="${escapeHtml(tab.key)}"
                            ${state.pendingOperation ? "disabled" : ""}>
                      <span class="library-manage-list-label">${escapeHtml(tab.title)}</span>
                    </button>
                  `
                      )
                      .join("")
                  : `<div class="library-manage-empty">${escapeHtml(t("library_no_lists", {}, "No personal lists yet."))}</div>`
              }
            </div>
            <div class="library-manage-actions-row">
              <button class="library-action-button focusable" data-action="createList" ${state.pendingOperation ? "disabled" : ""}>${escapeHtml(t("library_list_create", {}, "Create"))}</button>
              <button class="library-action-button focusable" data-action="editList" ${state.pendingOperation || !state.manageSelectedListKey ? "disabled" : ""}>${escapeHtml(t("library_list_edit", {}, "Edit"))}</button>
              ${
                state.sourceMode === "trakt"
                  ? `
              <button class="library-action-button focusable" data-action="moveListUp" ${state.pendingOperation || !state.manageSelectedListKey ? "disabled" : ""}>${escapeHtml(t("library_list_move_up", {}, "Move Up"))}</button>
              <button class="library-action-button focusable" data-action="moveListDown" ${state.pendingOperation || !state.manageSelectedListKey ? "disabled" : ""}>${escapeHtml(t("library_list_move_down", {}, "Move Down"))}</button>`
                  : ""
              }
            </div>
            <div class="library-manage-actions-row">
              <button class="library-action-button focusable danger" data-action="deleteList" ${state.pendingOperation || !state.manageSelectedListKey ? "disabled" : ""}>${escapeHtml(t("library_list_delete", {}, "Delete"))}</button>
              <button class="library-action-button focusable" data-action="closeManageLists" ${state.pendingOperation ? "disabled" : ""}>${escapeHtml(t("library_list_close", {}, "Close"))}</button>
            </div>
          </div>
        </section>
      </div>
    `;
  },

  renderListEditorDialog(state) {
    if (!state.listEditorState) {
      return "";
    }
    const editor = state.listEditorState;
    return `
      <div class="library-overlay">
        <section class="library-dialog library-list-editor" role="dialog" aria-modal="true" aria-labelledby="libraryEditorTitle">
          <h3 id="libraryEditorTitle" class="library-dialog-title">${escapeHtml(editor.mode === "create" ? t("library_list_create_dialog_title", {}, "Create List") : t("library_list_edit_dialog_title", {}, "Edit List"))}</h3>
          <label class="library-dialog-field library-outlined-field">
            <input class="library-dialog-input focusable"
                   data-editor-field="name"
                   aria-label="${escapeHtml(t("library_list_name_label", {}, "Name"))}"
                   placeholder=" "
                   value="${escapeHtml(editor.name)}"
                   ${state.pendingOperation ? "disabled" : ""} />
            <span class="library-dialog-field-label">${escapeHtml(t("library_list_name_label", {}, "Name"))}</span>
          </label>
          ${
            state.sourceMode === "mdblist"
              ? ""
              : `<label class="library-dialog-field library-outlined-field">
            <textarea class="library-dialog-textarea focusable"
                      data-editor-field="description"
                      aria-label="${escapeHtml(t("library_list_description_label", {}, "Description"))}"
                      placeholder=" "
                      ${state.pendingOperation ? "disabled" : ""}>${escapeHtml(editor.description)}</textarea>
            <span class="library-dialog-field-label">${escapeHtml(t("library_list_description_label", {}, "Description"))}</span>
          </label>`
          }
          <div class="library-dialog-field library-privacy-field">
            <span class="library-privacy-label">${escapeHtml(t("library_list_privacy", {}, "Privacy"))}</span>
            <div class="library-privacy-row">
              ${(state.sourceMode === "mdblist"
                ? LIBRARY_PRIVACY_OPTIONS.filter((value) => ["private", "public"].includes(value))
                : LIBRARY_PRIVACY_OPTIONS
              )
                .map(
                  (privacy) => `
                <button class="library-privacy-button focusable${privacy === editor.privacy ? " selected" : ""}"
                        data-action="selectPrivacy"
                        data-privacy="${privacy}"
                        ${state.pendingOperation ? "disabled" : ""}>
                  ${escapeHtml(privacy.charAt(0).toUpperCase() + privacy.slice(1))}
                </button>
              `
                )
                .join("")}
            </div>
          </div>
          <div class="library-dialog-actions library-editor-actions">
            ${Platform.isBrowser() ? `<button class="library-action-button focusable" data-action="cancelListEditor" ${state.pendingOperation ? "disabled" : ""}>${escapeHtml(t("common.cancel", {}, "Cancel"))}</button>` : ""}
            <button class="library-action-button focusable"
                    data-action="saveListEditor"
                    ${state.pendingOperation ? "disabled" : ""}>
              ${escapeHtml(state.pendingOperation ? t("action_saving", {}, "Saving…") : t("action_save", {}, "Save"))}
            </button>
          </div>
        </section>
      </div>
    `;
  },

  renderDeleteDialog(state) {
    if (!state.showDeleteConfirm) {
      return "";
    }
    return `
      <div class="library-overlay">
        <section class="library-dialog library-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="libraryDeleteTitle">
          <h3 id="libraryDeleteTitle" class="library-dialog-title">${escapeHtml(t("library_delete_title", {}, "Delete this list?"))}</h3>
          <p class="library-dialog-subtitle">${escapeHtml(state.sourceMode === "mdblist" ? t("library_delete_mdblist_subtitle", {}, "This removes the list from MDBList.") : t("library_delete_subtitle", {}, "This removes the list and all list items from Trakt."))}</p>
          <div class="library-dialog-actions library-delete-actions">
            ${Platform.isBrowser() ? `<button class="library-action-button focusable" data-action="cancelDeleteList" ${state.pendingOperation ? "disabled" : ""}>${escapeHtml(t("common.cancel", {}, "Cancel"))}</button>` : ""}
            <button class="library-action-button focusable danger"
                    data-action="confirmDeleteList"
                    ${state.pendingOperation ? "disabled" : ""}>
              ${escapeHtml(t("library_list_delete", {}, "Delete"))}
            </button>
          </div>
        </section>
      </div>
    `;
  },

  renderCloudFilePickerDialog(state) {
    const item = state.cloudFilePickerItem;
    if (!item) return "";
    const files = this.controller.playableFilesForCloudItem(item);
    return `
      <div class="library-overlay">
        <section class="library-dialog library-cloud-file-dialog">
          <h3 class="library-dialog-title">${escapeHtml(
            t("cloud_library_file_picker_title", {}, "Choose a file to play")
          )}</h3>
          <p class="library-dialog-subtitle">${escapeHtml(item.name)}</p>
          <div class="library-cloud-file-list" data-cloud-item-key="${escapeHtml(item.stableKey)}">
            ${files
              .map((file) => {
                const key = `${item.stableKey}:${file.stableKey}`;
                const resolving = state.resolvingCloudFileKey === key;
                return `
                  <button class="library-cloud-file-button focusable"
                          data-action="playCloudFile"
                          data-cloud-item-key="${escapeHtml(item.stableKey)}"
                          data-cloud-file-key="${escapeHtml(file.stableKey)}"
                          ${resolving ? "disabled" : ""}>
                    <span>${escapeHtml(file.name)}</span>
                    <small>${escapeHtml(
                      resolving
                        ? t("cloud_library_opening", {}, "Opening…")
                        : this.formatCloudSize(file.sizeBytes)
                    )}</small>
                  </button>
                `;
              })
              .join("")}
          </div>
        </section>
      </div>
    `;
  },

  render() {
    this.cancelScheduledRender();
    if (
      deferUntilNavigationSearchIdle(this.container, () => {
        if (Router.getCurrent() === "library") this.render();
      })
    )
      return;
    this.layoutPrefs = LayoutPreferences.get();
    const useDesktopNavigation = Platform.isBrowser();
    this.sidebarExpanded = Boolean(this.layoutPrefs?.modernSidebar && this.sidebarExpanded);
    const state = this.controller.getState();
    const previousFileList = this.container.querySelector(".library-cloud-file-list");
    const fileScrollTop =
      state.cloudFilePickerItem &&
      previousFileList?.dataset.cloudItemKey === state.cloudFilePickerItem.stableKey
        ? previousFileList.scrollTop
        : 0;
    const expandedPicker = state.expandedPicker || null;
    if (this.lastRenderedExpandedPicker && this.lastRenderedExpandedPicker !== expandedPicker) {
      this.startClosingPicker(this.lastRenderedExpandedPicker);
    }
    if (expandedPicker && this.closingPicker === expandedPicker) {
      this.clearClosingPicker();
    }
    this.lastRenderedExpandedPicker = expandedPicker;
    // Poster geometry lives in CSS (.library-shell). It used to be written here
    // as an inline custom property, which no stylesheet can override, so a
    // responsive breakpoint could never retune it.
    if (
      (state.isLoading || state.isSyncing) &&
      !this.isDownloadedView() &&
      !this.isCalendarView()
    ) {
      this.renderLoading();
      ScreenUtils.indexFocusables(this.container);
      if (!this.layoutPrefs?.modernSidebar) {
        setLegacySidebarExpanded(this.container, false);
      }
      return;
    }

    this.desktopMediaHoverPreview?.cancelForDrag?.();
    this.container.innerHTML = `
      <div class="home-shell library-shell${useDesktopNavigation ? " desktop-navigation-enabled" : ""}${this.libraryRouteEnterPending ? " library-route-enter" : ""}">
        ${
          useDesktopNavigation
            ? renderDesktopNavigation({ selectedRoute: "library", profile: this.sidebarProfile })
            : this.renderSidebar()
        }
        <main class="home-main library-main${this.isCalendarView() ? " is-calendar-view" : ""}">
          <section class="library-page${this.isCalendarView() ? " is-calendar-view" : ""}">
            <header class="library-page-header page-heading" data-page-heading>
              <div class="library-page-heading">
                <h1 class="library-page-title page-heading-title">${escapeHtml(t("library_title", {}, "Library"))}</h1>
              </div>
              ${Platform.isBrowser() ? renderNavigationRevealButton() : ""}
            </header>

            <div class="library-tabs-row">
              ${this.renderViewModeTabs(state)}
            </div>
            ${this.renderPickerGroups(state)}
            ${
              libraryUsesInlineSearch() ||
              state.viewMode === LIBRARY_VIEW_MODE.SERVERS ||
              this.isCalendarView()
                ? ""
                : this.renderLibrarySearchField(state)
            }

            ${this.renderLibraryContentArea(state)}
          </section>
        </main>
        ${this.renderManageListsDialog(state)}
        ${this.renderListEditorDialog(state)}
        ${this.renderDeleteDialog(state)}
        ${this.renderCloudFilePickerDialog(state)}
      </div>
    `;
    this.libraryRouteEnterPending = false;

    this.syncEmbeddedCalendar();
    this.buildGridRows();
    ScreenUtils.indexFocusables(this.container);
    if (useDesktopNavigation) {
      bindDesktopNavigationEvents(this.container);
    } else {
      bindRootSidebarEvents(this.container, {
        currentRoute: "library",
        onSelectedAction: () => this.focusMainNode(),
        onExpandSidebar: () => this.focusSidebarNode()
      });
    }
    this.bindDesktopMediaHoverPreview();
    const fileList = this.container.querySelector(".library-cloud-file-list");
    if (fileList && fileScrollTop) fileList.scrollTop = fileScrollTop;
    if (this.pendingVerticalScrollTop != null) {
      setBrowserVerticalScrollTop(this.pendingVerticalScrollTop, this.container);
      this.pendingVerticalScrollTop = null;
    }
    if (this.isModalFocusLocked()) {
      return;
    }
    this.restoreFocus();
  },

  isPosterHoldTarget(node) {
    return Boolean(node?.matches?.(".library-grid-card.focusable[data-action='openDetail']"));
  },

  cancelPendingPosterHold() {
    if (this.pendingPosterHoldTimer) {
      clearTimeout(this.pendingPosterHoldTimer);
      this.pendingPosterHoldTimer = null;
    }
    this.pendingPosterHoldTarget = null;
  },

  hasPendingPosterHold(node) {
    const pending = this.pendingPosterHoldTarget;
    if (!pending || !node) {
      return false;
    }
    return String(node.dataset.focusKey || "") === String(pending.focusKey || "");
  },

  startPendingPosterHold(node) {
    if (!this.isPosterHoldTarget(node)) {
      return false;
    }
    this.cancelPendingPosterHold();
    this.pendingPosterHoldTarget = {
      focusKey: String(node.dataset.focusKey || "")
    };
    this.pendingPosterHoldTimer = setTimeout(() => {
      this.pendingPosterHoldTimer = null;
      const current =
        this.container?.querySelector(
          ".library-grid-card.focusable.focused[data-action='openDetail']"
        ) || null;
      if (!this.hasPendingPosterHold(current)) {
        return;
      }
      this.pendingPosterHoldTarget.holdTriggered = true;
      void this.openPosterOptionsMenu(current);
    }, POSTER_HOLD_DELAY_MS);
    return true;
  },

  completePendingPosterHold(node, event = null) {
    const pending = this.pendingPosterHoldTarget;
    if (!pending) {
      return false;
    }
    const holdTriggered = Boolean(pending.holdTriggered);
    const heldLongEnough = Number(event?.keyDownDurationMs || 0) >= POSTER_HOLD_DELAY_MS;
    const shouldOpenHoldMenu = !holdTriggered && heldLongEnough && this.hasPendingPosterHold(node);
    this.cancelPendingPosterHold();
    if (holdTriggered || shouldOpenHoldMenu) {
      if (shouldOpenHoldMenu) {
        void this.openPosterOptionsMenu(node);
      }
      return true;
    }
    if (!this.isPosterHoldTarget(node)) {
      return false;
    }
    void this.activateNode(node);
    return true;
  },

  async openPosterOptionsMenu(node, invokeOptions = {}) {
    const item = posterItemFromNode(node, node?.dataset?.itemType || "movie");
    if (!item?.id) {
      return false;
    }
    if (node.dataset.focusKey) {
      this.controller.setFocusedPosterKey(node.dataset.focusKey);
    }
    this.pendingPosterOptionsFocusKey = node.dataset.focusKey || "";
    if (!this.posterOptionsController) {
      this.posterOptionsController = new PosterOptionsDialogController({
        onDetails: (target) => {
          const serverCollection = mediaServerCollectionRoute(target);
          if (serverCollection) {
            Router.navigate("folderDetail", serverCollection);
            return;
          }
          Router.navigate("detail", {
            itemId: target.id,
            itemType: target.type || "movie",
            fallbackTitle: target.title || "Untitled",
            fallbackPoster: target.poster || "",
            fallbackBackground: target.background || "",
            addonBaseUrl: target.addonBaseUrl || "",
            addonId: target.addonId || "",
            addonName: target.addonName || "",
            catalogType: target.catalogType || target.type || "movie"
          });
        },
        onDismiss: () => {
          if (this.pendingPosterOptionsFocusKey) {
            this.controller.setFocusedPosterKey(this.pendingPosterOptionsFocusKey);
          }
          this.pendingPosterOptionsFocusKey = "";
          this.render();
        },
        onChanged: () => {
          void this.controller.reload({ preserveOverlay: true });
        }
      });
    }
    this.suppressHoldMenuEnterUntilKeyUp = true;
    return this.posterOptionsController.open(item, {
      focusKey: node.dataset.focusKey || "",
      ...invokeOptions
    });
  },

  closePosterOptionsMenu() {
    if (!this.posterOptionsController?.dialog) {
      return false;
    }
    this.posterOptionsController.destroy();
    return true;
  },

  getMainFocusSelector(node) {
    if (!node) {
      return "";
    }
    if (node.dataset.focusKey) {
      return `.focusable[data-focus-key="${selectorValue(node.dataset.focusKey)}"]`;
    }
    if (node.dataset.action === "togglePicker" && node.dataset.picker) {
      return `.library-picker-anchor[data-picker="${selectorValue(node.dataset.picker)}"]`;
    }
    if (node.dataset.action) {
      return `.focusable[data-action="${selectorValue(node.dataset.action)}"]`;
    }
    return "";
  },

  resolveLastMainFocus() {
    const selector = this.getMainFocusSelector(this.lastMainFocus);
    return (
      (selector ? this.container?.querySelector(selector) : null) ||
      this.container?.querySelector(".library-picker-anchor.focusable") ||
      this.container?.querySelector(".library-grid-card.focusable") ||
      this.container?.querySelector(".home-main .focusable") ||
      null
    );
  },

  resolveMainEntryFocus() {
    return (
      this.container?.querySelector(".library-picker-row .library-picker-anchor.focusable") ||
      this.resolveLastMainFocus() ||
      null
    );
  },

  restoreFocus() {
    if (this.isModalFocusLocked()) {
      return;
    }
    const state = this.controller.getState();

    // When the sidebar is the active focus zone, keep focus there across
    // re-renders (e.g. a background library sync) instead of snapping back to
    // the last content item, which visually collapses the open sidebar.
    const sidebarActive =
      this.focusZone === "sidebar" &&
      !state.listEditorState &&
      !state.showDeleteConfirm &&
      !state.showManageDialog &&
      !state.cloudFilePickerItem &&
      !this.downloadedPickerOpen &&
      !state.expandedPicker;
    if (sidebarActive) {
      const sidebarNode =
        getRootSidebarSelectedNode(this.container, this.layoutPrefs) ||
        getRootSidebarNodes(this.container, this.layoutPrefs)[0] ||
        null;
      if (sidebarNode) {
        this.setFocusedNode(sidebarNode, { ensureVisible: false });
        return;
      }
    }

    let selector = null;

    if (state.listEditorState) {
      selector = ".library-list-editor .focusable";
    } else if (state.showDeleteConfirm) {
      selector = ".library-delete-dialog .focusable";
    } else if (state.showManageDialog) {
      selector = state.manageSelectedListKey
        ? `.library-manage-list-button[data-list-key="${selectorValue(state.manageSelectedListKey)}"]`
        : ".library-manage-dialog .focusable";
    } else if (state.cloudFilePickerItem) {
      const file = this.pendingCloudFileKey;
      selector =
        file && this.container.querySelector(`[data-cloud-file-key="${selectorValue(file)}"]`)
          ? `[data-cloud-file-key="${selectorValue(file)}"]`
          : ".library-cloud-file-dialog .focusable";
    } else if (this.downloadedPickerOpen) {
      selector = `.library-picker.open .library-picker-option[data-picker="downloaded_type"][data-option-index="${this.downloadedPickerFocusIndex}"]`;
    } else if (state.expandedPicker) {
      selector = `.library-picker.open .library-picker-option[data-option-index="${Number(state.pickerFocusIndex || 0)}"]`;
    } else if (this.pendingPickerRestore) {
      selector = `.library-picker-anchor[data-picker="${selectorValue(this.pendingPickerRestore)}"]`;
    } else if (this.pendingCloudSearchFocus) {
      selector = ".library-cloud-search-input.focusable";
    } else if (this.lastMainFocus?.matches?.(".library-picker-anchor, .library-layout-toggle")) {
      selector = this.getMainFocusSelector(this.lastMainFocus);
    } else if (state.lastFocusedPosterKey) {
      selector = `.library-grid-card[data-focus-key="${selectorValue(state.lastFocusedPosterKey)}"]`;
    } else {
      selector = null;
    }

    const actionRestoreTarget = this.pendingActionRestore
      ? this.container?.querySelector(
          `.focusable[data-action="${selectorValue(this.pendingActionRestore)}"]`
        )
      : null;
    const target =
      (selector ? this.container?.querySelector(selector) : null) ||
      actionRestoreTarget ||
      (this.focusZone === "sidebar"
        ? getRootSidebarSelectedNode(this.container, this.layoutPrefs)
        : null) ||
      (this.focusZone === "content" ? this.resolveLastMainFocus() : null) ||
      this.container?.querySelector(".library-primary.focusable") ||
      getRootSidebarSelectedNode(this.container, this.layoutPrefs) ||
      this.container?.querySelector(".focusable");
    if (!target) {
      return;
    }
    // Content refreshes rebuild filter results. Keep the existing focused-card
    // identity, but never turn that passive restoration into a scroll anchor.
    this.setFocusedNode(target, { ensureVisible: false });
    if (this.pendingPresentationModeScroll && Platform.isBrowser()) {
      this.pendingPresentationModeScroll = false;
      this.scrollPresentationControlsIntoView();
    }
    if (this.pendingCloudSearchFocus) {
      this.pendingCloudSearchFocus = false;
    }
    if (this.pendingPickerRestore) {
      this.pendingPickerRestore = null;
    }
    if (this.pendingActionRestore && target === actionRestoreTarget) {
      this.pendingActionRestore = null;
    }
  },

  scrollPresentationControlsIntoView() {
    const header = this.container?.querySelector(".library-page-header");
    if (!(header instanceof HTMLElement)) {
      return;
    }
    const navbarOffset = 88;
    // Relative to whatever is really scrolling -- the document when Library is
    // the bottom screen, its own container when it is layered over another.
    const owner = getBrowserVerticalScrollOwner(this.container);
    if (!owner) {
      return;
    }
    const top = Math.max(
      0,
      Number(owner.scrollTop || 0) + header.getBoundingClientRect().top - navbarOffset
    );
    setBrowserVerticalScrollTop(top, this.container);
  },

  getFocusScopeSelector() {
    const state = this.controller.getState();
    if (state.listEditorState) {
      return ".library-list-editor .focusable";
    }
    if (state.showDeleteConfirm) {
      return ".library-delete-dialog .focusable";
    }
    if (state.showManageDialog) {
      return ".library-manage-dialog .focusable";
    }
    if (state.cloudFilePickerItem) {
      return ".library-cloud-file-dialog .focusable";
    }
    if (state.expandedPicker) {
      return ".library-picker.open .focusable";
    }
    if (this.focusZone === "sidebar") {
      return ".home-sidebar .focusable, .modern-sidebar-panel .focusable";
    }
    return ".home-main .focusable";
  },

  getScopedFocusedNode() {
    const scopeSelector = String(this.getFocusScopeSelector() || "").trim();
    if (!scopeSelector) {
      return this.container?.querySelector(".focusable.focused") || null;
    }
    return (
      Array.from(this.container?.querySelectorAll(scopeSelector) || []).find((node) =>
        node.classList?.contains("focused")
      ) ||
      this.container?.querySelector(".focusable.focused") ||
      null
    );
  },

  resolvePreferredActionsRowNode() {
    const buttons = Array.from(
      this.container?.querySelectorAll(".library-actions-row .focusable") || []
    );
    if (!buttons.length) {
      return null;
    }
    return (
      buttons.find(
        (node) => String(node.dataset.action || "") === this.lastActionsRowAction && !node.disabled
      ) ||
      buttons.find((node) => !node.disabled) ||
      buttons[0] ||
      null
    );
  },

  resolvePreferredPickerRowNode(referenceNode = null) {
    const controls = this.getPickerRowFocusables();
    if (!controls.length) {
      return null;
    }
    const remembered =
      this.lastMainFocus && this.lastMainFocus.closest?.(".library-picker-row")
        ? this.resolveLastMainFocus()
        : null;
    return remembered || findNearestNodeByCenterX(referenceNode, controls) || controls[0] || null;
  },

  renderGroupedLibraryContent() {
    const groups = this.controller.getGroupedItems();
    if (!groups.length) {
      return this.renderGrid(this.controller.getState().visibleItems);
    }
    return `
      <div class="library-grouped-content">
        ${groups
          .map(
            (group) => `
              <section class="library-status-section">
                <h2 class="library-status-heading">${escapeHtml(group.title)}</h2>
                ${this.renderGrid(group.items)}
              </section>
            `
          )
          .join("")}
      </div>
    `;
  },

  getPickerRowFocusables() {
    return Array.from(
      this.container?.querySelectorAll(
        ".library-picker-row .library-picker-anchor.focusable, .library-picker-row .library-clear-filters.focusable, .library-picker-row .library-toolbar-icon.focusable"
      ) || []
    ).filter((node) => !node.disabled);
  },

  resolveRelativePickerRowNode(current, direction) {
    if (
      !current ||
      !current.matches?.(".library-picker-anchor.focusable, .library-clear-filters.focusable") ||
      !current.closest?.(".library-picker-row")
    ) {
      return null;
    }
    const controls = this.getPickerRowFocusables();
    if (!controls.length) {
      return null;
    }
    const rows = groupNodesByRow(controls);
    const rowIndex = rows.findIndex((row) => row.nodes.includes(current));
    if (rowIndex < 0) {
      return null;
    }
    const targetRow =
      direction === "up" ? rows[rowIndex - 1] : direction === "down" ? rows[rowIndex + 1] : null;
    if (!targetRow?.nodes?.length) {
      return null;
    }
    return findNearestNodeByCenterX(current, targetRow.nodes) || targetRow.nodes[0] || null;
  },

  resolvePreferredGridNode(referenceNode = null) {
    const cards = Array.from(
      this.container?.querySelectorAll(".library-grid-card.focusable") || []
    );
    if (!cards.length) {
      return null;
    }
    const remembered =
      this.lastMainFocus && this.lastMainFocus.closest?.(".library-grid")
        ? this.resolveLastMainFocus()
        : null;
    return remembered || findNearestNodeByCenterX(referenceNode, cards) || cards[0] || null;
  },

  buildGridRows() {
    const cards = Array.from(
      this.container?.querySelectorAll(".library-grid-card.focusable") || []
    );
    this.gridRows = cards.length ? groupNodesByRow(cards) : [];
  },

  resolveRelativeGridNode(current, direction) {
    if (!current || !current.matches?.(".library-grid-card.focusable")) {
      return null;
    }
    const rows = this.gridRows || [];
    if (!rows.length) {
      return null;
    }
    const currentRect = current.getBoundingClientRect();
    const currentCenterX = currentRect.left + currentRect.width / 2;
    const rowIndex = rows.findIndex((row) => row.nodes.includes(current));
    if (rowIndex < 0) {
      return null;
    }
    const currentRow = rows[rowIndex];
    const columnIndex = Math.max(0, currentRow.nodes.indexOf(current));

    if (direction === "left") {
      return currentRow.nodes[columnIndex - 1] || current;
    }
    if (direction === "right") {
      return currentRow.nodes[columnIndex + 1] || current;
    }
    if (direction === "up") {
      const previousRow = rows[rowIndex - 1];
      return previousRow ? findNearestNodeByCenterX(current, previousRow.nodes) : current;
    }
    if (direction === "down") {
      const nextRow = rows[rowIndex + 1];
      if (!nextRow) {
        return current;
      }
      let bestNode = nextRow.nodes[0] || null;
      let bestDistance = Number.POSITIVE_INFINITY;
      nextRow.nodes.forEach((node) => {
        const rect = node.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const distance = Math.abs(centerX - currentCenterX);
        if (distance < bestDistance) {
          bestDistance = distance;
          bestNode = node;
        }
      });
      return bestNode;
    }
    return null;
  },

  isTopGridRowNode(node) {
    if (!node?.matches?.(".library-grid-card.focusable")) {
      return false;
    }
    return Boolean(this.gridRows?.[0]?.nodes?.includes(node));
  },

  handleActionsRowNavigation(event, current) {
    if (!current || !current.closest?.(".library-actions-row")) {
      return false;
    }
    const code = Number(event?.keyCode || 0);
    if (code === 37 || code === 39) {
      const buttons = Array.from(
        this.container?.querySelectorAll(".library-actions-row .focusable") || []
      ).filter((node) => !node.disabled);
      if (!buttons.length) {
        return false;
      }
      const currentIndex = Math.max(0, buttons.indexOf(current));
      const nextIndex = Math.max(
        0,
        Math.min(buttons.length - 1, currentIndex + (code === 37 ? -1 : 1))
      );
      event?.preventDefault?.();
      this.setFocusedNode(buttons[nextIndex] || current);
      return true;
    }
    if (code === 38) {
      const target = this.resolvePreferredPickerRowNode(current);
      if (!target) {
        return false;
      }
      event?.preventDefault?.();
      this.setFocusedNode(target);
      return true;
    }
    if (code === 40) {
      const target = this.resolvePreferredGridNode(current);
      if (!target) {
        return false;
      }
      event?.preventDefault?.();
      this.setFocusedNode(target);
      return true;
    }
    return false;
  },

  handleContentRowMemoryNavigation(event, current) {
    const state = this.controller.state;
    if (state.sourceMode === "local" || state.expandedPicker || !current) {
      return false;
    }
    const code = Number(event?.keyCode || 0);
    const isTopGridRow = this.isTopGridRowNode(current);
    const fromPickerRow =
      code === 40 &&
      current.matches?.(".library-picker-anchor.focusable") &&
      Boolean(current.closest?.(".library-picker-row"));
    const fromGrid =
      code === 38 &&
      current.matches?.(".library-grid-card.focusable") &&
      Boolean(current.closest?.(".library-grid")) &&
      isTopGridRow;
    const fromActionsRow = current.closest?.(".library-actions-row") || null;
    if (fromActionsRow) {
      return this.handleActionsRowNavigation(event, current);
    }
    if (!fromPickerRow && !fromGrid) {
      return false;
    }
    const target = this.resolvePreferredActionsRowNode();
    if (!target) {
      return false;
    }
    event?.preventDefault?.();
    this.setFocusedNode(target);
    return true;
  },

  handleFilterRowHorizontalNavigation(event, current) {
    if (
      !current ||
      !current.matches?.(
        ".library-picker-anchor.focusable, .library-clear-filters.focusable, .library-toolbar-icon.focusable"
      ) ||
      !current.closest?.(".library-picker-row")
    ) {
      return false;
    }
    const code = Number(event?.keyCode || 0);
    const delta = code === 37 ? -1 : code === 39 ? 1 : 0;
    if (!delta) {
      return false;
    }
    const controls = this.getPickerRowFocusables();
    if (!controls.length) {
      return false;
    }
    const currentIndex = Math.max(0, controls.indexOf(current));
    const nextIndex = Math.max(0, Math.min(controls.length - 1, currentIndex + delta));
    if (nextIndex === currentIndex) {
      event?.preventDefault?.();
      return true;
    }
    const target = controls[nextIndex] || null;
    if (!target) {
      return false;
    }
    event?.preventDefault?.();
    this.setFocusedNode(target);
    return true;
  },

  handleFilterRowVerticalNavigation(event, current) {
    if (
      !current ||
      !current.matches?.(".library-picker-anchor.focusable, .library-clear-filters.focusable") ||
      !current.closest?.(".library-picker-row")
    ) {
      return false;
    }
    const code = Number(event?.keyCode || 0);
    const direction = code === 38 ? "up" : code === 40 ? "down" : "";
    if (!direction) {
      return false;
    }
    const target = this.resolveRelativePickerRowNode(current, direction);
    if (!target || target === current) {
      return false;
    }
    event?.preventDefault?.();
    this.setFocusedNode(target);
    return true;
  },

  handleGridNavigation(event, current) {
    if (
      !current ||
      !current.matches?.(".library-grid-card.focusable") ||
      !current.closest?.(".library-grid")
    ) {
      return false;
    }
    const code = Number(event?.keyCode || 0);
    const direction =
      code === 37 ? "left" : code === 39 ? "right" : code === 38 ? "up" : code === 40 ? "down" : "";
    if (!direction) {
      return false;
    }
    if (direction === "up") {
      const target = this.resolveRelativeGridNode(current, direction);
      if (target && target !== current) {
        event?.preventDefault?.();
        this.setFocusedNode(target);
        return true;
      }
      const pickerTarget = this.resolvePreferredPickerRowNode(current);
      if (!pickerTarget || pickerTarget === current) {
        return false;
      }
      event?.preventDefault?.();
      this.setFocusedNode(pickerTarget);
      return true;
    }
    const target = this.resolveRelativeGridNode(current, direction);
    if (!target) {
      return false;
    }
    event?.preventDefault?.();
    this.setFocusedNode(target);
    return true;
  },

  handleSidebarVerticalNavigation(event, current) {
    if (!current || !this.isSidebarNode(current)) {
      return false;
    }
    const code = Number(event?.keyCode || 0);
    const delta = code === 38 ? -1 : code === 40 ? 1 : 0;
    if (!delta) {
      return false;
    }
    const nodes = getRootSidebarNodes(this.container, this.layoutPrefs);
    if (!nodes.length) {
      return false;
    }
    const currentIndex = Math.max(0, nodes.indexOf(current));
    const nextIndex = Math.max(0, Math.min(nodes.length - 1, currentIndex + delta));
    event?.preventDefault?.();
    this.setFocusedNode(nodes[nextIndex] || current);
    return true;
  },

  resolvePreferredPrivacyNode() {
    const options = Array.from(
      this.container?.querySelectorAll(".library-list-editor .library-privacy-button.focusable") ||
        []
    );
    if (!options.length) {
      return null;
    }
    return (
      options.find(
        (node) => String(node.dataset.privacy || "") === this.lastPrivacyFocus && !node.disabled
      ) ||
      options.find((node) => node.classList.contains("selected") && !node.disabled) ||
      options.find((node) => !node.disabled) ||
      options[0] ||
      null
    );
  },

  handlePrivacyMemoryNavigation(event, current) {
    const state = this.controller.getState();
    if (!state.listEditorState || !current) {
      return false;
    }
    const code = Number(event?.keyCode || 0);
    if ((code === 37 || code === 39) && current.matches?.(".library-privacy-button.focusable")) {
      const options = Array.from(
        this.container?.querySelectorAll(
          ".library-list-editor .library-privacy-button.focusable"
        ) || []
      ).filter((node) => !node.disabled);
      const currentIndex = options.indexOf(current);
      if (currentIndex < 0) {
        return false;
      }
      const delta = code === 37 ? -1 : 1;
      const nextIndex = Math.max(0, Math.min(options.length - 1, currentIndex + delta));
      const target = options[nextIndex] || current;
      event?.preventDefault?.();
      this.setFocusedNode(target);
      return true;
    }
    const fromDescription =
      code === 40 &&
      current.matches?.(".library-dialog-textarea.focusable[data-editor-field='description']");
    const fromActions =
      code === 38 &&
      current.matches?.(
        ".library-list-editor .library-action-button.focusable[data-action='saveListEditor'], .library-list-editor .library-action-button.focusable[data-action='cancelListEditor']"
      );
    if (!fromDescription && !fromActions) {
      return false;
    }
    const target = this.resolvePreferredPrivacyNode();
    if (!target) {
      return false;
    }
    event?.preventDefault?.();
    this.setFocusedNode(target);
    return true;
  },

  handleManageDialogNavigation(event, current) {
    if (
      !this.controller.getState().showManageDialog ||
      !current?.closest?.(".library-manage-dialog")
    ) {
      return false;
    }
    const code = Number(event?.keyCode || 0);
    const direction =
      code === 37 ? "left" : code === 39 ? "right" : code === 38 ? "up" : code === 40 ? "down" : "";
    if (!direction) {
      return false;
    }

    const listButtons = Array.from(
      this.container?.querySelectorAll(".library-manage-list-button.focusable") || []
    ).filter((node) => !node.disabled);
    if (Platform.isBrowser()) {
      const actions = Array.from(
        this.container?.querySelectorAll(
          ".library-manage-actions-row .library-action-button.focusable"
        ) || []
      ).filter((node) => !node.disabled);
      const rows = groupNodesByRow(actions);
      const rowIndex = rows.findIndex((row) => row.nodes.includes(current));
      let target = null;
      if (listButtons.includes(current)) {
        const index = listButtons.indexOf(current);
        target =
          direction === "up"
            ? listButtons[index - 1]
            : direction === "down"
              ? listButtons[index + 1] || findNearestNodeByCenterX(current, rows[0]?.nodes || [])
              : current;
      } else if (rowIndex >= 0) {
        const row = rows[rowIndex].nodes;
        const index = row.indexOf(current);
        if (direction === "left") target = row[index - 1];
        if (direction === "right") target = row[index + 1];
        if (direction === "up")
          target = rowIndex
            ? findNearestNodeByCenterX(current, rows[rowIndex - 1].nodes)
            : listButtons.at(-1);
        if (direction === "down")
          target = findNearestNodeByCenterX(current, rows[rowIndex + 1]?.nodes || []);
      } else {
        return false;
      }
      event?.preventDefault?.();
      this.setFocusedNode(target || current);
      return true;
    }
    const actionRows = Array.from(
      this.container?.querySelectorAll(".library-manage-actions-row") || []
    );
    const rowButtons = actionRows.map((row) =>
      Array.from(row.querySelectorAll(".library-action-button.focusable")).filter(
        (node) => !node.disabled
      )
    );
    const firstRow = rowButtons[0] || [];
    const secondRow = rowButtons[1] || [];
    const nearestInRow = (row) => findNearestNodeByCenterX(current, row) || row[0] || null;
    let target = null;

    if (current.matches?.(".library-manage-list-button")) {
      const index = listButtons.indexOf(current);
      if (direction === "up") {
        target = listButtons[index - 1] || current;
      } else if (direction === "down") {
        target = listButtons[index + 1] || firstRow[0] || current;
      } else if (direction === "left" || direction === "right") {
        target = current;
      }
    } else if (current.closest?.(".library-manage-actions-row") === actionRows[0]) {
      const index = firstRow.indexOf(current);
      if (direction === "left") {
        target = firstRow[index - 1] || current;
      } else if (direction === "right") {
        target = firstRow[index + 1] || current;
      } else if (direction === "up") {
        target = listButtons[listButtons.length - 1] || current;
      } else if (direction === "down") {
        target = nearestInRow(secondRow) || current;
      }
    } else if (current.closest?.(".library-manage-actions-row") === actionRows[1]) {
      const index = secondRow.indexOf(current);
      if (direction === "left") {
        target = secondRow[index - 1] || current;
      } else if (direction === "right") {
        target = secondRow[index + 1] || current;
      } else if (direction === "up") {
        target = nearestInRow(firstRow) || current;
      } else if (direction === "down") {
        target = current;
      }
    }

    if (!target) {
      return false;
    }
    event?.preventDefault?.();
    this.setFocusedNode(target);
    return true;
  },

  isSidebarNode(node) {
    return isRootSidebarNode(node);
  },

  async focusSidebarNode(preferredNode = null) {
    this.focusZone = "sidebar";
    if (this.layoutPrefs?.modernSidebar && !this.sidebarExpanded) {
      this.sidebarExpanded = true;
      setModernSidebarExpanded(this.container, true);
    }
    const target =
      preferredNode ||
      getRootSidebarSelectedNode(this.container, this.layoutPrefs) ||
      getRootSidebarNodes(this.container, this.layoutPrefs)[0] ||
      null;
    if (!target) {
      return false;
    }
    this.setFocusedNode(target);
    return true;
  },

  async focusMainNode(preferredNode = null, { preferEntryPoint = false } = {}) {
    this.focusZone = "content";
    if (this.layoutPrefs?.modernSidebar && this.sidebarExpanded) {
      this.sidebarExpanded = false;
      setModernSidebarExpanded(this.container, false);
    }
    if (this.pendingHydrationState) {
      const pendingHydrationState = this.pendingHydrationState;
      this.pendingHydrationState = null;
      this.updateRenderedLibraryContent(pendingHydrationState, {
        preservePickerRow: false
      });
    }
    const target =
      preferredNode ||
      (preferEntryPoint ? this.resolveMainEntryFocus() : null) ||
      this.resolveLastMainFocus() ||
      null;
    if (!target) {
      return false;
    }
    this.setFocusedNode(target);
    return true;
  },

  shouldTransferToSidebar(node) {
    if (!node || this.isSidebarNode(node)) {
      return false;
    }
    const main = this.container?.querySelector(".home-main");
    if (!main || !main.contains(node)) {
      return false;
    }
    const nodeRect = node.getBoundingClientRect();
    const mainRect = main.getBoundingClientRect();
    return nodeRect.left - mainRect.left <= 140;
  },

  handleManageBackdropClick(event) {
    const target = event?.target;
    if (
      !Platform.isBrowser() ||
      !target?.matches?.(".library-manage-overlay") ||
      !this.container?.contains(target)
    )
      return false;
    const state = this.controller?.getState?.();
    if (
      !state?.showManageDialog ||
      state.pendingOperation ||
      state.listEditorState ||
      state.showDeleteConfirm
    ) {
      return false;
    }
    return this.closeTopOverlay();
  },

  closeTopOverlay() {
    const state = this.controller.getState();
    if (state.cloudFilePickerItem) {
      this.controller.closeCloudFilePicker();
      return true;
    }
    if (state.listEditorState) {
      this.controller.closeEditor();
      return true;
    }
    if (state.showDeleteConfirm) {
      this.controller.closeDeleteConfirm();
      return true;
    }
    if (state.showManageDialog) {
      this.lastActionsRowAction = "openManageLists";
      this.pendingActionRestore = "openManageLists";
      this.controller.closeManageLists();
      return true;
    }
    if (this.closePosterOptionsMenu()) {
      return true;
    }
    if (this.downloadedPickerOpen) {
      this.downloadedPickerOpen = false;
      this.requestRender();
      return true;
    }
    if (state.expandedPicker) {
      this.pendingPickerRestore = state.expandedPicker;
      this.controller.closePicker();
      return true;
    }
    return false;
  },

  consumeBackRequest() {
    return this.closeTopOverlay();
  },

  async playCloudFile(item, file) {
    this.controller.setFocusedPosterKey(`cloud:${item.stableKey}`);
    this.pendingCloudFileKey = file.stableKey;
    const result = await this.controller.resolveCloudPlayback(item, file);
    if (!result?.url || Router.getCurrent() !== "library") return;
    const filename = result.filename || file.name || item.name;
    const streamId = `${item.stableKey}:${file.stableKey}`;
    CloudLibraryPlaybackSessionStore.start({
      token: streamId,
      itemKey: item.stableKey,
      fileKey: file.stableKey,
      itemName: item.name,
      fileName: filename,
      providerId: item.providerId,
      providerName: item.providerName,
      libraryId: item.libraryId || null,
      itemType: item.type || "",
      itemId: item.id || "",
      poster: item.poster || item.background || item.backdrop || null,
      fileId: file.id || "",
      playbackUrl: file.playbackUrl || null,
      fileSizeBytes: file.sizeBytes || null
    });
    const stream = {
      id: streamId,
      url: result.url,
      name: filename,
      title: filename,
      description: item.name,
      addonName: item.providerName,
      ...(result.mediaServer ? { clientResolve: { mediaServer: result.mediaServer } } : {}),
      behaviorHints: {
        filename,
        videoSize: result.videoSizeBytes || file.sizeBytes || null
      }
    };
    Router.navigate("player", {
      streamUrl: result.url,
      itemId: item.stableKey,
      itemType: "cloud",
      resumePositionMs: result.resumePositionMs,
      videoId: streamId,
      cloudSessionToken: streamId,
      playerTitle: filename,
      playerSubtitle: item.name,
      prepareSelectedSource: true,
      handoffReturnRoute: "library",
      libraryReturnState: { ...this.captureRouteState(), cloudFileKey: file.stableKey },
      returnToStreamOnBack: false,
      streamCandidates: [stream],
      preferredStreamId: streamId
    });
  },

  async activateNode(node) {
    if (!node) {
      return;
    }

    const action = String(node.dataset.action || "");
    if (!action) {
      return;
    }

    if (action === "gotoHome") {
      activateLegacySidebarAction(action, "library");
      if (isSelectedSidebarAction(action, "library")) {
        await this.focusMainNode();
      }
      return;
    }
    if (
      action === "gotoSearch" ||
      action === "gotoLibrary" ||
      action === "gotoPlugin" ||
      action === "gotoSettings" ||
      action === "gotoAccount"
    ) {
      activateLegacySidebarAction(action, "library");
      if (isSelectedSidebarAction(action, "library")) {
        await this.focusMainNode();
      }
      return;
    }
    if (action === "selectCalendarLibraryView") {
      if (this.isCalendarView()) {
        this.closeCalendarView();
      } else {
        this.calendarView = true;
        this.calendarViewMode =
          LayoutPreferences.get().calendarViewMode === "agenda" ? "agenda" : "month";
        this.downloadedView = false;
      }
      this.downloadedPickerOpen = false;
      this.controller.closePicker();
      this.render();
      return;
    }
    if (action === "setCalendarView" && this.isCalendarView()) {
      const mode = node.dataset.viewMode === "agenda" ? "agenda" : "month";
      this.calendarViewMode = mode;
      CalendarScreen.setEmbeddedViewMode?.(mode);
      this.layoutPrefs = LayoutPreferences.get();
      this.render();
      return;
    }
    if (action === "togglePicker") {
      const picker = String(node.dataset.picker || "");
      const state = this.controller.getState();
      this.pendingPickerRestore = state.expandedPicker === picker ? picker : null;
      this.controller.togglePicker(picker);
      return;
    }
    if (action === "toggleDownloadedTypePicker") {
      const options = this.getDownloadedTypeOptions();
      this.downloadedType = normalizeDownloadedLibraryType(this.downloadedType);
      this.downloadedPickerOpen = !this.downloadedPickerOpen;
      this.downloadedPickerFocusIndex = Math.max(
        0,
        options.findIndex((option) => option.value === this.downloadedType)
      );
      this.requestRender();
      return;
    }
    if (action === "selectDownloadedTypeOption") {
      const option = this.getDownloadedTypeOptions()[Number(node.dataset.optionIndex || 0)];
      if (option) {
        this.downloadedType = normalizeDownloadedLibraryType(option.value);
      }
      this.downloadedPickerOpen = false;
      this.downloadedPickerFocusIndex = 0;
      this.requestRender();
      return;
    }
    if (action === "toggleLibrarySearch") {
      this.librarySearchOpen = !this.librarySearchOpen;
      if (!this.librarySearchOpen) {
        this.librarySearchQuery = "";
      }
      // Rendered in this same task rather than on the next frame: a phone
      // raises its keyboard only for a focus that is still part of the tap that
      // asked for it, and a frame later is no longer part of it.
      this.render();
      if (this.librarySearchOpen) {
        const input = this.container?.querySelector(".library-search-input");
        if (input instanceof HTMLInputElement) {
          input.focus({ preventScroll: true });
          // The caret belongs after whatever is already typed, not before it.
          const end = input.value.length;
          try {
            input.setSelectionRange(end, end);
          } catch (_) {
            /* Not every input type allows a selection range. */
          }
        }
      }
      return;
    }
    if (action === "selectLibraryViewMode") {
      this.closeCalendarView();
      this.downloadedView = false;
      this.downloadedPickerOpen = false;
      await this.controller.selectViewMode(String(node.dataset.viewMode || "saved"));
      return;
    }
    if (action === "toggleDownloadedLibraryView") {
      this.closeCalendarView();
      this.downloadedView = !this.downloadedView;
      this.downloadedPickerOpen = false;
      this.downloadedPickerFocusIndex = 0;
      if (this.downloadedView) {
        this.downloadManagerCollapsed = false;
      }
      this.controller.closePicker();
      this.requestRender();
      return;
    }
    if (action === "toggleDownloadManagerPanel") {
      this.downloadManagerCollapsed = !this.downloadManagerCollapsed;
      this.requestRender();
      return;
    }
    if (
      action.startsWith("moveOfflineDownload") ||
      [
        "pauseOfflineDownload",
        "resumeOfflineDownload",
        "cancelOfflineDownload",
        "retryOfflineConversion"
      ].includes(action)
    ) {
      const downloadId = String(node.dataset.downloadId || "");
      if (!downloadId) return;
      const operations = {
        moveOfflineDownloadTop: moveBrowserOfflineDownloadToTop,
        moveOfflineDownloadUp: moveBrowserOfflineDownloadUp,
        moveOfflineDownloadDown: moveBrowserOfflineDownloadDown,
        moveOfflineDownloadBottom: moveBrowserOfflineDownloadToBottom,
        pauseOfflineDownload: pauseQueuedBrowserOfflineDownload,
        resumeOfflineDownload: resumeQueuedBrowserOfflineDownload,
        cancelOfflineDownload: cancelQueuedBrowserOfflineDownload,
        retryOfflineConversion: retryOfflineDownloadConversion
      };
      await operations[action]?.(downloadId);
      await this.refreshOfflineLibraryViews();
      return;
    }
    if (action === "selectLibraryPresentationMode") {
      this.pendingPresentationModeScroll = true;
      this.controller.selectPresentationMode(
        this.controller.getState().presentationMode === LIBRARY_PRESENTATION_MODE.GROUPED
          ? LIBRARY_PRESENTATION_MODE.FLAT
          : LIBRARY_PRESENTATION_MODE.GROUPED
      );
      return;
    }
    if (action === "refreshCloudLibrary") {
      await this.controller.refreshCloudLibrary();
      return;
    }
    if (action === "toggleLibraryFilters") {
      if (this.libraryFilterMenuHandle) {
        this.closeSavedFilterMenu({ restoreFocus: true });
      } else {
        this.openSavedFilterMenu(node);
      }
      return;
    }
    if (action === "clearLibraryFilters") {
      this.controller.clearFilters();
      return;
    }
    if (action === "clearCloudSearch") {
      this.pendingCloudSearchFocus = true;
      this.controller.setCloudSearchQuery("");
      return;
    }
    if (action === "openCloudItem") {
      const item = this.controller.cloudItemByKey(String(node.dataset.cloudItemKey || ""));
      if (!item) return;
      const files = this.controller.playableFilesForCloudItem(item);
      if (!files.length) {
        this.controller.setTransientMessage(
          t("cloud_library_no_playable_files", {}, "No playable files")
        );
      } else if (files.length === 1) {
        await this.playCloudFile(item, files[0]);
      } else {
        this.controller.openCloudFilePicker(item);
      }
      return;
    }
    if (action === "playCloudFile") {
      const item = this.controller.cloudItemByKey(String(node.dataset.cloudItemKey || ""));
      const file = item?.files?.find(
        (entry) => entry.stableKey === String(node.dataset.cloudFileKey || "")
      );
      if (item && file) await this.playCloudFile(item, file);
      return;
    }
    if (action === "selectPickerOption") {
      const picker = String(node.dataset.picker || "");
      const index = Number(node.dataset.optionIndex || 0);
      this.pendingPickerRestore = picker || null;
      this.focusZone = "content";
      this.partialContentRefresh = {
        picker,
        structureSignature: filterStructureSignature(this.controller.getState())
      };
      this.controller.state = {
        ...this.controller.state,
        pickerFocusIndex: index,
        expandedPicker: picker
      };
      this.controller.selectOpenPickerOption();
      this.closePickerMenuInDom(picker);
      if (picker === "sort") {
        requestAnimationFrame(() => {
          this.container
            ?.querySelector(".home-main")
            ?.scrollTo?.({ top: 0, left: 0, behavior: "auto" });
        });
      }
      return;
    }
    if (action === "openDetail") {
      const focusKey = String(node.dataset.focusKey || "");
      if (focusKey) {
        this.controller.setFocusedPosterKey(focusKey);
      }
      Router.navigate("detail", {
        itemId: node.dataset.itemId,
        itemType: node.dataset.itemType || "movie",
        fallbackTitle: node.dataset.itemTitle || "Untitled",
        fallbackPoster: node.dataset.posterSrc || null,
        fallbackBackground: node.dataset.backdropSrc || null,
        offlineItem: node.dataset.offlineItem === "true"
      });
      return;
    }
    if (action === "openManageLists") {
      this.lastActionsRowAction = "openManageLists";
      this.controller.openManageLists();
      return;
    }
    if (action === "refreshLibrary") {
      await this.controller.refreshNow();
      return;
    }
    if (action === "selectManageList") {
      this.controller.selectManageList(String(node.dataset.listKey || ""));
      return;
    }
    if (action === "createList") {
      this.lastPrivacyFocus = "private";
      this.controller.startCreateList();
      return;
    }
    if (action === "editList") {
      const state = this.controller.getState();
      const selected = state.listTabs.find(
        (item) => item.key === state.manageSelectedListKey && isManageablePersonalList(item)
      );
      this.lastPrivacyFocus = String(selected?.privacy || "private");
      this.controller.startEditList();
      return;
    }
    if (action === "moveListUp") {
      await this.controller.moveSelectedList("up");
      return;
    }
    if (action === "moveListDown") {
      await this.controller.moveSelectedList("down");
      return;
    }
    if (action === "deleteList") {
      this.controller.promptDeleteList();
      return;
    }
    if (action === "closeManageLists") {
      this.lastActionsRowAction = "openManageLists";
      this.pendingActionRestore = "openManageLists";
      this.controller.closeManageLists();
      return;
    }
    if (action === "selectPrivacy") {
      this.controller.updateEditorField("privacy", String(node.dataset.privacy || "private"));
      return;
    }
    if (action === "saveListEditor") {
      await this.controller.submitEditor();
      return;
    }
    if (action === "cancelListEditor") {
      this.controller.closeEditor();
      return;
    }
    if (action === "confirmDeleteList") {
      await this.controller.deleteSelectedList();
      return;
    }
    if (action === "cancelDeleteList") {
      this.controller.closeDeleteConfirm();
    }
  },

  async onKeyDown(event) {
    if (Platform.isBrowser() && event?.target?.closest?.(".desktop-navigation")) {
      return;
    }
    if (event?.target?.closest?.(".library-calendar-host")) {
      return;
    }
    if (Environment.isBackEvent(event)) {
      event?.preventDefault?.();
      if (this.closeTopOverlay()) {
        return;
      }
      if (this.focusZone === "sidebar") {
        await this.focusMainNode();
      } else {
        await this.focusSidebarNode();
      }
      return;
    }

    if (this.isModalFocusLocked()) {
      return;
    }

    const state = this.controller.state;
    const code = Number(event?.keyCode || 0);
    if (this.suppressHoldMenuEnterUntilKeyUp && code === 13) {
      event?.preventDefault?.();
      return;
    }
    if (this.layoutPrefs?.modernSidebar && !this.sidebarExpanded) {
      if (code === 40) {
        this.pillIconOnly = true;
        setModernSidebarPillIconOnly(this.container, true);
      } else if (code === 38) {
        this.pillIconOnly = false;
        setModernSidebarPillIconOnly(this.container, false);
      }
    }
    const activeNode = document.activeElement;
    if (isTextField(activeNode) && ![37, 38, 39, 40].includes(code)) {
      return;
    }

    const current = this.container?.querySelector(".focusable.focused") || activeNode || null;
    const sidebarLocked =
      state.listEditorState ||
      state.showDeleteConfirm ||
      state.showManageDialog ||
      state.cloudFilePickerItem ||
      this.downloadedPickerOpen ||
      state.expandedPicker;

    if (this.downloadedPickerOpen) {
      if (code === 38 || code === 40) {
        const options = this.getDownloadedTypeOptions();
        const delta = code === 38 ? -1 : 1;
        this.downloadedPickerFocusIndex = Math.max(
          0,
          Math.min(options.length - 1, this.downloadedPickerFocusIndex + delta)
        );
        event?.preventDefault?.();
        this.requestRender();
        return;
      }
      if (code === 13) {
        event?.preventDefault?.();
        await this.activateNode({
          dataset: {
            action: "selectDownloadedTypeOption",
            optionIndex: String(this.downloadedPickerFocusIndex)
          }
        });
        return;
      }
    }

    if (!sidebarLocked && code === 13 && this.isPosterHoldTarget(current)) {
      event?.preventDefault?.();
      if (!event?.repeat && !this.hasPendingPosterHold(current)) {
        this.startPendingPosterHold(current);
      }
      return;
    }

    if (!sidebarLocked && code === 37 && current && this.shouldTransferToSidebar(current)) {
      event?.preventDefault?.();
      await this.focusSidebarNode();
      return;
    }

    if (!sidebarLocked && code === 39 && current && this.isSidebarNode(current)) {
      event?.preventDefault?.();
      await this.focusMainNode();
      return;
    }

    if (!sidebarLocked && this.handleSidebarVerticalNavigation(event, current)) {
      return;
    }

    if (!sidebarLocked && this.handleFilterRowHorizontalNavigation(event, current)) {
      return;
    }

    if (!sidebarLocked && this.handleFilterRowVerticalNavigation(event, current)) {
      return;
    }

    if (!sidebarLocked && this.handleContentRowMemoryNavigation(event, current)) {
      return;
    }

    if (!sidebarLocked && this.handleGridNavigation(event, current)) {
      return;
    }

    if (this.handleManageDialogNavigation(event, current)) {
      return;
    }

    if (state.expandedPicker && (code === 38 || code === 40)) {
      event?.preventDefault?.();
      this.controller.movePickerFocus(code === 38 ? "up" : "down", { silent: true });
      this.applyOpenPickerOptionFocus();
      return;
    }

    if (this.handlePrivacyMemoryNavigation(event, current)) {
      return;
    }

    if (ScreenUtils.handleDpadNavigation(event, this.container, this.getFocusScopeSelector())) {
      const current = this.getScopedFocusedNode();
      if (current) {
        this.setFocusedNode(current);
      }
      return;
    }

    if (code !== 13) {
      return;
    }
    const focused = this.getScopedFocusedNode();
    if (!focused) {
      return;
    }
    event?.preventDefault?.();
    await this.activateNode(focused);
  },

  onKeyUp(event) {
    if (this.suppressHoldMenuEnterUntilKeyUp) {
      this.suppressHoldMenuEnterUntilKeyUp = false;
      if (Number(event?.keyCode || 0) === 13) {
        event?.preventDefault?.();
        return;
      }
    }
    if (Number(event?.keyCode || 0) !== 13) {
      return;
    }
    const current =
      this.container?.querySelector(
        ".library-grid-card.focusable.focused[data-action='openDetail']"
      ) || null;
    if (this.completePendingPosterHold(current, event)) {
      event?.preventDefault?.();
    }
  },

  // A layer revealed by Back never re-runs mount(), so this screen kept whatever
  // it had drawn. Remove a title from its Detail page, press Back, and the title
  // was still listed with the old count until a pull to refresh -- the list was
  // showing the library as it had been before the change.
  //
  // Home and Detail already had this hook; this screen was the one left without
  // it. A plain reload rather than the pull-to-refresh path: that one belongs to
  // a deliberate gesture, with its spinner and its "Library synced" message, and
  // neither belongs to simply walking back into a screen.
  onRouteRevealed({ previousRoute, params } = {}) {
    if (!this.container || !this.controller) return;
    if (previousRoute === "player" && params?.playbackFailureMessage) {
      this.controller.setTransientMessage(params.playbackFailureMessage);
    }
    void Promise.resolve(this.controller.reload({ preserveOverlay: true })).catch((error) => {
      console.warn("Library refresh on reveal failed", error);
    });
    if (this.isCalendarView()) {
      CalendarScreen.onEmbeddedRouteRevealed?.({ previousRoute });
    }
  },

  cleanup() {
    this.closeSavedFilterMenu({ restoreFocus: false });
    this.closeCalendarView();
    this.unsubscribeMediaServerChanges?.();
    this.unsubscribeMediaServerChanges = null;
    this.pageHeadingCollapseCleanup?.();
    this.pageHeadingCollapseCleanup = null;
    this.desktopMediaHoverPreview?.destroy();
    this.desktopMediaHoverPreview = null;
    this.browserCardTouchIntentCleanup?.();
    this.browserCardTouchIntentCleanup = null;
    this.mediaContextMenuCleanup?.();
    this.mediaContextMenuCleanup = null;
    this.browserHorizontalTabScrollCleanup?.();
    this.browserHorizontalTabScrollCleanup = null;
    this.libraryRailDragCleanup?.();
    this.libraryRailDragCleanup = null;
    this.cancelScheduledRender();
    this.clearClosingPicker();
    this.lastRenderedExpandedPicker = null;
    this.cancelPendingPosterHold();
    this.posterOptionsMenu = null;
    this.posterOptionsController?.destroy?.({ restoreFocus: false });
    this.posterOptionsController = null;
    this.pendingPosterOptionsFocusKey = "";
    this.suppressHoldMenuEnterUntilKeyUp = false;
    this.gridRows = [];
    this.pendingHydrationState = null;
    this.offlineDownloadsUnsubscribe?.();
    this.offlineDownloadsUnsubscribe = null;
    this.downloadedLibraryRequest = (this.downloadedLibraryRequest || 0) + 1;
    this.offlineArtworkResolver?.releaseAll?.();
    this.offlineArtworkResolver = null;
    this.controller?.dispose?.();
    this.controller = null;
    ScreenUtils.hide(this.container);
  }
};
