import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { resolveAutomaticDownloadSource } from "./seasonOfflineDownload.js";

const metaDetailsScreenUrl = new URL("./metaDetailsScreen.js", import.meta.url);

async function metaDetailsScreenSource() {
  return readFile(metaDetailsScreenUrl, "utf8");
}

test("hero action notices follow confirmed local, remote and watched mutations", async () => {
  const source = await metaDetailsScreenSource();
  const methods = ["toggleLibraryFromHero", "toggleWatchedFromHero"].map((name) => {
    const method = source.match(new RegExp(`  async ${name}\\([^]*?\\n  \\},`))?.[0];
    assert.ok(method, name);
    return method;
  });
  const modes = { LOCAL: "local", SIMKL: "simkl", MDBLIST: "mdblist" };
  let mode = modes.LOCAL;
  let saved = false;
  let watched = false;
  let finishRemote;
  const remote = new Promise((resolve) => {
    finishRemote = resolve;
  });
  const services = {
    Platform: { isBrowser: () => true },
    ProfileManager: { getActiveProfileId: () => "1" },
    LibrarySourceMode: modes,
    libraryRepository: {
      getSourceMode: async () => mode,
      getListTabs: async () => [{ key: "watchlist" }],
      applyMembershipChanges: (_item, _changes, options) =>
        options.sourceMode === "local" ? Promise.resolve((saved = !saved)) : remote
    },
    savedLibraryRepository: { toggle: async () => (saved = !saved) },
    libraryToggleMessage: (_t, wasSaved) => (wasSaved ? "Removed" : "Added"),
    t: (_key, _args, fallback) => fallback,
    isSeriesDetailMeta: () => false,
    watchedItemsRepository: {
      mark: async () => {
        watched = true;
      },
      unmark: async () => {
        watched = false;
      }
    },
    watchProgressRepository: {
      removePlaybackProgress: async () => {},
      removeProgress: async () => {}
    }
  };
  const screen = new Function(...Object.keys(services), "return ({" + methods.join("\n") + "})")(
    ...Object.values(services)
  );
  const messages = [];
  Object.assign(screen, {
    detailLoadToken: 1,
    params: { itemId: "movie", itemType: "movie" },
    meta: { name: "Movie" },
    isCurrentHeroAction: (token) => token === screen.detailLoadToken,
    showDetailMessage: (message) => messages.push(message),
    syncDetailActionButtons() {},
    refreshCurrentLibraryMembership: async () => {
      screen.isSavedInLibrary = saved;
    },
    getCurrentLibraryItem: () => ({}),
    captureDetailFocus: () => ({}),
    refreshEpisodePlaybackState: async () => {
      screen.isMarkedWatched = watched;
    },
    render() {}
  });
  await screen.toggleLibraryFromHero();
  await screen.toggleLibraryFromHero();
  assert.deepEqual(messages, ["Added", "Removed"]);
  mode = "remote";
  const pending = screen.toggleLibraryFromHero();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(messages, ["Added", "Removed"]);
  finishRemote();
  await pending;
  assert.deepEqual(messages, ["Added", "Removed", "Added"]);
  await screen.toggleWatchedFromHero();
  await screen.toggleWatchedFromHero();
  assert.deepEqual(messages.slice(-2), ["Marked as watched", "Marked as unwatched"]);
  let finishStale;
  services.libraryRepository.applyMembershipChanges = () =>
    new Promise((resolve) => {
      finishStale = resolve;
    });
  const stale = screen.toggleLibraryFromHero();
  await new Promise((resolve) => setImmediate(resolve));
  screen.detailLoadToken++;
  finishStale();
  await stale;
  assert.equal(messages.length, 5);
});

test("movie hero download progress updates the existing control and keeps manage behavior", async () => {
  const source = await metaDetailsScreenSource();
  const names = [
    "getMovieDownloadProgress",
    "getHeroMovieDownloadPresentation",
    "syncHeroMovieDownloadButton",
    "refreshOfflineDownloadStatus"
  ];
  const methods = names.map((name) => {
    const method = source.match(new RegExp(`  (?:async )?${name}\\([^]*?\\n  \\},`))?.[0];
    assert.ok(method, name);
    return method;
  });
  let downloads = [];
  let redraws = 0;
  const messages = [];
  const button = {
    dataset: {},
    classes: new Set(),
    attributes: {},
    classList: {
      toggle(name, enabled) {
        if (enabled) button.classes.add(name);
        else button.classes.delete(name);
      }
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    }
  };
  const screen = new Function(
    "Platform",
    "isBrowserOfflineDownloadSupported",
    "listOfflineDownloads",
    "listOfflineSubtitles",
    "createOfflineMediaId",
    "t",
    "return ({" + methods.join("\n") + "})"
  )(
    { isBrowser: () => true },
    () => true,
    async () => downloads,
    async () => [],
    (download) => download.mediaId,
    (_key, _args, fallback) => fallback
  );
  Object.assign(screen, {
    container: { querySelector: () => button },
    meta: {},
    offlineMovieDownloaded: false,
    getOfflineMovieMediaId: () => "movie:one",
    getOfflineSeriesId: () => "",
    isCurrentHeroAction: () => true,
    showDetailMessage: (message) => messages.push(message),
    updateRenderedDetailSections: () => redraws++
  });
  const movie = { contentType: "movie", mediaId: "movie:one", status: "downloading" };
  downloads = [{ ...movie, mediaId: "movie:other", downloadedBytes: 5, totalBytes: 10 }];
  await screen.refreshOfflineDownloadStatus();
  assert.match(button.title, /Download/);
  const idleDownloadIcon = button.innerHTML;
  assert.match(idleDownloadIcon, /M12 3v12m-5-5 5 5 5-5/);
  downloads = [{ ...movie, downloadedBytes: 53, totalBytes: 100 }];
  await screen.refreshOfflineDownloadStatus();
  assert.match(button.innerHTML, /53%/);
  assert.match(button.attributes["aria-label"], /53%/);
  assert.ok(button.classes.has("is-downloading"));
  const initialRedraws = redraws;
  downloads = [{ ...movie, downloadedBytes: 75, totalBytes: 100 }];
  await screen.refreshOfflineDownloadStatus();
  assert.match(button.innerHTML, /75%/);
  assert.equal(redraws, initialRedraws);
  downloads = [{ ...movie, downloadedBytes: 75, totalBytes: null }];
  await screen.refreshOfflineDownloadStatus();
  assert.match(button.innerHTML, /is-indeterminate/);
  assert.match(button.innerHTML, /…/);
  downloads = [
    { ...movie, downloadedBytes: 110, totalBytes: 100 },
    { ...movie, downloadId: "done", status: "completed" }
  ];
  await screen.refreshOfflineDownloadStatus();
  assert.ok(button.classes.has("is-downloaded"));
  assert.ok(!button.classes.has("is-downloading"));
  downloads = [{ ...movie, downloadId: "done", status: "completed" }];
  await screen.refreshOfflineDownloadStatus();
  assert.deepEqual(messages, ["Downloaded"]);
  assert.match(button.title, /Manage download/);
  assert.equal(button.innerHTML, idleDownloadIcon);
  assert.deepEqual(messages, ["Downloaded"]);
  screen.offlineMovieDownloaded = false;
  screen.offlineMovieDownloadProgress = null;
  messages.length = 0;
  await screen.refreshOfflineDownloadStatus();
  assert.deepEqual(messages, [], "opening an existing copy does not announce completion");
  await screen.refreshOfflineDownloadStatus();
  assert.deepEqual(messages, []);
  downloads = [{ ...movie, status: "paused" }];
  await screen.refreshOfflineDownloadStatus();
  assert.ok(!button.classes.has("is-downloaded"));
  assert.ok(!button.classes.has("is-downloading"));
  assert.equal(
    screen.getMovieDownloadProgress({ downloadedBytes: 110, totalBytes: 100 }).percent,
    100
  );
  assert.equal(
    screen.getMovieDownloadProgress({ downloadedBytes: -1, totalBytes: 100 }).percent,
    null
  );
  assert.match(
    source,
    /if \(action === "downloadMovie"\) \{\s*await this\.openMovieDownloadDialog\(\)/
  );
});

test("browser Detail keeps saved and watched circle actions white in every focus state", async () => {
  const css = await readFile(new URL("../../../../css/desktop.css", import.meta.url), "utf8");
  const selectedRule = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
    ([, selectors, body]) =>
      selectors.includes('.series-circle-btn[data-action="toggleLibrary"].is-library-selected') &&
      selectors.includes('.series-circle-btn[data-action="toggleWatched"].is-selected') &&
      /background:\s*#fff;/.test(body) &&
      /color:\s*#000;/.test(body)
  );
  assert.ok(selectedRule);
  const source = await metaDetailsScreenSource();
  assert.match(source, /this\.isSavedInLibrary \? " is-library-selected" : ""/);
  assert.match(source, /this\.isMarkedWatched \? " is-selected" : ""/);
});

test("movie download opens a source and subtitle dialog from Detail", async () => {
  const source = await metaDetailsScreenSource();
  const method = source.match(/async openMovieDownloadDialog\([\s\S]*?\n {2}\},/)?.[0];
  const picker = source.match(/ {2}createDownloadSourcePicker\([\s\S]*?\n {2}\},/)?.[0];
  assert.ok(method);
  assert.ok(picker);
  const stream = { id: "downloadable", addonName: "Addon" };
  let finishDiscovery;
  const discovery = new Promise((resolve) => {
    finishDiscovery = resolve;
  });
  const services = {
    Platform: { isBrowser: () => true },
    isBrowserOfflineDownloadSupported: () => true,
    resolveMovieStreamIdentity: () => ({ itemId: "movie", videoId: "video" }),
    resolvePlayableDetailType: (type) => type,
    resolveMetaImdbId: () => "tt1",
    resolveMetaTmdbId: () => "1",
    resolveMetaTvdbId: () => "2",
    parseEpisodeRuntimeMinutes: () => 100,
    t: (_key, _params, fallback) => fallback,
    createOfflineDisplaySnapshot: () => ({}),
    listOfflineDownloads: async () => [],
    createOfflineMediaId: () => "movie",
    createOfflineDownloadId: ({ stream }) => stream.id,
    resolveMediaMimeType: ({ filename, mimeType }) =>
      mimeType || (/\.mkv$/i.test(filename || "") ? "video/x-matroska" : ""),
    streamRepository: {
      async getStreamsFromAllAddons(type, id, options) {
        assert.equal(type, "movie");
        assert.equal(id, "video");
        assert.equal(options.itemId, "movie");
        assert.equal(options.tvdbId, "2");
        options.onChunk([stream]);
        return discovery;
      }
    },
    filterFilenameStreams: (streams) => streams,
    flattenSeasonDownloadStreams: (result) => result,
    PlayerSettingsStore: { get: () => ({}) },
    canQueueBrowserOfflineDownload: ({ stream }) => stream.id === "downloadable",
    normalizeSourceForDisplay: ({ id }) => ({ accessibleLabel: id })
  };
  const methods = new Function(...Object.keys(services), "return ({" + method + picker + "})")(
    ...Object.values(services)
  );
  const detail = {
    meta: { name: "Movie", type: "movie" },
    ...methods,
    isCurrentHeroAction: () => true,
    focusDetailDescriptor() {},
    showDetailMessage(message) {
      this.message = message;
    },
    getHeroOfflineDownloadId: () => "",
    showSeasonDownloadDialog(options) {
      this.seasonDownloadDialog = {
        ...options,
        buttons: options.buttons || [],
        appendButtons(buttons) {
          this.buttons.push(...buttons);
        },
        setSubtitle(subtitle) {
          this.subtitle = subtitle;
        }
      };
    },
    closeSeasonDownloadDialog() {
      this.seasonDownloadDialog = null;
    },
    openOfflineDownloadOptions(selected, context, callbacks) {
      assert.equal(selected, stream);
      assert.equal(context.mediaId, "movie");
      callbacks.onQueued({ status: "queued" });
    }
  };
  await detail.openMovieDownloadDialog();
  assert.ok(detail.seasonDownloadDialog.buttons.some(({ label }) => label === "Choose Source"));
  assert.ok(detail.seasonDownloadDialog.buttons.some(({ label }) => label === "Automatic"));
  const pending = detail.openMovieDownloadDialog({ chooseSource: true });
  assert.deepEqual(
    detail.seasonDownloadDialog.buttons.map(({ label }) => label),
    ["downloadable"]
  );
  finishDiscovery([stream, { id: "unsupported" }]);
  await pending;
  assert.deepEqual(
    detail.seasonDownloadDialog.buttons.map(({ label }) => label),
    ["downloadable"]
  );
  detail.seasonDownloadDialog.buttons[0].onAction();
  assert.equal(detail.message, "Download queued.");
  assert.equal(detail.seasonDownloadDialog, null);
});

test("episode context menu offers Download with the same mode dialog as movie downloads", async () => {
  const source = await metaDetailsScreenSource();
  const method = source.match(/async openEpisodeDownloadDialog\([\s\S]*?\n {2}\},/)?.[0];
  assert.ok(method, "openEpisodeDownloadDialog should be findable");
  assert.match(
    source,
    /options\.push\(\{\s*action: "downloadEpisode",\s*label: t\("downloads_download"/
  );
  assert.match(source, /downloadEpisode: "download"/);
  assert.match(
    source,
    /if \(option\.action === "downloadEpisode"\) \{[\s\S]*?return this\.openEpisodeDownloadDialog\(episode\)/
  );

  const enqueued = [];
  let picker = null;
  const services = {
    Platform: { isBrowser: () => true },
    isBrowserOfflineDownloadSupported: () => true,
    t: (_key, _params, fallback) => fallback,
    listOfflineDownloads: async () => [],
    createOfflineMediaId: () => "episode-identity",
    filterFilenameStreams: (streams) => streams,
    flattenSeasonDownloadStreams: (result) =>
      (result?.data || []).flatMap((group) => group.streams || []),
    PlayerSettingsStore: { get: () => ({}) },
    canQueueBrowserOfflineDownload: () => true,
    enqueueBrowserOfflineDownload: async (download) => {
      enqueued.push(download);
      return { status: "queued" };
    },
    getPreferredOfflineDownloadSubtitles: () => [],
    resolveAutomaticDownloadSource
  };
  const methods = new Function(...Object.keys(services), "return ({" + method + "})")(
    ...Object.values(services)
  );
  const detail = {
    ...methods,
    meta: { name: "Show", type: "series", poster: "", background: "" },
    params: { itemId: "tt1", itemType: "series" },
    getEpisodeOfflineMediaId: () => "episode-identity",
    getOfflineDownloadIdForEpisode: () => "",
    createSeasonOfflineDownloadContext: (episode, stream) => ({
      contentType: "episode",
      itemType: "series",
      itemId: "tt1",
      mediaId: "tt1",
      seriesId: "tt1",
      seriesTitle: "Show",
      season: episode.season,
      episode: episode.episode,
      stream
    }),
    showEpisodeDownloadCopy: () => {},
    createDownloadSourcePicker: (dialog, subtitle, buildContext, onChoose) => {
      picker = { dialog, subtitle, buildContext, onChoose, result: null };
      return {
        add: () => {},
        finish: (result) => {
          picker.result = result;
        }
      };
    },
    closeSeasonDownloadDialog: () => {
      detail.seasonDownloadDialog = null;
    },
    resolveSeasonEpisodeStreams: async () => ({
      status: "success",
      data: [{ streams: [{ id: "downloadable" }] }]
    }),
    createSeasonOfflineSubtitleSnapshot: (subtitles) => subtitles,
    createSeasonOfflineSubtitleSelection: () => ({}),
    discoverSeasonEpisodeSubtitles: async () => [],
    openOfflineDownloadOptions: () => {},
    showSeasonDownloadDialog(options) {
      this.seasonDownloadDialog = {
        ...options,
        buttons: options.buttons || [],
        appendButtons(buttons) {
          this.buttons.push(...buttons);
        },
        setSubtitle(subtitle) {
          this.subtitle = subtitle;
        }
      };
    }
  };
  const episode = { id: "video-id", season: 1, episode: 2, title: "The One" };

  await detail.openEpisodeDownloadDialog(episode);
  assert.deepEqual(
    detail.seasonDownloadDialog.buttons.map(({ label }) => label),
    ["Automatic", "Automatic + Preferred Subtitle", "Automatic + All Subtitles", "Choose Source"]
  );

  await detail.openEpisodeDownloadDialog(episode, { chooseSource: true });
  assert.ok(picker);
  assert.equal(picker.subtitle, "S1E2 · The One");
  assert.equal(picker.result.data[0].streams[0].id, "downloadable");

  await detail.openEpisodeDownloadDialog(episode, {
    chooseSource: true,
    automaticSubtitleMode: "none"
  });
  assert.equal(enqueued.length, 1);
  assert.equal(enqueued[0].stream.id, "downloadable");
  assert.equal(detail.seasonDownloadDialog.subtitle, "Download queued.");
});

test("choosing a season redraws only what the season changes", async () => {
  // A full render restored the scroll from a value captured elsewhere -- zero --
  // so the page jumped to the top, and rebuilding the dropdown under the finger
  // that had just used it is the flash of it reappearing. The rail never did
  // either, so the dropdown should not.
  const source = await metaDetailsScreenSource();

  assert.match(
    source,
    /this\.selectedSeason = season;\s*if \(!this\.refreshSeasonSelection\(\)\) \{\s*this\.render\(this\.meta, \{ selector: "\.series-season-select-shell" \}\);/
  );
  // The three things a season owns: its label, its download action, its episodes.
  assert.match(
    source,
    /refreshSeasonSelection\(\) \{[\s\S]*?series-season-select-value[\s\S]*?series-season-download-row[\s\S]*?return this\.refreshEpisodeTrack\(\);/
  );
});

test("the season options open in the app's own menu, not the system's", async () => {
  // A native select carried them before, and the panel it opened was drawn by
  // the operating system: white, square, and unlike anything else on the page.
  const source = await metaDetailsScreenSource();

  assert.doesNotMatch(source, /<select[^>]*class="series-season-select/);
  assert.match(source, /class="library-picker-menu library-picker-menu-open"/);
  assert.match(source, /data-action="selectSeasonOption"/);
  assert.match(source, /data-action="toggleSeasonPicker"/);
});

test("the watched pass on this screen is scoped to the selected source", async () => {
  // A tick here means the source that owns the list has this episode, so the
  // rule is the one Continue Watching uses -- one function, reached from both.
  //
  // It was withdrawn once, after it emptied the page: thousands of records
  // predate the source tag, so under a provider every tick vanished, and with
  // no episode ticked a finished season stopped counting as one. Its menu could
  // then only offer to mark it watched again, which is what the report "mark
  // season as unwatched does nothing at all" was actually about. The scoping is
  // back, and the provider is given those records first.
  const source = await metaDetailsScreenSource();

  assert.match(source, /selectWatchedItemsForSource\(\s*watchedItems,/);
  // The season action follows the ticks, which is why losing them took the
  // option with it.
  assert.match(source, /seasonFullyWatched \? "markSeasonUnwatched" : "markSeasonWatched"/);
  assert.match(source, /fullyWatched \? "markSeasonUnwatched" : "markSeasonWatched"/);
});

test("Detail re-reads progress when Back uncovers it", async () => {
  // Reported as: finish an episode in an external player, come back, press Back
  // from Stream to Detail -- the card still shows the old progress, while Home
  // already moved on. Nuvio's own player hid it by navigating to Detail, which
  // mounts and reloads; a revealed layer never mounts again, and this screen
  // subscribes to nothing.
  const source = await metaDetailsScreenSource();

  assert.match(source, /onRouteRevealed\(\) \{/);
  assert.match(
    source,
    /onRouteRevealed\(\) \{[\s\S]*?this\.refreshEpisodePlaybackState\(\)[\s\S]*?updateRenderedDetailSections/
  );
  // The guard that keeps it from racing the load that is already running.
  assert.match(source, /onRouteRevealed\(\) \{[\s\S]*?this\.isLoadingDetail\) return;/);
});

test("the refresh does not rebuild from the map it just invalidated", async () => {
  // Reported twice as "mark season as unwatched is not immediate", and the
  // delay was never the problem. A tick asks the enrichment map before it asks
  // the local state, and this function invalidates that map's cache and then
  // passed the same map straight back in -- so every episode it still called
  // watched stayed watched, however fast the local write was.
  const source = await metaDetailsScreenSource();

  const refresh = source.match(/async refreshEpisodePlaybackState\(\) \{[\s\S]*?\n {2}\},/)?.[0];
  assert.ok(refresh, "refreshEpisodePlaybackState should be findable");
  assert.match(refresh, /detailWatchedEnrichmentService\.invalidateCache/);
  assert.match(refresh, /this\.enrichedWatchedState = null;/);
  assert.doesNotMatch(
    refresh,
    /buildEpisodeState\([^)]*this\.enrichedWatchedState/,
    "the invalidated map must not be fed back in"
  );
  // It is rebuilt rather than dropped for good: a provider can know things the
  // local rows do not.
  assert.match(refresh, /refreshWatchedEnrichmentInBackground\(\)/);
  assert.match(
    source,
    /refreshWatchedEnrichmentInBackground\(\) \{[\s\S]*?enrichSeriesWatchedState/
  );
});

test("the library button asks whether the title is in the library, not which list", async () => {
  // Simkl keeps one status per title and the Library list shows all of them.
  // This asked only about plan to watch -- the one status Nuvio itself writes --
  // so a title the person had marked watching or completed read as "not saved".
  // On a real library that was 103 of 105: the button offered to add what was
  // already there, and pressing it overwrote a real status with plan to watch.
  const source = await metaDetailsScreenSource();

  assert.match(source, /function librarySnapshotHasMembership\(/);
  assert.match(
    source,
    /librarySnapshotHasMembership[\s\S]{0,400}?LibrarySourceMode\.SIMKL[\s\S]{0,120}?Object\.values\([^)]*\)\.some\(Boolean\)/
  );
  // The icon and the press have to agree, or the button lies in a new way.
  const refresh = source.match(
    /async refreshCurrentLibraryMembership\(\) \{[\s\S]*?\n {2}\},/
  )?.[0];
  assert.match(refresh, /librarySnapshotHasMembership\(/);
  assert.doesNotMatch(refresh, /simkl:status:plantowatch/);
});

test("the library button turns before the provider answers", async () => {
  // Measured at 987ms on a healthy connection: a write, an activities check and
  // a full list pull all had to come back before the icon moved.
  const source = await metaDetailsScreenSource();
  const toggle = source.match(/async toggleLibraryFromHero\(\) \{[\s\S]*?\n {2}\},/)?.[0];
  assert.ok(toggle, "toggleLibraryFromHero should be findable");

  // The flip happens from what is on screen, before any network call.
  assert.match(toggle, /const wasSaved = this\.isSavedInLibrary === true;/);
  const flipAt = toggle.indexOf("this.isSavedInLibrary = !wasSaved;");
  const applyAt = toggle.indexOf("applyMembershipChanges");
  assert.ok(flipAt > 0 && applyAt > flipAt, "the icon turns before the write is sent");
  // And it goes back if the write is refused.
  assert.match(toggle, /catch \(error\) \{[\s\S]*?this\.isSavedInLibrary = wasSaved;/);
});

test("Back releases the autoplay handoff before refreshing preserved Detail", async () => {
  const source = await metaDetailsScreenSource();
  const method = (name) => {
    const match = source.match(new RegExp(name + "\\(\\) \\{[\\s\\S]*?\\n {2}\\},"));
    assert.ok(match, name + " exists");
    return new Function(
      "setBrowserMediaTitle",
      "StartupLoadingOverlay",
      "return ({" + match[0] + "})." + name
    )(() => {}, { finish() {} });
  };
  let renders = 0;
  const screen = {
    meta: { name: "Spider-Man" },
    container: {},
    isLoadingDetail: true,
    routeHandoffPending: true,
    renderedRouteHandoffMarkup: "Finding a stream",
    releaseRouteHandoff: method("releaseRouteHandoff"),
    render() {
      renders += 1;
    }
  };
  method("onRouteRevealed").call(screen);
  assert.equal(screen.routeHandoffPending, false);
  assert.equal(screen.renderedRouteHandoffMarkup, null);
  assert.equal(renders, 1);
});

test("Continue Watching prepares before showing a real add-on search", async () => {
  const source = await metaDetailsScreenSource();
  const method = source.match(/renderRouteHandoff\(stage = "checking"\) \{[\s\S]*?\n {2}\},/)?.[0];
  assert.ok(method);
  const stages = [];
  const overlay = {
    active: false,
    begin(_metadata, stage) {
      this.active = true;
      stages.push(stage);
    },
    updateMetadata() {},
    setStage(stage) {
      stages.push(stage);
    }
  };
  const run = new Function(
    "Platform",
    "usesUnifiedStartup",
    "isAutoPlayEffectivelyEnabled",
    "PlayerSettingsStore",
    "StartupLoadingOverlay",
    "return ({" + method + "}).renderRouteHandoff"
  )(
    { isBrowser: () => true },
    () => true,
    () => true,
    { get: () => ({}) },
    overlay
  );
  const screen = { container: {}, params: {}, getStartupOverlayMeta: () => ({}) };
  run.call(screen);
  run.call(screen, "finding");
  assert.deepEqual(stages, ["checking", "finding"]);

  const open = source.match(/async openStreamRoute\(params, options\) \{[\s\S]*?\n {2}\},/)?.[0];
  assert.ok(open);
  const saved = {
    streamId: "old",
    resumeIdentity: "file:episode",
    candidate: { id: "old", url: "https://media.example/old" }
  };
  const next = new Function(
    "PlayerSettingsStore",
    "isAutoPlayEffectivelyEnabled",
    "reusableStreamPreference",
    "collectInstalledAddonNames",
    "addonRepository",
    "Platform",
    "reusablePlaybackUrl",
    "autoPlayCandidates",
    "nextEpisodeSelectionOptions",
    "StartupLoadingOverlay",
    "Router",
    "resolveAutoPlayStream",
    "return ({" + open + "}).openStreamRoute"
  )(
    { get: () => ({ browserExternalPlayer: "lenna" }) },
    () => true,
    () => saved,
    () => new Set(),
    { getCachedInstalledAddons: () => [] },
    { isBrowser: () => true },
    (url) => url,
    (candidates) => candidates,
    () => ({}),
    overlay,
    { navigate: (_route, params) => params },
    () => assert.fail("Cached link must be handed off before discovery")
  );
  const params = await next.call(screen, {
    itemId: "tt1",
    videoId: "tt1:1:2",
    resumePositionMs: 140000
  });
  assert.equal(params.autoResolvedStreamId, "old");
  assert.equal(params.resumePositionMs, 140000);
  assert.equal(stages.at(-1), "reopening");
});

test("downloaded detail artwork survives the remembered TMDB plates", async () => {
  const source = await metaDetailsScreenSource();
  assert.match(
    source,
    /meta = applyOfflineDetailArtwork\(meta, artwork, \{ offline: browserOffline \}\);/
  );
  assert.match(source, /offlineArtwork !== true/);
  assert.match(source, /globalThis\.navigator\?\.onLine === false/);
  assert.match(source, /this\.params\?\.offlineItem === true/);
  assert.match(source, /retainOfflineDetailArtwork\(enriched \|\| meta, meta\)/);
  const backfill = source.match(/async backfillOfflineDisplayMetadata\([\s\S]*?\n {2}\},/)?.[0];
  assert.ok(backfill);
  assert.match(backfill, /meta\?\.offlineArtwork === true/);
});

test("browser library picker stages changes and retries only unsaved keys", async () => {
  const source = await metaDetailsScreenSource();
  const method = source.match(/ {2}async saveDesktopLibraryDestinations\([^]*?\n {2}\},/)?.[0];
  assert.ok(method);
  const modes = { LOCAL: "local", SIMKL: "simkl" };
  const calls = [];
  let fail = true;
  const repository = {
    async applyMembershipChanges(_item, { desiredMembership }, { sourceMode }) {
      calls.push([sourceMode, desiredMembership]);
      if (desiredMembership.second && fail) throw new Error("failed");
    }
  };
  const screen = new Function(
    "LibrarySourceMode",
    "libraryRepository",
    "ProfileManager",
    "t",
    "return ({" + method + "})"
  )(modes, repository, { getActiveProfileId: () => "1" }, (_k, _p, fallback) => fallback);
  Object.assign(screen, {
    detailLoadToken: 1,
    desktopLibraryDestinationMenu: {
      detailToken: 1,
      profileId: "1",
      item: {},
      sourceEntries: [
        {
          sourceMode: "mdblist",
          tabs: [{ key: "first" }, { key: "second" }],
          baseline: {},
          membership: { first: true, second: true }
        }
      ]
    },
    mountDesktopLibraryDestinationDialog() {},
    destroyDetailHoldDialog() {},
    async refreshCurrentLibraryMembership() {},
    focusDetailDescriptor() {}
  });
  await screen.saveDesktopLibraryDestinations();
  fail = false;
  await screen.saveDesktopLibraryDestinations();
  assert.deepEqual(calls, [
    ["mdblist", { first: true }],
    ["mdblist", { second: true }],
    ["mdblist", { second: true }]
  ]);
  assert.equal(screen.desktopLibraryDestinationMenu, null);
});

test("browser library holds include touch and suppress context menus", async () => {
  const source = await metaDetailsScreenSource();
  assert.match(source, /\["mouse", "touch", "pen"\]\.includes\(event\.pointerType\)/);
  assert.match(
    source,
    /addEventListener\("contextmenu", this\.boundDesktopLibraryContextHandler\)/
  );
  assert.match(
    source,
    /if \(Platform\.isBrowser\(\)\) return this\.openDesktopLibraryDestinationMenu\(\)/
  );
  assert.match(
    source,
    /\[LibrarySourceMode\.TRAKT, LibrarySourceMode\.MDBLIST\]\.includes\(sourceMode\)/
  );
});

test("Detail picker keeps its footer outside the scrolling provider list", async () => {
  const source = await metaDetailsScreenSource();
  const css = await readFile(new URL("../../../../css/desktop.css", import.meta.url), "utf8");
  assert.match(
    source,
    /panelClassName: "desktop-library-destination-dialog detail-library-picker-dialog"/
  );
  assert.match(source, /this\.detailHoldDialog\._panel\.appendChild\(footer\)/);
  assert.match(
    source,
    /button\.getBoundingClientRect\(\)\.top\s*-\s*actions\.getBoundingClientRect\(\)\.top/
  );
  assert.match(
    css,
    /\.detail-library-picker-footer-buttons\s*\{[^}]*repeat\(2, minmax\(0, 1fr\)\)/
  );
  assert.match(
    css,
    /\.detail-library-picker-footer \[data-key="saveDesktopLibraryDestinations"\]:is\(:hover, :focus-visible, :active, \.focused\)\s*\{[^}]*color: #000/
  );
});
