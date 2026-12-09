import { ANIME_SKIP_API_URL } from "../../config.js";
import { bestAnimeSkipIntervals } from "../../core/player/skipIntervals.js";
import { AnimeSkipSettingsStore } from "../local/animeSkipSettingsStore.js";

// Anime-Skip is a GraphQL API keyed by AniList id and gated by the user's own
// client id. Only the show lookup is cached; episodes are cached per show because
// the community may add entries while the app is open.
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_LIMIT = 100;
const REQUEST_TIMEOUT_MS = 3500;

const showIdCache = new Map();
const episodesCache = new Map();

function normalizeBaseUrl(value = "") {
  const normalized = String(value || "").trim();
  if (!normalized) return "";
  return normalized.endsWith("/") ? normalized : `${normalized}/`;
}

function readCache(cache, key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function writeCache(cache, key, value) {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function graphql(query, { baseUrl, clientId, fetchImpl }) {
  const base = normalizeBaseUrl(baseUrl);
  if (!base) return null;
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  try {
    const headers = { "Content-Type": "application/json" };
    // The client id is a user credential: send it only when the profile saved one.
    if (clientId) headers["X-Client-ID"] = clientId;
    const response = await fetchImpl(new URL("graphql", base).toString(), {
      method: "POST",
      mode: "cors",
      cache: "no-store",
      headers,
      body: JSON.stringify({ query }),
      ...(controller?.signal ? { signal: controller.signal } : {})
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function clampIntervals(intervals, durationSeconds) {
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration <= 0) return intervals;
  return intervals
    .map((interval) => ({ ...interval, endTime: Math.min(interval.endTime, duration) }))
    .filter((interval) => interval.startTime < duration && interval.endTime > interval.startTime);
}

async function findShowIds(anilistId, options) {
  const key = String(anilistId);
  const cached = readCache(showIdCache, key);
  if (cached) return cached;
  const payload = await graphql(
    `{ findShowsByExternalId(service: ANILIST, serviceId: "${key}") { id } }`,
    options
  );
  const ids = (payload?.data?.findShowsByExternalId || [])
    .map((show) => String(show?.id || "").trim())
    .filter(Boolean);
  writeCache(showIdCache, key, ids);
  return ids;
}

async function findEpisodes(showId, options) {
  const key = String(showId);
  const cached = readCache(episodesCache, key);
  if (cached) return cached;
  const payload = await graphql(
    `{ findEpisodesByShowId(showId: "${key}") { season number baseDuration timestamps { at type { name } } } }`,
    options
  );
  const episodes = Array.isArray(payload?.data?.findEpisodesByShowId)
    ? payload.data.findEpisodesByShowId
    : [];
  writeCache(episodesCache, key, episodes);
  return episodes;
}

/**
 * Timestamps for one episode from the best community entry. Returns [] when the
 * profile has the integration off, nothing is known, or the request fails: a
 * missing anime source must never stall or break playback.
 */
export async function getAnimeSkipIntervals(
  { anilistId = "", episode = 0, season = null, durationSeconds = 0 } = {},
  { fetchImpl = fetch, settings = null, baseUrl = ANIME_SKIP_API_URL } = {}
) {
  const resolvedSettings = settings || AnimeSkipSettingsStore.get();
  if (!resolvedSettings?.enabled) return [];
  const id = String(anilistId || "").trim();
  const episodeNumber = Number(episode);
  if (!/^[1-9]\d*$/.test(id) || !Number.isFinite(episodeNumber) || episodeNumber <= 0) return [];
  const options = {
    baseUrl,
    clientId: String(resolvedSettings.clientId || "").trim(),
    fetchImpl
  };
  const showIds = await findShowIds(id, options);
  for (const showId of showIds) {
    const episodes = await findEpisodes(showId, options);
    if (!episodes.length) continue;
    const matching = episodes.filter(
      (entry) =>
        Number(entry?.number) === episodeNumber &&
        (season == null || Number(entry?.season) === Number(season))
    );
    // Season numbering can differ between the add-on and Anime-Skip; prefer the
    // matching season but still use the unfiltered pool when it is empty.
    const pool = matching.length
      ? matching
      : episodes.filter((entry) => Number(entry?.number) === episodeNumber);
    const chosen = bestAnimeSkipIntervals(pool);
    if (chosen.length) return clampIntervals(chosen, durationSeconds);
  }
  return [];
}

export function clearAnimeSkipCache() {
  showIdCache.clear();
  episodesCache.clear();
}
