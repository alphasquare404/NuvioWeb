import { INTRODB_API_URL } from "../../config.js";
import { getAniSkipIntervals } from "./aniskipRepository.js";
import { getAnimeSkipIntervals } from "./animeSkipRepository.js";
import { animeIdResolver, parseAnimeId } from "./animeIdResolver.js";
import { AnimeSkipSettingsStore } from "../local/animeSkipSettingsStore.js";
import {
  mapIntroDbSegmentsToSkipIntervals,
  mergeSkipIntervalsByPriority
} from "../../core/player/skipIntervals.js";

// Where the skip intervals come from, in the order the player trusts them:
// IntroDB (curated), the file's own chapters, AniSkip, Anime-Skip. A source that
// has nothing is simply absent; that must never change playback.
//
// This is deliberately not a copy of the upstream repository. Upstream is a TV
// app with Trakt/TVDB ids, an auth-backed Simkl client and its own request helper;
// NuvioWeb reads anime ids from the add-on's content id first and falls back to
// Simkl's public lookup, talks to AniSkip/Anime-Skip directly (both allow CORS),
// and receives chapters from the probe. The merge policy is the same.
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_EMPTY_TTL_MS = 2 * 60 * 1000;
const CACHE_LIMIT = 200;

const CACHE = new Map();

function normalizeImdbId(value = "") {
  const candidate = String(value || "")
    .trim()
    .split(":")[0];
  return /^tt\d+$/i.test(candidate) ? candidate : "";
}

function normalizeBaseUrl(value = "") {
  const normalized = String(value || "").trim();
  if (!normalized) return "";
  return normalized.endsWith("/") ? normalized : `${normalized}/`;
}

/**
 * Where the segment endpoint lives.
 *
 * The upstream answers with `Access-Control-Allow-Origin: https://introdb.app`, so
 * a browser on any other origin cannot read it. Nuvio's servers mount a relay
 * on the app origin. Use it for the official API even on older deployments
 * that still configure the upstream URL. Custom endpoints can supply their own CORS.
 */
export function resolveBaseUrl(value = "", origin = globalThis.location?.origin) {
  const normalized = normalizeBaseUrl(value);
  if (!normalized) return null;
  try {
    if (
      normalized === "https://api.introdb.app/" &&
      /^https?:\/\//.test(origin || "") &&
      origin !== "https://introdb.app"
    ) {
      return new URL("/api/introdb/", origin);
    }
    return new URL(normalized);
  } catch {
    if (!origin) return null;
    try {
      return new URL(normalized, origin);
    } catch {
      return null;
    }
  }
}

async function fetchJson(url, timeoutMs = 3500) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetch(url, {
      method: "GET",
      mode: "cors",
      cache: "no-store",
      signal: controller?.signal
    });
    if (!response.ok) return { ok: false, reason: `http-${response.status}` };
    return { ok: true, data: await response.json() };
  } catch (error) {
    // A CORS refusal arrives here as a TypeError with no status.
    return { ok: false, reason: `unreachable: ${error?.message || error}` };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function readCache(key) {
  const entry = CACHE.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    CACHE.delete(key);
    return null;
  }
  return entry.intervals;
}

function writeCache(key, intervals) {
  if (CACHE.size >= CACHE_LIMIT) CACHE.delete(CACHE.keys().next().value);
  CACHE.set(key, {
    intervals,
    expiresAt: Date.now() + (intervals.length ? CACHE_TTL_MS : CACHE_EMPTY_TTL_MS)
  });
}

function chapterSignature(chapterIntervals = []) {
  return (Array.isArray(chapterIntervals) ? chapterIntervals : [])
    .map(
      (interval) =>
        `${Math.round(Number(interval?.startTime) * 1000)}-${Math.round(Number(interval?.endTime) * 1000)}-${String(interval?.type || "")}`
    )
    .sort()
    .join("|");
}

function animeFingerprint() {
  try {
    // Node tests and a storage-less shell have no store; the cache key only needs
    // to distinguish "integration off" from "on", not to read a real preference.
    if (!globalThis.localStorage) return "off:anon";
    const settings = AnimeSkipSettingsStore.get();
    // Never put the client id itself in a key that could end up in a log or an error.
    return `${settings?.enabled === true ? "on" : "off"}:${String(settings?.clientId || "").trim() ? "id" : "anon"}`;
  } catch {
    // A storage failure is not a reason to lose the cache key; treat it as off.
    return "off:anon";
  }
}

function clampIntervals(intervals = [], durationSeconds = 0) {
  const duration = Number(durationSeconds);
  return (Array.isArray(intervals) ? intervals : [])
    .filter((interval) => interval && Number.isFinite(interval.startTime))
    .map((interval) => {
      if (!(Number.isFinite(duration) && duration > 0)) return interval;
      return { ...interval, endTime: Math.min(interval.endTime, duration) };
    })
    .filter(
      (interval) => !(Number.isFinite(duration) && duration > 0) || interval.startTime < duration
    )
    .filter((interval) => interval.endTime > interval.startTime)
    .sort((left, right) => left.startTime - right.startTime);
}

async function fetchIntroDbEpisode(imdbId, season, episode) {
  const baseUrl = resolveBaseUrl(INTRODB_API_URL);
  if (!baseUrl || !imdbId) return { intervals: [], ok: true };
  const url = new URL("segments", baseUrl);
  url.searchParams.set("imdb_id", imdbId);
  url.searchParams.set("season", String(season));
  url.searchParams.set("episode", String(episode));
  const result = await fetchJson(url.toString());
  if (!result.ok) {
    // Not cached: a refusal is about the network or CORS, and the next attempt
    // deserves a fresh chance. Only "the endpoint answered and had nothing" is
    // worth remembering.
    console.warn(`skip intro: request failed (${result.reason})`);
    return { intervals: [], ok: false };
  }
  return { intervals: mapIntroDbSegmentsToSkipIntervals(result.data || {}), ok: true };
}

/**
 * Anime ids come from what the add-on already published (`mal:`/`anilist:` in the
 * content or video id) and only then from Simkl. A title that is not anime has no
 * ids, which the anime sources read as "not for me".
 */
async function resolveAnimeSourceIds({ imdbId, contentId, videoId, season }) {
  const direct = parseAnimeId(contentId) || parseAnimeId(videoId);
  if (!direct && !normalizeImdbId(imdbId)) return null;
  try {
    return await animeIdResolver.resolveAnimeIds({
      imdbId: normalizeImdbId(imdbId),
      contentId,
      videoId,
      season
    });
  } catch {
    return null;
  }
}

async function resolveEpisodeNumber(animeIds, season, episode) {
  if (!animeIds?.simklId) return episode;
  try {
    const resolved = await animeIdResolver.resolveAnimeEpisode({
      simklId: animeIds.simklId,
      season,
      episode
    });
    return Number.isFinite(Number(resolved)) && Number(resolved) > 0 ? Number(resolved) : episode;
  } catch {
    return episode;
  }
}

export const skipIntroRepository = {
  /**
   * Intervals for one episode. `options.chapterIntervals` is what the probed file
   * says about its own chapters; the player passes them in because only the player
   * knows which stream is playing and only the probe knows its chapters.
   */
  async getSkipIntervals(imdbId, season, episode, options = {}) {
    const normalizedImdbId = normalizeImdbId(imdbId);
    const seasonNumber = Number(season || 0);
    const episodeNumber = Number(episode || 0);
    const chapterIntervals = Array.isArray(options.chapterIntervals)
      ? options.chapterIntervals
      : [];
    if (seasonNumber <= 0 || episodeNumber <= 0) return [];
    const hasAnimeId = Boolean(parseAnimeId(options.contentId) || parseAnimeId(options.videoId));
    // Nothing to ask about and nothing local to offer: do not spend a request.
    // A `mal:`/`anilist:` content id counts as something to ask about even when the
    // add-on published no IMDb id, which is normal for anime add-ons.
    if (!normalizedImdbId && !chapterIntervals.length && !hasAnimeId) return [];

    const cacheKey = `${normalizedImdbId || "noimdb"}:${seasonNumber}:${episodeNumber}:${String(options.contentId || "")}:${chapterSignature(chapterIntervals)}:${animeFingerprint()}`;
    const cached = readCache(cacheKey);
    if (cached) return cached;

    // IntroDB does not depend on the anime ids, so it runs alongside them.
    const introDbPromise = fetchIntroDbEpisode(normalizedImdbId, seasonNumber, episodeNumber);
    const [animeIds, introDb] = await Promise.all([
      resolveAnimeSourceIds({
        imdbId: normalizedImdbId,
        contentId: options.contentId,
        videoId: options.videoId,
        season: seasonNumber
      }),
      introDbPromise
    ]);
    const animeEpisode = await resolveEpisodeNumber(animeIds, seasonNumber, episodeNumber);
    const [aniSkip, animeSkip] = await Promise.all([
      animeIds?.mal
        ? getAniSkipIntervals({
            malId: animeIds.mal,
            episode: animeEpisode,
            durationSeconds: options.durationSeconds
          })
        : [],
      animeIds?.anilist
        ? getAnimeSkipIntervals({
            anilistId: animeIds.anilist,
            episode: animeEpisode,
            season: seasonNumber,
            durationSeconds: options.durationSeconds
          })
        : []
    ]);
    const intervals = clampIntervals(
      mergeSkipIntervalsByPriority([introDb.intervals, chapterIntervals, aniSkip, animeSkip]),
      options.durationSeconds
    );
    // A failed IntroDB request is not an answer: cache the local sources only
    // implicitly by not caching at all, so the next attempt tries again.
    if (introDb.ok) writeCache(cacheKey, intervals);
    return intervals;
  },

  /**
   * Films have no season or episode, so they get credits and a possible
   * post-credits scene instead. Chapters are still first-class: a local file may
   * name them while IntroDB has nothing.
   */
  async getMovieSkipIntervals({
    imdbId = "",
    contentId = "",
    videoId = "",
    chapterIntervals = [],
    durationSeconds = 0
  } = {}) {
    const normalizedImdbId = [imdbId, contentId, videoId].map(normalizeImdbId).find(Boolean) || "";
    const cacheKey = `movie:${normalizedImdbId || "noimdb"}:${chapterSignature(chapterIntervals)}:${Math.round(Number(durationSeconds) || 0)}`;
    const cached = readCache(cacheKey);
    if (cached) return cached;

    let introDbIntervals = [];
    let answered = true;
    if (normalizedImdbId) {
      const baseUrl = resolveBaseUrl(INTRODB_API_URL);
      if (baseUrl) {
        const url = new URL("segments", baseUrl);
        url.searchParams.set("imdb_id", normalizedImdbId);
        url.searchParams.set("is_movie", "true");
        const result = await fetchJson(url.toString());
        if (result.ok) {
          introDbIntervals = mapIntroDbSegmentsToSkipIntervals(result.data || {}, {
            isMovie: true
          });
        } else {
          answered = false;
          console.warn(`skip intro: movie request failed (${result.reason})`);
        }
      }
    }
    const intervals = clampIntervals(
      mergeSkipIntervalsByPriority([introDbIntervals, chapterIntervals]),
      durationSeconds
    );
    if (answered) writeCache(cacheKey, intervals);
    return intervals;
  }
};

export function clearSkipIntroCache() {
  CACHE.clear();
}
