import { WatchedItemsStore } from "../local/watchedItemsStore.js";
import { selectWatchedItemsForSource } from "./watchedItemsScope.js";
import { WatchProgressStore } from "../local/watchProgressStore.js";
import { ProfileManager } from "../../core/profile/profileManager.js";
import { LocalStore } from "../../core/storage/localStore.js";
import { LayoutPreferences } from "../local/layoutPreferences.js";
import { ContinueWatchingPreferences } from "../local/continueWatchingPreferences.js";
import { CloudLibraryPlaybackProgressStore } from "../local/cloudLibraryPlaybackStore.js";
import { watchProgressOwner } from "./watchProgressProvenance.js";
import { continueWatchingRemovalSuppression } from "./continueWatchingRemovalSuppression.js";
import {
  TraktSettingsStore,
  WatchProgressSource,
  normalizeTraktContinueWatchingDaysCap
} from "../local/traktSettingsStore.js";
import { TraktAuthStore } from "../local/traktAuthStore.js";
import { TraktAuthService } from "./traktAuthService.js";
import { SimklAuthStore } from "../local/simklAuthStore.js";
import { SimklSyncService } from "./simklSyncService.js";
import { MdbListAuthStore } from "../local/mdbListAuthStore.js";
import { MdbListSyncService } from "./mdbListSyncService.js";
import { metaRepository } from "./metaRepository.js";
import {
  deduplicateContinueWatchingItems,
  isSeriesType,
  shouldTreatAsInProgressForContinueWatching
} from "./continueWatchingDeduplication.js";
import { mapWithConcurrency } from "../../core/network/mapWithConcurrency.js";
import {
  WATCH_PROGRESS_COMPLETED_THRESHOLD,
  WATCH_PROGRESS_STARTED_THRESHOLD,
  getWatchProgressFraction,
  resolveWatchProgressResumePositionMs,
  watchProgressCardKey
} from "../../domain/model/watchProgress.js";

// Must stay identical to homeConstants.js's copy, which reads the same entry.
const CW_DISPLAY_SNAPSHOT_KEY = "homeContinueWatchingDisplaySnapshot";
const CW_PROGRESS_START_THRESHOLD = WATCH_PROGRESS_STARTED_THRESHOLD;
const CW_PROGRESS_END_THRESHOLD = WATCH_PROGRESS_COMPLETED_THRESHOLD;
// These bound a hung request so the fire-and-forget Continue Watching
// reconciliation can't leak a never-resolving promise. They are NOT on the
// app's critical path (the home screen paints from a snapshot), so they are
// generous — only a genuinely stuck request is abandoned.
const TRAKT_API_TIMEOUT_MS = 10000;
const PROGRESS_META_TIMEOUT_MS = 8000;
const PROGRESS_META_CONCURRENCY = 4;

function withTimeout(promise, ms, fallback) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    })
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function activeProfileId() {
  return String(ProfileManager.getActiveProfileId() || "1");
}

// A provider snapshot belongs to one profile and one provider account. Keying
// the in-flight request and the cache by that scope keeps a fetch started for
// profile A from being handed to profile B after a switch -- the values were
// stamped with A's profile at creation, but the cache used to answer B.
function traktSnapshotScope(profileId) {
  const auth = TraktAuthStore.get(profileId);
  return `${profileId}:${auth.username || auth.userSlug || ""}`;
}

let watchProgressSyncTimer = null;
let watchProgressSyncInFlight = null;
let traktProgressSnapshotCache = null;
let traktProgressSnapshotInFlight = null;
const TRAKT_PROGRESS_SNAPSHOT_TTL_MS = 30000;

function getWatchProgressSyncDebounceMs() {
  return globalThis.document?.body?.classList?.contains("performance-constrained") ? 15000 : 1500;
}

function queueWatchProgressCloudSync(delayMs = getWatchProgressSyncDebounceMs()) {
  if (watchProgressSyncTimer) {
    clearTimeout(watchProgressSyncTimer);
  }
  watchProgressSyncTimer = setTimeout(() => {
    watchProgressSyncTimer = null;
    const runPush = async () => {
      if (watchProgressSyncInFlight) {
        await watchProgressSyncInFlight.catch(() => false);
      }
      watchProgressSyncInFlight = import("../../core/profile/watchProgressSyncService.js")
        .then(({ WatchProgressSyncService }) => WatchProgressSyncService.push())
        .catch((error) => {
          console.warn("Watch progress cloud sync enqueue failed", error);
          return false;
        })
        .finally(() => {
          watchProgressSyncInFlight = null;
        });
      await watchProgressSyncInFlight;
    };
    void runPush();
  }, delayMs);
}

function invalidateContinueWatchingDisplaySnapshot() {
  const sourceKey = `${activeProfileId()}:${selectedContinueWatchingSource()}`;
  const store = LocalStore.get(CW_DISPLAY_SNAPSHOT_KEY, {});
  if (
    !store ||
    typeof store !== "object" ||
    !Object.prototype.hasOwnProperty.call(store, sourceKey)
  ) {
    return;
  }
  const next = { ...store };
  delete next[sourceKey];
  LocalStore.set(CW_DISPLAY_SNAPSHOT_KEY, next);
}

// A plain progress write (position/duration only, same item identity) does
// not change which items belong on Home's Continue Watching row or their
// Next-Up resolution, so the on-disk display snapshot can be patched in
// place instead of thrown away. This keeps the snapshot valid across a
// backgrounding/foregrounding cycle (e.g. returning from an external player
// on iOS, where the app can re-mount Home) so the next mount still paints
// instantly instead of falling back to the slow no-snapshot cold path.
// A write for an item not already in the snapshot leaves the snapshot as-is
// (rather than wiping it): the other cards it already shows are still a
// valid fast paint, and this one item just won't reflect the change until
// the next full resolve — better than forcing every card back through the
// slow no-snapshot cold path for one item's update.
function patchOrInvalidateContinueWatchingDisplaySnapshot(progressItem) {
  const itemKey = watchProgressCardKey(progressItem);
  if (!itemKey) {
    invalidateContinueWatchingDisplaySnapshot();
    return;
  }
  const sourceKey = `${activeProfileId()}:${selectedContinueWatchingSource()}`;
  const store = LocalStore.get(CW_DISPLAY_SNAPSHOT_KEY, {});
  const entry = store && typeof store === "object" ? store[sourceKey] : null;
  if (!entry || !Array.isArray(entry.items)) {
    return;
  }
  const index = entry.items.findIndex((item) => watchProgressCardKey(item) === itemKey);
  if (index === -1) {
    return;
  }
  const positionMs = Math.max(0, Math.trunc(Number(progressItem?.positionMs) || 0));
  const durationMs = Math.max(0, Math.trunc(Number(progressItem?.durationMs) || 0));
  const nextItems = entry.items.slice();
  nextItems[index] = {
    ...nextItems[index],
    positionMs,
    durationMs,
    updatedAt: Number(progressItem.updatedAt || nextItems[index].updatedAt || 0)
  };
  nextItems.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  const nextStore = { ...store, [sourceKey]: { ...entry, items: nextItems } };
  LocalStore.set(CW_DISPLAY_SNAPSHOT_KEY, nextStore);
}

function matchesProgressTarget(item = {}, contentId, videoId = null) {
  const wantedContentId = String(contentId || "").trim();
  if (!wantedContentId || String(item.contentId || "").trim() !== wantedContentId) {
    return false;
  }
  if (videoId == null) {
    return true;
  }
  return String(item.videoId || "") === String(videoId);
}

async function deleteWatchProgressFromCloud(items = []) {
  if (!items.length) {
    return false;
  }
  try {
    const { WatchProgressSyncService } =
      await import("../../core/profile/watchProgressSyncService.js");
    return WatchProgressSyncService.deleteItems(items);
  } catch (error) {
    console.warn("Watch progress cloud delete failed", error);
    return false;
  }
}

function isTraktProgressItem(item = {}) {
  return watchProgressOwner(item) === WatchProgressSource.TRAKT;
}

function isSimklProgressItem(item = {}) {
  return watchProgressOwner(item) === WatchProgressSource.SIMKL;
}

function isMdbListProgressItem(item = {}) {
  return watchProgressOwner(item) === WatchProgressSource.MDBLIST;
}

function isTraktCompatibleContentId(contentId) {
  const raw = String(contentId || "").trim();
  if (!raw) {
    return false;
  }
  if (raw.toLowerCase().startsWith("tt")) {
    return true;
  }
  if (/^(tmdb|trakt):/i.test(raw)) {
    return true;
  }
  return /^\d+$/.test(raw.split(":")[0] || "");
}

function selectedContinueWatchingSource() {
  const settings = TraktSettingsStore.get();
  const requestedSource = settings.watchProgressSource || WatchProgressSource.TRAKT;
  if (requestedSource === WatchProgressSource.TRAKT && TraktAuthStore.isAuthenticated()) {
    return WatchProgressSource.TRAKT;
  }
  if (requestedSource === WatchProgressSource.SIMKL && SimklAuthStore.isAuthenticated()) {
    return WatchProgressSource.SIMKL;
  }
  if (requestedSource === WatchProgressSource.MDBLIST && MdbListAuthStore.isAuthenticated()) {
    return WatchProgressSource.MDBLIST;
  }
  return WatchProgressSource.NUVIO_SYNC;
}

function localCompletedProgress() {
  return selectWatchedItemsForSource(
    WatchedItemsStore.listForProfile(activeProfileId()),
    selectedContinueWatchingSource()
  ).map((item) => ({
    ...item,
    positionMs: 100,
    durationMs: 100,
    updatedAt: Number(item.watchedAt || 0)
  }));
}

function selectedLocalProgressSource() {
  // Playback is recorded locally even when Trakt owns Continue Watching.
  // Keep that fresh state in the selected source until Trakt catches up.
  const source = selectedContinueWatchingSource();
  if (source === WatchProgressSource.TRAKT) return "trakt_local";
  if (source === WatchProgressSource.SIMKL) return "simkl_local";
  if (source === WatchProgressSource.MDBLIST) return "mdblist_local";
  return WatchProgressSource.NUVIO_SYNC;
}

function filterForSelectedContinueWatchingSource(items = []) {
  const source = selectedContinueWatchingSource();
  const all = Array.isArray(items) ? items : [];
  if (source === WatchProgressSource.TRAKT) {
    return all.filter(
      (item) => isTraktProgressItem(item) || !isTraktCompatibleContentId(item?.contentId)
    );
  }
  if (source === WatchProgressSource.SIMKL) {
    return all.filter(
      (item) =>
        isSimklProgressItem(item) ||
        (!isTraktCompatibleContentId(item?.contentId) &&
          !/^(tvdb|mal|anidb|anilist|kitsu|simkl):/i.test(String(item?.contentId || "")))
    );
  }
  if (source === WatchProgressSource.MDBLIST) {
    // MDBList is a provider source, not a view over local history. Untagged
    // rows belong to the previous Nuvio Sync era and must not masquerade as
    // MDBList progress.
    return all.filter((item) => isMdbListProgressItem(item));
  }
  return all.filter(
    (item) =>
      !isTraktProgressItem(item) && !isSimklProgressItem(item) && !isMdbListProgressItem(item)
  );
}

function normalizeContentIdList(values = []) {
  const out = [];
  const seen = new Set();
  (Array.isArray(values) ? values : [values]).forEach((value) => {
    const normalized = String(value || "").trim();
    if (!normalized || seen.has(normalized)) {
      return;
    }
    seen.add(normalized);
    out.push(normalized);
  });
  return out;
}

function matchesAnyContentId(item = {}, contentIds = []) {
  const normalized = String(item?.contentId || "").trim();
  return Boolean(normalized && contentIds.includes(normalized));
}

function matchesResumeTarget(item = {}, { videoId = null, season = null, episode = null } = {}) {
  const wantedVideoId = String(videoId || "").trim();
  if (wantedVideoId && String(item?.videoId || "").trim() === wantedVideoId) {
    return true;
  }
  const wantedSeason = Number(season);
  const wantedEpisode = Number(episode || 0);
  if (season != null && Number.isFinite(wantedSeason) && wantedSeason >= 0 && wantedEpisode > 0) {
    return (
      Number(item?.season || item?.seasonNumber || 0) === wantedSeason &&
      Number(item?.episode || item?.episodeNumber || 0) === wantedEpisode
    );
  }
  return !wantedVideoId;
}

function selectBestResumeProgress(items = [], contentIds = [], target = {}) {
  const candidates = (Array.isArray(items) ? items : [])
    .filter((item) => matchesAnyContentId(item, contentIds))
    .filter((item) => shouldTreatAsInProgressForContinueWatching(item));
  if (!candidates.length) {
    return null;
  }
  const targetSeason = Number(target?.season);
  const hasExplicitTarget =
    Boolean(String(target?.videoId || "").trim()) ||
    (target?.season != null &&
      Number.isFinite(targetSeason) &&
      targetSeason >= 0 &&
      Number(target?.episode || 0) > 0);
  const targeted = candidates.filter((item) => matchesResumeTarget(item, target));
  const pool = hasExplicitTarget ? targeted : candidates;
  if (!pool.length) {
    return null;
  }
  return (
    pool
      .slice()
      .sort((left, right) => Number(right?.updatedAt || 0) - Number(left?.updatedAt || 0))[0] ||
    null
  );
}

function normalizeResumeProgress(progress = null) {
  if (!progress) {
    return null;
  }
  const durationMs = Number(progress.durationMs || 0);
  const positionMs = resolveWatchProgressResumePositionMs(progress, durationMs);
  return {
    ...progress,
    positionMs,
    durationMs: Number.isFinite(durationMs) && durationMs > 0 ? Math.trunc(durationMs) : 0,
    progressFraction: getWatchProgressFraction(progress),
    progressPercent:
      progress.progressPercent != null && progress.progressPercent !== ""
        ? Number(progress.progressPercent)
        : getWatchProgressFraction(progress) * 100
  };
}

function toProgressItemFromTraktHistory(historyItem, profileId = activeProfileId()) {
  if (!historyItem) return null;
  const isEpisode = historyItem.type === "episode";
  const tmdbId = isEpisode ? historyItem.showTmdbId : historyItem.tmdbId;
  const traktId = isEpisode ? historyItem.showTraktId : historyItem.traktId;
  const contentId = tmdbId ? `tmdb:${tmdbId}` : traktId ? `trakt:${traktId}` : null;
  if (!contentId) return null;
  const watchedAtMs = historyItem.watchedAt
    ? new Date(historyItem.watchedAt).getTime()
    : Date.now();
  return {
    contentId,
    videoId:
      isEpisode && historyItem.episodeTmdbId ? `tmdb:${historyItem.episodeTmdbId}` : contentId,
    contentType: isEpisode ? "series" : "movie",
    title: isEpisode ? historyItem.showTitle : historyItem.title,
    year: isEpisode ? historyItem.showYear : historyItem.year,
    imdbId: isEpisode ? historyItem.showImdbId : historyItem.imdbId,
    tmdbId: tmdbId || null,
    traktId: traktId || null,
    source: "trakt_history",
    updatedAt: watchedAtMs,
    positionMs: 0,
    durationMs: 0,
    // Trakt history represents completed items, not partial progress.
    // Keep it out of Continue Watching while still letting it seed Next Up.
    progressPercent: 100,
    profileId,
    season:
      isEpisode &&
      historyItem.seasonNumber != null &&
      Number.isFinite(Number(historyItem.seasonNumber)) &&
      Number(historyItem.seasonNumber) >= 0
        ? Number(historyItem.seasonNumber)
        : null,
    episode: isEpisode ? Number(historyItem.episodeNumber || 0) || null : null,
    seasonNumber: isEpisode ? historyItem.seasonNumber : undefined,
    episodeNumber: isEpisode ? historyItem.episodeNumber : undefined,
    episodeTitle: isEpisode ? historyItem.episodeTitle : undefined
  };
}

function toProgressItemFromPlayback(playbackItem, profileId = activeProfileId()) {
  if (!playbackItem || playbackItem.progressPercent == null) return null;
  const progressFraction = playbackItem.progressPercent / 100;
  if (
    progressFraction < CW_PROGRESS_START_THRESHOLD ||
    progressFraction >= CW_PROGRESS_END_THRESHOLD
  )
    return null;
  const isEpisode = playbackItem.type === "episode";
  const pausedAtMs = playbackItem.pausedAt ? new Date(playbackItem.pausedAt).getTime() : Date.now();
  return {
    contentId: playbackItem.contentId,
    videoId: playbackItem.videoId,
    contentType: isEpisode ? "series" : "movie",
    title: playbackItem.title || "",
    year: playbackItem.year,
    imdbId: playbackItem.imdbId,
    tmdbId: playbackItem.tmdbId || null,
    traktId: playbackItem.traktId || null,
    // Kept so a removal can delete the right remote playback entry.
    traktPlaybackId: playbackItem.traktPlaybackId ?? null,
    source: "trakt_playback",
    updatedAt: pausedAtMs,
    positionMs: 0,
    durationMs: 0,
    progressPercent: playbackItem.progressPercent,
    profileId,
    season:
      isEpisode &&
      playbackItem.seasonNumber != null &&
      Number.isFinite(Number(playbackItem.seasonNumber)) &&
      Number(playbackItem.seasonNumber) >= 0
        ? Number(playbackItem.seasonNumber)
        : null,
    episode: isEpisode ? Number(playbackItem.episodeNumber || 0) || null : null,
    seasonNumber: playbackItem.seasonNumber,
    episodeNumber: playbackItem.episodeNumber,
    episodeTitle: playbackItem.episodeTitle
  };
}

function toWatchedShowSeedItems(watchedShowItem, profileId = activeProfileId()) {
  if (!watchedShowItem || !Array.isArray(watchedShowItem.seasons)) return [];
  const watchedEpisodes = [];
  const fallbackWatchedAt = watchedShowItem.lastWatchedAt
    ? new Date(watchedShowItem.lastWatchedAt).getTime()
    : Date.now();
  const { contentId, title, year, imdbId, tmdbId, traktId } = watchedShowItem;
  if (!contentId) return [];
  watchedShowItem.seasons.forEach((season) => {
    const seasonNumber = Number(season?.number || 0);
    if (seasonNumber <= 0) return;
    (season?.episodes || []).forEach((episode) => {
      const episodeNumber = Number(episode?.number || 0);
      if (episodeNumber <= 0) return;
      const watchedAtMs = episode?.lastWatchedAt ? new Date(episode.lastWatchedAt).getTime() : 0;
      watchedEpisodes.push({
        season: seasonNumber,
        episode: episodeNumber,
        watchedAtMs: Number.isFinite(watchedAtMs) ? watchedAtMs : 0
      });
    });
  });
  return watchedEpisodes.map((watchedEpisode) => {
    const updatedAt = Number(watchedEpisode.watchedAtMs || 0) || fallbackWatchedAt || Date.now();
    return {
      contentId,
      videoId: `${contentId}:s${watchedEpisode.season}e${watchedEpisode.episode}`,
      contentType: "series",
      title: title || "",
      year,
      imdbId,
      tmdbId: tmdbId || null,
      traktId: traktId || null,
      source: "trakt_show_progress",
      updatedAt,
      positionMs: 1,
      durationMs: 1,
      progressPercent: 100,
      profileId,
      season: watchedEpisode.season,
      episode: watchedEpisode.episode,
      seasonNumber: watchedEpisode.season,
      episodeNumber: watchedEpisode.episode
    };
  });
}

async function fetchTraktProgressSnapshot() {
  const useTraktProgress = selectedContinueWatchingSource() === WatchProgressSource.TRAKT;
  if (!useTraktProgress || !TraktAuthStore.isAuthenticated()) {
    return { historyItems: [], playbackItems: [], watchedShowSeedItems: [] };
  }

  const profileId = activeProfileId();
  const scope = traktSnapshotScope(profileId);
  const now = Date.now();
  if (
    traktProgressSnapshotCache &&
    traktProgressSnapshotCache.scope === scope &&
    now - Number(traktProgressSnapshotCache.fetchedAt || 0) < TRAKT_PROGRESS_SNAPSHOT_TTL_MS
  ) {
    return traktProgressSnapshotCache.snapshot;
  }
  if (traktProgressSnapshotInFlight && traktProgressSnapshotInFlight.scope === scope) {
    return traktProgressSnapshotInFlight.promise;
  }

  const promise = (async () => {
    const [history, playbackState, watchedShows] = await Promise.all([
      withTimeout(
        TraktAuthService.fetchWatchHistory({ limit: 300 }),
        TRAKT_API_TIMEOUT_MS,
        []
      ).catch((err) => {
        console.warn("[CW] Trakt history fetch failed", err);
        return [];
      }),
      withTimeout(
        TraktAuthService.fetchPlaybackState({ limit: 50 }),
        TRAKT_API_TIMEOUT_MS,
        []
      ).catch((err) => {
        console.warn("[CW] Trakt playback state fetch failed", err);
        return [];
      }),
      withTimeout(TraktAuthService.fetchWatchedShows(), TRAKT_API_TIMEOUT_MS, []).catch((err) => {
        console.warn("[CW] Trakt watched shows fetch failed", err);
        return [];
      })
    ]);

    const watchedShowSeedItems = [];
    watchedShows.forEach((watchedShow) => {
      Array.prototype.push.apply(
        watchedShowSeedItems,
        toWatchedShowSeedItems(watchedShow, profileId)
      );
    });

    const snapshot = {
      historyItems: history
        .map((item) => toProgressItemFromTraktHistory(item, profileId))
        .filter(Boolean),
      playbackItems: playbackState
        .map((item) => toProgressItemFromPlayback(item, profileId))
        .filter(Boolean),
      watchedShowSeedItems
    };
    traktProgressSnapshotCache = {
      profileId,
      scope,
      fetchedAt: Date.now(),
      snapshot
    };
    return snapshot;
  })().finally(() => {
    if (traktProgressSnapshotInFlight && traktProgressSnapshotInFlight.promise === promise) {
      traktProgressSnapshotInFlight = null;
    }
  });
  traktProgressSnapshotInFlight = { scope, promise };

  return promise;
}

async function fetchSimklProgressSnapshot() {
  if (
    selectedContinueWatchingSource() !== WatchProgressSource.SIMKL ||
    !SimklAuthStore.isAuthenticated()
  ) {
    return { historyItems: [], playbackItems: [], watchedShowSeedItems: [] };
  }
  return SimklSyncService.getProgressSnapshot();
}

async function fetchMdbListProgressSnapshot() {
  if (
    selectedContinueWatchingSource() !== WatchProgressSource.MDBLIST ||
    !MdbListAuthStore.isAuthenticated()
  ) {
    return { historyItems: [], playbackItems: [], watchedShowSeedItems: [] };
  }
  return MdbListSyncService.getProgressSnapshot();
}

// Cache for enriched metadata (5-minute TTL)
const enrichedMetaCache = new Map();
const ENRICHED_META_CACHE_TTL_MS = 5 * 60 * 1000;

async function batchEnrichProgressItems(items) {
  if (!items.length) return [];
  const now = Date.now();
  return mapWithConcurrency(items, PROGRESS_META_CONCURRENCY, async (item) => {
    const lookupId = item.imdbId || item.contentId;
    const cacheKey = `${item.contentType}:${lookupId}`;
    const cached = enrichedMetaCache.get(cacheKey);
    let meta = null;
    if (cached && now - cached.timestamp < ENRICHED_META_CACHE_TTL_MS) {
      meta = cached.meta;
    } else {
      // Addons disagree on whether a show is "series" or "tv"; the same title
      // can resolve under either, so ask for the alternatives before giving up.
      const normalized = String(item.contentType || "")
        .trim()
        .toLowerCase();
      const candidates = normalized ? [normalized] : [];
      if (normalized === "series" || normalized === "tv") candidates.push("series", "tv");
      else candidates.push("movie");
      for (const candidateType of [...new Set(candidates)]) {
        const result = await withTimeout(
          metaRepository.getMetaFromAllAddons(candidateType, lookupId),
          PROGRESS_META_TIMEOUT_MS,
          null
        ).catch(() => null);
        meta = result?.status === "success" && result?.data ? result.data : null;
        if (meta) break;
      }
      // Only cache real metadata. Caching a null (timeout/miss) would leave the
      // item unenriched for the full TTL after a single slow response.
      if (meta) {
        enrichedMetaCache.set(cacheKey, { meta, timestamp: now });
      }
    }
    return meta ? { ...item, enrichedMeta: meta } : item;
  });
}

// Deletes the Trakt playback entries backing a title. Playback only: Trakt
// watched history lives behind /sync/history and is never touched here.
async function removeTraktPlaybackForContent(contentId) {
  const wanted = String(contentId || "").trim();
  if (!wanted) return { attempted: 0, deleted: 0, failed: 0 };
  const snapshot = await fetchTraktProgressSnapshot();
  const ids = Array.from(
    new Set(
      (snapshot.playbackItems || [])
        .filter((item) => String(item?.contentId || "").trim() === wanted)
        .map((item) => Number(item?.traktPlaybackId))
        .filter((id) => Number.isFinite(id) && id > 0)
    )
  );
  if (!ids.length) return { attempted: 0, deleted: 0, failed: 0 };
  const result = await TraktAuthService.removePlaybackEntries(ids);
  // Force the next compose to ask Trakt again rather than reuse the cache.
  traktProgressSnapshotCache = null;
  return result;
}

class WatchProgressRepository {
  async saveProgress(progress, { authoritative = false, profileId = null } = {}) {
    const pid = profileId == null ? activeProfileId() : String(profileId);
    if (isSeriesType(progress?.contentType)) {
      ContinueWatchingPreferences.removeDismissedNextUpKeysForContent(progress?.contentId, pid);
    }
    const updatedAt = progress.updatedAt || Date.now();
    WatchProgressStore.upsert(
      {
        ...progress,
        source: String(progress?.source || "").trim() || selectedLocalProgressSource(),
        updatedAt
      },
      pid,
      { authoritative }
    );
    if (pid === activeProfileId()) {
      patchOrInvalidateContinueWatchingDisplaySnapshot({ ...progress, updatedAt });
      queueWatchProgressCloudSync();
    } else {
      // The row belongs to a profile that is not on screen. Writing it is
      // correct; patching the visible snapshot or pushing to the active
      // profile's cloud scope is not.
      invalidateContinueWatchingDisplaySnapshot();
    }
  }

  async getProgressByContentId(contentId) {
    return WatchProgressStore.findByContentId(contentId, activeProfileId());
  }

  async getResumeByContentIds(contentIds, target = {}) {
    const candidates = normalizeContentIdList(contentIds);
    if (!candidates.length) {
      return null;
    }
    const localItems = WatchProgressStore.listForProfile(activeProfileId());
    let sourceItems = filterForSelectedContinueWatchingSource(localItems);

    if (selectedContinueWatchingSource() !== WatchProgressSource.NUVIO_SYNC) {
      sourceItems = await this.getRecent(300, { enrichMetadata: false }).catch((error) => {
        console.warn("[CW] Resume lookup failed", error);
        return sourceItems;
      });
    }

    return normalizeResumeProgress(selectBestResumeProgress(sourceItems, candidates, target));
  }

  async getLocalEpisodeResume(contentId, { id: videoId, season, episode }) {
    const rows = await this.getAllForSelectedSource();
    return normalizeResumeProgress(
      selectBestResumeProgress(rows, [contentId], { videoId, season, episode })
    );
  }

  async getResumeByContentId(contentId, target = {}) {
    return this.getResumeByContentIds([contentId], target);
  }

  async removeProgress(contentId, videoId = null, { profileId = null } = {}) {
    const pid = profileId == null ? activeProfileId() : String(profileId);
    const removedItems = WatchProgressStore.listForProfile(pid).filter((item) =>
      matchesProgressTarget(item, contentId, videoId)
    );
    // A removal is never a routine playback tick: it is a completion, an
    // un-watch, a reconciliation sweep or the user removing the card. Those are
    // exactly the changes Continue Watching has to react to, and announcing them
    // like a tick meant Home ignored every one of them -- marking a title
    // watched from a poster menu, or un-watching a series, left its card
    // standing until something else forced a refresh.
    WatchProgressStore.remove(contentId, videoId, pid, { authoritative: true });
    invalidateContinueWatchingDisplaySnapshot();
    if (pid !== activeProfileId()) {
      return;
    }
    queueWatchProgressCloudSync();
    void deleteWatchProgressFromCloud(removedItems).catch((error) => {
      console.warn("Watch progress cloud delete failed", error);
    });
  }

  async removePlaybackProgress(identity = {}, { profileId = null } = {}) {
    const contentId = String(identity?.contentId || identity?.itemId || "").trim();
    if (!contentId) {
      return false;
    }
    const videoId = identity?.videoId == null ? "" : String(identity.videoId).trim();
    const season = Number.isFinite(Number(identity?.season)) ? Number(identity.season) : null;
    const episode = Number.isFinite(Number(identity?.episode)) ? Number(identity.episode) : null;
    const isEpisode = season != null || episode != null;
    const pid = profileId == null ? activeProfileId() : String(profileId);
    const removedItems = WatchProgressStore.listForProfile(pid).filter((item) => {
      if (String(item?.contentId || "") !== contentId) return false;
      if (!isEpisode) return !videoId || String(item?.videoId || "") === videoId;
      // A provider can change an episode's video ID between launches. Season
      // and episode are the stable fallback, while a video-ID match retains
      // compatibility with existing exact-ID progress rows.
      return (
        (videoId && String(item?.videoId || "") === videoId) ||
        (Number(item?.season) === season && Number(item?.episode) === episode)
      );
    });
    if (!removedItems.length) {
      return false;
    }
    WatchProgressStore.replaceForProfile(
      pid,
      WatchProgressStore.listForProfile(pid).filter((item) => !removedItems.includes(item))
    );
    invalidateContinueWatchingDisplaySnapshot();
    if (pid !== activeProfileId()) {
      return true;
    }
    queueWatchProgressCloudSync();
    void deleteWatchProgressFromCloud(removedItems).catch((error) => {
      console.warn("Watch progress cloud delete failed", error);
    });
    return true;
  }

  async getRecent(limit = 30, { enrichMetadata = true } = {}) {
    const now = Date.now();
    const useTraktProgress = selectedContinueWatchingSource() === WatchProgressSource.TRAKT;
    const useSimklProgress = selectedContinueWatchingSource() === WatchProgressSource.SIMKL;
    const useMdbListProgress = selectedContinueWatchingSource() === WatchProgressSource.MDBLIST;
    const daysCap = normalizeTraktContinueWatchingDaysCap(
      TraktSettingsStore.get().continueWatchingDaysCap
    );
    const cutoffMs =
      (!useTraktProgress && !useMdbListProgress) || daysCap === 0
        ? 0
        : now - daysCap * 24 * 60 * 60 * 1000;

    let traktHistoryItems = [];
    let playbackItems = [];
    let watchedShowSeedItems = [];

    if (useTraktProgress) {
      const snapshot = await fetchTraktProgressSnapshot();
      traktHistoryItems = snapshot.historyItems;
      playbackItems = snapshot.playbackItems;
      watchedShowSeedItems = snapshot.watchedShowSeedItems;
    } else if (useSimklProgress) {
      const snapshot = await fetchSimklProgressSnapshot();
      traktHistoryItems = snapshot.historyItems;
      playbackItems = snapshot.playbackItems;
      watchedShowSeedItems = snapshot.watchedShowSeedItems;
    } else if (useMdbListProgress) {
      const snapshot = await fetchMdbListProgressSnapshot();
      traktHistoryItems = snapshot.historyItems;
      playbackItems = snapshot.playbackItems;
      watchedShowSeedItems = snapshot.watchedShowSeedItems;
    }

    const localItems = WatchProgressStore.listForProfile(activeProfileId());
    const allItems = [
      ...localItems,
      ...localCompletedProgress(),
      ...traktHistoryItems,
      ...playbackItems,
      ...watchedShowSeedItems
    ];

    const sourceItems = filterForSelectedContinueWatchingSource(allItems);
    // No cap before deduplication. A tracker returns one record per watch, so a
    // few hundred recent history rows -- every one of them a finished episode,
    // and therefore ineligible for a card -- used to fill a 300 record budget
    // and evict the playback rows underneath them, which are the only records
    // that mean "still watching". Measured on a real account: 318 records in,
    // 300 kept, and the 18 evicted were exactly the 18 paused ones.
    //
    // Deduplication collapses to one card per title and drops what is already
    // finished, and `limit` bounds the result after that. Cutting the list
    // before either of those decided anything was cutting the wrong end.
    const recentItems = sourceItems
      .filter((item) => cutoffMs === 0 || Number(item?.updatedAt || 0) >= cutoffMs)
      .sort((left, right) => Number(right.updatedAt || 0) - Number(left.updatedAt || 0));

    const inProgressOnly = deduplicateContinueWatchingItems(recentItems, {
      nextUpFromFurthestEpisode: LayoutPreferences.get().nextUpFromFurthestEpisode !== false
    });

    const limitedItems = inProgressOnly.slice(0, limit);
    return enrichMetadata ? batchEnrichProgressItems(limitedItems) : limitedItems;
  }

  async getAll() {
    return WatchProgressStore.listForProfile(activeProfileId());
  }

  // The progress rows that belong to the source that owns Continue Watching.
  // A row recorded while another provider owned playback stays in the store so
  // that provider can resume it, but it must not be read as this source's
  // progress.
  async getAllForSelectedSource() {
    return filterForSelectedContinueWatchingSource(await this.getAll());
  }

  async getAllForContinueWatching() {
    // Cloud/debrid playback has no add-on metadata, so its display fields and
    // the session needed to resolve a fresh URL travel with the progress entry
    // itself. Merge those rows regardless of which provider owns Continue
    // Watching: they are local playback, not provider history.
    const cloudItems = CloudLibraryPlaybackProgressStore.list();
    const localItems = [...WatchProgressStore.listForProfile(activeProfileId()), ...cloudItems];
    if (selectedContinueWatchingSource() === WatchProgressSource.NUVIO_SYNC) {
      return filterForSelectedContinueWatchingSource([...localItems, ...localCompletedProgress()]);
    }
    const selectedSource = selectedContinueWatchingSource();
    const snapshot =
      selectedSource === WatchProgressSource.TRAKT
        ? await fetchTraktProgressSnapshot()
        : selectedSource === WatchProgressSource.SIMKL
          ? await fetchSimklProgressSnapshot()
          : await fetchMdbListProgressSnapshot();
    // A suppression only means something against the account it was made for,
    // so drop the set outright when the profile or source changes.
    continueWatchingRemovalSuppression.scopeTo(this.getContinueWatchingSourceKey());
    // Settle any in-flight removal against what the provider now reports.
    // Only the playback rows matter here: those are what a removal deletes,
    // and a lingering history row must not keep a card hidden.
    continueWatchingRemovalSuppression.reconcile(
      (snapshot.playbackItems || []).map((item) => item?.contentId)
    );
    return continueWatchingRemovalSuppression.filterItems(
      filterForSelectedContinueWatchingSource([
        ...localItems,
        ...localCompletedProgress(),
        ...snapshot.historyItems,
        ...snapshot.playbackItems,
        ...snapshot.watchedShowSeedItems
      ])
    );
  }

  getContinueWatchingSourceKey() {
    return `${activeProfileId()}:${selectedContinueWatchingSource()}`;
  }

  getContinueWatchingSource() {
    return selectedContinueWatchingSource();
  }

  /**
   * Re-read the selected source now, ignoring the usual pacing.
   *
   * Continue Watching normally re-checks its source on a timer, which is right
   * for ordinary navigation but wrong for an explicit pull-to-refresh: the user
   * is standing in front of the app asking for the newest state, and being told
   * "checked recently, come back later" makes the gesture look broken.
   *
   * Nuvio Sync needs this as much as a tracking provider does. Its state is
   * local, but playback recorded in another app reaches that local store only
   * through a cloud pull, and nothing was forcing one -- so a pull-to-refresh
   * showed the same rows until the background cycle came round on its own.
   */
  async forceRefreshSelectedSource() {
    const source = selectedContinueWatchingSource();
    if (source === WatchProgressSource.SIMKL && SimklAuthStore.isAuthenticated()) {
      await SimklSyncService.refresh({ force: true, rereadPlayback: true }).catch(() => false);
      return true;
    }
    if (source === WatchProgressSource.TRAKT && TraktAuthStore.isAuthenticated()) {
      traktProgressSnapshotCache = null;
      return true;
    }
    if (source === WatchProgressSource.MDBLIST && MdbListAuthStore.isAuthenticated()) {
      await MdbListSyncService.refresh({ force: true }).catch(() => false);
      return true;
    }
    // Imported here because the sync services import this module in turn.
    const [{ WatchProgressSyncService }, { WatchedItemsSyncService }] = await Promise.all([
      import("../../core/profile/watchProgressSyncService.js"),
      import("../../core/profile/watchedItemsSyncService.js")
    ]);
    // Watched items travel with progress: they decide which Next Up card a
    // finished episode leaves behind, and a title finished on another device
    // reaches this one as the absence of its progress row -- which only the
    // watched records explain. Run in parallel, the merge read a watched store
    // that had not caught up, kept a partial the completion should have retired,
    // and pushed it back over the completion on every other device.
    const watchedItemsReady = WatchedItemsSyncService.pull().catch(() => []);
    await Promise.all([
      WatchProgressSyncService.pull({ watchedItemsReady }).catch(() => []),
      watchedItemsReady
    ]);
    return true;
  }

  /**
   * Remove a title from Continue Watching everywhere it is represented.
   *
   * Title-wide by decision: removing a series removes its progress, not only
   * the episode whose card was used. Watched/history records are never
   * touched -- only playback/progress rows -- so removing a card from
   * Continue Watching can never silently un-watch anything.
   *
   * A provider-backed row is not stored locally, so deleting it is a network
   * round trip. The title is suppressed from the projection meanwhile, and
   * that suppression is settled by a later snapshot rather than by the call
   * appearing to succeed.
   */
  async removeContinueWatchingTitle(contentId) {
    const normalizedContentId = String(contentId || "").trim();
    if (!normalizedContentId) {
      return false;
    }
    await this.removeProgress(normalizedContentId);

    const source = selectedContinueWatchingSource();
    const removeRemote =
      source === WatchProgressSource.SIMKL && SimklAuthStore.isAuthenticated()
        ? () => SimklSyncService.removePlaybackForContent(normalizedContentId)
        : source === WatchProgressSource.TRAKT && TraktAuthStore.isAuthenticated()
          ? () => removeTraktPlaybackForContent(normalizedContentId)
          : source === WatchProgressSource.MDBLIST && MdbListAuthStore.isAuthenticated()
            ? () => MdbListSyncService.removePlaybackForContent(normalizedContentId)
            : null;
    if (!removeRemote) {
      return true;
    }

    continueWatchingRemovalSuppression.scopeTo(this.getContinueWatchingSourceKey());
    continueWatchingRemovalSuppression.suppress(normalizedContentId);
    const result = await removeRemote().catch(() => ({
      attempted: 0,
      deleted: 0,
      failed: 1
    }));
    // Nothing was deleted and the provider rejected us: let the card come
    // back rather than leave a removal that never actually happened.
    if (result.deleted === 0 && result.failed > 0) {
      continueWatchingRemovalSuppression.release(normalizedContentId);
    }
    invalidateContinueWatchingDisplaySnapshot();
    return true;
  }

  async replaceAll(items, profileId = activeProfileId()) {
    // Continue Watching is the feature people notice first when it is wrong,
    // and the two wholesale overwrites are the only things that can undo a
    // completion. Traced through console.warn because that is what the Debug
    // Console keeps, so a report from a device can name the write instead of
    // describing what it looked like.
    const before = WatchProgressStore.listForProfile(profileId).length;
    WatchProgressStore.replaceForProfile(profileId, items || []);
    console.warn(`[CW] progress replaceAll ${before} -> ${(items || []).length}`);
    invalidateContinueWatchingDisplaySnapshot();
  }
}

export const watchProgressRepository = new WatchProgressRepository();
