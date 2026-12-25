import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const navigationUrl = new URL("./desktopNavigation.js", import.meta.url);
const desktopCssUrl = new URL("../../../css/desktop.css", import.meta.url);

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
