import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const css = (
  await readFile(new URL("../../../css/browser-hero.css", import.meta.url), "utf8")
).replace(/\r\n/g, "\n");
const detailSource = (
  await readFile(new URL("./detail/metaDetailsScreen.js", import.meta.url), "utf8")
).replace(/\r\n/g, "\n");
const homeSource = (
  await readFile(new URL("./home/homeScreen.js", import.meta.url), "utf8")
).replace(/\r\n/g, "\n");

function sliceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = start >= 0 ? source.indexOf(endMarker, start + startMarker.length) : -1;
  return start >= 0 && end > start ? source.slice(start, end) : "";
}

test("Detail and Home hero copy uses full white rather than the secondary gray", () => {
  const heroRules = css.slice(css.indexOf("/* Hero copy sits directly on artwork."));
  assert.ok(heroRules, "the white hero rules should be present");

  const detailRoot = heroRules.match(
    /\.desktop-browser #detail \.detail-hero-section,\s*\.desktop-browser #detail \.detail-hero-meta-section\s*\{([^}]*)\}/
  );
  assert.ok(detailRoot, "Detail hero text variables should be scoped to the hero");
  assert.match(detailRoot[1], /color:\s*#fff;/);
  for (const variable of [
    "--detail-text-primary",
    "--detail-text-secondary",
    "--detail-text-tertiary"
  ]) {
    assert.match(detailRoot[1], new RegExp(`${variable}:\\s*#fff;`));
  }
  for (const selector of [
    ".desktop-browser #detail .detail-hero-section .detail-description-toggle",
    ".desktop-browser #detail .detail-hero-meta-section .detail-description-toggle",
    ".desktop-browser #detail .detail-hero-section .detail-rating-item.detail-rating-rate",
    ".desktop-browser #detail .detail-hero-meta-section .detail-rating-item.detail-rating-rate",
    ".desktop-browser #detail .detail-hero-section .detail-resume-indicator",
    ".desktop-browser #detail .detail-hero-meta-section .detail-resume-indicator",
    ".desktop-browser #detail .detail-hero-section .detail-trailer-hint"
  ]) {
    assert.ok(heroRules.includes(selector), `${selector} should be white in the hero`);
  }

  const homeRoot = heroRules.match(
    /\.desktop-browser \.home-screen-shell \.home-hero\s*\{([^}]*)\}/
  );
  assert.ok(homeRoot, "Home hero text color should be overridden at the hero scope");
  assert.match(homeRoot[1], /color:\s*#fff;/);
  for (const selector of [
    ".desktop-browser .home-screen-shell .home-hero .home-hero-title-text",
    ".desktop-browser .home-screen-shell .home-hero .home-modern-hero-meta-line",
    ".desktop-browser .home-screen-shell .home-hero .home-modern-hero-secondary-detail",
    ".desktop-browser .home-screen-shell .home-hero .home-modern-hero-badge",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-imdb",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-dot",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-meta-primary",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-meta-secondary",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-chip",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-description",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-description-toggle"
  ]) {
    assert.ok(heroRules.includes(selector), `${selector} should be white in the hero`);
  }
});

test("Hero copy gets a lighter version of the title shadow", () => {
  const heroRules = css.slice(css.indexOf("/* Give the smaller hero copy"));
  assert.ok(heroRules, "the scaled hero copy shadows should be present");
  for (const selector of [
    ".desktop-browser #detail .detail-hero-section .detail-ratings-row",
    ".desktop-browser #detail .detail-hero-meta-section .detail-ratings-row",
    ".desktop-browser #detail .detail-hero-section .detail-meta-stack",
    ".desktop-browser #detail .detail-hero-meta-section .detail-meta-stack",
    ".desktop-browser #detail .detail-hero-section .series-detail-support",
    ".desktop-browser #detail .detail-hero-meta-section .series-detail-support",
    ".desktop-browser #detail .detail-hero-section .series-detail-description",
    ".desktop-browser #detail .detail-hero-meta-section .series-detail-description",
    ".desktop-browser #detail .detail-hero-section .detail-resume-indicator",
    ".desktop-browser #detail .detail-hero-meta-section .detail-resume-indicator",
    ".desktop-browser #detail .detail-hero-section .detail-trailer-hint",
    ".desktop-browser .home-screen-shell .home-hero .home-modern-hero-meta-line",
    ".desktop-browser .home-screen-shell .home-hero .home-modern-hero-secondary",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-meta-primary",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-meta-secondary",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-chip-row",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-description"
  ]) {
    assert.ok(heroRules.includes(selector), `${selector} should receive the smaller hero shadow`);
  }
  assert.match(heroRules, /text-shadow:\s*0 1px 4px rgb\(0 0 0 \/ 0\.6\);/);
  assert.match(css, /filter:\s*drop-shadow\(0 3px 12px rgb\(0 0 0 \/ 0\.55\)\)/);
  assert.match(css, /text-shadow:\s*0 2px 8px rgb\(0 0 0 \/ 0\.55\)/);
});

test("Hero text buttons over artwork get their own shadow", () => {
  const buttonRules = css.slice(css.indexOf("/* Buttons reset inherited text-shadow"));
  assert.ok(buttonRules, "the button text-shadow rules should be present");
  for (const selector of [
    ".desktop-browser #detail .detail-hero-section .detail-description-toggle",
    ".desktop-browser #detail .detail-hero-meta-section .detail-description-toggle",
    ".desktop-browser #detail .detail-hero-section .detail-rating-item.detail-rating-rate",
    ".desktop-browser #detail .detail-hero-meta-section .detail-rating-item.detail-rating-rate",
    ".desktop-browser .home-screen-shell .home-hero .home-hero-description-toggle"
  ]) {
    assert.ok(buttonRules.includes(selector), `${selector} should get its own hero shadow`);
  }
  assert.match(buttonRules, /text-shadow:\s*0 1px 4px rgb\(0 0 0 \/ 0\.6\);/);
});

test("Home hero title logos sit on a stable bottom-anchored slot", () => {
  const logoRules = css.slice(css.indexOf("/* Keep the modern logo on a fixed"));
  assert.ok(logoRules, "the fixed Home logo slot rules should be present");
  const brandRule = logoRules.match(
    /\.desktop-browser \.home-screen-shell\.home-layout-modern \.home-hero-brand\s*\{([^}]*)\}/
  );
  assert.ok(brandRule, "the modern Home brand should own the fixed logo slot");
  assert.match(brandRule[1], /min-height:\s*var\(--browser-hero-logo-height\);/);
  assert.match(brandRule[1], /align-content:\s*end;/);
  assert.match(brandRule[1], /align-items:\s*end;/);
  const itemRule = logoRules.match(
    /\.desktop-browser \.home-screen-shell\.home-layout-modern \.home-hero-logo,\s*\.desktop-browser \.home-screen-shell\.home-layout-modern \.home-hero-title-text\s*\{([^}]*)\}/
  );
  assert.ok(itemRule, "logo and fallback title should anchor to the slot bottom");
  assert.match(itemRule[1], /align-self:\s*end;/);
});

test("Detail hero buttons expose tooltips and update them with state", () => {
  for (const markup of [
    '<button class="series-primary-btn focusable" data-action="playDefault" title="${escapeAttribute(playLabel)}">',
    'data-action="toggleLibrary" aria-label="${escapeAttribute(libraryLabel)}" title="${escapeAttribute(libraryLabel)}"',
    'data-action="toggleWatched" aria-label="${escapeAttribute(watchedLabel)}" title="${escapeAttribute(watchedLabel)}"',
    'data-action="toggleTrailer" aria-label="${escapeAttribute(trailerLabel)}" title="${escapeAttribute(trailerLabel)}"',
    'data-action="playFromBeginning" title="${escapeAttribute(playFromBeginningLabel)}"',
    'data-action="toggleHeroDescription" aria-expanded="false" title="${escapeAttribute(t("detail_description_more", {}, "more"))}"'
  ]) {
    assert.ok(detailSource.includes(markup), `Detail hero should include: ${markup}`);
  }

  const backButton = sliceBetween(
    detailSource,
    "renderDesktopBackButton() {",
    "renderDetailHeading() {"
  );
  assert.match(backButton, /title="\$\{escapeAttribute\(t\("common\.back", \{\}, "Back"\)\)\}"/);

  const playSync = sliceBetween(
    detailSource,
    "syncSeriesHeroPlayButtonLabel() {",
    "syncEpisodeCardWatchedDom("
  );
  assert.ok(playSync.includes('button.setAttribute("title", label)'));
  assert.ok(playSync.includes("labelNode.textContent = label"));

  const actionSync = sliceBetween(
    detailSource,
    "syncDetailActionButtons() {",
    "captureDetailFocus() {"
  );
  assert.equal((actionSync.match(/setAttribute\("title", label\)/g) || []).length, 2);

  const descriptionToggle = sliceBetween(
    detailSource,
    "bindHeroDescriptionToggle() {",
    "observeEpisodeThumbnails() {"
  );
  assert.ok(descriptionToggle.includes('toggle.setAttribute("title", label)'));
});

test("Home hero buttons expose tooltips and update them with state", () => {
  const descriptionToggle = sliceBetween(
    homeSource,
    "bindHomeHeroDescriptionToggle(root = null) {",
    "keepHeroDescriptionToggleInView("
  );
  assert.ok(
    descriptionToggle.includes('toggle.setAttribute("title", label)'),
    "Home hero description toggle should expose a tooltip"
  );

  const detailsBinding = sliceBetween(
    homeSource,
    "bindDesktopHeroDetailsButton() {",
    "bindHeroOrientationWatch() {"
  );
  assert.ok(
    detailsBinding.includes(
      'button.setAttribute("title", t("home_view_details", {}, "View Details"))'
    )
  );

  const carouselBinding = sliceBetween(
    homeSource,
    "bindDesktopHeroCarouselControls() {",
    "bindDesktopHeroSwipe("
  );
  assert.ok(
    carouselBinding.includes('aria-label="Previous featured title" title="Previous featured title"')
  );
  assert.ok(
    carouselBinding.includes('aria-label="Next featured title" title="Next featured title"')
  );

  const carouselSync = sliceBetween(
    homeSource,
    "updateDesktopHeroCarouselControls() {",
    "openCollectionFolderFromNode("
  );
  assert.match(carouselSync, /aria-label="Show [^"]*" title="Show [^"]*"/);
});

test("Home hero View Details uses the Detail primary button treatment", () => {
  const detailsBinding = sliceBetween(
    homeSource,
    "bindDesktopHeroDetailsButton() {",
    "bindHeroOrientationWatch() {"
  );
  assert.ok(detailsBinding.includes('button.textContent = t("home_view_details"'));
  assert.ok(!detailsBinding.includes("desktop-hero-details-icon"));

  const rule = /\.desktop-browser \.desktop-hero-details-button \{([^}]*)\}/.exec(css);
  assert.ok(rule, "Home hero View Details style should exist");
  assert.match(rule[1], /height:\s*46px;/);
  assert.match(rule[1], /padding:\s*0 20px;/);
  assert.match(rule[1], /border-radius:\s*23px;/);
  assert.match(rule[1], /font-size:\s*16px;/);
  assert.match(rule[1], /font-weight:\s*600;/);
});
