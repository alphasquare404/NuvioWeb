import { Router } from "../navigation/router.js";
import { I18n } from "../../i18n/index.js";
import { LayoutPreferences } from "../../data/local/layoutPreferences.js";
import { isTmdbSearchAvailable, TmdbService } from "../../core/tmdb/tmdbService.js";
import {
  canAnimateNavigationIndicator,
  isFloatingNavigationPlacement,
  navigationIndicatorOffset,
  navigationIndicatorRouteForPage
} from "./navigationIndicatorMotion.js";

const NAVIGATION_ITEMS = [
  {
    route: "home",
    labelKey: "sidebar.home",
    fallback: "Home",
    icon: '<path d="M12 3.2 3.5 10v10.25c0 .69.56 1.25 1.25 1.25h5.5v-6.5h3.5v6.5h5.5c.69 0 1.25-.56 1.25-1.25V10L12 3.2Zm0 1.92 7 5.6v9.53h-4v-6.5H9v6.5H5v-9.53l7-5.6Z"/>'
  },
  {
    route: "search",
    labelKey: "sidebar.search",
    fallback: "Search",
    viewBox: "0 0 20 20",
    icon: '<path fill-rule="evenodd" d="M4 9a5 5 0 1110 0A5 5 0 014 9zm5-7a7 7 0 104.2 12.6.999.999 0 00.093.107l3 3a1 1 0 001.414-1.414l-3-3a.999.999 0 00-.107-.093A7 7 0 004 9z"/>'
  },
  {
    route: "library",
    labelKey: "sidebar.library",
    fallback: "Library",
    icon: '<path d="M8.5 2h7c.23 0 .41 0 .56.02 1.11.11 2.02.77 2.4 1.67H5.54c.38-.9 1.29-1.56 2.4-1.67C8.1 2 8.28 2 8.5 2Z"/><path d="M6.31 4.72A3.12 3.12 0 0 0 3.4 6.68c-.01.02-.02.05-.02.07.4-.12.81-.2 1.23-.25 1.08-.14 2.44-.14 4.03-.14h6.89c1.59 0 2.95 0 4.03.14.42.05.83.13 1.23.25 0-.02-.01-.05-.02-.07a3.12 3.12 0 0 0-2.91-1.96H6.31Z"/><path fill-rule="evenodd" d="M8.67 7.54h6.66c3.37 0 5.06 0 6.01.99.95.99.72 2.51.28 5.56l-.43 2.89c-.35 2.39-.52 3.59-1.42 4.3-.9.72-2.22.72-4.87.72H9.1c-2.65 0-3.97 0-4.87-.72-.9-.71-1.07-1.91-1.42-4.3l-.43-2.89c-.44-3.05-.67-4.57.28-5.56.95-.99 2.64-.99 6.01-.99ZM8 18c0-.41.37-.75.83-.75h6.34c.46 0 .83.34.83.75s-.37.75-.83.75H8.83c-.46 0-.83-.34-.83-.75Z"/>'
  },
  {
    route: "settings",
    labelKey: "sidebar.settings",
    fallback: "Settings",
    icon: '<path d="M19.43 12.98c.04-.32.07-.65.07-.98s-.03-.66-.08-.98l2.11-1.65a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.2 7.2 0 0 0-1.69-.98L14.5 2.42A.5.5 0 0 0 14 2h-4a.5.5 0 0 0-.49.42l-.37 2.65c-.6.25-1.17.57-1.69.98l-2.49-1a.5.5 0 0 0-.61.22l-2 3.46a.5.5 0 0 0 .12.64l2.11 1.65c-.05.32-.08.65-.08.98s.03.66.08.98l-2.11 1.65a.5.5 0 0 0-.12.64l2 3.46a.5.5 0 0 0 .61.22l2.49-1c.52.41 1.09.73 1.69.98l.37 2.65A.5.5 0 0 0 10 22h4a.5.5 0 0 0 .49-.42l.37-2.65c.6-.25 1.17-.57 1.69-.98l2.49 1a.5.5 0 0 0 .61-.22l2-3.46a.5.5 0 0 0-.12-.64l-2.1-1.65ZM12 15.5A3.5 3.5 0 1 1 12 8a3.5 3.5 0 0 1 0 7.5Z"/>'
  }
];

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function t(key, fallback) {
  return I18n.t(key, {}, { fallback });
}

function renderIcon(item) {
  return `
    <svg class="desktop-navigation-icon" viewBox="${item.viewBox || "0 0 24 24"}" aria-hidden="true" focusable="false">
      ${item.icon}
    </svg>
  `;
}

function renderProfile(profile, selectedRoute) {
  const profileState = profile || {};
  const label = t("sidebar.profileFallback", "Profile");
  const name = String(profileState.activeProfileName || label).trim() || label;
  const initial = String(profileState.activeProfileInitial || name.charAt(0) || "P")
    .charAt(0)
    .toUpperCase();
  const color = String(profileState.activeProfileColorHex || "#1E88E5");
  const avatarUrl = String(profileState.activeProfileAvatarUrl || "").trim();
  const isActive = selectedRoute === "profileSelection";

  return `
    <button class="desktop-navigation-item desktop-navigation-profile${isActive ? " is-active" : ""}"
            type="button"
            data-desktop-route="profileSelection"
            aria-label="${escapeHtml(label)}"${isActive ? ' aria-current="page"' : ""}>
      <span class="desktop-navigation-avatar" style="background:${escapeHtml(color)}">
        ${avatarUrl ? `<img src="${escapeHtml(avatarUrl)}" alt="" />` : escapeHtml(initial)}
      </span>
      <span class="desktop-navigation-label">${escapeHtml(label)}</span>
    </button>
  `;
}

// The rail placement keeps the navigation off screen until it is asked for,
// which needs something to ask with. It is rendered beside the bar rather than
// by each screen because the bar is already rendered by all of them, and a
// screen that forgot the button would have no way back to anywhere. The
// floating bars keep their navigation on screen, and the Sidebar style has its
// own persistent icon rail, so CSS hides this button for both of those.
// Both marks are drawn and CSS shows whichever one is true, so the button
// never has to be rebuilt to change what it says.
export function renderNavigationRevealButton() {
  const label = t("nav_open_menu", "Open menu");
  return `
    <button class="desktop-navigation-reveal"
            type="button"
            data-desktop-navigation-reveal
            aria-label="${escapeHtml(label)}"
            aria-expanded="false">
      <svg class="desktop-navigation-reveal-open" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M4 6h16v2H4zm0 5h16v2H4zm0 5h16v2H4z"></path>
      </svg>
      <svg class="desktop-navigation-reveal-close" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z"></path>
      </svg>
    </button>
  `;
}

export function renderDesktopNavigation({
  selectedRoute = "",
  profile = null,
  searchQuery = null
} = {}) {
  const currentRoute = String(selectedRoute || "");
  const searchLabel = escapeHtml(t("search_placeholder", "Search movies & series"));
  const searchPlaceholder = escapeHtml(
    t(NAVIGATION_ITEMS[1].labelKey, NAVIGATION_ITEMS[1].fallback)
  );
  const discoverLabel = escapeHtml(t("discover_title", "Discover"));
  const cancelLabel = escapeHtml(t("common.cancel", "Cancel"));
  const layoutPrefs = LayoutPreferences.get();
  const allowDiscover = layoutPrefs.discoverLocation === "in_search";
  const navigationItems = NAVIGATION_ITEMS;
  return `
    <nav class="desktop-navigation" aria-label="Primary navigation"${searchQuery === null ? "" : ` data-search-query="${escapeHtml(searchQuery)}"`}>
      <button class="desktop-navigation-rail-close"
              type="button"
              data-desktop-navigation-close
              aria-label="${escapeHtml(t("nav_close_menu", "Close menu"))}">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z"></path>
        </svg>
      </button>
      <div class="desktop-navigation-scroll">
        ${navigationItems
          .map((item) => {
            const label = t(item.labelKey, item.fallback);
            const isActive = item.route === currentRoute;
            return `
            <button class="desktop-navigation-item${isActive ? " is-active" : ""}"
                    type="button"
                    data-desktop-route="${item.route}"
                    aria-label="${escapeHtml(label)}"${item.route === "search" ? ' aria-expanded="false"' : ""}${isActive ? ' aria-current="page"' : ""}>
              ${renderIcon(item)}
              <span class="desktop-navigation-label">${escapeHtml(label)}</span>
            </button>
          `;
          })
          .join("")}
        ${renderProfile(profile, currentRoute)}
      </div>
      <form class="desktop-navigation-search" role="search" inert>
        ${renderIcon(NAVIGATION_ITEMS[1])}
        <input type="search" name="query" aria-label="${searchLabel}" placeholder="${searchPlaceholder}"
               enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" />
        ${
          allowDiscover
            ? `<button type="button" data-navigation-discover aria-label="${discoverLabel}" title="${discoverLabel}">
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8">
            <circle cx="12" cy="12" r="9"/><path d="m15.8 8.2-2.3 5.3-5.3 2.3 2.3-5.3z" stroke-linejoin="round"/>
          </svg>
        </button>`
            : ""
        }
        <button type="button" data-navigation-search-cancel aria-label="${cancelLabel}" title="${cancelLabel}">
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="m6 6 12 12M18 6 6 18"/>
          </svg>
        </button>
      </form>
    </nav>
    ${renderNavigationRevealButton()}
    <div class="desktop-navigation-search-suggestions"
         data-desktop-navigation-suggestions></div>
  `;
}

const NAVIGATION_OPEN_CLASS = "nav-rail-open";
const RAIL_MENU_TRIGGER_GAP = 10;
const RAIL_ANCHOR_CLEANUP_DELAY = 280;
const RAIL_SEARCH_MORPH_MS = 240;
const RAIL_SEARCH_MORPH_EASING = "cubic-bezier(0.2, 0.7, 0.3, 1)";
const SEARCH_SUGGESTION_MIN_CHARS = 2;
const SEARCH_SUGGESTION_DEBOUNCE_MS = 250;
const SEARCH_SUGGESTION_LIMIT = 6;
const NAVIGATION_INDICATOR_ANIMATION_MS = 240;
const NAVIGATION_INDICATOR_ANIMATION_EASING = "cubic-bezier(0.2, 0.7, 0.3, 1)";
let railAnchorCleanupTimer = 0;
let activeSearch = null;
let dismissedResults = null;
let pendingNavigationIndicator = null;
let navigationIndicatorElement = null;
let navigationIndicatorAnimation = null;
let navigationIndicatorTargetRoute = "";
const railSearchMorphs = new WeakMap();

function prefersReducedMotion() {
  try {
    return Boolean(
      typeof globalThis.matchMedia === "function" &&
      globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch (_error) {
    return false;
  }
}

function cancelNavigationIndicatorAnimation() {
  if (navigationIndicatorAnimation) {
    try {
      navigationIndicatorAnimation.cancel();
    } catch (_error) {
      // The animation may already be detached with its old screen.
    }
    navigationIndicatorAnimation = null;
  }
  navigationIndicatorTargetRoute = "";
}

function ensureNavigationIndicator() {
  if (navigationIndicatorElement) return navigationIndicatorElement;
  const indicator = globalThis.document?.createElement?.("span");
  if (!indicator) return null;
  indicator.className = "desktop-navigation-indicator";
  indicator.setAttribute("aria-hidden", "true");
  navigationIndicatorElement = indicator;
  return indicator;
}

function isNavigationIndicatorAnimationActive() {
  return Boolean(
    navigationIndicatorAnimation &&
    navigationIndicatorAnimation.playState !== "finished" &&
    navigationIndicatorAnimation.playState !== "idle"
  );
}

export function captureNavigationIndicator(container, targetPageRoute = "") {
  pendingNavigationIndicator = null;
  const targetRoute = navigationIndicatorRouteForPage(targetPageRoute);
  if (!targetRoute || !container || typeof container.querySelector !== "function") {
    return false;
  }
  const root = globalThis?.document?.documentElement;
  const placement = root?.dataset?.navPlacement;
  if (!isFloatingNavigationPlacement(placement)) return false;
  const active = container
    .querySelector(".desktop-navigation")
    ?.querySelector(".desktop-navigation-item.is-active");
  if (!active) return false;
  const route = String(active.dataset?.desktopRoute || "");
  if (!route) return false;
  const rect = active.getBoundingClientRect?.();
  if (!rect || !rect.width || !rect.height) return false;
  pendingNavigationIndicator = {
    route,
    targetRoute,
    placement,
    at: Date.now(),
    rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  };
  return true;
}

export function syncActiveNavigationIndicator(container) {
  const root = globalThis?.document?.documentElement;
  const placement = root?.dataset?.navPlacement;
  const floating = isFloatingNavigationPlacement(placement);
  const navs = floating ? [...(container?.querySelectorAll?.(".desktop-navigation") || [])] : [];
  const targetNav =
    navs.find((nav) => nav.querySelector(".desktop-navigation-item.is-active")) || null;
  const active = targetNav?.querySelector(".desktop-navigation-item.is-active") || null;
  const indicatorNavs =
    globalThis.document?.querySelectorAll?.(".desktop-navigation-has-indicator") || [];
  indicatorNavs.forEach((nav) => {
    if (!targetNav || nav !== targetNav) nav.classList.remove("desktop-navigation-has-indicator");
  });
  if (!targetNav || !active) {
    if (navigationIndicatorElement?.parentNode) {
      navigationIndicatorElement.parentNode.removeChild(navigationIndicatorElement);
    }
    cancelNavigationIndicatorAnimation();
    return;
  }
  const activeRect = active.getBoundingClientRect?.();
  if (!activeRect || !activeRect.width || !activeRect.height) {
    targetNav.classList.remove("desktop-navigation-has-indicator");
    if (navigationIndicatorElement?.parentNode) {
      navigationIndicatorElement.parentNode.removeChild(navigationIndicatorElement);
    }
    cancelNavigationIndicatorAnimation();
    return;
  }
  const activeRoute = String(active.dataset?.desktopRoute || "");
  const pendingForTarget =
    pendingNavigationIndicator && pendingNavigationIndicator.targetRoute === activeRoute
      ? pendingNavigationIndicator
      : null;
  const animationActive = isNavigationIndicatorAnimationActive();
  const continuing =
    !pendingForTarget && animationActive && navigationIndicatorTargetRoute === activeRoute;
  // Switch the item's background off without letting it fade while the pill is
  // still travelling. The indicator takes over the highlight immediately.
  active.style.transition = "none";
  targetNav.classList.add("desktop-navigation-has-indicator");
  void active.offsetWidth;
  active.style.transition = "";
  const indicator = ensureNavigationIndicator();
  if (!indicator) return;
  if (indicator.parentNode !== active) active.appendChild(indicator);
  if (continuing) return;
  cancelNavigationIndicatorAnimation();
  if (!pendingForTarget) return;
  pendingNavigationIndicator = null;
  const animate =
    typeof indicator.animate === "function" &&
    canAnimateNavigationIndicator({
      previous: pendingForTarget,
      activeRoute,
      placement,
      reducedMotion: prefersReducedMotion()
    });
  if (!animate) return;
  const start = navigationIndicatorOffset(pendingForTarget.rect, activeRect);
  if (!start) return;
  const animation = indicator.animate(
    [
      {
        transform: `translate3d(${start.x}px, ${start.y}px, 0)`,
        width: `${start.width}px`,
        height: `${start.height}px`
      },
      {
        transform: "translate3d(0, 0, 0)",
        width: `${activeRect.width}px`,
        height: `${activeRect.height}px`
      }
    ],
    {
      duration: NAVIGATION_INDICATOR_ANIMATION_MS,
      easing: NAVIGATION_INDICATOR_ANIMATION_EASING
    }
  );
  navigationIndicatorAnimation = animation;
  navigationIndicatorTargetRoute = activeRoute;
  animation.onfinish = () => {
    if (navigationIndicatorAnimation !== animation) return;
    navigationIndicatorAnimation = null;
    navigationIndicatorTargetRoute = "";
  };
}

export function deferUntilNavigationSearchIdle(container, resume) {
  if (activeSearch?.container !== container || !activeSearch?.form.isConnected) return false;
  if (Router.getCurrent() === "search" && !activeSearch.form.contains(document.activeElement)) {
    return false;
  }
  activeSearch.resume = resume;
  return true;
}

export function closeNavigationSearch({ restoreFocus = false, navigating = false } = {}) {
  if (navigating) dismissedResults = null;
  const search = activeSearch;
  if (!search) return false;
  activeSearch = null;
  const { nav, form, tabs, input, button, container, cleanup, resume } = search;
  if (!navigating && nav.hasAttribute("data-search-query")) dismissedResults = container;
  const root = globalThis?.document?.documentElement;
  const railSearchOpen =
    !navigating &&
    nav.isConnected &&
    isRailNavigation() &&
    nav.classList.contains("is-search-open") &&
    root?.classList.contains(NAVIGATION_OPEN_CLASS);
  const railSearchFrom = railSearchOpen ? railBoxState(nav) : null;
  cleanup();
  nav.classList.remove("is-search-open", "is-search-pinned");
  nav.style.removeProperty("--nav-search-keyboard-inset");
  nav.style.removeProperty("--nav-search-viewport-top");
  form.inert = true;
  tabs.inert = false;
  input.value = "";
  input.blur();
  button.setAttribute("aria-expanded", "false");
  if (railSearchFrom) {
    const railSearchTo = railBoxState(nav);
    morphRailSearchBox(nav, railSearchFrom, railSearchTo);
  }
  if (restoreFocus && nav.isConnected) button.focus({ preventScroll: true });
  if (resume) queueMicrotask(resume);
  return nav.isConnected;
}

function openNavigationSearch(container, nav, { value = "", focus = false } = {}) {
  const rail = isRailNavigation();
  const root = globalThis?.document?.documentElement;
  const railMenuOpen =
    rail &&
    nav.isConnected !== false &&
    nav.hasAttribute("data-rail-anchored") &&
    !nav.classList.contains("is-search-open") &&
    root?.classList.contains(NAVIGATION_OPEN_CLASS);
  const railSearchFrom = railMenuOpen ? railBoxState(nav) : null;
  const button = nav.querySelector('[data-desktop-route="search"]');
  const form = nav.querySelector(".desktop-navigation-search");
  const tabs = nav.querySelector(".desktop-navigation-scroll");
  const input = form.elements.namedItem("query");
  const discover = form.querySelector("[data-navigation-discover]");
  const suggestionPanel =
    nav.parentElement?.querySelector?.("[data-desktop-navigation-suggestions]") ||
    nav.closest?.(".screen")?.querySelector?.("[data-desktop-navigation-suggestions]") ||
    null;
  let suggestionTimer = 0;
  let suggestionController = null;
  let suggestionRequestId = 0;
  let suggestionItems = [];
  const viewport = globalThis.visualViewport;
  const isIPhone = viewport && /iPhone|iPod/i.test(globalThis.navigator?.userAgent || "");
  let restingHeight = viewport?.height || 0;
  let waitingForKeyboard = false;
  let keyboardTimer;
  const syncKeyboardPosition = () => {
    if (!viewport) return;
    if (isIPhone) {
      const keyboardVisible = restingHeight - viewport.height > 100;
      if (keyboardVisible) waitingForKeyboard = false;
      nav.classList.toggle("is-search-pinned", waitingForKeyboard || keyboardVisible);
      nav.style.setProperty("--nav-search-viewport-top", `${viewport.offsetTop}px`);
      repositionSearchSuggestions();
      return;
    }
    const inset = Math.max(
      0,
      document.documentElement.clientHeight - viewport.height - viewport.offsetTop
    );
    nav.style.setProperty("--nav-search-keyboard-inset", `${inset}px`);
    repositionSearchSuggestions();
  };
  closeNavigationSearch({ navigating: true });
  const search = {
    container,
    nav,
    input,
    form,
    button,
    tabs,
    cleanup() {
      hideSearchSuggestions();
      clearTimeout(keyboardTimer);
      viewport?.removeEventListener("resize", syncKeyboardPosition);
      viewport?.removeEventListener("scroll", syncKeyboardPosition);
      globalThis.removeEventListener?.("resize", repositionSearchSuggestions);
    }
  };
  activeSearch = search;
  const updateDiscover = () => {
    if (discover) discover.hidden = Boolean(input.value.trim());
  };
  function cancelSearchSuggestionRequest() {
    if (suggestionTimer) {
      globalThis.clearTimeout?.(suggestionTimer);
      suggestionTimer = 0;
    }
    suggestionController?.abort?.();
    suggestionController = null;
  }
  function hideSearchSuggestions() {
    suggestionRequestId += 1;
    cancelSearchSuggestionRequest();
    suggestionItems = [];
    if (!suggestionPanel) return;
    suggestionPanel.classList.remove("is-open");
    suggestionPanel.innerHTML = "";
  }
  function repositionSearchSuggestions() {
    if (!suggestionPanel?.classList.contains("is-open")) return;
    positionNavigationSearchSuggestions(suggestionPanel, form);
  }
  async function loadSearchSuggestions(query, requestId) {
    if (requestId !== suggestionRequestId) return;
    if (!isTmdbSearchAvailable()) {
      hideSearchSuggestions();
      return;
    }
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    suggestionController = controller;
    try {
      const items = await TmdbService.searchTitles(query, {
        signal: controller?.signal,
        limit: SEARCH_SUGGESTION_LIMIT
      });
      if (requestId !== suggestionRequestId) return;
      if (!isTmdbSearchAvailable() || !items.length) {
        hideSearchSuggestions();
        return;
      }
      suggestionItems = items;
      suggestionPanel.innerHTML = items.map(renderNavigationSearchSuggestion).join("");
      positionNavigationSearchSuggestions(suggestionPanel, form);
      suggestionPanel.classList.add("is-open");
    } catch (error) {
      if (error?.name === "AbortError") return;
      if (requestId === suggestionRequestId) hideSearchSuggestions();
    }
  }
  function scheduleSearchSuggestions() {
    if (!suggestionPanel) return;
    const query = String(input.value || "").trim();
    if (suggestionTimer) {
      globalThis.clearTimeout?.(suggestionTimer);
      suggestionTimer = 0;
    }
    suggestionController?.abort?.();
    suggestionController = null;
    suggestionRequestId += 1;
    const requestId = suggestionRequestId;
    if (query.length < SEARCH_SUGGESTION_MIN_CHARS || !isTmdbSearchAvailable()) {
      hideSearchSuggestions();
      return;
    }
    suggestionTimer =
      globalThis.setTimeout?.(() => {
        suggestionTimer = 0;
        void loadSearchSuggestions(query, requestId);
      }, SEARCH_SUGGESTION_DEBOUNCE_MS) || 0;
    if (!suggestionTimer) void loadSearchSuggestions(query, requestId);
  }
  search.hideSuggestions = hideSearchSuggestions;
  if (suggestionPanel) {
    suggestionPanel.onclick = (event) => {
      const suggestion = event.target?.closest?.("[data-navigation-suggestion-index]");
      if (!suggestion) return;
      const item = suggestionItems[Number(suggestion.dataset.navigationSuggestionIndex)];
      if (!item) return;
      event.preventDefault();
      hideSearchSuggestions();
      const tmdbId = String(item.id || "").trim();
      if (tmdbId) {
        // A suggestion is already a title, not a query to type into Search.
        // Open Detail with the canonical TMDB identity so it can resolve the
        // IMDb id addons expect and load the title's own metadata.
        void Router.navigate("detail", {
          itemId: `tmdb:${tmdbId}`,
          itemType: item.type === "tv" ? "series" : "movie",
          tmdbId,
          fallbackTitle: item.title || "Untitled",
          fallbackPoster: item.poster || "",
          returnToSearchOnBack: Router.getCurrent() === "search"
        });
        return;
      }
      input.value = item.title;
      updateDiscover();
      if (typeof form.requestSubmit === "function") {
        form.requestSubmit();
      } else {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      }
    };
  }
  input.value = value;
  updateDiscover();
  input.oninput = suggestionPanel
    ? () => {
        updateDiscover();
        scheduleSearchSuggestions();
      }
    : updateDiscover;
  input.onfocus = () => {
    if (!isIPhone) return;
    restingHeight = Math.max(restingHeight, viewport.height);
    waitingForKeyboard = true;
    syncKeyboardPosition();
    clearTimeout(keyboardTimer);
    keyboardTimer = setTimeout(() => {
      waitingForKeyboard = false;
      syncKeyboardPosition();
    }, 500);
  };
  form.onfocusout = () => {
    queueMicrotask(() => {
      if (
        activeSearch !== search ||
        Router.getCurrent() !== "search" ||
        form.contains(document.activeElement) ||
        suggestionPanel?.contains?.(document.activeElement)
      )
        return;
      const resume = search.resume;
      search.resume = null;
      resume?.();
    });
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    hideSearchSuggestions();
    const query = input.value.trim();
    if (query.length < 2) return;
    if (nav.dataset.searchQuery === query) {
      input.value = query;
      input.blur();
      return;
    }
    const replaceHistory = Router.getCurrent() === "search";
    input.blur();
    void Router.navigate("search", { query }, { replaceHistory });
  };
  if (discover) {
    discover.onclick = () => {
      if (!input.value.trim()) navigateTo("discover");
    };
  }
  form.querySelector("[data-navigation-search-cancel]").onclick = () => {
    closeNavigationSearch({ restoreFocus: true });
  };
  viewport?.addEventListener("resize", syncKeyboardPosition);
  viewport?.addEventListener("scroll", syncKeyboardPosition);
  if (suggestionPanel) {
    globalThis.addEventListener?.("resize", repositionSearchSuggestions);
  }
  setBottomNavigationCollapsed(false);
  if (rail) anchorRailMenu(nav, findRailTrigger(container));
  if (document.documentElement.dataset?.navPlacement === "sidebar") setNavigationRailOpen(true);
  tabs.inert = true;
  form.inert = false;
  nav.classList.add("is-search-open");
  if (railSearchFrom) {
    const railSearchTo = railBoxState(nav);
    morphRailSearchBox(nav, railSearchFrom, railSearchTo);
  }
  button.setAttribute("aria-expanded", "true");
  syncKeyboardPosition();
  if (focus) input.focus({ preventScroll: true });
}

function resetRailMenuAnchor(nav) {
  if (!nav?.style) return;
  for (const property of ["top", "right", "bottom", "left", "padding-top", "padding-bottom"]) {
    nav.style.removeProperty(property);
  }
  nav.removeAttribute?.("data-rail-anchored");
}

function clearRailMenuAnchors() {
  globalThis?.document
    ?.querySelectorAll?.(".desktop-navigation[data-rail-anchored]")
    .forEach(resetRailMenuAnchor);
}

function scheduleRailMenuAnchorCleanup() {
  if (railAnchorCleanupTimer) globalThis.clearTimeout?.(railAnchorCleanupTimer);
  railAnchorCleanupTimer =
    globalThis.setTimeout?.(() => {
      railAnchorCleanupTimer = 0;
      clearRailMenuAnchors();
    }, RAIL_ANCHOR_CLEANUP_DELAY) || 0;
  if (!railAnchorCleanupTimer) clearRailMenuAnchors();
}

// The rail menu is clipped around its trigger corner by CSS. Anchor it at that
// corner and keep the 10px gap as a header, so the ball's own surface can grow
// into the full panel; the standalone trigger gets out of the way while open.
function anchorRailMenu(nav, trigger) {
  const root = globalThis?.document?.documentElement;
  if (!root || !nav?.style || !trigger) return false;
  if (root.dataset?.navStyle !== "rail" || root.dataset?.navPlacement !== "sidebar") return false;
  const rect = trigger.getBoundingClientRect?.();
  if (!rect || rect.width <= 0 || rect.height <= 0) return false;
  if (railAnchorCleanupTimer) {
    globalThis.clearTimeout?.(railAnchorCleanupTimer);
    railAnchorCleanupTimer = 0;
  }
  globalThis.document
    .querySelectorAll?.(".desktop-navigation[data-rail-anchored]")
    .forEach((other) => {
      if (other !== nav) resetRailMenuAnchor(other);
    });
  const corner = String(root.dataset.navRailCorner || "top-right");
  const alignTop = corner.startsWith("top");
  const alignRight = corner.endsWith("right");
  const viewportWidth = root.clientWidth || globalThis.innerWidth || 0;
  const viewportHeight = root.clientHeight || globalThis.innerHeight || 0;
  nav.style.top = alignTop ? `${Math.max(0, rect.top)}px` : "auto";
  nav.style.bottom = alignTop ? "auto" : `${Math.max(0, viewportHeight - rect.bottom)}px`;
  nav.style.right = alignRight ? `${Math.max(0, viewportWidth - rect.right)}px` : "auto";
  nav.style.left = alignRight ? "auto" : `${Math.max(0, rect.left)}px`;
  const headerHeight = `${rect.height + RAIL_MENU_TRIGGER_GAP}px`;
  nav.style.paddingTop = alignTop ? headerHeight : "";
  nav.style.paddingBottom = alignTop ? "" : headerHeight;
  nav.setAttribute("data-rail-anchored", "");
  // Commit the new closed position before the open transition starts, so the
  // first frame is the expanded corner rather than the old off-screen panel.
  nav.getBoundingClientRect?.();
  return true;
}

function navigationForTrigger(button, container) {
  return (
    button?.closest?.(".screen")?.querySelector?.(".desktop-navigation") ||
    container?.querySelector?.(".desktop-navigation") ||
    null
  );
}

function isRailNavigation() {
  const root = globalThis?.document?.documentElement;
  return root?.dataset?.navStyle === "rail" && root?.dataset?.navPlacement === "sidebar";
}

function findRailTrigger(container) {
  const triggers = container?.querySelectorAll?.("[data-desktop-navigation-reveal]") || [];
  for (const trigger of triggers) {
    const rect = trigger.getBoundingClientRect?.();
    if (!rect || rect.width <= 0 || rect.height <= 0) continue;
    const style = globalThis.getComputedStyle?.(trigger);
    if (style?.display === "none") continue;
    // A trigger behind the open rail is visibility:hidden, but its geometry
    // is still the corner the search bar has to grow from.
    return trigger;
  }
  return null;
}

function railBoxState(nav) {
  const style = globalThis.getComputedStyle?.(nav);
  const rect = nav?.getBoundingClientRect?.();
  if (!style || !rect) return null;
  return {
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    paddingTop: style.paddingTop,
    paddingBottom: style.paddingBottom
  };
}

function morphRailSearchBox(nav, from, to) {
  if (!from || !to || typeof nav?.animate !== "function") return;
  railSearchMorphs.get(nav)?.cancel?.();
  const animation = nav.animate([from, to], {
    duration: RAIL_SEARCH_MORPH_MS,
    easing: RAIL_SEARCH_MORPH_EASING
  });
  railSearchMorphs.set(nav, animation);
  animation.finished?.catch?.(() => {});
}

function renderNavigationSearchSuggestion(item, index) {
  const typeLabel = item.type === "tv" ? t("type_series", "Series") : t("type_movie", "Movie");
  const meta = [item.year, typeLabel].filter(Boolean).join(" • ");
  const poster = item.poster
    ? `<img class="desktop-navigation-suggestion-poster" src="${escapeHtml(item.poster)}" alt="" loading="lazy" decoding="async" />`
    : `<span class="desktop-navigation-suggestion-poster is-placeholder" aria-hidden="true"><span class="material-icons">${item.type === "tv" ? "tv" : "movie"}</span></span>`;
  return `
    <button type="button" class="desktop-navigation-suggestion" data-navigation-suggestion-index="${index}">
      ${poster}
      <span class="desktop-navigation-suggestion-copy">
        <span class="desktop-navigation-suggestion-title">${escapeHtml(item.title)}</span>
        <span class="desktop-navigation-suggestion-meta">${escapeHtml(meta)}</span>
      </span>
    </button>
  `;
}

function positionNavigationSearchSuggestions(panel, form) {
  const rect = form?.getBoundingClientRect?.();
  if (!panel || !rect || rect.width <= 0 || rect.height <= 0) return;
  const root = globalThis.document?.documentElement;
  const viewportHeight = root?.clientHeight || globalThis.innerHeight || 0;
  const visualViewport = globalThis.visualViewport;
  const visibleTop = Math.max(0, Number(visualViewport?.offsetTop) || 0);
  const visibleHeight = Number(visualViewport?.height) || viewportHeight;
  const visibleBottom = Math.min(viewportHeight, visibleTop + visibleHeight);
  const gap = 8;
  const viewportMargin = 12;
  const spaceAbove = Math.max(0, rect.top - visibleTop - viewportMargin);
  const spaceBelow = Math.max(0, visibleBottom - rect.bottom - viewportMargin);
  const above = spaceAbove > spaceBelow;
  const available = Math.max(120, (above ? spaceAbove : spaceBelow) - gap);
  panel.style.width = `${rect.width}px`;
  panel.style.left = `${rect.left}px`;
  panel.style.right = "auto";
  panel.style.maxHeight = `${Math.min(380, available)}px`;
  if (above) {
    panel.style.top = "auto";
    panel.style.bottom = `${Math.max(0, viewportHeight - rect.top + gap)}px`;
  } else {
    panel.style.top = `${rect.bottom + gap}px`;
    panel.style.bottom = "auto";
  }
}

function setNavigationRailOpen(open) {
  const root = globalThis?.document?.documentElement;
  if (!root) return;
  if (railAnchorCleanupTimer) {
    globalThis.clearTimeout?.(railAnchorCleanupTimer);
    railAnchorCleanupTimer = 0;
  }
  root.classList.toggle(NAVIGATION_OPEN_CLASS, Boolean(open));
  if (!open) scheduleRailMenuAnchorCleanup();
  const label = open ? t("nav_close_menu", "Close menu") : t("nav_open_menu", "Open menu");
  document.querySelectorAll("[data-desktop-navigation-reveal]").forEach((button) => {
    button.setAttribute("aria-expanded", open ? "true" : "false");
    button.setAttribute("aria-label", label);
  });
}

export function closeNavigationRail() {
  setNavigationRailOpen(false);
}

function setNavigationSidebarExpanded(expanded) {
  const root = globalThis?.document?.documentElement;
  if (!root?.dataset) return;
  if (expanded) root.dataset.navSidebarExpanded = "true";
  else delete root.dataset.navSidebarExpanded;
}

// The search action can also be reached by keyboard, without a hover. Keep its
// inline form usable by expanding the rail for that action as well.
function ensureSidebarExpanded() {
  const root = globalThis?.document?.documentElement;
  if (!root?.dataset || root.dataset.navStyle !== "sidepanel") return;
  if (root.dataset.navSidebarExpanded === "true") return;
  setNavigationSidebarExpanded(true);
}

// Bound once for the page rather than per render: these screens rebuild their
// markup often, and a listener added on each of those would stack up.
let dismissBound = false;

function bindNavigationRailDismiss() {
  if (dismissBound || typeof document === "undefined") return;
  dismissBound = true;
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target;
      if (typeof target?.closest !== "function") return;
      if (
        target.closest(".desktop-navigation") ||
        target.closest("[data-desktop-navigation-reveal]") ||
        target.closest("[data-desktop-navigation-suggestions]")
      ) {
        return;
      }
      if (activeSearch?.form.isConnected) {
        activeSearch.hideSuggestions?.();
        return;
      }
      if (document.documentElement.classList.contains(NAVIGATION_OPEN_CLASS)) {
        setNavigationRailOpen(false);
      }
    },
    true
  );
  // No Escape handler here on purpose. Escape is Back in this app: the key
  // is taken on window in the capture phase and ended with
  // stopImmediatePropagation, so nothing bound later can see it, and nothing
  // bound here ever would be. Closing the rail from Back would mean changing
  // what Back does, which is a bigger decision than this component.
  // Pressing elsewhere closes it, and so does going anywhere.
}

// While the search field is open, screens hold back their own redraws. A click
// elsewhere in the page is the end of searching: it does what it was meant to
// do first, then the field closes and the held redraw goes through.
let searchDismissBound = false;

function isNavigationSearchArea(target) {
  return Boolean(
    target?.closest?.(".desktop-navigation") ||
    target?.closest?.("[data-desktop-navigation-reveal]") ||
    target?.closest?.("[data-desktop-navigation-suggestions]")
  );
}

function bindNavigationSearchDismiss() {
  if (searchDismissBound || typeof document === "undefined") return;
  searchDismissBound = true;
  // Selecting the typed text and releasing outside still ends in a click there.
  let pressedInSearch = false;
  document.addEventListener(
    "pointerdown",
    (event) => {
      pressedInSearch = isNavigationSearchArea(event.target);
    },
    true
  );
  document.addEventListener(
    "click",
    (event) => {
      const startedInSearch = pressedInSearch;
      pressedInSearch = false;
      const search = activeSearch;
      if (!search?.form.isConnected || Router.getCurrent() === "search") return;
      const target = event.target;
      if (typeof target?.closest !== "function") return;
      if (startedInSearch || isNavigationSearchArea(target)) return;
      setTimeout(() => {
        if (activeSearch === search && Router.getCurrent() !== "search") closeNavigationSearch();
      }, 0);
    },
    true
  );
}

// The persistent Sidebar expands while the pointer is over its icon rail and
// folds back to that rail as soon as the pointer leaves it. There is no toggle
// button; those are the only two transitions.

// --- The bottom bar, which gets out of the way while you read ---------------
//
// Labels while you arrive, icons once you are reading: scrolling down is the
// one moment the bar is certainly not what you are looking at, and scrolling
// back up is the usual way of reaching for it.
const BOTTOM_COLLAPSED_CLASS = "nav-bottom-collapsed";
const SCROLL_NOISE_PX = 6;
const NEAR_TOP_PX = 24;

// Per scroller, because a page has several: the row rails scroll sideways and
// the page scrolls down, and one shared number would read every switch
// between them as a jump.
const lastScrollTops = new WeakMap();
let bottomScrollBound = false;

function setBottomNavigationCollapsed(collapsed) {
  const root = globalThis?.document?.documentElement;
  if (!root) return;
  root.classList.toggle(BOTTOM_COLLAPSED_CLASS, Boolean(collapsed));
}

function resolveScrollTarget(eventTarget) {
  if (!eventTarget || eventTarget === globalThis || eventTarget === globalThis.document) {
    return globalThis?.document?.scrollingElement || globalThis?.document?.documentElement || null;
  }
  return eventTarget;
}

function handleBottomNavigationScroll(event) {
  const root = globalThis?.document?.documentElement;
  // Only the bottom bar hides; the other two placements are not in the way.
  if (!root || root.dataset.navPlacement !== "bottom") return;
  if (activeSearch?.form.isConnected) return;
  const target = resolveScrollTarget(event?.target);
  if (!target) return;
  const top = Math.max(0, Number(target.scrollTop || 0) || 0);
  const previous = lastScrollTops.get(target);
  lastScrollTops.set(target, top);
  // A sideways rail never changes scrollTop, so it never reaches further
  // than this.
  if (previous === undefined || top === previous) return;
  if (top <= NEAR_TOP_PX) {
    setBottomNavigationCollapsed(false);
    return;
  }
  const delta = top - previous;
  if (Math.abs(delta) < SCROLL_NOISE_PX) return;
  setBottomNavigationCollapsed(delta > 0);
}

// Capture, because scroll does not bubble: this is the only way to hear every
// scroller on the page from one listener, whichever screen built it.
function bindBottomNavigationScroll() {
  if (bottomScrollBound || typeof globalThis.addEventListener !== "function") return;
  bottomScrollBound = true;
  globalThis.addEventListener("scroll", handleBottomNavigationScroll, {
    capture: true,
    passive: true
  });
}

function navigateTo(route) {
  // Going somewhere is the end of asking where to go.
  setNavigationRailOpen(false);
  if (route === "home") {
    if (Router.getCurrent() === "home") Router.getCurrentScreen()?.onSidebarReselect?.();
    else void Router.goHome();
    return;
  }
  void Router.navigate(route);
}

export function bindDesktopNavigationEvents(container) {
  bindNavigationRailDismiss();
  bindNavigationSearchDismiss();
  bindBottomNavigationScroll();
  // Every screen opens with the bar at its full size, whatever the last one
  // was left at.
  setBottomNavigationCollapsed(false);
  syncActiveNavigationIndicator(container);
  container?.querySelectorAll(".desktop-navigation").forEach((nav) => {
    nav.onmouseenter = () => {
      const root = globalThis?.document?.documentElement;
      if (root?.dataset?.navStyle === "sidepanel") setNavigationSidebarExpanded(true);
    };
    nav.onmouseleave = () => {
      const root = globalThis?.document?.documentElement;
      if (root?.dataset?.navStyle !== "sidepanel") return;
      // A folded search cannot be used, so leaving the bar closes it as well.
      if (activeSearch?.form.isConnected) closeNavigationSearch();
      setNavigationSidebarExpanded(false);
    };
  });
  container?.querySelectorAll("[data-desktop-navigation-reveal]").forEach((button) => {
    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      const root = globalThis?.document?.documentElement;
      const open = !root?.classList.contains(NAVIGATION_OPEN_CLASS);
      if (!open) closeNavigationSearch();
      if (open) {
        anchorRailMenu(navigationForTrigger(button, container), button);
      }
      setNavigationRailOpen(open);
    };
  });
  container?.querySelectorAll("[data-desktop-navigation-close]").forEach((button) => {
    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeNavigationSearch();
      setNavigationRailOpen(false);
    };
  });
  container?.querySelectorAll(".desktop-navigation [data-desktop-route]").forEach((button) => {
    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      const route = String(button.dataset.desktopRoute || "");
      if (route === "search") {
        ensureSidebarExpanded();
        openNavigationSearch(container, button.closest(".desktop-navigation"), { focus: true });
      } else navigateTo(route);
    };
  });
  const resultsNav = container?.querySelector(".desktop-navigation[data-search-query]");
  if (activeSearch?.container === container && !activeSearch.form.isConnected) {
    const draft = activeSearch.input.value;
    if (resultsNav) openNavigationSearch(container, resultsNav, { value: draft });
    else closeNavigationSearch({ navigating: true });
  } else if (resultsNav && activeSearch?.nav !== resultsNav && dismissedResults !== container) {
    openNavigationSearch(container, resultsNav, { value: resultsNav.dataset.searchQuery });
  }
}
