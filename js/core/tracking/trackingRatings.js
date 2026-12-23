// Personal ratings: the viewer's own ratings, read from the one tracking
// service picked in Settings > Tracking > Ratings, and written to every
// connected tracker that supports the title/episode.
import { ProfileManager } from "../profile/profileManager.js";
import { RATING_SOURCES, TraktSettingsStore } from "../../data/local/traktSettingsStore.js";
import { SimklAuthService } from "../../data/repository/simklAuthService.js";
import { SimklSyncService } from "../../data/repository/simklSyncService.js";
import { MdbListAuthService } from "../../data/repository/mdbListAuthService.js";
import { MdbListRatings } from "../../data/repository/mdbListRatings.js";
import { TraktAuthService } from "../../data/repository/traktAuthService.js";
import { TraktRatings } from "../../data/repository/traktRatings.js";

export const RATING_MAX = 10;

const PROVIDERS = {
  trakt: {
    connected: () => TraktAuthService.isAuthenticated(),
    supports: (media) => TraktRatings.supportsRating(media),
    rating: (media) => TraktRatings.userRating(media),
    rate: (media, rating) => TraktRatings.rate(media, rating),
    refresh: () => TraktRatings.refresh(),
    onEnabled: () => void TraktRatings.refresh()
  },
  simkl: {
    connected: () => SimklAuthService.isAuthenticated(),
    supports: (media) => SimklSyncService.supportsRating(media),
    rating: (media) => SimklSyncService.userRating(media),
    rate: (media, rating) => SimklSyncService.rate(media, rating),
    refresh: () => SimklSyncService.refresh({ force: true }),
    onEnabled: () => {}
  },
  mdblist: {
    connected: () => MdbListAuthService.isAuthenticated(),
    supports: (media) => MdbListRatings.supportsRating(media),
    rating: (media) => MdbListRatings.userRating(media),
    rate: (media, rating) => MdbListRatings.rate(media, rating),
    refresh: () => MdbListRatings.refresh({ force: true }),
    onEnabled: () => void MdbListRatings.refresh({ force: true }).catch(() => false)
  }
};

// Ratings saved in this session, shown until the provider's own snapshot agrees.
const recent = new Map();
const listeners = new Set();

TraktRatings.subscribe?.(() => notify());
MdbListRatings.subscribe?.(() => notify());

function notify() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.warn("Rating listener failed", error);
    }
  });
}

/**
 * The media a rating belongs to: the title, or one of its episodes.
 * Mirrors upstream's Android-shaped rating reference.
 */
export function ratingMediaReference(meta = {}, params = {}, episode = null) {
  const type = String(params.itemType || meta.type || "movie").toLowerCase();
  const yearText = String(meta.releaseInfo || meta.year || "");
  const year = Number(yearText.match(/\d{4}/)?.[0]);
  const rawTmdb = meta.tmdbId || meta.tmdb_id || params.tmdbId || null;
  const tmdbId = Number(rawTmdb) > 0 ? Number(rawTmdb) : null;
  const rawTrakt = meta.traktId || meta.trakt_id || params.traktId || null;
  const traktId = Number(rawTrakt) > 0 ? Number(rawTrakt) : null;
  return {
    itemId: String(params.itemId || meta.id || ""),
    itemType: ["series", "tv", "show", "anime"].includes(type) ? "series" : "movie",
    imdbId:
      meta.imdbId ||
      meta.imdb_id ||
      (/^tt\d+$/i.test(String(meta.id || "")) ? String(meta.id) : null),
    tmdbId,
    traktId,
    title: meta.name || params.fallbackTitle || "",
    year: Number.isFinite(year) ? year : null,
    season: episode ? Number(episode.season) : null,
    episode: episode ? Number(episode.episode ?? episode.number) : null,
    episodeTitle: episode?.title || null,
    videoId: episode?.id || null
  };
}

function ratingKey(media, provider) {
  return [
    ProfileManager.getActiveProfileId(),
    provider,
    media.itemType,
    media.itemId || media.imdbId || media.tmdbId,
    media.episode == null ? "" : `${media.season ?? -1}:${media.episode}`
  ].join(":");
}

export const TrackingRatings = {
  /** The chosen source, or null when it is off or no longer connected. */
  source() {
    const source = TraktSettingsStore.get().ratingSource;
    return source && PROVIDERS[source]?.connected() ? source : null;
  },

  /** Connected rating services, in the order Settings offers them. */
  availableSources() {
    return RATING_SOURCES.filter((source) => PROVIDERS[source].connected());
  },

  /** { provider, rating } for the selected source. Hidden when no source is usable. */
  current(media) {
    const source = this.source();
    if (!source || !PROVIDERS[source].supports(media)) {
      return { provider: null, rating: null };
    }
    const key = ratingKey(media, source);
    const stored = PROVIDERS[source].rating(media);
    if (recent.has(key)) {
      const override = recent.get(key);
      if (override === stored) recent.delete(key);
      return { provider: source, rating: override };
    }
    return { provider: source, rating: stored };
  },

  /**
   * Saves (or removes, with null) the rating on every connected tracker that
   * supports the media. The selected source decides `saved` because it is the
   * one the UI reads; failures on the other trackers are reported separately.
   */
  async rate(media, rating) {
    if (rating != null && !(Number.isInteger(rating) && rating >= 1 && rating <= RATING_MAX)) {
      throw new Error("Rating must be 1..10");
    }
    const source = this.source();
    if (!source || !PROVIDERS[source].supports(media)) {
      return {
        saved: false,
        provider: source || null,
        removed: rating == null,
        results: [],
        failures: []
      };
    }
    const targets = RATING_SOURCES.filter(
      (provider) => PROVIDERS[provider].connected() && PROVIDERS[provider].supports(media)
    );
    const results = await Promise.all(
      targets.map(async (provider) => {
        try {
          const saved = (await PROVIDERS[provider].rate(media, rating)) === true;
          return { provider, saved };
        } catch (error) {
          console.warn("Rating update failed", provider, error?.code || error?.message || error);
          return { provider, saved: false };
        }
      })
    );
    const saved = results.some((result) => result.provider === source && result.saved);
    if (saved) {
      recent.set(ratingKey(media, source), rating);
      notify();
    }
    return {
      saved,
      provider: source,
      removed: rating == null,
      results,
      failures: results.filter((result) => !result.saved).map((result) => result.provider)
    };
  },

  /** null turns the rating controls off. */
  setSource(source) {
    TraktSettingsStore.setRatingSource(source);
    const applied = TraktSettingsStore.get().ratingSource;
    if (applied) PROVIDERS[applied]?.onEnabled?.();
    notify();
  },

  /** Refresh the selected source's ratings (used when opening a detail page). */
  refreshSource() {
    const source = this.source();
    if (!source) return Promise.resolve(false);
    try {
      return Promise.resolve(PROVIDERS[source].refresh?.() ?? false).catch(() => false);
    } catch (_) {
      return Promise.resolve(false);
    }
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
};
