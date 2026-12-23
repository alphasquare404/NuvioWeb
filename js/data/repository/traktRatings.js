// Personal Trakt ratings for movies, shows and episodes, read from
// /sync/ratings and written with /sync/ratings and /sync/ratings/remove.
// Episode ratings use the episode's season/number; NuvioWeb has no Trakt
// episode-number remapping service, so unusual add-on numbering falls back to
// the numbers shown by the detail page.
import { ProfileManager } from "../../core/profile/profileManager.js";
import { TraktAuthService, requestJson } from "./traktAuthService.js";
import { TraktAuthStore } from "../local/traktAuthStore.js";

const RATINGS_PAGE_LIMIT = 250;
const RATINGS_MAX_PAGES = 1000;
const RATINGS_TTL_MS = 15 * 60 * 1000;
const RATING_TYPES = ["movies", "shows", "episodes"];

let snapshot = null;
let inFlight = null;
const listeners = new Set();

function notify() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.warn("Trakt ratings listener failed", error);
    }
  });
}

function activeProfileId() {
  return String(ProfileManager.getActiveProfileId() || "1");
}

function accountKey(profileId = activeProfileId()) {
  const auth = TraktAuthStore.get(profileId);
  return JSON.stringify([
    auth.userSlug || auth.username || "",
    auth.userSlug || auth.username ? "" : auth.refreshToken || ""
  ]);
}

function currentScope() {
  const profileId = activeProfileId();
  const key = accountKey(profileId);
  return { profileId, accountKey: key, key: `${profileId}:${key}` };
}

function scopeKey() {
  return currentScope().key;
}

function normalizeId(value) {
  return value == null || value === "" ? "" : String(value).trim().toLowerCase();
}

function idsMatch(left = {}, right = {}) {
  return (
    (left.imdb && normalizeId(left.imdb) === normalizeId(right.imdb)) ||
    (left.tmdb && normalizeId(left.tmdb) === normalizeId(right.tmdb)) ||
    (left.trakt && normalizeId(left.trakt) === normalizeId(right.trakt))
  );
}

export function traktRatingMediaIds(media = {}) {
  const imdb = /^tt\d+$/i.test(String(media.imdbId || "")) ? String(media.imdbId) : null;
  const tmdb = Number(media.tmdbId) > 0 ? Number(media.tmdbId) : null;
  const trakt = Number(media.traktId) > 0 ? Number(media.traktId) : null;
  return imdb || tmdb || trakt
    ? { ...(trakt ? { trakt } : {}), ...(imdb ? { imdb } : {}), ...(tmdb ? { tmdb } : {}) }
    : null;
}

function ratingType(media = {}) {
  if (media.episode != null) return "episode";
  return media.itemType === "series" ? "show" : "movie";
}

function ratingMatches(entry, media, ids) {
  const type = ratingType(media);
  return (
    entry.type === type &&
    idsMatch(entry.ids, ids) &&
    (type !== "episode" ||
      (Number(entry.season) === Number(media.season) &&
        Number(entry.number) === Number(media.episode)))
  );
}

async function fetchRatingPages(token, type) {
  const items = [];
  for (let page = 1; page <= RATINGS_MAX_PAGES; page += 1) {
    const { response, payload } = await requestJson(
      `/sync/ratings/${type}?page=${page}&limit=${RATINGS_PAGE_LIMIT}`,
      { authorization: `Bearer ${token}` }
    );
    if (!response.ok || !Array.isArray(payload)) {
      throw new Error(`Trakt ${type} ratings request failed (${response.status})`);
    }
    items.push(...payload);
    const pageCount = Number(response.headers?.get?.("X-Pagination-Page-Count") || 0);
    if (
      !payload.length ||
      (pageCount > 0 ? page >= pageCount : payload.length < RATINGS_PAGE_LIMIT)
    ) {
      break;
    }
  }
  return items;
}

function toRatings(payload = [], type = "movies") {
  return payload
    .map((entry) => {
      const rating = Number(entry?.rating);
      if (!Number.isFinite(rating)) return null;
      if (type === "episodes" || entry.type === "episode") {
        const season = Number(entry.episode?.season ?? entry.season);
        const number = Number(entry.episode?.number ?? entry.number);
        if (!Number.isFinite(season) || !(number > 0)) return null;
        return {
          type: "episode",
          ids: entry.show?.ids || {},
          season,
          number,
          rating
        };
      }
      const singular = type === "shows" || entry.type === "show" ? "show" : "movie";
      return {
        type: singular,
        ids: (singular === "movie" ? entry.movie : entry.show)?.ids || {},
        rating
      };
    })
    .filter(Boolean);
}

async function loadRatings({ force = false, refresh = false } = {}) {
  const scope = currentScope();
  const key = scope.key;
  if (
    !force &&
    !refresh &&
    snapshot?.key === key &&
    Date.now() - snapshot.fetchedAt < RATINGS_TTL_MS
  ) {
    return snapshot;
  }
  if (inFlight?.key === key) {
    return inFlight.promise;
  }
  const promise = (async () => {
    const token = await TraktAuthService.getValidAccessToken();
    if (!token) return null;
    const pages = await Promise.all(
      RATING_TYPES.map(async (type) => ({
        type,
        items: await fetchRatingPages(token, type)
      }))
    );
    if (scopeKey() !== key) return null;
    const ratings = pages.flatMap(({ type, items }) => toRatings(items, type));
    const next = { key, ratings, fetchedAt: Date.now() };
    snapshot = next;
    notify();
    return next;
  })().finally(() => {
    if (inFlight?.promise === promise) inFlight = null;
  });
  inFlight = { key, promise };
  return promise;
}

function ratingRequest(type, ids, rating, media) {
  const value = rating == null ? {} : { rating };
  if (type === "movie") return { movies: [{ ids, ...value }] };
  if (type === "show") return { shows: [{ ids, ...value }] };
  return {
    shows: [
      {
        ids,
        seasons: [
          {
            number: Number(media.season),
            episodes: [{ number: Number(media.episode), ...value }]
          }
        ]
      }
    ]
  };
}

function hasNotFound(payload) {
  const notFound = payload?.not_found || {};
  return ["movies", "shows", "seasons", "episodes"].some(
    (key) => Array.isArray(notFound[key]) && notFound[key].length
  );
}

function applyLocalRating(scope, media, rating) {
  if (!snapshot || snapshot.key !== scope.key) return;
  const ids = traktRatingMediaIds(media);
  if (!ids) return;
  const type = ratingType(media);
  const ratings = snapshot.ratings.filter(
    (entry) =>
      !(
        entry.type === type &&
        idsMatch(entry.ids, ids) &&
        (type !== "episode" ||
          (Number(entry.season) === Number(media.season) &&
            Number(entry.number) === Number(media.episode)))
      )
  );
  if (rating != null) {
    ratings.push({
      type,
      ids,
      rating: Number(rating),
      ...(type === "episode" ? { season: Number(media.season), number: Number(media.episode) } : {})
    });
  }
  snapshot = { ...snapshot, ratings, fetchedAt: Date.now() };
  notify();
}

export const TraktRatings = {
  supportsRating(media = {}) {
    return (
      Boolean(traktRatingMediaIds(media)) &&
      (media.episode == null ||
        (Number.isFinite(Number(media.season)) && Number(media.episode) > 0))
    );
  },

  userRating(media = {}) {
    if (snapshot?.key !== scopeKey() || Date.now() - snapshot.fetchedAt >= RATINGS_TTL_MS) {
      void loadRatings({
        refresh: snapshot?.key === scopeKey()
      }).catch(() => null);
    }
    if (!snapshot || snapshot.key !== scopeKey()) return null;
    const ids = traktRatingMediaIds(media);
    if (!ids) return null;
    const match = snapshot.ratings.find((entry) => ratingMatches(entry, media, ids));
    return match ? Number(match.rating) : null;
  },

  async rate(media = {}, rating = null) {
    if (rating != null && !(Number.isInteger(rating) && rating >= 1 && rating <= 10)) {
      throw new Error("Rating must be 1..10");
    }
    const ids = traktRatingMediaIds(media);
    if (!ids) return false;
    const type = ratingType(media);
    if (
      type === "episode" &&
      !(Number.isFinite(Number(media.season)) && Number(media.episode) > 0)
    ) {
      return false;
    }
    const token = await TraktAuthService.getValidAccessToken();
    if (!token) return false;
    const scope = currentScope();
    const { response, payload } = await requestJson(
      rating == null ? "/sync/ratings/remove" : "/sync/ratings",
      {
        method: "POST",
        authorization: `Bearer ${token}`,
        body: ratingRequest(type, ids, rating, media)
      }
    );
    const added = payload?.added || {};
    const saved =
      response.ok &&
      !hasNotFound(payload) &&
      (rating == null ||
        Number(added.movies || 0) + Number(added.shows || 0) + Number(added.episodes || 0) > 0);
    if (saved) {
      if (scopeKey() !== scope.key) return saved;
      if (snapshot?.key === scope.key) {
        applyLocalRating(scope, media, rating);
      } else {
        void loadRatings().catch(() => null);
      }
    }
    return saved;
  },

  /** Read ratings immediately (used when Trakt is picked as the source). */
  refresh() {
    return loadRatings({ force: true }).catch(() => null);
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  __resetForTests() {
    snapshot = null;
    inFlight = null;
    listeners.clear();
  }
};
