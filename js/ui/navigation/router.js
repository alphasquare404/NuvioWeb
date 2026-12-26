import { StartupLoadingOverlay } from "../components/startupLoadingOverlay.js";
import {
  captureNavigationIndicator,
  closeNavigationSearch,
  syncActiveNavigationIndicator
} from "../components/desktopNavigation.js";
import { NuvioDialog } from "../components/nuvioDialog.js";
import { HomeScreen } from "../screens/home/homeScreen.js";
import { PlayerScreen } from "../screens/player/playerScreen.js";
import { AccountScreen } from "../screens/account/accountScreen.js";
import { AuthQrSignInScreen } from "../screens/account/authQrSignInScreen.js";
import { AuthSignInScreen } from "../screens/account/authSignInScreen.js";
import { SyncCodeScreen } from "../screens/account/syncCodeScreen.js";
import { ProfileSelectionScreen } from "../../core/profile/profileSelectionScreen.js";
import { MetaDetailsScreen } from "../screens/detail/metaDetailsScreen.js";
import { LibraryScreen } from "../screens/library/libraryScreen.js";
import { CalendarScreen } from "../screens/calendar/calendarScreen.js";
import { SearchScreen } from "../screens/search/searchScreen.js";
import { DiscoverScreen } from "../screens/search/discoverScreen.js";
import { SettingsScreen, SettingsSectionScreen } from "../screens/settings/settingsScreen.js";
import { ConsoleDebugScreen } from "../screens/debug/consoleDebugScreen.js";
import { TraktScreen } from "../screens/trakt/traktScreen.js";
import { SupportersContributorsScreen } from "../screens/supporters/supportersContributorsScreen.js";
import { LicensesAttributionsScreen } from "../screens/settings/licensesAttributionsScreen.js";
import { PluginScreen } from "../screens/plugin/pluginScreen.js";
import { PluginsScreen } from "../screens/plugin/pluginsScreen.js";
import { CatalogOrderScreen } from "../screens/plugin/catalogOrderScreen.js";
import { PartyScreen } from "../screens/party/partyScreen.js";
import { StreamScreen } from "../screens/stream/streamScreen.js";
import { CastDetailScreen } from "../screens/cast/castDetailScreen.js";
import { CatalogSeeAllScreen } from "../screens/catalog/catalogSeeAllScreen.js";
import { FolderDetailScreen } from "../screens/collection/folderDetailScreen.js";
import {
  CollectionEditorScreen,
  CollectionFolderEditorScreen
} from "../screens/collection/collectionEditorScreen.js";
import { Platform } from "../../platform/index.js";
import { ProfileManager } from "../../core/profile/profileManager.js";
import { RouteStateStore } from "./routeStateStore.js";
import { getBrowserVerticalScrollOwner } from "./browserScrollPosition.js";
import { setBrowserRouteTitle } from "./browserDocumentTitle.js";
import {
  canStackRouteUnderItself,
  createRouteContainer,
  createRouteInstance,
  createScreenPrototype,
  destroyRouteInstance,
  STACKABLE_ROUTES
} from "./routeLayerInstances.js";
import { bindBrowserPullToRefresh } from "../components/browserPullToRefresh.js";

const ROUTER_PERF_DEBUG = Boolean(
  globalThis.__NUVIO_DEBUG_ROUTER_PERF__ || globalThis.__NUVIO_DEBUG_HOME_PERF__
);

function routerPerfNow() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function logRouterPerf(stage, data = {}) {
  if (!ROUTER_PERF_DEBUG) {
    return;
  }
  try {
    console.info(`[router-perf] ${stage}`, data);
  } catch (_) {}
}

function getBrowserPullRefreshHandler(routeName, screen) {
  switch (routeName) {
    case "home":
      return () =>
        screen.reloadHomeContent?.({ reason: "pull-to-refresh" }) ||
        screen.loadData?.({ background: true, preserveReturnState: true });
    case "search":
      return () => screen.reloadRows?.();
    case "discover":
      return () => screen.reloadItems?.({ preserveExistingItems: true });
    case "library":
      return () => screen.controller?.refreshNow?.();
    case "calendar":
      return () => screen.reloadCalendar?.();
    case "detail":
      return () =>
        screen.reloadDetailContent?.({ reason: "pull-to-refresh" }) || screen.loadDetail?.();
    case "castDetail":
      return () => screen.loadCastDetails?.();
    case "folderDetail":
      return async () => {
        const sourceTabs = (screen.tabs || []).filter((tab) => !tab?.isAllTab);
        await Promise.all(sourceTabs.map((tab) => screen.loadTab?.(screen.tabs.indexOf(tab))));
      };
    default:
      return null;
  }
}

const NON_BACKSTACK_ROUTES = new Set([
  "profileSelection",
  "authQrSignIn",
  "authSignIn",
  "syncCode"
]);

const NUVIO_HISTORY_STATE_KEY = "__nuvioHistory";

// Navigation has one rule, for every route: a forward navigation that creates
// its own browser history entry layers the new screen *over* the one it came
// from. The outgoing screen keeps its DOM and its exact scroll position, inert
// underneath, and Back reveals it again instead of rebuilding it. The browser
// history stack and this layer stack are the same stack -- there is no list of
// blessed route pairs, because "which screen is behind this one" is already
// answered by history itself.
//
// In browser/PWA mode `.screen` is `height:auto` and the *document* is the
// scroller, so a covered screen cannot simply be hidden (display:none discards
// its layout, and the shared document scroll would move). Instead the incoming
// screen becomes its own fixed, self-scrolling layer and the document scroll is
// frozen in place -- so the bottom screen keeps its document scroll and every
// layer above keeps its own.
//
// Depth is bounded: only the most recent layers stay live. Anything evicted
// falls back to the RouteStateStore snapshot captured for its exact history
// entry, which is what that store is for.
const MAX_SUSPENDED_LAYERS = 4;

// The screens never kept alive underneath another: their media elements hold
// decoder and network resources that must be released when they are left, never
// retained merely to preserve navigation state. The movi route owns a WASM
// demuxer and its cache, so it belongs here for the same reason as `player`.
const NEVER_SUSPEND_ROUTES = new Set(["player"]);

// The inline styles the router owns on whichever screen is drawn as a layer.
const LAYER_CHROME_PROPERTIES = [
  "position",
  "inset",
  "z-index",
  "overflow-y",
  "overscroll-behavior",
  "background"
];

function rememberInlineStyles(element, properties) {
  return Object.fromEntries(
    properties.map((property) => [property, element?.style?.getPropertyValue?.(property) || ""])
  );
}

function restoreInlineStyles(element, styles = {}) {
  Object.entries(styles || {}).forEach(([property, value]) => {
    if (!element?.style) return;
    if (value) element.style.setProperty(property, value);
    else element.style.removeProperty(property);
  });
}

function getNuvioHistoryIndex(state) {
  const value = state?.[NUVIO_HISTORY_STATE_KEY]?.index;
  return Number.isInteger(value) && value >= 0 ? value : null;
}

// Same screen, same arguments. forceReload is a one-time directive rather
// than part of what a screen is showing, so it never counts as a difference.
function describesSameScreen(left = {}, right = {}) {
  const strip = ({ forceReload: _forceReload, ...rest } = {}) =>
    Object.keys(rest)
      .sort()
      .map((key) => key + "=" + String(rest[key] == null ? "" : rest[key]))
      .join("&");
  return strip(left) === strip(right);
}

function getNuvioHistoryProvenance(state) {
  const marker = state?.[NUVIO_HISTORY_STATE_KEY];
  const index = getNuvioHistoryIndex(state);
  const previousIndex = marker?.previousIndex;
  const previousRoute = marker?.previousRoute;
  if (
    index == null ||
    !Number.isInteger(previousIndex) ||
    previousIndex < 0 ||
    previousIndex !== index - 1 ||
    typeof previousRoute !== "string" ||
    !previousRoute
  ) {
    return null;
  }
  return { previousIndex, previousRoute };
}

export const Router = {
  current: null,
  currentParams: {},
  stack: [],
  historyInitialized: false,
  popstateBound: false,
  suppressPopstateUntil: 0,
  skipConsumeNextPopstate: false,
  ignoreNextPopstate: false,
  browserHistoryIndex: null,
  browserHistoryProvenance: null,
  restoringOverlayHistory: null,
  pendingMount: null,
  homeHistoryIndex: null,
  // Bounded stack of live layers still sitting behind the current screen --
  // e.g. [Home, Detail] while Stream is open over both. It mirrors the browser
  // history entries directly behind the current one, capped at
  // MAX_SUSPENDED_LAYERS.
  suspendedRouteStack: [],
  // The document's own scroll-lock state from before the first layer went up.
  suspendedDocumentChrome: null,
  pendingPreviousRouteBack: null,
  expiredHistoryTraversal: null,

  routes: {
    home: HomeScreen,
    player: PlayerScreen,
    account: AccountScreen,
    authQrSignIn: AuthQrSignInScreen,
    authSignIn: AuthSignInScreen,
    syncCode: SyncCodeScreen,
    profileSelection: ProfileSelectionScreen,
    detail: MetaDetailsScreen,
    library: LibraryScreen,
    calendar: CalendarScreen,
    search: SearchScreen,
    discover: DiscoverScreen,
    settings: SettingsScreen,
    // The section page Settings opens from its index: a route of its own, with
    // its own screen instance, so Back is the browser's Back and the page being
    // returned to is still mounted where the router left it.
    settingsSection: SettingsSectionScreen,
    debugConsole: ConsoleDebugScreen,
    trakt: TraktScreen,
    supportersContributors: SupportersContributorsScreen,
    licensesAttributions: LicensesAttributionsScreen,
    plugin: PluginScreen,
    plugins: PluginsScreen,
    catalogOrder: CatalogOrderScreen,
    watchParty: PartyScreen,
    stream: StreamScreen,
    castDetail: CastDetailScreen,
    catalogSeeAll: CatalogSeeAllScreen,
    folderDetail: FolderDetailScreen,
    collectionEdit: CollectionEditorScreen,
    collectionFolderEdit: CollectionFolderEditorScreen
  },

  getRouteStateKey(routeName, params = {}) {
    const screen = this.routes[routeName];
    if (!screen?.getRouteStateKey) {
      return null;
    }
    try {
      return screen.getRouteStateKey(params || {});
    } catch (error) {
      console.warn("Failed to resolve route state key", routeName, error);
      return null;
    }
  },

  getRouteStateStorageKey(routeName, params = {}, historyIndex = this.browserHistoryIndex) {
    const routeStateKey = this.getRouteStateKey(routeName, params);
    if (!routeStateKey) {
      return null;
    }
    const profileId = globalThis.window?.localStorage
      ? String(ProfileManager.getActiveProfileId?.() || "1")
      : "1";
    if (Number.isInteger(historyIndex) && historyIndex >= 0) {
      return `profile:${profileId}:entry:${historyIndex}:${routeStateKey}`;
    }
    return `profile:${profileId}:fallback:${routeStateKey}`;
  },

  captureCurrentRouteState(nextRoute = null, historyIndex = this.browserHistoryIndex) {
    if (!this.current) {
      return;
    }
    const screen = this.routes[this.current];
    if (!screen?.captureRouteState) {
      return;
    }
    const key = this.getRouteStateStorageKey(this.current, this.currentParams, historyIndex);
    if (!key) {
      return;
    }
    try {
      const captured = screen.captureRouteState({ nextRoute });
      RouteStateStore.set(key, captured);
    } catch (error) {
      console.warn("Failed to capture route state", this.current, error);
    }
  },

  resolveNavigationContext(routeName, params = {}, options = {}) {
    const screen = this.routes[routeName];
    const key = this.getRouteStateStorageKey(routeName, params);
    const restoreRouteState = Boolean(
      options?.restoreRouteState ?? (options?.fromHistory || options?.isBackNavigation)
    );
    const shouldClear = Boolean(screen?.clearRouteStateOnMount?.(params || {}));
    if (shouldClear && key) {
      RouteStateStore.clear(key);
    }
    const restoredState =
      restoreRouteState && !shouldClear && key ? RouteStateStore.get(key) : null;
    return {
      restoredState,
      routeStateKey: key,
      restoreRouteState,
      fromHistory: Boolean(options?.fromHistory),
      isBackNavigation: Boolean(options?.isBackNavigation),
      previousRoute: String(options?.previousRoute || "")
    };
  },

  // The methods a second instance of a stackable route is built from, taken
  // here because here the registered screen has not run yet. Taken later it
  // would carry that screen's bound event handlers, and an instance built on
  // it would skip binding its own.
  //
  // The registered screen itself is left exactly where it is: a route that is
  // never reached from itself behaves as though none of this existed.
  captureRoutePrototypes() {
    if (!this.routePrototypes) {
      this.routePrototypes = {};
    }
    STACKABLE_ROUTES.forEach((routeName) => {
      if (this.routePrototypes[routeName] || !this.routes[routeName]) {
        return;
      }
      this.routePrototypes[routeName] = createScreenPrototype(this.routes[routeName]);
    });
  },

  // No prototype means no second instance: a route whose methods were never
  // captured clean is remounted the way it always was, rather than layered
  // on top of a screen it would silently share handlers with.
  routePrototypeFor(routeName) {
    return this.routePrototypes?.[routeName] || null;
  },

  init() {
    this.captureRoutePrototypes();
    if (this.popstateBound) {
      return;
    }
    if (window?.history && "scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    this.popstateBound = true;
    window.addEventListener("popstate", async (event) => {
      const state = event?.state || null;
      const targetIndex = getNuvioHistoryIndex(state);
      const departingBrowserHistoryIndex = this.browserHistoryIndex;
      const isForward =
        targetIndex != null &&
        departingBrowserHistoryIndex != null &&
        targetIndex > departingBrowserHistoryIndex;
      const restoring = this.restoringOverlayHistory;
      this.restoringOverlayHistory = null;
      if (restoring?.index === targetIndex && restoring?.route === state?.route) {
        this.browserHistoryIndex = targetIndex;
        this.browserHistoryProvenance = getNuvioHistoryProvenance(state);
        restoring.finish(true);
        return;
      }
      restoring?.finish(false);
      if (
        targetIndex != null &&
        targetIndex === departingBrowserHistoryIndex &&
        state.route === this.current
      ) {
        return;
      }
      // Both of these discard the popstate. A Back that someone is waiting on
      // has to be told it did not land, or its caller waits forever -- which is
      // how a swallowed popstate left the player unable to be exited at all,
      // every later Back silently dropped by its own in-progress guard.
      if (this.ignoreNextPopstate && !isForward) {
        this.ignoreNextPopstate = false;
        this.settlePreviousRouteBack(false);
        return;
      }
      this.ignoreNextPopstate = false;
      if (!isForward && Date.now() < Number(this.suppressPopstateUntil || 0)) {
        if (window?.history && typeof window.history.pushState === "function") {
          window.history.pushState(this.createBrowserHistoryState(), "");
        }
        this.settlePreviousRouteBack(false);
        return;
      }
      const hasValidHistoryTarget = Boolean(state?.route && this.routes[state.route]);
      const departingRoute = this.current;
      const departingParams = this.currentParams;
      const expired = this.expiredHistoryTraversal;
      if (
        expired &&
        targetIndex === expired.expectedIndex &&
        departingBrowserHistoryIndex === expired.fromIndex &&
        state?.route === expired.expectedRoute
      ) {
        this.expiredHistoryTraversal = null;
        if (Date.now() <= expired.ignoreUntil && departingRoute !== state.route) {
          this.restoreHistoryPosition(
            departingRoute,
            departingBrowserHistoryIndex,
            departingBrowserHistoryIndex - targetIndex
          );
          return;
        }
      }
      if (state?.retiredPlayback) {
        if (isForward) {
          void this.restoreHistoryPosition(
            departingRoute,
            departingBrowserHistoryIndex,
            departingBrowserHistoryIndex - targetIndex
          );
        } else {
          this.browserHistoryIndex = targetIndex;
          this.skipConsumeNextPopstate = true;
          window.history.back();
        }
        return;
      }
      if (
        !isForward &&
        targetIndex != null &&
        departingRoute === "home" &&
        departingBrowserHistoryIndex === this.homeHistoryIndex &&
        targetIndex < this.homeHistoryIndex
      ) {
        this.restoreHistoryPosition(
          departingRoute,
          departingBrowserHistoryIndex,
          departingBrowserHistoryIndex - targetIndex
        );
        return;
      }
      if (
        !isForward &&
        this.pendingMount &&
        !this.pendingMount.fromHistory &&
        !this.pendingPreviousRouteBack &&
        targetIndex != null &&
        departingBrowserHistoryIndex != null &&
        targetIndex < departingBrowserHistoryIndex
      ) {
        const pending = this.pendingMount;
        this.pendingMount = null;
        const restored = await this.restoreHistoryPosition(
          pending.committedState?.route,
          departingBrowserHistoryIndex,
          departingBrowserHistoryIndex - targetIndex
        );
        if (this.current === departingRoute && this.currentParams === departingParams) {
          if (restored) await this.backFromPendingNavigation({ recovering: true });
          else
            await this.recoverRoute(pending.committedState?.route, pending.committedState?.params);
        }
        return;
      }
      this.browserHistoryIndex = targetIndex;
      this.browserHistoryProvenance = getNuvioHistoryProvenance(state);
      const completingRequestedBack = Boolean(
        this.pendingPreviousRouteBack &&
        state?.route === this.pendingPreviousRouteBack.expectedRoute &&
        getNuvioHistoryIndex(state) === this.pendingPreviousRouteBack.expectedIndex
      );
      if (completingRequestedBack) clearTimeout(this.pendingPreviousRouteBack.timer);
      const recoveryParams = completingRequestedBack && this.pendingPreviousRouteBack.params;
      const shouldSkipConsume = Boolean(this.skipConsumeNextPopstate || completingRequestedBack);
      this.skipConsumeNextPopstate = false;
      const currentScreen = this.getCurrentScreen();
      const playerReturnRoute =
        currentScreen?.shouldReturnToStreamOnBack?.() !== false
          ? "stream"
          : currentScreen?.params?.handoffReturnRoute;
      const shouldLetPlayerReturnToStream =
        this.current === "player" &&
        ["stream", "detail", "home", "library"].includes(playerReturnRoute) &&
        state?.route === playerReturnRoute &&
        !currentScreen?.hasBackDismissableOverlay?.();
      // The Home sidebar does not own history traversal to another page.
      const shouldSkipHomeConsume = Boolean(
        this.current === "home" && hasValidHistoryTarget && state.route !== this.current
      );
      const consumeResult =
        !isForward && !shouldSkipConsume
          ? NuvioDialog.dismissTop() ||
            (!shouldLetPlayerReturnToStream &&
              !shouldSkipHomeConsume &&
              currentScreen?.consumeBackRequest?.({
                source: "popstate",
                hasValidHistoryTarget,
                targetRoute: hasValidHistoryTarget ? state.route : null
              }))
          : false;
      if (consumeResult) {
        if (
          consumeResult !== "history" &&
          this.current === departingRoute &&
          this.currentParams === departingParams &&
          departingBrowserHistoryIndex != null
        ) {
          const distance =
            departingBrowserHistoryIndex - (targetIndex ?? departingBrowserHistoryIndex - 1);
          if (distance > 0) {
            // Keep any entries already in the browser's Forward history.
            void this.restoreHistoryPosition(
              departingRoute,
              departingBrowserHistoryIndex,
              distance
            );
          }
        }
        this.settlePreviousRouteBack(false);
        return;
      }
      if (this.current === "home" && (!state?.route || NON_BACKSTACK_ROUTES.has(state.route))) {
        this.settlePreviousRouteBack(false);
        return;
      }
      if (hasValidHistoryTarget) {
        try {
          await this.navigate(
            state.route,
            { ...state.params, ...recoveryParams },
            {
              fromHistory: true,
              skipStackPush: true,
              isBackNavigation: true,
              previousParams: departingParams,
              captureHistoryIndex: departingBrowserHistoryIndex
            }
          );
          this.settlePreviousRouteBack({ route: this.current, index: this.browserHistoryIndex });
        } catch (error) {
          this.settlePreviousRouteBack(false);
          console.error("Could not open history entry", error);
        }
        return;
      }
      if (this.current && this.current !== "home" && this.routes.home) {
        await this.navigate(
          "home",
          {},
          {
            fromHistory: true,
            skipStackPush: true,
            isBackNavigation: true
          }
        );
      }
      this.settlePreviousRouteBack(false);
    });
  },

  suppressNextPopstate(durationMs = 700) {
    this.suppressPopstateUntil = Math.max(
      Number(this.suppressPopstateUntil || 0),
      Date.now() + Math.max(0, Number(durationMs || 0))
    );
  },

  restoreHistoryPosition(route, index, distance) {
    if (!route || !Number.isInteger(index) || !distance) return Promise.resolve(false);
    this.restoringOverlayHistory?.finish(false);
    return new Promise((resolve) => {
      let timer;
      const recovery = {
        index,
        route,
        finish: (landed) => {
          clearTimeout(timer);
          if (this.restoringOverlayHistory === recovery) this.restoringOverlayHistory = null;
          resolve(landed);
        }
      };
      this.restoringOverlayHistory = recovery;
      timer = setTimeout(() => recovery.finish(false), 1000);
      try {
        window.history.go(distance);
      } catch (_) {
        recovery.finish(false);
      }
    });
  },

  ignoreSinglePopstate() {
    this.ignoreNextPopstate = true;
  },

  createBrowserHistoryProvenance(previousIndex, previousRoute) {
    return Number.isInteger(previousIndex) &&
      previousIndex >= 0 &&
      typeof previousRoute === "string" &&
      previousRoute
      ? { previousIndex, previousRoute }
      : null;
  },

  createBrowserHistoryState(
    route = this.current,
    params = this.currentParams,
    index = this.browserHistoryIndex,
    provenance = this.browserHistoryProvenance
  ) {
    const marker = {
      index: Number.isInteger(index) && index >= 0 ? index : 0
    };
    if (provenance) {
      marker.previousIndex = provenance.previousIndex;
      marker.previousRoute = provenance.previousRoute;
    }
    // forceReload is a one-time directive for the mount that consumed it when
    // this entry was first navigated to (e.g. profile activation reloading
    // Home). It must not be baked into the persisted browser history state,
    // or a later popstate landing back on this exact entry replays it and
    // force-reloads the screen instead of restoring its preserved state --
    // the same one-time-directive leak navigate()'s own stack push already
    // guards against for the non-browser-history fallback path.
    const { forceReload: _forceReload, ...persistableParams } = params || {};
    if (route === "player" && persistableParams.offlineDownloadId) {
      delete persistableParams.offlineObjectUrl;
      delete persistableParams.streamUrl;
      delete persistableParams.streamCandidates;
    }
    return {
      route,
      params: persistableParams,
      [NUVIO_HISTORY_STATE_KEY]: marker
    };
  },

  canBackToPreviousNuvioRoute(routeName) {
    const provenance = this.browserHistoryProvenance;
    return Boolean(
      Platform.isBrowser() &&
      this.historyInitialized &&
      Number.isInteger(this.browserHistoryIndex) &&
      provenance &&
      provenance.previousRoute === routeName &&
      provenance.previousIndex === this.browserHistoryIndex - 1
    );
  },

  backToPreviousNuvioRoute(routeName, options = {}) {
    if (!this.canBackToPreviousNuvioRoute(routeName)) {
      return { accepted: false, settled: Promise.resolve(false) };
    }
    return this.traverseToNuvioEntry(
      routeName,
      this.browserHistoryProvenance.previousIndex,
      options
    );
  },

  traverseToNuvioEntry(routeName, index, { params, retirePlayback = false } = {}) {
    const distance = this.browserHistoryIndex - index;
    if (
      this.pendingPreviousRouteBack ||
      !Number.isInteger(index) ||
      index < 0 ||
      distance < 1 ||
      typeof window?.history?.go !== "function"
    ) {
      return { accepted: false, settled: Promise.resolve(false) };
    }
    let resolve;
    const settled = new Promise((done) => {
      resolve = done;
    });
    this.expiredHistoryTraversal = null;
    const request = (this.pendingPreviousRouteBack = {
      expectedRoute: routeName,
      expectedIndex: index,
      fromIndex: this.browserHistoryIndex,
      params,
      resolve
    });
    request.timer = setTimeout(() => {
      if (this.pendingPreviousRouteBack !== request) return;
      this.expiredHistoryTraversal = {
        expectedRoute: routeName,
        expectedIndex: index,
        fromIndex: request.fromIndex,
        ignoreUntil: Date.now() + 1500
      };
      this.settlePreviousRouteBack(false);
    }, 1500);
    try {
      const departingState = window.history.state;
      if (retirePlayback && departingState?.route === "player") {
        window.history.replaceState({ ...departingState, retiredPlayback: true }, "");
      }
      if (distance === 1) window.history.back();
      else window.history.go(-distance);
      return { accepted: true, settled };
    } catch (_) {
      this.settlePreviousRouteBack(false);
      return { accepted: false, settled: Promise.resolve(false) };
    }
  },

  settlePreviousRouteBack(result = false) {
    const pending = this.pendingPreviousRouteBack;
    if (!pending) return;
    this.pendingPreviousRouteBack = null;
    clearTimeout(pending.timer);
    pending.resolve(
      Boolean(
        result && result.route === pending.expectedRoute && result.index === pending.expectedIndex
      )
    );
  },

  async goHome() {
    if (this.current === "home" || this.pendingPreviousRouteBack) return;
    const from = this.current;
    const params = this.currentParams;
    const request = this.traverseToNuvioEntry("home", this.homeHistoryIndex);
    if (request.accepted && (await request.settled)) return;
    if (this.current === from && this.currentParams === params) {
      await this.navigate(
        "home",
        {},
        { replaceHistory: true, skipStackPush: true, homeRoot: true }
      );
    }
  },

  async recoverRoute(route, params = {}, fromHistory = false) {
    if (!this.routes[route]) return;
    if (!fromHistory) {
      this.browserHistoryIndex = getNuvioHistoryIndex(window.history.state);
      this.browserHistoryProvenance = getNuvioHistoryProvenance(window.history.state);
    }
    await this.navigate(route, params, {
      fromHistory,
      replaceHistory: !fromHistory,
      skipStackPush: true,
      isBackNavigation: true,
      recovering: true
    });
  },

  hasPreviousBrowserHistoryEntry() {
    return (
      Platform.isBrowser() &&
      this.historyInitialized &&
      Number.isInteger(this.browserHistoryIndex) &&
      this.browserHistoryIndex > 0
    );
  },

  // A screen can only be layered under another when the entry it occupies is
  // still reachable by Back, and when it is not about to have its own DOM
  // reused. A route reached from itself used to fail the second test for want
  // of a second container; a stackable route is given one, so Detail A stays
  // mounted under Detail B and Back reveals it rather than rebuilding it.
  // Authentication routes share #account; their route names are not DOM ids.
  // Resolve this before first mount too, otherwise a retained Settings layer
  // can remain above a newly opened sign-in form.
  getRouteContainer(routeName) {
    const containerId = ["authSignIn", "authQrSignIn", "syncCode"].includes(routeName)
      ? "account"
      : routeName;
    // FolderDetail inherits Home behavior, but before its first mount it also
    // inherits Home's live container. Only a screen's own container belongs to
    // this route; otherwise resolve the incoming route's shell element.
    const screen = this.routes[routeName];
    return (
      (Object.prototype.hasOwnProperty.call(screen || {}, "container") && screen.container) ||
      document?.getElementById?.(containerId)
    );
  },

  canSuspendOutgoingRoute(routeName, outgoingHistoryIndex, options = {}) {
    return Boolean(
      Platform.isBrowser() &&
      this.current &&
      (this.current !== routeName || options?.stackUnderItself) &&
      !NEVER_SUSPEND_ROUTES.has(this.current) &&
      !options?.replaceHistory &&
      !NON_BACKSTACK_ROUTES.has(this.current) &&
      Number.isInteger(outgoingHistoryIndex)
    );
  },

  suspendCurrentRouteUnder(routeName, outgoingHistoryIndex, options = {}) {
    if (!this.canSuspendOutgoingRoute(routeName, outgoingHistoryIndex, options)) {
      return false;
    }
    const parentScreen = this.routes[this.current];
    const parentContainer = this.getRouteContainer(this.current);
    const childContainer = options?.childContainer || this.getRouteContainer(routeName);
    if (!parentScreen || !parentContainer || !childContainer) {
      return false;
    }
    const documentElement = document.documentElement;
    const body = document.body;
    const depth = this.suspendedRouteStack.length;
    this.suspendedRouteStack.push({
      route: this.current,
      params: this.currentParams,
      historyIndex: outgoingHistoryIndex,
      screen: parentScreen,
      parentContainer,
      parentInert: Boolean(parentContainer.inert),
      parentAriaHidden: parentContainer.getAttribute?.("aria-hidden"),
      childContainer,
      childStyles: rememberInlineStyles(childContainer, LAYER_CHROME_PROPERTIES)
    });
    // The document scroll lock belongs to the stack as a whole, not to any one
    // layer -- layers can be evicted from the bottom, so a per-layer snapshot
    // would strand the lock on. Take it once, on the way in, and put it back
    // once nothing is layered any more.
    if (!this.suspendedDocumentChrome) {
      this.suspendedDocumentChrome = {
        documentStyles: rememberInlineStyles(documentElement, ["overflow"]),
        bodyStyles: rememberInlineStyles(body, ["overflow"])
      };
    }
    parentContainer.inert = true;
    parentContainer.setAttribute?.("aria-hidden", "true");
    documentElement?.style?.setProperty("overflow", "hidden");
    body?.style?.setProperty("overflow", "hidden");
    this.applyLayerChrome(childContainer, depth);
    this.evictSuspendedLayersBeyondLimit();
    this.normalizeLayerZIndices();
    return true;
  },

  // Each layer records which screen is drawn directly above it, so releasing it
  // can hand that screen its own styles back. A navigation that replaces the
  // current history entry swaps that screen without adding a layer -- Continue
  // Watching does exactly this, replacing its transient Detail with Stream --
  // so the record has to follow the swap. Without this the incoming screen
  // never becomes a layer at all: it lands in normal document flow *below* the
  // suspended screens, which are still covering the viewport with the document
  // scroll locked, leaving the viewer looking at an inert screen they cannot
  // scroll, tap, or navigate out of.
  retargetTopLayerChild(routeName) {
    const top = this.suspendedRouteStack[this.suspendedRouteStack.length - 1];
    if (!top) {
      return false;
    }
    const container = this.getRouteContainer(routeName);
    if (!container || top.childContainer === container) {
      return false;
    }
    restoreInlineStyles(top.childContainer, top.childStyles);
    top.childContainer = container;
    top.childStyles = rememberInlineStyles(container, LAYER_CHROME_PROPERTIES);
    this.applyLayerChrome(container, this.suspendedRouteStack.length - 1);
    this.normalizeLayerZIndices();
    return true;
  },

  applyLayerChrome(childContainer, depth) {
    if (!childContainer?.style) {
      return;
    }
    childContainer.style.setProperty("position", "fixed");
    childContainer.style.setProperty("inset", "0");
    childContainer.style.setProperty("z-index", String(1000 + depth));
    childContainer.style.setProperty("overflow-y", "auto");
    childContainer.style.setProperty("overscroll-behavior", "contain");
    // The layer covers the whole viewport, so its own backdrop is what shows in any\n    // strip the page content does not fill -- the black band seen under a short\n    // list. It has to be the same tint as the app canvas, not the bare background.\n    childContainer.style.setProperty("background", "var(--app-canvas-color, var(--bg-color))");
  },

  // Paint order must always match stack order. Depth alone is not enough: a
  // layer removed from the middle frees a depth that the next push reuses,
  // leaving two containers on the same z-index -- and the one later in the
  // shell's markup then covers the screen that is actually current. Restating
  // the whole ladder after every change keeps that impossible.
  normalizeLayerZIndices() {
    this.suspendedRouteStack.forEach((layer, index) => {
      layer.childContainer?.style?.setProperty("z-index", String(1000 + index));
    });
  },

  // Layer chrome belongs to the router, not to the screens. A screen that
  // clears its own container's inline styles while mounting would otherwise
  // silently drop out of the layer stack -- keeping its z-index but losing
  // `position: fixed`, so it cannot scroll and the screen behind it is frozen.
  // That failure is invisible until someone tries to scroll, so the invariant
  // is re-stated after mount rather than trusted.
  reassertTopLayerChrome(routeName) {
    const top = this.suspendedRouteStack[this.suspendedRouteStack.length - 1];
    const container = this.getRouteContainer(routeName);
    if (!top || !container || top.childContainer !== container) {
      return;
    }
    this.applyLayerChrome(container, this.suspendedRouteStack.length - 1);
  },

  // Keeps the live-layer depth bounded. The oldest layers go first: they are
  // the furthest from the current screen, so they are the least likely to be
  // revealed next, and the RouteStateStore snapshot for their entry still
  // rebuilds them correctly if Back ever reaches that far.
  evictSuspendedLayersBeyondLimit() {
    while (this.suspendedRouteStack.length > MAX_SUSPENDED_LAYERS) {
      const evicted = this.suspendedRouteStack.shift();
      this.restoreSuspendedLayerChrome(evicted);
      evicted?.screen?.cleanup?.();
      destroyRouteInstance(evicted?.screen);
    }
    this.normalizeLayerZIndices();
  },

  // Releases any live layer whose DOM the incoming mount would wipe -- which
  // is a question about the container, not the route name. A stackable route
  // mounts into a container of its own, so its earlier layers are left alone;
  // every other route still mounts into the one container it has, and the
  // layer holding it is cleaned up first to keep the stack honest about what
  // is actually still alive.
  releaseSuspendedLayersForRoute(routeName, incomingContainer = null) {
    const container = incomingContainer || this.getRouteContainer(routeName);
    for (let index = this.suspendedRouteStack.length - 1; index >= 0; index -= 1) {
      const layer = this.suspendedRouteStack[index];
      if (layer.route !== routeName) {
        continue;
      }
      if (container && layer.screen?.container && layer.screen.container !== container) {
        continue;
      }
      this.suspendedRouteStack.splice(index, 1);
      this.restoreSuspendedLayerChrome(layer);
      layer.screen?.cleanup?.();
      destroyRouteInstance(layer.screen);
    }
    this.normalizeLayerZIndices();
  },

  // Puts a removed layer's own chrome back: its parent becomes interactive
  // again and the screen that was layered over it stops being a fixed overlay.
  // Must run after the layer has left the stack, so the emptiness check below
  // sees the post-removal state.
  restoreSuspendedLayerChrome(layer) {
    if (!layer) {
      return null;
    }
    const { parentContainer, childContainer } = layer;
    if (parentContainer) {
      parentContainer.inert = Boolean(layer.parentInert);
      if (layer.parentAriaHidden == null) parentContainer.removeAttribute?.("aria-hidden");
      else parentContainer.setAttribute?.("aria-hidden", layer.parentAriaHidden);
    }
    restoreInlineStyles(childContainer, layer.childStyles);
    if (!this.suspendedRouteStack.length && this.suspendedDocumentChrome) {
      restoreInlineStyles(document.documentElement, this.suspendedDocumentChrome.documentStyles);
      restoreInlineStyles(document.body, this.suspendedDocumentChrome.bodyStyles);
      this.suspendedDocumentChrome = null;
    }
    return layer;
  },

  releaseTopSuspendedLayer({ cleanup = false } = {}) {
    const suspended = this.suspendedRouteStack.pop();
    if (!suspended) return null;
    this.restoreSuspendedLayerChrome(suspended);
    this.normalizeLayerZIndices();
    if (cleanup) {
      suspended.screen?.cleanup?.();
      this.discardRouteInstance(suspended.screen, suspended.route);
    }
    return suspended;
  },

  // An instance that is not coming back goes, and its container with it. The
  // route is left pointing at a fresh instance so the next mount starts clean
  // rather than on the state this one leaves behind.
  discardRouteInstance(screen, routeName) {
    if (!screen || !this.routePrototypes?.[routeName]) {
      return;
    }
    const removed = destroyRouteInstance(screen);
    if (removed && this.routes[routeName] === screen) {
      // The route was pointing at the instance that just left with its
      // container, so the next mount starts from a clean one.
      this.routes[routeName] = createRouteInstance(this.routePrototypeFor(routeName), null);
    }
  },

  // Hard reset for state that outlives navigation itself (profile switch),
  // where no layer may survive into the next session's data.
  releaseAllSuspendedLayers({ cleanup = false } = {}) {
    while (this.suspendedRouteStack.length) {
      this.releaseTopSuspendedLayer({ cleanup });
    }
  },

  // Back and Forward are the same question: does the entry we just landed on
  // still have its screen alive? Searching the whole stack (not just its top)
  // means a multi-entry jump -- the browser's own history menu, or several
  // rapid Backs -- reveals its target the same way a single step does.
  findResumableSuspendedLayer(routeName, options = {}) {
    if (!(options?.fromHistory || options?.isBackNavigation)) {
      return -1;
    }
    if (!Number.isInteger(this.browserHistoryIndex)) {
      return -1;
    }
    for (let index = this.suspendedRouteStack.length - 1; index >= 0; index -= 1) {
      const layer = this.suspendedRouteStack[index];
      if (layer.route === routeName && layer.historyIndex === this.browserHistoryIndex) {
        return index;
      }
    }
    return -1;
  },

  async resumeSuspendedLayer(depth, routeName, params, previousRoute) {
    // Anything layered above the entry we landed on belongs to the future now:
    // those screens are no longer behind anything, so they are torn down and
    // left to their own entry snapshots if Forward ever returns to them.
    while (this.suspendedRouteStack.length - 1 > depth) {
      this.releaseTopSuspendedLayer({ cleanup: true });
    }
    const suspended = this.releaseTopSuspendedLayer();
    const outgoingScreen = this.routes[previousRoute];
    outgoingScreen?.cleanup?.();
    // The route points at whichever instance is on screen. Back reveals the
    // one that was layered underneath, so it takes the route back; the one
    // that was covering it is discarded with its container.
    if (suspended?.screen && suspended.route === routeName && this.routePrototypes?.[routeName]) {
      if (outgoingScreen && outgoingScreen !== suspended.screen) {
        destroyRouteInstance(outgoingScreen);
      }
      this.routes[routeName] = suspended.screen;
    }
    // The screen being left owned a pull-to-refresh binding, with its own
    // touch listeners and its own indicator element. Rebinding without
    // releasing it first leaves both behind, and every Back adds another set.
    this.browserPullToRefreshCleanup?.();
    this.browserPullToRefreshCleanup = null;
    this.current = routeName;
    window.__NUVIO_CURRENT_ROUTE__ = routeName;
    this.currentParams = params || {};
    setBrowserRouteTitle(routeName);
    if (suspended?.parentContainer?.style) {
      suspended.parentContainer.style.display = "block";
    }
    const pullRefreshHandler = Platform.isBrowser()
      ? getBrowserPullRefreshHandler(routeName, this.routes[routeName])
      : null;
    if (pullRefreshHandler) {
      this.browserPullToRefreshCleanup = bindBrowserPullToRefresh({
        onRefresh: pullRefreshHandler,
        resolveScrollOwner: () => getBrowserVerticalScrollOwner(this.routes[routeName]?.container)
      });
    }
    // A resumed layer never re-runs mount(), which is where screens check
    // whether the world changed while they were covered. Without this a screen
    // revealed by Back keeps whatever it rendered before -- Home kept showing
    // Continue Watching from before the playback that just happened, and only a
    // page reload brought it up to date.
    this.notifyRouteRevealed({ previousRoute });
  },

  // Also called when the app itself comes back to the foreground: a screen that
  // stayed mounted the whole time the app was backgrounded is in exactly the
  // position of a revealed layer, and has the same reason to re-check.
  notifyRouteRevealed({ previousRoute = null, reason = "layer" } = {}) {
    const routeName = this.getCurrent();
    if (!routeName) return;
    this.routes[routeName]?.onRouteRevealed?.({
      previousRoute,
      reason,
      params: this.currentParams
    });
  },

  async navigate(routeName, params = {}, options = {}) {
    closeNavigationSearch({ navigating: true });
    if (
      options.isBackNavigation ||
      !["stream", "player"].includes(routeName) ||
      (routeName === "stream" && !params.autoResolvedStreamId)
    ) {
      StartupLoadingOverlay.finish();
    }
    if (routeName === "player" && Platform.isBrowser() && !params.externalFrameUrl) {
      params.playerOrientationPreference ||= StartupLoadingOverlay.orientation;
      StartupLoadingOverlay.begin(
        {
          itemKey: String(params.itemId || ""),
          itemType: params.itemType,
          internalPlayer: true,
          orientation: params.playerOrientationPreference,
          posterUrl: params.playerPosterUrl || params.poster || "",
          textlessPoster: params.textlessPoster || "",
          title: params.playerTitle || params.itemTitle || "Nuvio",
          subtitle: params.playerSubtitle || "",
          logoUrl: params.playerLogoUrl || "",
          backdropUrl: params.playerBackdropUrl || ""
        },
        "opening"
      );
      StartupLoadingOverlay.setBackHandler(() => void this.back());
    }
    const navigationStart = ROUTER_PERF_DEBUG ? routerPerfNow() : 0;

    const fromHistory = Boolean(options?.fromHistory);
    const skipStackPush = Boolean(options?.skipStackPush);
    const replaceHistory = Boolean(options?.replaceHistory);

    // Tracking used to be its own route. Settings sections are the only
    // browser path now, so keep old links working instead of mounting a second
    // copy of the tracking UI.
    if (routeName === "trakt") {
      routeName = "settingsSection";
      params = { ...(params || {}), section: "trakt" };
    }

    const targetParams = params || {};

    if (!this.routes[routeName]) {
      setBrowserRouteTitle("");
      console.error("Route not found:", routeName);
      return;
    }

    const bootGuard = globalThis.NuvioBootGuard;
    if (bootGuard && typeof bootGuard.stage === "function") {
      bootGuard.stage(`Opening ${routeName} screen`);
    }

    const previousRoute = this.current;
    const committedState = window?.history?.state || null;
    // The entry the outgoing screen occupies. On a Back/Forward the popstate
    // handler has already moved browserHistoryIndex to the target, so the
    // departing index arrives separately -- the same value route-state capture
    // keys itself by, because they describe the same entry.
    const outgoingHistoryIndex = Number.isInteger(options?.captureHistoryIndex)
      ? options.captureHistoryIndex
      : this.browserHistoryIndex;

    // A Back that lands on the screen already showing is not a navigation,
    // and mounting it again is destructive: the screen is torn down and
    // rebuilt, so Detail flashes its loading placeholder on the way out and
    // Home's rails are rebuilt and re-restored behind it. iOS's edge-swipe can
    // deliver such a popstate ahead of the one that actually moves, which is
    // why this is only ever seen on a device and never in a desktop browser.
    if (
      (fromHistory || options?.isBackNavigation) &&
      routeName === this.current &&
      !this.pendingMount &&
      !options.recovering &&
      !targetParams?.forceReload &&
      describesSameScreen(this.currentParams, targetParams)
    ) {
      this.settlePreviousRouteBack({ route: this.current, index: this.browserHistoryIndex });
      return;
    }

    const resumableDepth = this.findResumableSuspendedLayer(routeName, options);
    if (resumableDepth >= 0) {
      this.pendingMount = null;
      // Resuming reuses the screen's DOM instead of mounting it, so move the
      // bar's active pill here as well; no bindDesktopNavigationEvents runs.
      captureNavigationIndicator(this.getCurrentScreen()?.container, routeName);
      await this.resumeSuspendedLayer(resumableDepth, routeName, targetParams, previousRoute);
      syncActiveNavigationIndicator(this.getCurrentScreen()?.container);
      this.settlePreviousRouteBack({ route: this.current, index: this.browserHistoryIndex });
      return;
    }
    // The navigation tab highlight is drawn inside each screen, so remember
    // where the outgoing bar's active item is before this mount replaces it.
    captureNavigationIndicator(this.getCurrentScreen()?.container, routeName);
    // Detail reached from Detail -- More Like This, or a cast member's page --
    // is a forward step like any other, so it gets a container and an instance
    // of its own and the page it came from stays mounted underneath it.
    const stackUnderItself = canStackRouteUnderItself({
      routeName,
      currentRoute: this.current,
      isBrowser: Platform.isBrowser(),
      fromHistory,
      isBackNavigation: options?.isBackNavigation,
      replaceHistory,
      historyIndex: outgoingHistoryIndex,
      sameScreen: describesSameScreen(this.currentParams, targetParams),
      nonBackstack: NON_BACKSTACK_ROUTES.has(this.current)
    });
    const stackedContainer =
      stackUnderItself && this.routePrototypeFor(routeName)
        ? createRouteContainer(document, routeName)
        : null;

    // Mounting rebuilds this route's container from scratch, so any layer still
    // holding that same container has to go first. A stacked navigation mounts
    // into a container nothing else owns, so it releases nothing.
    this.releaseSuspendedLayersForRoute(routeName, stackedContainer);

    // Cleanup current
    const shouldSkipPush = skipStackPush || NON_BACKSTACK_ROUTES.has(previousRoute);
    this.browserPullToRefreshCleanup?.();
    this.browserPullToRefreshCleanup = null;
    const stackingNow = Boolean(stackedContainer);
    if (this.current && (this.current !== routeName || stackingNow)) {
      this.captureCurrentRouteState(routeName, options?.captureHistoryIndex);
      const suspendParent = this.suspendCurrentRouteUnder(routeName, outgoingHistoryIndex, {
        ...options,
        stackUnderItself: stackingNow,
        childContainer: stackedContainer
      });
      if (stackingNow) {
        if (suspendParent) {
          // The outgoing instance keeps the container it is still drawn in.
          this.routes[routeName] = createRouteInstance(
            this.routePrototypeFor(routeName),
            stackedContainer
          );
        } else {
          // Nothing was layered, so the new container has nothing to hold.
          stackedContainer?.remove?.();
        }
      }
      if (!suspendParent) {
        this.routes[this.current].cleanup?.();
        // Not suspending the outgoing screen says nothing about whether the
        // incoming one needs to be a layer -- that depends only on whether
        // anything is still layered beneath it.
        this.retargetTopLayerChild(routeName);
      }
      if (!shouldSkipPush) {
        // forceReload is a one-time directive for the mount that consumed it
        // (e.g. profile activation reloading Home). It must not be replayed
        // by a later back() to this stack entry, or every return trip
        // force-reloads the screen instead of restoring its preserved state.
        const { forceReload: _forceReload, ...persistableParams } = this.currentParams || {};
        this.stack.push({
          route: this.current,
          params: persistableParams
        });
      }
    } else if (this.current === routeName) {
      this.captureCurrentRouteState(routeName, options?.captureHistoryIndex);
      // The incoming browser player has already claimed the unified loading
      // screen above. Outgoing playback must not dismiss that screen.
      this.routes[this.current].cleanup?.({
        preserveStartupLoading:
          routeName === "player" && Platform.isBrowser() && !params.externalFrameUrl
      });
    }

    // Resolved here rather than at the top: a stacked navigation has just
    // replaced the route's screen with the instance that owns the new
    // container, and that is the one to mount.
    const Screen = this.routes[routeName];

    this.current = routeName;
    window.__NUVIO_CURRENT_ROUTE__ = routeName;
    this.currentParams = targetParams;
    setBrowserRouteTitle(routeName);
    const navigationContext = this.resolveNavigationContext(routeName, this.currentParams, {
      ...options,
      previousRoute
    });

    const mount = { fromHistory, committedState };
    this.pendingMount = mount;
    try {
      await Screen.mount(this.currentParams, navigationContext);
    } catch (error) {
      if (this.pendingMount !== mount) return;
      this.pendingMount = null;
      StartupLoadingOverlay.finish();
      if (!options.recovering) {
        if (fromHistory && options.previousParams) {
          const landed = await this.restoreHistoryPosition(
            previousRoute,
            outgoingHistoryIndex,
            outgoingHistoryIndex - this.browserHistoryIndex
          );
          if (this.current === routeName && this.currentParams === targetParams) {
            await this.recoverRoute(previousRoute, options.previousParams, landed);
          }
        } else if (previousRoute) {
          await this.backFromPendingNavigation({ recovering: true });
        } else if (routeName !== "home") {
          await this.recoverRoute("home");
        }
      }
      throw error;
    }
    logRouterPerf("navigate", {
      ms: Number((routerPerfNow() - navigationStart).toFixed(2)),
      route: routeName,
      previousRoute,
      fromHistory,
      skipStackPush,
      replaceHistory
    });

    // If another navigation happened while this screen was mounting, this
    // navigation is stale and must not write an extra history entry.
    if (
      this.pendingMount !== mount ||
      this.current !== routeName ||
      this.currentParams !== targetParams
    ) {
      return;
    }
    this.pendingMount = null;
    this.reassertTopLayerChrome(routeName);

    const pullRefreshHandler = Platform.isBrowser()
      ? getBrowserPullRefreshHandler(routeName, Screen)
      : null;
    if (pullRefreshHandler) {
      this.browserPullToRefreshCleanup = bindBrowserPullToRefresh({
        onRefresh: pullRefreshHandler,
        resolveScrollOwner: () => getBrowserVerticalScrollOwner(Screen.container)
      });
    }

    if (bootGuard && typeof bootGuard.ready === "function") {
      bootGuard.ready(routeName === "home" && Boolean(Screen.isInitialHomeLoading));
    }

    if (window?.history && typeof window.history.pushState === "function") {
      if (!this.historyInitialized) {
        this.browserHistoryIndex = getNuvioHistoryIndex(window.history.state) ?? 0;
        this.browserHistoryProvenance = null;
        if (routeName === "home") this.homeHistoryIndex = this.browserHistoryIndex;
        const state = this.createBrowserHistoryState();
        window.history.replaceState(state, "");
        this.historyInitialized = true;
      } else if (!fromHistory) {
        if (replaceHistory || NON_BACKSTACK_ROUTES.has(previousRoute)) {
          if (
            routeName === "home" &&
            (options.homeRoot ||
              targetParams.forceReload ||
              NON_BACKSTACK_ROUTES.has(previousRoute) ||
              this.homeHistoryIndex == null)
          ) {
            this.homeHistoryIndex = this.browserHistoryIndex;
          }
          RouteStateStore.clearByHistoryEntry(this.browserHistoryIndex);
          const state = this.createBrowserHistoryState();
          window.history.replaceState(state, "");
        } else {
          const previousIndex = this.browserHistoryIndex;
          this.browserHistoryIndex = Math.max(0, Number(this.browserHistoryIndex || 0)) + 1;
          this.browserHistoryProvenance = this.createBrowserHistoryProvenance(
            previousIndex,
            previousRoute
          );
          RouteStateStore.clearForwardHistoryEntries(previousIndex);
          const state = this.createBrowserHistoryState();
          window.history.pushState(state, "");
        }
      }
    }

    // Screens that must immediately replace their own committed route (for
    // example Continue Watching's transient Detail) run only after Router has
    // written the browser history entry. This keeps History API ownership here
    // while avoiding a later task that could paint the transient screen.
    await Screen.afterNavigationCommit?.(this.currentParams, navigationContext);
  },

  async backFromPendingNavigation({ recovering = false } = {}) {
    // The current history entry still represents the caller until mount completes.
    // Restore that entry in place so a fast Back neither skips it nor records a stale route.
    const historyState = window?.history?.state || null;
    const targetRoute = String(historyState?.route || "");

    if (targetRoute && this.routes[targetRoute]) {
      const previous = this.stack[this.stack.length - 1];
      const previousRoute = typeof previous === "string" ? previous : previous?.route;
      if (previousRoute === targetRoute) {
        this.stack.pop();
      }
      await this.navigate(targetRoute, historyState.params || {}, {
        fromHistory: true,
        skipStackPush: true,
        isBackNavigation: true,
        recovering
      });
      return;
    }

    await this.back({
      skipConsume: true,
      skipHistory: true,
      skipPendingHistoryCheck: true
    });
  },

  async back(options = {}) {
    if (!options?.skipConsume && NuvioDialog.dismissTop()) return;
    if (this.restoringOverlayHistory) return;
    // A forward navigation commits its browser entry only after the screen has
    // finished mounting. A Back during that window still sees the caller's
    // history state, so history.back() would skip the caller and land on an
    // older page. Resolve against the entry that is actually committed.
    const committedHistoryRoute = String(window?.history?.state?.route || "");
    if (
      !options?.skipPendingHistoryCheck &&
      committedHistoryRoute &&
      (committedHistoryRoute !== this.current ||
        (this.pendingMount && !this.pendingMount.fromHistory))
    ) {
      await this.backFromPendingNavigation();
      return;
    }

    const currentScreen = this.getCurrentScreen();
    const consumeResult = !options?.skipConsume
      ? currentScreen?.consumeBackRequest?.({
          source: "app",
          hasPreviousBrowserHistoryEntry: this.hasPreviousBrowserHistoryEntry()
        })
      : false;
    if (consumeResult) {
      return;
    }

    if (this.current === "home") {
      return;
    }

    if (
      !options?.skipHistory &&
      window?.history &&
      typeof window.history.back === "function" &&
      this.hasPreviousBrowserHistoryEntry()
    ) {
      this.expiredHistoryTraversal = null;
      this.skipConsumeNextPopstate = true;
      window.history.back();
      return;
    }

    if (this.stack.length === 0) {
      if (this.current && this.current !== "home" && this.routes.home) {
        await this.navigate(
          "home",
          {},
          {
            isBackNavigation: true,
            skipStackPush: true,
            replaceHistory: true,
            homeRoot: true
          }
        );
        return;
      }

      return;
    }

    const previous = this.stack.pop();
    const previousRoute = typeof previous === "string" ? previous : previous?.route;
    const previousParams = typeof previous === "string" ? {} : previous?.params || {};

    if (!previousRoute || !this.routes[previousRoute]) {
      return;
    }

    await this.navigate(previousRoute, previousParams, {
      isBackNavigation: true,
      skipStackPush: true,
      replaceHistory: true
    });
  },

  getCurrent() {
    return this.current;
  },

  getCurrentScreen() {
    if (!this.current) {
      return null;
    }
    return this.routes[this.current] || null;
  }
};
