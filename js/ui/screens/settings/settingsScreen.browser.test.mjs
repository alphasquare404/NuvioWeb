import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const settingsScreenUrl = new URL("./settingsScreen.js", import.meta.url);
const desktopCssUrl = new URL("../../../../css/desktop.css", import.meta.url);

async function settingsScreenSource() {
  return readFile(settingsScreenUrl, "utf8");
}

test("Playback > Subtitles separates its groups into cards instead of one long card", async () => {
  const source = await settingsScreenSource();
  const start = source.indexOf("const subtitleBody =");
  const end = source.indexOf("const p2pBody =", start);
  assert.ok(start >= 0 && end > start);
  const body = source.slice(start, end);

  assert.equal((body.match(/class="settings-group-heading"/g) || []).length, 3);
  const timing = body.indexOf('t("subtitle_style_group_timing"');
  const autoSync = body.indexOf('focusKey: "playback:subtitleAutoSync"');
  const startupMode = body.indexOf('focusKey: "playback:subtitleStartupMode"');
  assert.ok(startupMode >= 0 && startupMode < timing && timing < autoSync);

  const style = body.indexOf('t("subtitle_tab_style"');
  const size = body.indexOf('focusKey: "playback:subtitleSize"');
  const tolerance = body.indexOf('focusKey: "playback:subtitleAutoSyncTolerance"');
  assert.ok(tolerance >= 0 && tolerance < style && style < size);

  const advanced = body.indexOf('t("sub_advanced_section"');
  const outlineColor = body.indexOf('focusKey: "playback:subtitleOutlineColor"');
  const libass = body.indexOf('focusKey: "playback:assSubtitleRendering"');
  assert.ok(outlineColor >= 0 && outlineColor < advanced && advanced < libass);
});

test("Playback General and Fusion Style put the stream card preview below the settings unless it is a wide column", async () => {
  const [source, desktopCss] = await Promise.all([
    settingsScreenSource(),
    readFile(desktopCssUrl, "utf8")
  ]);

  assert.ok(source.includes("const general = stack(generalRows + streamFilterHelp) + preview;"));

  const fusionStart = source.indexOf("renderBrowserFusion(model, sourcesHtml) {");
  const fusionEnd = source.indexOf("\n  renderStreamsSection(", fusionStart);
  assert.ok(fusionStart >= 0 && fusionEnd > fusionStart);
  const fusion = source.slice(fusionStart, fusionEnd);
  const display = fusion.indexOf("settings-fusion-display");
  const preview = fusion.indexOf("settings-fusion-live-example");
  const sources = fusion.indexOf("settings-fusion-sources");
  assert.ok(display >= 0 && display < sources && sources < preview);

  // The wide layout keeps its two-column workspace and pins the preview to the
  // right; everywhere it is a standalone page, the DOM order above keeps it below.
  assert.match(
    desktopCss,
    /\.settings-fusion-workspace \{ display:grid; grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\);/
  );
  assert.match(
    desktopCss,
    /\.settings-fusion-settings \{ min-width:0; grid-column:1; grid-row:1; \}/
  );
  assert.match(desktopCss, /\.settings-fusion-live-example \{ grid-column:2; grid-row:1; \}/);
});

test("Playback > Autoplay separates next-episode and stream-selection settings into cards", async () => {
  const source = await settingsScreenSource();
  const start = source.indexOf("const autoplayBody =");
  const end = source.indexOf("const generalBody =", start);
  assert.ok(start >= 0 && end > start);
  const body = source.slice(start, end);

  assert.equal((body.match(/class="settings-group-heading"/g) || []).length, 2);
  const streamSelection = body.indexOf('t("essential_stream_selection"');
  const autoRows = body.indexOf("autoSelectionRows");
  const nextEpisode = body.indexOf('t("next_episode_label"');
  const nextRows = body.indexOf("nextEpisodeRows");
  const nextDetails = body.indexOf("nextEpisodeDetailsRows");
  assert.ok(
    streamSelection >= 0 &&
      autoRows > streamSelection &&
      nextEpisode > autoRows &&
      nextRows > nextEpisode &&
      nextDetails > nextRows
  );
  assert.match(source, /autoplay: stack\(autoplayBody\),/);
});

test("Probe Stream renders in Playback > Player instead of Audio & Video", async () => {
  const source = await settingsScreenSource();
  const rowStart = source.indexOf("const probeStreamRow =");
  const audioStart = source.indexOf("const audioBody =");
  assert.ok(rowStart >= 0 && audioStart > rowStart);
  const row = source.slice(rowStart, audioStart);
  assert.ok(row.includes("shouldOfferProbeStream(model.player)"));
  assert.ok(row.includes('focusKey: "playback:probeStream"'));

  const subtitleStart = source.indexOf("const subtitleBody =", audioStart);
  assert.ok(subtitleStart > audioStart);
  const audio = source.slice(audioStart, subtitleStart);
  assert.ok(!audio.includes('focusKey: "playback:probeStream"'));
  assert.ok(audio.includes('${isDesktopBrowser ? "" : probeStreamRow}'));
  assert.match(
    source,
    /external: stack\(externalRows \+ mediabunnyRows \+ filenameRoutingRow \+ probeStreamRow\),/
  );
});

test("Appearance keeps Color Theme outside its card and groups custom-color controls", async () => {
  const [source, desktopCss] = await Promise.all([
    settingsScreenSource(),
    readFile(desktopCssUrl, "utf8")
  ]);
  const start = source.indexOf("renderBrowserAppearance(model) {");
  const end = source.indexOf("\n  renderAppearanceSection(model) {", start);
  assert.ok(start >= 0 && end > start);
  const block = source.slice(start, end);

  assert.ok(
    block.includes(
      '<div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("appearance_color_theme"))}</div></div><section class="settings-design-card settings-appearance-colors">'
    )
  );
  assert.ok(!block.includes("appearance_color_theme_subtitle"));
  assert.ok(!block.includes("settings_custom_color_hint"));
  assert.ok(!source.includes('t("appearance_color_theme_subtitle"'));
  assert.ok(!source.includes('t("settings_custom_color_hint"'));

  assert.match(desktopCss, /\.settings-custom-color-row \{[^}]*justify-content:\s*flex-end;/);
  assert.match(
    desktopCss,
    /\.settings-custom-color-row input \{[^}]*border:\s*0;[^}]*border-radius:\s*12px;/
  );
  assert.match(
    desktopCss,
    /\.settings-custom-color-row input::-webkit-color-swatch-wrapper \{\s*padding:\s*0;\s*\}/
  );
  assert.match(
    desktopCss,
    /\.settings-appearance-content > \.settings-group-heading \{\s*margin-bottom:\s*8px;\s*\}/
  );
});

test("Autoplay's first group heading starts at the top like Audio & Video", async () => {
  const desktopCss = await readFile(desktopCssUrl, "utf8");
  assert.match(
    desktopCss,
    /\.settings-playback-topic\[data-playback-group="autoplay"\]\s+>\s+\.settings-playback-topic-panel\s+>\s+\.settings-stack\s+>\s+\.settings-group-heading:first-child\s*\{\s*margin-top:\s*0;\s*\}/
  );
  assert.match(
    desktopCss,
    /\.settings-audio-language-group\s+>\s+\.settings-group-heading\s*\{\s*grid-column:\s*1\s*\/\s*-1;\s*margin-top:\s*0;\s*\}/
  );
});

test("browser Connected Services keeps visible Device Code providers actionable", async () => {
  const source = await settingsScreenSource();

  assert.doesNotMatch(
    source,
    /isDesktopDebridComingSoon|Desktop browser support is coming soon|Coming Soon/
  );
  assert.match(
    source,
    /this\.actionMap\.set\(`integration:debrid:key:\$\{provider\.id\}`, \(\) => \{\s*if \(provider\.authMethod === DEBRID_AUTH_METHODS\.DEVICE_CODE\) \{\s*this\.openDebridDeviceAuthDialog\(provider\);/
  );
  assert.match(
    source,
    /provider\.authMethod === DEBRID_AUTH_METHODS\.DEVICE_CODE\s*\? t\(\s*"debrid_provider_device_description"/
  );
  assert.match(source, /icon: "chevron"/);
  assert.doesNotMatch(source, /disabled:\s*comingSoon/);
});

test("Integration service cards use local brand logos and branded backgrounds", async () => {
  const [source, desktopCss] = await Promise.all([
    settingsScreenSource(),
    readFile(desktopCssUrl, "utf8")
  ]);
  const assets = [
    ["connected_services.svg", "assets/icons/connected_services.svg"],
    ["tmdb_logo.svg", "assets/icons/tmdb_logo.svg"],
    ["mdblist_logo.svg", "assets/icons/mdblist_logo.svg"],
    ["anime_skip_logo.svg", "assets/icons/anime_skip_logo.svg"]
  ];
  for (const [name, path] of assets) {
    assert.ok(source.includes(path), `${name} should be referenced by Integration`);
    assert.ok(
      (await readFile(new URL(`../../../../${path}`, import.meta.url))).length > 0,
      `${name} should exist`
    );
  }
  assert.match(
    source,
    /class="settings-integration-service settings-integration-service-\$\{id\}[\s\S]*?data-integration-card="\$\{id\}"/
  );
  assert.match(
    source,
    /<span class="settings-integration-icon" aria-hidden="true"><img src="\$\{escapeHtml\(serviceLogos\[id\]\)\}" alt="" \/><\/span>/
  );
  assert.ok(!source.includes("aniskip_logo.png"));
  for (const [id, logo] of [
    ["debrid", "connected_services.svg"],
    ["tmdb", "tmdb_logo.svg"],
    ["mdblist", "mdblist_logo.svg"],
    ["animeskip", "anime_skip_logo.svg"]
  ]) {
    assert.match(
      desktopCss,
      new RegExp(
        `\\.settings-integration-service\\[data-integration-card="${id}"\\]::before[\\s\\S]*?${logo.replace(".", "\\.")}`
      )
    );
    assert.match(
      desktopCss,
      new RegExp(`\\.settings-integration-service\\[data-integration-card="${id}"\\] \\{`)
    );
  }
  assert.match(
    desktopCss,
    /\.settings-integration-service\[data-integration-card\]\s*\{[^}]*filter:\s*saturate\(0\.72\) brightness\(0\.78\);/
  );
  assert.match(
    desktopCss,
    /\.settings-integration-service\[data-integration-card\]\[aria-pressed="true"\],[\s\S]*?filter:\s*none;/
  );
  assert.match(
    desktopCss,
    /@media \(max-width: 1279px\) \{[\s\S]*?\.settings-integration-service\[data-integration-card\]::before \{[\s\S]*?inset:\s*0;[\s\S]*?background-size:\s*cover;/
  );
  assert.match(
    desktopCss,
    /@media \(max-width: 1023px\) \{[\s\S]*?\.settings-integration-topic,[\s\S]*?\.settings-integration-topic:not\(\.is-open\) \{[\s\S]*?border:\s*0;[\s\S]*?background:\s*transparent;/
  );
});

test("Connected Services uses outside headings and individual cards instead of group boxes", async () => {
  const [source, desktopCss] = await Promise.all([
    settingsScreenSource(),
    readFile(desktopCssUrl, "utf8")
  ]);
  const start = source.indexOf("renderBrowserIntegrationDetail(model, service) {");
  const end = source.indexOf("\n  renderBrowserIntegrations(model) {", start);
  assert.ok(start >= 0 && end > start);
  const block = source.slice(start, end);

  assert.match(block, /if \(service === "debrid"\) \{/);
  assert.ok(block.includes("settings-integration-provider-cards"));
  assert.ok(block.includes("settings-setting-card-grid"));
  assert.ok(block.includes("settings-integration-rule-choices"));
  const branchStart = block.indexOf('if (service === "debrid") {');
  const branchEnd = block.indexOf("return groups", branchStart);
  assert.ok(branchStart >= 0 && branchEnd > branchStart);
  const debridBlock = block.slice(branchStart, branchEnd);
  const accounts = debridBlock.indexOf('data-integration-group="accounts"');
  const playback = debridBlock.indexOf('section("playback"');
  const preferences = debridBlock.indexOf('section("preferences"');
  const formatting = debridBlock.indexOf('section("formatting"');
  assert.ok(
    accounts >= 0 && accounts < playback && playback < preferences && preferences < formatting
  );
  assert.ok(!debridBlock.includes('section("accounts"'));
  assert.ok(!debridBlock.includes("titleKeys.accounts"));
  assert.ok(!debridBlock.includes("settings-integration-group"));
  assert.ok(!block.includes('"debrid:preferences": "debridPreferences"'));
  assert.ok(!block.includes('"debrid:formatting": "debridFormatting"'));
  assert.ok(!debridBlock.includes("settings-integration-columns"));
  assert.match(
    block,
    /section = \(id, content, \{ hint = "" \} = \{\}\) => \{[\s\S]*?<section class="settings-integration-section"[^>]*><div class="settings-group-heading">/
  );

  assert.match(
    desktopCss,
    /\.settings-setting-card-grid > \.settings-action-row\s*\{[^}]*border:\s*1px solid var\(--settings-list-edge\);[^}]*border-radius:\s*var\(--settings-list-radius\);[^}]*background:\s*var\(--settings-list-surface\);/
  );
  assert.match(
    desktopCss,
    /\.settings-integration-section > \.settings-group-heading\s*\{\s*margin-bottom:\s*10px;\s*\}/
  );
  assert.match(
    desktopCss,
    /\.settings-setting-card-grid:not\(\.settings-integration-rule-choices\)\s*\{\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/
  );
  assert.match(
    desktopCss,
    /\.settings-setting-card-grid\.settings-integration-rule-choices\s*\{\s*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\);/
  );
});

test("Tracking uses one panel with four cards and an always-open Sources & Behavior card", async () => {
  const [source, desktopCss] = await Promise.all([
    settingsScreenSource(),
    readFile(desktopCssUrl, "utf8")
  ]);
  const start = source.indexOf("renderDesktopTrackingSection() {");
  const end = source.indexOf("\n  renderTraktLauncher() {", start);
  assert.ok(start >= 0 && end > start);
  const block = source.slice(start, end);

  assert.ok(!block.includes('<div class="settings-group-card settings-group-card-fill">'));
  assert.ok(!block.includes('focusKey: "tracking:desktop:behavior"'));
  assert.ok(block.includes("settings-desktop-tracking-stack"));
  assert.ok(block.includes("settings-tracking-behavior"));
  assert.ok(block.includes("settings-tracking-behavior-head"));
  assert.ok(block.includes("settings-tracking-behavior-body"));
  assert.ok(block.includes("settings-setting-card-grid"));
  const sources = block.indexOf('title: t("tracking_sources_title", {}, "Sources")');
  const behavior = block.indexOf('title: "Behavior"');
  assert.ok(sources >= 0 && behavior > sources);
  assert.ok(block.includes("behaviorSourceRows"));
  assert.ok(block.includes("behaviorRows"));
  assert.ok(block.includes("tracking-provider-card"));
  assert.match(
    desktopCss,
    /\.settings-tracking-behavior\s*\{[^}]*border:\s*1px solid var\(--settings-list-edge\);[^}]*border-radius:\s*var\(--settings-list-radius\);/
  );
  assert.match(
    desktopCss,
    /\.settings-tracking-behavior-group > \.settings-group-heading\s*\{\s*margin-bottom:\s*10px;\s*\}/
  );
});

test("TMDB, MDBList, and Anime Skip use the same headed card groups without fold boxes", async () => {
  const source = await settingsScreenSource();
  const start = source.indexOf("renderBrowserIntegrationDetail(model, service) {");
  const end = source.indexOf("\n  renderBrowserIntegrations(model) {", start);
  assert.ok(start >= 0 && end > start);
  const block = source.slice(start, end);

  assert.ok(!block.includes("settings-integration-group"));
  assert.ok(!block.includes("settings-integration-columns"));
  assert.ok(!block.includes("settings-integration-fold"));
  assert.ok(!block.includes("settings-integration-group-toggle"));
  assert.ok(!block.includes("tmdbMore"));
  assert.ok(
    block.includes(
      '.map((group) => section(group.id, cardsFor(group.keys), { hint: hints[group.id] || "" }))'
    )
  );
});

test("Section subtitles keep clear spacing and Watch Party has a subtitle", async () => {
  const [source, desktopCss] = await Promise.all([
    settingsScreenSource(),
    readFile(desktopCssUrl, "utf8")
  ]);
  const watchPartyStart = source.indexOf("renderWatchPartySection() {");
  const watchPartyEnd = source.indexOf("\n  async selectWatchPartyTab(tab) {", watchPartyStart);
  assert.ok(watchPartyStart >= 0 && watchPartyEnd > watchPartyStart);
  const watchPartyBlock = source.slice(watchPartyStart, watchPartyEnd);
  assert.match(source, /id: "watchParty",[\s\S]*?subtitleKey: "party_settings_description"/);
  assert.ok(watchPartyBlock.includes("this.renderSectionHeader(sectionMeta)"));
  assert.ok(!watchPartyBlock.includes("subtitleKey: undefined"));
  assert.ok(!watchPartyBlock.includes('subtitle: ""'));
  assert.match(
    desktopCss,
    /@media \(min-width: 601px\) \{\s*\.desktop-browser \.settings-shell \.settings-content-header,\s*\.desktop-browser \.settings-shell\[data-settings-nav-mode\] \.settings-content-header \{\s*margin-bottom: 20px;/
  );
  assert.match(
    desktopCss,
    /\.desktop-browser \.settings-shell\[data-settings-layout="panels"\] \.settings-content-header \{\s*grid-column: 2;\s*grid-row: 1;\s*min-width: 0;\s*margin: 0 0 20px;/
  );
});

test("About uses section headings and cards without a wrapping group card", async () => {
  const [source, desktopCss] = await Promise.all([
    settingsScreenSource(),
    readFile(desktopCssUrl, "utf8")
  ]);
  const start = source.indexOf("renderAboutSection() {");
  const end = source.indexOf("\n  renderDownloadsSection(model) {", start);
  assert.ok(start >= 0 && end > start);
  const block = source.slice(start, end);

  assert.ok(!block.includes('<div class="settings-group-card settings-group-card-fill">'));
  assert.ok(block.includes('class="settings-about-brand"'));
  const project = block.indexOf('<div class="settings-group-title">Project</div>');
  const community = block.indexOf('<div class="settings-group-title">Community</div>');
  const developer = block.indexOf('<div class="settings-group-title">Developer</div>');
  const brand = block.indexOf('class="settings-about-brand"');
  assert.ok(brand >= 0 && brand < project && project < community && community < developer);
  assert.ok(block.includes("about:source"));
  assert.doesNotMatch(
    block,
    /about:checkUpdates|aboutUpdateStatus|about_check_updates|Check for updates/
  );
  assert.ok(block.includes("about:supporters:toggle"));
  assert.ok(block.includes("about:licenses:toggle"));
  assert.ok(block.includes("about:debugConsole"));
  assert.match(
    desktopCss,
    /\.desktop-browser \.settings-shell \.settings-about-group\s*\{[^}]*margin-bottom:\s*26px;/
  );
  assert.match(
    desktopCss,
    /\.desktop-browser \.settings-shell \.settings-about-group > \.settings-group-heading\s*\{\s*margin-bottom:\s*10px;/
  );
});

test("TMDB search suggestions are an on-by-default usage toggle", async () => {
  const source = await settingsScreenSource();

  assert.ok(source.includes("integration:tmdb:searchSuggestions"));
  assert.match(source, /toggleTmdbSetting\("searchSuggestions"\)/);
  assert.match(
    source,
    /focusKey: "integration:tmdb:searchSuggestions",[\s\S]*?title: "Search suggestions",[\s\S]*?checked: model\.tmdb\.searchSuggestions !== false,[\s\S]*?disabled: !model\.tmdb\.enabled/
  );
});

test("Connected-service dialogs use a compact QR/details layout and separated footer actions", async () => {
  const [source, desktopCss] = await Promise.all([
    settingsScreenSource(),
    readFile(desktopCssUrl, "utf8")
  ]);

  assert.match(source, /class="settings-debrid-auth-grid"/);
  assert.match(source, /class="settings-debrid-auth-qr-frame"/);
  assert.match(source, /class="settings-debrid-auth-details"/);
  assert.match(
    source,
    /dialogClassName: isConnected\s*\?\s*"settings-debrid-auth-dialog is-connected"\s*:\s*"settings-debrid-auth-dialog"/
  );
  assert.match(source, /id: "cancel", label: t\("common\.cancel"[\s\S]*?id: "disconnect"/);
  assert.match(
    desktopCss,
    /\.settings-dialog\.settings-debrid-auth-dialog\s*\{[\s\S]*?text-align:\s*left;/
  );
  assert.match(
    desktopCss,
    /\.settings-debrid-auth-dialog \.settings-debrid-auth-grid\s*\{[\s\S]*?grid-template-columns:\s*180px minmax\(0, 1fr\);/
  );
  assert.match(
    desktopCss,
    /\.settings-debrid-auth-dialog \.settings-dialog-list\s*\{[\s\S]*?gap:\s*10px;/
  );
  assert.match(
    desktopCss,
    /data-dialog-option-id="disconnect"[\s\S]*?background:\s*rgba\(255, 138, 128, 0\.1\)/
  );
  assert.match(
    desktopCss,
    /settings-dialog-option\[aria-pressed\]\s*\{\s*justify-content:\s*center;/
  );
  assert.match(
    desktopCss,
    /settings-debrid-auth-dialog:not\(\.is-connected\)[\s\S]*?data-dialog-option-id="cancel"[\s\S]*?background:\s*rgba\(255, 138, 128, 0\.08\);/
  );
  assert.match(
    desktopCss,
    /@media \(max-width: 520px\)[\s\S]*?\.settings-debrid-auth-code,\s*\.desktop-browser \.settings-shell \.settings-debrid-auth-dialog \.settings-debrid-auth-url\s*\{\s*width:\s*100%;\s*text-align:\s*center;/
  );
});

test("Connected Services retains credential-gated Cloud Library and resolver toggles", async () => {
  const source = await settingsScreenSource();

  assert.match(source, /const hasResolverProvider = Boolean\(activeResolverProvider\);/);
  assert.match(source, /disabled: !hasResolverProvider/);
  assert.match(source, /const hasCloudLibraryProvider = configuredProviders\.some/);
  assert.match(source, /disabled: !hasCloudLibraryProvider/);
  assert.match(source, /DebridSettingsStore\.setProviderApiKey\(state\.provider\.id, ""\)/);
});

test("Settings only renders visible debrid providers, keeping Real-Debrid hidden", async () => {
  const source = await settingsScreenSource();

  assert.match(source, /const providers = DebridProviders\.visible\(\);/);
});

test("device authorization polls at the provider interval, retries pending, and expires before another redeem", async () => {
  const source = await settingsScreenSource();

  assert.match(source, /intervalSeconds \|\| 5/);
  assert.match(
    source,
    /result\.status === DEBRID_DEVICE_AUTH_STATUS\.PENDING\) \{\s*this\.scheduleDebridDeviceAuthPoll\(nonce\)/
  );
  assert.match(source, /isDeviceAuthorizationExpired\(state\.session\.expiresAt\)/);
  assert.match(source, /this\.debridAuthDialog\.status = "expired"/);
});

test("Device Code dialog renders shared copy and trusted-link actions only while waiting", async () => {
  const source = await settingsScreenSource();

  assert.match(source, /state\.status === "waiting" && state\.session/);
  assert.match(source, /data-debrid-auth-action="copy" aria-label="Copy device code"/);
  assert.match(source, /data-debrid-auth-action="open" aria-label="Open verification link"/);
  assert.match(source, /copyDeviceAuthorizationCode\(currentState\.session\.userCode\)/);
  assert.match(source, /openDeviceAuthorizationLink\(/);
  assert.match(
    source,
    /this\.refreshDebridDeviceAuthDialog\(\);\s*await this\.render\(\{ refreshModel: false \}\)/
  );
});

test("About renders fork branding, version channels and quiet community fallbacks", async () => {
  const source = await settingsScreenSource();
  const about = source.slice(source.indexOf('<div class="settings-about-brand">'));

  assert.match(
    about,
    /src="assets\/brand\/nuvioweb-wordmark\.png" alt="\$\{escapeHtml\(APP_IDENTITY\.name\)\}"/
  );
  assert.doesNotMatch(about, /settings-about-web-badge/);
  assert.match(about, /APP_IDENTITY\.channel === "nightly"/);
  assert.match(about, /Nightly build/);
  assert.match(
    about,
    /APP_IDENTITY\.commit\s*\? `<p class="settings-about-copy">Build sha-\$\{escapeHtml\(APP_IDENTITY\.commit\)\}/
  );
  assert.match(source, /Version \$\{escapeHtml\(APP_IDENTITY\.version\)\}/);
  assert.match(about, /Upstream base version \$\{APP_IDENTITY\.upstreamVersion\}/);
  assert.match(
    about,
    /A fork of NuvioMedia\/NuvioTVSmart for browsers and installed PWAs\.<br \/>Maintained by \$\{escapeHtml\(APP_IDENTITY\.maintainer\)\}\.<span class="settings-about-credit">Original Nuvio by Tapframe and contributors\. NuvioTVSmart by WhiteGiso and the community\.<\/span>/
  );
  assert.equal((about.match(/Original Nuvio by Tapframe and contributors\./g) || []).length, 1);
  assert.doesNotMatch(about, /settings-about-credits/);
  const image = await readFile(
    new URL("../../../../assets/brand/nuvioweb-wordmark.png", import.meta.url)
  );
  assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.match(
    about,
    /this\.renderActionRow\(\{\s*focusKey: "about:contributors",\s*title: "Contributors"/
  );
  assert.match(
    source,
    /this\.actionMap\.set\("about:contributors", \(\) => openExternalUrl\(APP_IDENTITY\.contributorsUrl\)\)/
  );
  assert.match(
    source,
    /this\.actionMap\.set\("about:supporters", \(\) => Router\.navigate\("supportersContributors"\)\)/
  );
  assert.doesNotMatch(
    source,
    /loadMergedPullRequestAuthors|renderAboutContributorsCard|aboutContributors\.js/
  );
  assert.match(source, /hasDesktopSupporterSource\(\)/);
  assert.doesNotMatch(source, /Contributors API is not configured\.|Unable to load supporters\./);
});

test("mobile Playback selector rows preserve full-width copy while toggles retain their normal row", async () => {
  const [source, desktopCss] = await Promise.all([
    settingsScreenSource(),
    readFile(desktopCssUrl, "utf8")
  ]);

  assert.match(source, /classes: "settings-playback-external-player-row"/);
  assert.match(
    desktopCss,
    /settings-playback-external-player-row \{\s*align-items: stretch;\s*flex-wrap: wrap;/
  );
  assert.match(
    desktopCss,
    /settings-playback-external-player-row \.settings-row-copy \{\s*flex-basis: 100%;/
  );
  assert.doesNotMatch(desktopCss, /settings-playback-external-player-row\.settings-toggle-row/);
});

test("Back in browser Settings is the browser's own, one route at a time", async () => {
  // Settings is two routes in the browser: the index, and the section opened
  // from it. Back is a route pop, so the screen must not swallow it and must
  // not close the section by hand any more.
  const source = await settingsScreenSource();

  assert.match(
    source,
    /consumeBackRequest\(\)\s*\{[\s\S]*?if \(settingsUsesRoutePages\(\)\) \{\s*return false;\s*\}/
  );
  assert.doesNotMatch(source, /settingsUsesTouchNav/);
  assert.doesNotMatch(source, /closeSectionToIndex/);
  assert.match(source, /Router\.navigate\(SETTINGS_SECTION_ROUTE, \{ section: id \}\)/);
});

test("the section page carries the same floating back control as every other screen", async () => {
  const source = await settingsScreenSource();
  const desktopCss = await readFile(desktopCssUrl, "utf8");

  // Painted by the shared rule that lists Detail, Stream, Player and the rest,
  // and wired to the same thing the browser's Back does.
  assert.match(source, /class="settings-section-back focusable"[\s\S]*?data-settings-back/);
  assert.match(
    source,
    /this\.container\?\.id === SETTINGS_SECTION_ROUTE\s*&&\s*!this\.usesSettingsPanels\(\)\s*\?/
  );
  assert.match(source, /closest\?\.\("\[data-settings-back\]"\)[\s\S]*?Router\.back\(\)/);
  assert.match(desktopCss, /\.desktop-browser \.settings-shell \.settings-section-back/);
});

test("hovering a Settings row lights it without changing its box", async () => {
  const desktopCss = await readFile(desktopCssUrl, "utf8");

  // Every row on the index page is a settings-nav-item, the account card
  // included; the rule is written for the page, not per group, or the account
  // row has no hover at all. A hover border would resize a row under the
  // pointer, so hover is a tint only.
  const hoverRule = desktopCss.match(
    /\.settings-shell\[data-settings-nav-mode="index"\][\s\S]{0,80}?\.settings-nav-item:hover \{([\s\S]*?)\}/
  );

  assert.ok(hoverRule, "the index rows need a hover rule of their own");
  assert.match(hoverRule[1], /background: var\(--focus-bg\);/);
  assert.match(hoverRule[1], /color: var\(--text-color\);/);
  assert.doesNotMatch(hoverRule[1], /border|outline|font-weight|transform/);
});

test("each Settings route owns its own screen instance", async () => {
  // The router suspends the page it navigates away from and restores it on
  // Back. Two routes sharing one screen object meant the restored index was
  // drawn into the section's container with the section's state: dead rows, a
  // missing focus, and clicks that did nothing.
  const source = await settingsScreenSource();
  const routerSource = await readFile(
    new URL("../../navigation/router.js", import.meta.url),
    "utf8"
  );

  assert.match(
    source,
    /export const SettingsSectionScreen =\s*createScreenPrototype\(SettingsScreen\)/
  );
  assert.match(routerSource, /settingsSection: SettingsSectionScreen/);
});

test("each Settings container binds its own listeners, so both pages stay clickable", async () => {
  // A "bound once" flag on the screen object marked the first page done and
  // left the other without a click handler: every control there did nothing.
  const source = await settingsScreenSource();

  assert.match(source, /this\.container\.__settingsListeners/);
  assert.match(source, /addEventListener\("click", listeners\.click\)/);
  assert.doesNotMatch(source, /this\.handleClickBound/);
  assert.doesNotMatch(source, /this\.handleWheelBound/);
});

test("the gap before Advanced belongs to its group, not to the row inside the card", async () => {
  // Written on the row, the gap sat inside the group's card and left a band
  // above the highlighted row instead of space between two groups.
  const desktopCss = await readFile(desktopCssUrl, "utf8");

  assert.match(
    desktopCss,
    /\.settings-nav-group:has\(\.settings-nav-item\[data-section="advanced"\]\) \{\s*margin-top: 14px;/
  );
  assert.doesNotMatch(desktopCss, /\.settings-nav-item\[data-section="advanced"\] \{\s*margin-top/);
});

test("HDR card follows device capability and stores explicit toggle choices", async () => {
  const { resolveHdrPreference } = await import("../../../core/streams/streamHdrPreference.js");
  const source = await settingsScreenSource();
  const start = source.indexOf('String(model.player.streamAutoPlayMode) === "FIRST_STREAM"');
  const end = source.indexOf("${this.renderActionRow", start);
  const expression = source
    .slice(start, end)
    .trim()
    .replace(/\}\s*$/, "");
  const render = new Function(
    "model",
    "hdrSupport",
    "resolveHdrPreference",
    `return (${expression});`
  );
  const callback = source.match(
    /this\.actionMap\.set\("playback:autoStreamHdr", \(\) => \{([\s\S]*?)\n {4}\}\);/
  )[1];
  for (const [support, title, initiallyChecked] of [
    [true, "Select HDR when available", true],
    [false, "Don’t select HDR streams", true],
    [null, "Prefer HDR streams", false]
  ]) {
    let player = { streamAutoPlayMode: "FIRST_STREAM", streamAutoPlayHdrPreference: "AUTO" };
    const view = () =>
      render.call({ renderToggleRow: (row) => row }, { player }, support, resolveHdrPreference);
    assert.equal(view().title, title);
    assert.equal(view().checked, initiallyChecked);
    const toggle = new Function(
      "PlayerSettingsStore",
      "getHdrPlaybackSupport",
      "resolveHdrPreference",
      callback
    );
    toggle(
      {
        get: () => player,
        set: (partial) => {
          player = { ...player, ...partial };
        }
      },
      () => support,
      resolveHdrPreference
    );
    assert.equal(view().checked, !initiallyChecked);
    assert.equal(
      render.call(
        { renderToggleRow: (row) => row },
        { player: { ...player, streamAutoPlayMode: "MANUAL" } },
        support,
        resolveHdrPreference
      ),
      ""
    );
  }
});

test("Settings panels follow viewport width while TV and narrow browsers retain their layout", async () => {
  const source = await settingsScreenSource();
  const method = source.match(/ {2}usesSettingsPanels\(\) \{[\s\S]*?\n {2}\},/)[0];
  const query = source.match(/const SETTINGS_PANELS_QUERY = "([^"]+)";/)[1];
  for (const [browser, width, panels] of [
    [true, 390, false],
    [true, 1023, false],
    [true, 1024, true],
    [true, 1920, true],
    [false, 1920, false]
  ]) {
    const usesPanels = new Function(
      "Platform",
      "globalThis",
      "SETTINGS_PANELS_QUERY",
      `return ({${method}}).usesSettingsPanels;`
    )(
      { isBrowser: () => browser },
      {
        matchMedia: (value) => {
          assert.equal(value, query);
          return { matches: width >= 1024 };
        }
      },
      query
    );
    assert.equal(usesPanels(), panels);
  }
});

test("panel resize listener only redraws its current route and never changes navigation", async () => {
  const source = await settingsScreenSource();
  const method = source.match(/ {2}bindSettingsPanelLayout\(\) \{[\s\S]*?\n {2}\},/)[0];
  let listener,
    bindings = 0,
    renders = 0,
    current = "settingsSection";
  const bind = new Function(
    "Platform",
    "globalThis",
    "Router",
    "SETTINGS_PANELS_QUERY",
    "SETTINGS_ROUTE",
    `return ({${method}}).bindSettingsPanelLayout;`
  )(
    { isBrowser: () => true },
    {
      matchMedia: () => ({
        addEventListener(event, callback) {
          assert.equal(event, "change");
          listener = callback;
          bindings++;
        }
      })
    },
    {
      getCurrent: () => current,
      navigate() {
        assert.fail("Resize must not navigate");
      },
      back() {
        assert.fail("Resize must not go Back");
      }
    },
    "(min-width: 1024px)",
    "settings"
  );
  const screen = {
    container: { id: "settings" },
    activeSection: "playback",
    usesSettingsPanels: () => false,
    render(options) {
      assert.deepEqual(options, { refreshModel: false });
      renders++;
    }
  };
  bind.call(screen);
  bind.call(screen);
  assert.equal(bindings, 1);
  listener();
  assert.equal(renders, 0, "Suspended index must not redraw over a section");
  current = "settings";
  listener();
  assert.equal(renders, 1);
  assert.equal(screen.activeSection, null);
  assert.equal(screen.focusZone, "nav");
  assert.equal(screen.suppressNextContentFocusScroll, true);
  assert.equal(screen.suppressNextRailFocusScroll, true);
});

test("wide Settings switches in place while narrow Settings opens a section route", async () => {
  const source = await settingsScreenSource();
  const open = source.match(/ {2}async openSection\([\s\S]*?\n {2}\},/)[0];
  const header = source.match(/ {2}renderSectionHeader\([\s\S]*?\n {2}\},/)[0];
  for (const wide of [false, true]) {
    const calls = [];
    const { openSection, renderSectionHeader } = new Function(
      "Platform",
      "settingsUsesRoutePages",
      "getSettingsSectionById",
      "isDesktopSettingsBrowser",
      "Router",
      "SETTINGS_SECTION_ROUTE",
      "translateSectionCopy",
      "escapeAttribute",
      "escapeHtml",
      "renderBackButtonIcon",
      "t",
      "focusSettingsNode",
      `return ({${open}${header}});`
    )(
      { isBrowser: () => true },
      () => true,
      () => null,
      () => true,
      { navigate: (...args) => calls.push(args), getCurrent: () => "settingsSection" },
      "settingsSection",
      () => ({ label: "Playback", subtitle: "" }),
      String,
      String,
      () => "",
      () => "Back",
      (node) => calls.push(["focus", node])
    );
    const screen = {
      container: { id: "settingsSection", scrollTop: 180, querySelector: (selector) => selector },
      visibleSections: [{ id: "playback" }],
      usesSettingsPanels: () => wide,
      persistUiState() {},
      setActiveSection(id) {
        this.activeSection = id;
      },
      render: () => calls.push("render")
    };
    assert.equal(renderSectionHeader.call(screen, {}).includes("data-settings-back"), !wide);
    assert.equal(renderSectionHeader.call(screen, {}).includes('tabindex="-1"'), wide);
    await openSection.call(screen, "playback");
    assert.equal(screen.activeSection, "playback");
    assert.equal(screen.container.scrollTop, wide ? 0 : 180);
    assert.deepEqual(
      calls,
      wide
        ? ["render", ["focus", ".settings-content-header .settings-title"]]
        : [["settingsSection", { section: "playback" }]]
    );
  }
  assert.match(source, /usesPanels \|\| this\.container\.id !== SETTINGS_SECTION_ROUTE/);
});

test("the Sidebar navigation choice is withheld from phones and offered to tablets", async () => {
  const source = await settingsScreenSource();
  assert.match(source, /const allowSidebarNavigation = deviceClass !== "phone";/);
  assert.match(source, /option\.id !== "sidepanel" \|\| allowSidebarNavigation/);
  assert.match(
    source,
    /isDesktopBrowser && allowSidebarNavigation && selectedNavStyle === "sidepanel"/
  );
  assert.doesNotMatch(source, /option\.id !== "sidepanel" \|\| selectedNavStyle === "sidepanel"/);
});
test("Advanced offers the Startup Splash toggle", async () => {
  const source = await settingsScreenSource();
  assert.match(
    source,
    /this\.actionMap\.set\("advanced:startupSplash", \(\) => \{\s*ProfileManager\.setStartupSplashEnabled\(!ProfileManager\.isStartupSplashEnabled\(\)\);/
  );
  assert.match(
    source,
    /focusKey: "advanced:startupSplash",[\s\S]*?title: t\("appearance_startup_splash", \{\}, "Startup Splash"\),[\s\S]*?checked: ProfileManager\.isStartupSplashEnabled\(\)/
  );
});

test("Downloads settings expose automatic download source order and allowed sources", async () => {
  const source = await settingsScreenSource();
  const start = source.indexOf("renderDownloadsSection(model) {");
  const end = source.indexOf("\n  confirmOfflineCleanup", start);
  assert.ok(start >= 0 && end > start);
  const block = source.slice(start, end);

  assert.match(
    source,
    /this\.actionMap\.set\("downloads:autoSourceOrder"[\s\S]*?getDownloadAutoSourcePolicy/
  );
  assert.match(
    source,
    /this\.actionMap\.set\("downloads:autoSources"[\s\S]*?renderDownloadSources\(sources, PlayerSettingsStore\.get\(\), t\)/
  );
  assert.match(source, /bindDownloadSources\(slot/);
  assert.ok(block.includes('focusKey: "downloads:autoSourceOrder"'));
  assert.ok(block.includes('focusKey: "downloads:autoSources"'));
  assert.match(block, /t\("autoplay_strategy_title"/);
  assert.match(block, /t\("autoplay_allowed_sources"/);
  assert.match(
    source,
    /this\.actionMap\.set\("downloads:convertFormat"[\s\S]*?convertOfflineDownloads/
  );
  assert.ok(block.includes('focusKey: "downloads:convertFormat"'));
  assert.ok(block.includes("checked: Boolean(model.player?.convertOfflineDownloads)"));
  assert.match(
    source,
    /this\.actionMap\.set\("downloads:keepScreenAwake"[\s\S]*?keepScreenAwakeOnDownloads/
  );
  assert.ok(block.includes('focusKey: "downloads:keepScreenAwake"'));
  assert.ok(block.includes("checked: model.player?.keepScreenAwakeOnDownloads !== false"));
});

test("Media servers and Seerr share the existing Servers tab instead of a pushed page", async () => {
  const [source, topics] = await Promise.all([
    settingsScreenSource(),
    readFile(new URL("./contentDiscoveryPresentation.js", import.meta.url), "utf8")
  ]);

  assert.match(
    source,
    /id === "mediaConnections"\s*\?\s*this\.desktopMediaServersManager\.render\(\)/
  );
  assert.doesNotMatch(
    source,
    /renderSeerrConnections|bindMediaConnections\(|renderBrowserMediaServersPage|mediaServers:back|desktopMediaServersOpen/
  );
  assert.doesNotMatch(topics, /"seerr"/);
});
