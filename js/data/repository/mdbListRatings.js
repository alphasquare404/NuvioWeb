// Personal MDBList ratings: read from /sync/ratings and written with
// /sync/ratings and /sync/ratings/remove. This is a focused local adapter over
// MdbListAuthService.apiRequest; NuvioWeb's MDBList sync service predates the
// upstream tracking snapshot architecture.
import { ProfileManager } from "../../core/profile/profileManager.js";
import { MdbListAuthService } from "./mdbListAuthService.js";
import { MdbListAuthStore } from "../local/mdbListAuthStore.js";

const RATINGS_TTL_MS = 15 * 60 * 1000;
const RATINGS_PAGE_LIMIT = 1000;
const RATINGS_MAX_PAGES = 1000;

let snapshot = null;
let inFlight = null;
const listeners = new Set();

function notify() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.warn("MDBList ratings listener failed", error);
    }
  });
}

function activeProfileId() {
  return String(ProfileManager.getActiveProfileId() || "1");
}

function accountKey(profileId = activeProfileId()) {
  const auth = MdbListAuthStore.get(profileId);
  return JSON.stringify([
    auth.userId || auth.username || "",
    auth.userId || auth.username ? "" : auth.refreshToken || ""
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
  return ["imdb", "tmdb", "tvdb", "trakt"].some(
    (key) => left[key] && right[key] && normalizeId(left[key]) === normalizeId(right[key])
  );
}

function extractIds(value) {
  const row = value && typeof value === "object" ? value : {};
  const ids = row.ids && typeof row.ids === "object" ? row.ids : row;
  const result = {};
  const imdb = ids.imdb ?? ids.imdbid;
  if (/^tt\d+$/i.test(String(imdb || "").trim())) result.imdb = String(imdb).trim();
  for (const key of ["tmdb", "tvdb", "trakt"]) {
    const id = Number(ids[key] ?? ids[`${key}id`]);
    if (Number.isSafeInteger(id) && id > 0) result[key] = id;
  }
  const mdblist = ids.mdblist;
  if (["string", "number"].includes(typeof mdblist) && String(mdblist).trim()) {
    result.mdblist = String(mdblist).trim();
  }
  return result;
}

/** Decode a /sync/ratings page into the rating records NuvioWeb needs. */
export function decodeMdbRatings(payload) {
  const source = payload && typeof payload === "object" ? payload : {};
  const records = [];
  for (const type of ["movie", "show", "episode"]) {
    const rows = Array.isArray(source[`${type}s`]) ? source[`${type}s`] : [];
    for (const raw of rows) {
      if (!raw || typeof raw !== "object") continue;
      const target = raw[type] && typeof raw[type] === "object" ? raw[type] : raw;
      const parent =
        type === "movie" || type === "show"
          ? target
          : (raw.show ??
            target.show ??
            (raw.media && typeof raw.media === "object" ? raw.media : null));
      if (!parent || typeof parent !== "object") continue;
      const ids = extractIds(parent);
      if (!Object.keys(ids).length) continue;
      const rawRating = raw.rating_precise ?? raw.rating ?? target.rating_precise ?? target.rating;
      const rating = Number(rawRating);
      if (!Number.isFinite(rating) || rating <= 0 || rating > 10) continue;
      const season = type === "episode" ? Number(target.season) : null;
      const episode = type === "episode" ? Number(target.number ?? target.episode) : null;
      if (
        type === "episode" &&
        (!Number.isSafeInteger(season) ||
          season < 0 ||
          !Number.isSafeInteger(episode) ||
          episode < 1)
      ) {
        continue;
      }
      records.push({
        type,
        ids,
        rating,
        season: type === "episode" ? season : null,
        episode: type === "episode" ? episode : null
      });
    }
  }
  return records;
}

function mdbRatingFailures(payload) {
  const p = payload && typeof payload === "object" ? payload : {};
  const notFound = p.not_found && typeof p.not_found === "object" ? Object.values(p.not_found) : [];
  const missing = notFound.reduce(
    (sum, value) =>
      sum +
      (Array.isArray(value) ? value.length : Number.isFinite(Number(value)) ? Number(value) : 0),
    0
  );
  return missing + (Array.isArray(p.errors) ? p.errors.length : 0);
}

function nextPageQuery(payload, response) {
  const page = payload?.pagination || payload || {};
  const cursor = page.next_cursor || response?.headers?.get?.("X-Next-Cursor");
  if (cursor) return { cursor: String(cursor) };
  const offset = Number(page.offset);
  const limit = Number(page.limit);
  const total = Number(page.total);
  const hasMore =
    page.has_more ??
    (page.offset != null && page.limit != null && page.total != null && offset + limit < total);
  if (hasMore && Number.isFinite(offset) && Number.isFinite(limit) && limit > 0) {
    return { offset: String(offset + limit) };
  }
  return null;
}

async function fetchRatings() {
  const records = [];
  let query = { limit: String(RATINGS_PAGE_LIMIT) };
  for (let page = 1; page <= RATINGS_MAX_PAGES; page += 1) {
    const { response, payload } = await MdbListAuthService.apiRequest("/sync/ratings", { query });
    if (!response?.ok) {
      throw new Error(`MDBList ratings request failed (${response?.status || 0})`);
    }
    records.push(...decodeMdbRatings(payload));
    const next = nextPageQuery(payload, response);
    if (!next) break;
    query = { limit: String(RATINGS_PAGE_LIMIT), ...next };
  }
  return records;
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
    if (!MdbListAuthService.isAuthenticated()) return null;
    const ratings = await fetchRatings();
    if (scopeKey() !== key) return null;
    snapshot = { key, ratings, fetchedAt: Date.now() };
    notify();
    return snapshot;
  })().finally(() => {
    if (inFlight?.promise === promise) inFlight = null;
  });
  inFlight = { key, promise };
  return promise;
}

function ratingType(media = {}) {
  if (media.episode != null) return "episode";
  return media.itemType === "series" ? "show" : "movie";
}

function mediaIds(media = {}) {
  const imdb = /^tt\d+$/i.test(String(media.imdbId || "")) ? String(media.imdbId) : null;
  const tmdb = Number(media.tmdbId) > 0 ? Number(media.tmdbId) : null;
  const trakt = Number(media.traktId) > 0 ? Number(media.traktId) : null;
  return imdb || tmdb || trakt
    ? { ...(trakt ? { trakt } : {}), ...(imdb ? { imdb } : {}), ...(tmdb ? { tmdb } : {}) }
    : null;
}

function ratingTarget(media = {}) {
  const ids = mediaIds(media);
  if (!ids) return null;
  const type = ratingType(media);
  if (
    type === "episode" &&
    !(
      Number.isFinite(Number(media.season)) &&
      Number(media.season) >= 0 &&
      Number(media.episode) > 0
    )
  ) {
    return null;
  }
  return {
    type,
    ids,
    ...(type === "episode" ? { season: Number(media.season), episode: Number(media.episode) } : {})
  };
}

function ratingMatches(record, target) {
  return (
    record.type === target.type &&
    idsMatch(record.ids, target.ids) &&
    (record.type !== "episode" ||
      (Number(record.season) === Number(target.season) &&
        Number(record.episode) === Number(target.episode)))
  );
}

export function mdbRatingPayload(target, rating) {
  const withRating = (ids) => [{ ids, ...(rating == null ? {} : { rating }) }];
  if (target.type === "movie") return { movies: withRating(target.ids) };
  if (target.type !== "episode") return { shows: withRating(target.ids) };
  return {
    shows: [
      {
        ids: target.ids,
        seasons: [
          {
            number: target.season,
            episodes: [
              {
                number: target.episode,
                ...(rating == null ? {} : { rating })
              }
            ]
          }
        ]
      }
    ]
  };
}

export const MdbListRatings = {
  supportsRating(media = {}) {
    return ratingTarget(media) != null;
  },

  userRating(media = {}) {
    if (snapshot?.key !== scopeKey() || Date.now() - snapshot.fetchedAt >= RATINGS_TTL_MS) {
      void loadRatings({
        refresh: snapshot?.key === scopeKey()
      }).catch(() => null);
    }
    if (!snapshot || snapshot.key !== scopeKey()) return null;
    const target = ratingTarget(media);
    if (!target) return null;
    const match = snapshot.ratings.find((record) => ratingMatches(record, target));
    return match ? Number(match.rating) : null;
  },

  async rate(media = {}, rating = null) {
    if (rating != null && !(Number.isInteger(rating) && rating >= 1 && rating <= 10)) {
      throw new Error("Rating must be 1..10");
    }
    const target = ratingTarget(media);
    if (!target) return false;
    const scope = currentScope();
    const { response, payload } = await MdbListAuthService.apiRequest(
      rating == null ? "/sync/ratings/remove" : "/sync/ratings",
      {
        method: "POST",
        body: mdbRatingPayload(target, rating)
      }
    );
    const failed = mdbRatingFailures(payload) > 0;
    if (!response?.ok || failed) return false;
    if (scopeKey() !== scope.key) return true;
    if (snapshot?.key === scope.key) {
      const ratings = snapshot.ratings.filter((record) => !ratingMatches(record, target));
      if (rating != null) {
        ratings.push({
          type: target.type,
          ids: target.ids,
          rating,
          ...(target.type === "episode" ? { season: target.season, episode: target.episode } : {})
        });
      }
      snapshot = { ...snapshot, ratings, fetchedAt: Date.now() };
      notify();
    } else {
      void loadRatings().catch(() => null);
    }
    return true;
  },

  refresh({ force = true } = {}) {
    return loadRatings({ force }).catch(() => null);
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
