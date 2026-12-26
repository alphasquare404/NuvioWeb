import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const navigationUrl = new URL("./desktopNavigation.js", import.meta.url);
const desktopCssUrl = new URL("../../../css/desktop.css", import.meta.url);

test("Calendar is not a primary navigation destination", async () => {
  const desktop = await readFile(navigationUrl, "utf8");
  const sidebar = await readFile(new URL("./sidebarNavigation.js", import.meta.url), "utf8");

  assert.doesNotMatch(desktop, /route:\s*"calendar"/);
  assert.doesNotMatch(desktop, /nav_calendar/);
  assert.doesNotMatch(sidebar, /route:\s*"calendar"/);
  assert.doesNotMatch(sidebar, /gotoCalendar/);
});

test("the persistent Sidebar folds when the pointer leaves its rail", async () => {
  const source = await readFile(navigationUrl, "utf8");

  assert.match(
    source,
    /nav\.onmouseleave = \(\) => \{[\s\S]*?setNavigationSidebarExpanded\(false\);/
  );
  assert.match(source, /if \(activeSearch\?\.form\.isConnected\) closeNavigationSearch\(\);/);
  assert.doesNotMatch(source, /bindSidebarDismiss|sidebarDismissBound/);
});

test("the active navigation tab uses the theme accent for every placement", async () => {
  const css = await readFile(desktopCssUrl, "utf8");

  assert.match(
    css,
    /\.desktop-browser \.desktop-navigation-item\.is-active \{\s*background: rgb\(var\(--secondary-color-rgb\) \/ 0\.18\);\s*color: var\(--text-color\);/
  );
  assert.doesNotMatch(
    css,
    /\.desktop-browser \.desktop-navigation-item\.is-active \{\s*background: rgba\(255, 255, 255/
  );
});

test("the active page pill can slide between floating navigation items", async () => {
  const source = await readFile(navigationUrl, "utf8");
  const css = await readFile(desktopCssUrl, "utf8");
  const router = await readFile(new URL("../navigation/router.js", import.meta.url), "utf8");

  assert.ok(source.includes("const NAVIGATION_INDICATOR_ANIMATION_MS = 240;"));
  assert.ok(
    source.includes(
      'const NAVIGATION_INDICATOR_ANIMATION_EASING = "cubic-bezier(0.2, 0.7, 0.3, 1)";'
    )
  );
  assert.ok(source.includes("export function captureNavigationIndicator(container"));
  assert.ok(source.includes("export function syncActiveNavigationIndicator(container) {"));
  assert.ok(source.includes("syncActiveNavigationIndicator(container);"));
  assert.ok(source.includes("navigationIndicatorOffset(pendingForTarget.rect, activeRect)"));
  assert.ok(source.includes("reducedMotion: prefersReducedMotion()"));
  assert.ok(source.includes("indicator.animate("));
  assert.ok(source.includes("navigationIndicatorTargetRoute === activeRoute"));
  assert.ok(source.includes("if (indicator.parentNode !== active) active.appendChild(indicator);"));
  assert.ok(source.includes('active.style.transition = "none";'));
  assert.ok(
    router.includes("captureNavigationIndicator(this.getCurrentScreen()?.container, routeName);")
  );
  assert.ok(router.includes("syncActiveNavigationIndicator(this.getCurrentScreen()?.container);"));

  assert.match(
    css,
    /\.desktop-browser \.desktop-navigation-indicator \{\s*display: none;\s*pointer-events: none;/
  );
  assert.match(
    css,
    /\.desktop-navigation-has-indicator\s+\.desktop-navigation-item\.is-active\s*\{[^}]*position: relative;[^}]*isolation: isolate;[^}]*background: transparent;/
  );
  assert.match(
    css,
    /\.desktop-navigation-item\.is-active\s+> \.desktop-navigation-indicator \{[^}]*display: block;[^}]*position: absolute;[^}]*inset: 0;/
  );
  assert.doesNotMatch(css, /\.desktop-navigation-indicator \{[^}]*transition:/);
});

test("the Sidebar uses the shared glass surface of the top navigation", async () => {
  const css = await readFile(desktopCssUrl, "utf8");
  const start = css.indexOf("/* --- Sidebar: a persistent");
  const end = css.indexOf("/* Settings illustration of the same drawer. */", start);
  assert.ok(start >= 0 && end > start);
  const block = css.slice(start, end);

  assert.doesNotMatch(block, /background:\s*rgba\(18, 18, 20, 0\.78\)/);
  assert.doesNotMatch(block, /backdrop-filter:\s*blur\(18px\)/);
  assert.match(block, /border-left: 1px solid rgba\(255, 255, 255, 0\.18\)/);
  assert.match(block, /border-right: 1px solid rgba\(255, 255, 255, 0\.18\)/);
  assert.match(
    css,
    /\.desktop-browser \.desktop-navigation \{\s*border-color: rgba\(255, 255, 255, 0\.18\);\s*background: rgba\(18, 18, 20, 0\.46\);/
  );
});

test("Sidebar widths are fluid, and the hero stays full-bleed behind the rail", async () => {
  const css = await readFile(desktopCssUrl, "utf8");

  assert.match(css, /--browser-nav-sidepanel-collapsed-width:[^;]*vh[^;]*;/);
  assert.match(css, /--browser-nav-sidepanel-expanded-width:[^;]*vh[^;]*;/);
  assert.match(
    css,
    /\.home-hero \{\s*margin-left: calc\([\s\S]*?var\(--browser-home-scrollbar-width, 0px\)[\s\S]*?\);/
  );
  assert.match(
    css,
    /\.home-hero\s+\.home-hero-copy \{\s*left: calc\(var\(--browser-nav-sidepanel-collapsed-width\) - var\(--browser-nav-sidepanel-radius\)\);/
  );
  assert.match(
    css,
    /\.home-layout-modern\s+\.desktop-hero-carousel \{\s*right: calc\([\s\S]*?var\(--browser-nav-sidepanel-collapsed-width\)[\s\S]*?var\(--browser-nav-sidepanel-radius\)[\s\S]*?\);/
  );

  const homeScreen = await readFile(
    new URL("../screens/home/homeScreen.js", import.meta.url),
    "utf8"
  );
  assert.match(homeScreen, /offsetWidth[\s\S]{0,120}clientWidth/);
  assert.match(homeScreen, /--browser-home-scrollbar-width/);
});

test("the Sidebar always reserves its rail and insets the full-bleed Home rows", async () => {
  const css = await readFile(desktopCssUrl, "utf8");

  assert.match(
    css,
    /html\[data-nav-style="sidepanel"\]\[data-nav-sidebar-side="left"\]\s+\.desktop-navigation-enabled \{\s*padding-left: var\(--browser-nav-sidepanel-collapsed-width\);/
  );
  assert.match(
    css,
    /html\[data-nav-style="sidepanel"\]\[data-nav-sidebar-side="right"\]\s+\.desktop-navigation-enabled \{\s*padding-right: var\(--browser-nav-sidepanel-collapsed-width\);/
  );
  assert.match(
    css,
    /--browser-home-row-rail-inset: calc\(var\(--browser-nav-sidepanel-collapsed-width\) \/ 2\);/
  );
  assert.match(
    css,
    /home-screen-shell\.desktop-navigation-enabled\.home-layout-modern\s+\.home-modern-catalogs \{\s*box-sizing: border-box;\s*width: 100vw;\s*margin-left: calc\(50% - 50vw\);\s*padding-inline: calc\(clamp\(24px, 2vw, 40px\) \+ var\(--browser-home-row-rail-inset, 0px\)\);/
  );
  assert.match(
    css,
    /home-screen-shell\.desktop-navigation-enabled\.home-layout-modern\s+\.home-row-continue \{\s*box-sizing: border-box;\s*width: 100vw;\s*margin-left: calc\(50% - 50vw\);\s*padding-inline: calc\(clamp\(24px, 2vw, 40px\) - 8px \+ var\(--browser-home-row-rail-inset, 0px\)\);/
  );
  assert.match(
    css,
    /@media \(any-pointer: coarse\) and \(min-width: 761px\)[\s\S]*?\.home-modern-catalogs,[\s\S]*?\.home-row-continue \{\s*padding-inline: var\(--browser-home-row-rail-inset, 0px\);\s*\}/
  );
  assert.doesNotMatch(css, /\.home-layout-modern\s+\.home-modern-catalogs \{\s*padding-left:/);
  assert.doesNotMatch(css, /\.home-layout-modern\s+\.home-row-continue \{\s*padding-left:/);
});

test("screen rail offsets cannot shorten the persistent Sidebar", async () => {
  const css = await readFile(desktopCssUrl, "utf8");

  assert.match(
    css,
    /html\[data-nav-style="sidepanel"\]\[data-layout\]\[data-nav-placement="sidebar"\]\[data-nav-rail-corner\]\[data-nav-sidebar-side\]\.desktop-browser\[data-device\]\s+#app\s+\.desktop-navigation \{\s*top: 0;\s*bottom: 0;\s*height: auto;/
  );
});

test("the rail menu expands as the ball's surface", async () => {
  const source = await readFile(navigationUrl, "utf8");
  const css = await readFile(desktopCssUrl, "utf8");

  assert.ok(source.includes("function anchorRailMenu(nav, trigger)"));
  assert.ok(
    source.includes(
      'if (root.dataset?.navStyle !== "rail" || root.dataset?.navPlacement !== "sidebar") return false;'
    )
  );
  assert.ok(source.includes("nav.style.top = alignTop ?"));
  assert.ok(source.includes("const headerHeight = `${rect.height + RAIL_MENU_TRIGGER_GAP}px`;"));
  assert.ok(source.includes("anchorRailMenu(navigationForTrigger(button, container), button);"));
  assert.ok(source.includes("scheduleRailMenuAnchorCleanup();"));
  assert.ok(source.includes("desktop-navigation-rail-close"));
  assert.ok(source.includes("data-desktop-navigation-close"));
  assert.doesNotMatch(source, /--rail-menu-header/);

  assert.match(
    css,
    /--rail-menu-closed-clip: inset\(0 0 calc\(100% - 46px\) calc\(100% - 46px\) round 23px\);/
  );
  assert.match(
    css,
    /--rail-menu-closed-clip: inset\(calc\(100% - 46px\) 0 0 calc\(100% - 46px\) round 23px\);/
  );
  assert.match(
    css,
    /--rail-menu-closed-clip: inset\(calc\(100% - 46px\) calc\(100% - 46px\) 0 0 round 23px\);/
  );
  assert.match(
    css,
    /\.desktop-navigation \{\s*transform: none;\s*opacity: 0;\s*pointer-events: none;\s*clip-path: var\(--rail-menu-closed-clip\);/
  );
  assert.match(
    css,
    /\.nav-rail-open\.desktop-browser\s+\.desktop-navigation \{\s*transform: none;\s*opacity: 1;\s*pointer-events: auto;\s*clip-path: inset\(0 0 0 0 round 22px\);/
  );
  assert.match(
    css,
    /\.nav-rail-open\.desktop-browser\s+\.desktop-navigation-reveal \{\s*opacity: 0;\s*visibility: hidden;\s*pointer-events: none;/
  );
  assert.match(css, /\.desktop-navigation-reveal \{\s*opacity: 1;\s*visibility: visible;/);
});

test("Search morphs the open rail box into the navbar search bar", async () => {
  const source = await readFile(navigationUrl, "utf8");
  const css = await readFile(desktopCssUrl, "utf8");

  assert.ok(source.includes("function openNavigationSearch(container, nav"));
  assert.ok(
    source.includes(
      'openNavigationSearch(container, button.closest(".desktop-navigation"), { focus: true });'
    )
  );
  assert.ok(source.includes("if (rail) anchorRailMenu(nav, findRailTrigger(container));"));
  assert.ok(source.includes("const railSearchFrom = railMenuOpen ? railBoxState(nav) : null;"));
  assert.ok(source.includes("function morphRailSearchBox(nav, from, to)"));
  assert.ok(source.includes("const railSearchFrom = railSearchOpen ? railBoxState(nav) : null;"));
  assert.equal(
    source.split("morphRailSearchBox(nav, railSearchFrom, railSearchTo);").length - 1,
    2
  );
  assert.doesNotMatch(source, /data-search-page-input/);

  assert.match(
    css,
    /\.desktop-navigation\.is-search-open \{\s*width: min\(420px, calc\(100vw - 2 \* var\(--browser-nav-rail-inset\)\)\);\s*max-width: none;\s*height: 62px;\s*padding-top: 0 !important;\s*padding-bottom: 0 !important;\s*overflow: hidden;/
  );
  assert.match(
    css,
    /\.desktop-navigation\.is-search-open\s+\.desktop-navigation-rail-close \{\s*display: none;/
  );
  assert.match(
    css,
    /\.desktop-navigation\.is-search-open\s+\.desktop-navigation-search \{\s*inset-block-end: 0;\s*min-height: 0;/
  );
  assert.match(
    css,
    /html\[data-layout="mobile"\]\[data-nav-style="rail"\]\[data-nav-placement="sidebar"\]\.desktop-browser:has\(\s*\.desktop-navigation\.is-search-open\s*\)\s+#search\s+\.search-page-header \{\s*opacity: 0;\s*visibility: hidden;/
  );
});

test("TMDB search suggestions serve every desktop navigation search box and open detail on pick", async () => {
  const source = await readFile(navigationUrl, "utf8");
  const css = await readFile(desktopCssUrl, "utf8");

  assert.ok(
    source.includes(
      'import { isTmdbSearchAvailable, TmdbService } from "../../core/tmdb/tmdbService.js";'
    )
  );
  assert.ok(source.includes("data-desktop-navigation-suggestions"));
  assert.ok(source.includes("const SEARCH_SUGGESTION_MIN_CHARS = 2;"));
  assert.ok(source.includes("const SEARCH_SUGGESTION_DEBOUNCE_MS = 250;"));
  assert.ok(source.includes("const SEARCH_SUGGESTION_LIMIT = 6;"));
  assert.ok(source.includes("new AbortController()"));
  assert.ok(source.includes("TmdbService.searchTitles("));
  assert.ok(source.includes("isTmdbSearchAvailable()"));
  assert.ok(source.includes('const tmdbId = String(item.id || "").trim();'));
  assert.ok(source.includes('void Router.navigate("detail", {'));
  assert.ok(source.includes("itemId: `tmdb:${tmdbId}`"));
  assert.ok(source.includes('itemType: item.type === "tv" ? "series" : "movie"'));
  assert.ok(source.includes("tmdbId,"));
  assert.ok(source.includes('fallbackTitle: item.title || "Untitled"'));
  assert.ok(source.includes('fallbackPoster: item.poster || ""'));
  assert.ok(source.includes('returnToSearchOnBack: Router.getCurrent() === "search"'));
  assert.ok(source.includes("input.value = item.title;"));
  assert.ok(source.includes("form.requestSubmit();"));
  assert.ok(
    source.includes('form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));')
  );
  assert.ok(source.includes('suggestionPanel.classList.add("is-open");'));
  assert.ok(
    source.includes("const visibleTop = Math.max(0, Number(visualViewport?.offsetTop) || 0);")
  );
  assert.ok(
    source.includes("const spaceAbove = Math.max(0, rect.top - visibleTop - viewportMargin);")
  );
  assert.ok(
    source.includes("const spaceBelow = Math.max(0, visibleBottom - rect.bottom - viewportMargin);")
  );
  assert.ok(source.includes("const above = spaceAbove > spaceBelow;"));
  assert.match(
    source,
    /const syncKeyboardPosition = \(\) => \{[\s\S]*?repositionSearchSuggestions\(\);/
  );

  assert.ok(css.includes(".desktop-navigation-search-suggestions {"));
  assert.match(css, /\.desktop-navigation-search-suggestions \{\s*position: fixed;\s*z-index: 40;/);
  assert.match(css, /\.desktop-navigation-search-suggestions\.is-open \{\s*display: flex;\s*\}/);
  assert.ok(css.includes(".desktop-navigation-suggestion {"));
  assert.ok(css.includes(".desktop-navigation-suggestion-poster {"));
});

test("Back owns the rail ball on screens that have no rail", async () => {
  const css = await readFile(desktopCssUrl, "utf8");
  const blockStart = css.indexOf("Where a screen has no rail");
  assert.ok(blockStart >= 0);
  const block = css.slice(blockStart);

  for (const selector of [
    "#detail .detail-desktop-back-button",
    "#castDetail .detail-desktop-back-button",
    "#stream .stream-desktop-back-button",
    "#folderDetail .folder-detail-desktop-back",
    "#folderDetail .folder-detail-mobile-back",
    "#discover .discover-desktop-back-button",
    "#catalogSeeAll .catalog-seeall-browser-back",
    "#collectionEdit .desktop-collection-editor-back",
    "#collectionFolderEdit .desktop-collection-editor-back"
  ]) {
    assert.ok(block.includes(selector), `${selector} should use the rail ball`);
  }

  assert.match(css, /--rail-back-top: var\(--browser-nav-rail-top\);/);
  assert.match(css, /--rail-back-bottom: var\(--browser-nav-rail-bottom\);/);
  assert.match(
    block,
    /top: var\(--rail-back-top\);\s*right: var\(--rail-back-right\);\s*bottom: var\(--rail-back-bottom\);\s*left: var\(--rail-back-left\);/
  );
  assert.ok(block.includes("display: inline-flex !important;"));
  assert.ok(block.includes("#detail .detail-heading-back"));
  assert.ok(block.includes("#stream .stream-page-heading-back"));
  assert.ok(block.includes("display: none !important;"));

  const hoverStart = block.indexOf("@media (hover: hover) and (pointer: fine)");
  assert.ok(hoverStart >= 0);
  const hoverBlock = block.slice(hoverStart);
  assert.ok(hoverBlock.includes("#detail .detail-desktop-back-button"));
  assert.ok(hoverBlock.includes("#stream .stream-desktop-back-button"));
  assert.ok(hoverBlock.includes("color: var(--secondary-color);"));
});
