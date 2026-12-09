import { SIMKL_API_URL, SIMKL_APP_NAME, SIMKL_CLIENT_ID } from "../../config.js";

// Anime-specific ids live behind Simkl, not behind the add-on. The player knows an
// IMDb id, a content id and sometimes a `mal:`/`anilist:` id from the addon; AniSkip
// needs MAL and Anime-Skip needs AniList, so this resolves one into the others.
// Everything is best-effort: an unresolved title simply means "do not ask the anime
// sources", never an error and never a retry storm.
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_LIMIT = 200;
const APP_VERSION = "1.0.0";
const REQUEST_TIMEOUT_MS = 3500;

const idsCache = new Map();
const detailsCache = new Map();
const seasonsCache = new Map();
const episodesCache = new Map();

function cacheSet(cache, key, value) {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

function cacheGet(cache, key) {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return entry.value;
}

async function requestJson(url, options, fetchImpl) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  try {
    const response = await fetchImpl(url, {
      method: options?.method || "GET",
      headers: options?.headers,
      body: options?.body,
      mode: "cors",
      cache: "no-store",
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

function simklParams(clientId) {
  const params = new URLSearchParams();
  params.set("client_id", clientId);
  params.set("app-name", SIMKL_APP_NAME || "nuvio");
  params.set("app-version", APP_VERSION);
  return params.toString();
}

// `mal:1234`, `anilist:9876` and `kitsu:55` are the shapes add-ons already publish.
export function parseAnimeId(value) {
  const match = String(value || "")
    .trim()
    .match(/^(mal|anilist|kitsu):(\d+)/i);
  return match ? { service: match[1].toLowerCase(), id: match[2] } : null;
}

function idsFromDetails(details) {
  const ids = details?.ids || {};
  const pick = (key) => {
    const value = String(ids[key] ?? "").trim();
    return value || null;
  };
  return { mal: pick("mal"), anilist: pick("anilist"), kitsu: pick("kitsu"), imdb: pick("imdb") };
}

function directIds(direct) {
  return {
    simklId: null,
    mal: direct.service === "mal" ? direct.id : null,
    anilist: direct.service === "anilist" ? direct.id : null,
    kitsu: direct.service === "kitsu" ? direct.id : null,
    imdb: null
  };
}

export const animeIdResolver = {
  /**
   * Anime ids for a show, preferring the id the add-on already gave us and asking
   * Simkl only for what is missing. Returns null when the title is not anime or
   * nothing could be resolved, which the caller reads as "do not call AniSkip".
   */
  async resolveAnimeIds(
    { imdbId = "", contentId = "", videoId = "", season = null } = {},
    { fetchImpl = fetch, clientId = SIMKL_CLIENT_ID } = {}
  ) {
    const direct = parseAnimeId(contentId) || parseAnimeId(videoId);
    const normalizedImdb = /^tt\d+$/i.test(String(imdbId || "").trim())
      ? String(imdbId).trim()
      : "";
    if (direct) {
      if (!clientId) return { ...directIds(direct), imdb: normalizedImdb };
      const found = await this.searchSimkl(
        { service: direct.service, id: direct.id },
        { fetchImpl, clientId }
      );
      if (!found?.simklId || found.type !== "anime")
        return { ...directIds(direct), imdb: normalizedImdb };
      return this.resolveSimklEntry(found.simklId, season, { fetchImpl, clientId });
    }
    if (!normalizedImdb || !clientId) return null;
    const found = await this.searchSimkl(
      { service: "imdb", id: normalizedImdb },
      { fetchImpl, clientId }
    );
    if (!found?.simklId || found.type !== "anime") return null;
    return this.resolveSimklEntry(found.simklId, season, { fetchImpl, clientId });
  },

  async searchSimkl({ service, id }, { fetchImpl, clientId }) {
    if (!clientId || !service || !id) return null;
    const key = `${service}:${id}`;
    const cached = cacheGet(idsCache, key);
    if (cached !== undefined) return cached;
    const payload = await requestJson(
      `${SIMKL_API_URL}/search/id?${service}=${encodeURIComponent(id)}&${simklParams(clientId)}`,
      {},
      fetchImpl
    );
    const results = Array.isArray(payload) ? payload : [];
    const entry = results.find((item) => item?.type === "anime") || results[0] || null;
    const value = entry
      ? { simklId: Number(entry.ids?.simkl) || null, type: String(entry.type || "").toLowerCase() }
      : null;
    cacheSet(idsCache, key, value);
    return value;
  },

  async simklDetails(simklId, { fetchImpl, clientId }) {
    const id = Number(simklId);
    if (!Number.isFinite(id) || id <= 0) return null;
    const cached = cacheGet(detailsCache, id);
    if (cached !== undefined) return cached;
    const payload = await requestJson(
      `${SIMKL_API_URL}/anime/${id}?extended=full&${simklParams(clientId)}`,
      {},
      fetchImpl
    );
    const value = payload && typeof payload === "object" ? payload : null;
    cacheSet(detailsCache, id, value);
    return value;
  },

  async simklSeasonSibling(simklId, season, { fetchImpl, clientId }) {
    const id = Number(simklId);
    const seasonNumber = Number(season);
    if (!Number.isFinite(id) || id <= 0 || !Number.isFinite(seasonNumber) || seasonNumber <= 1)
      return null;
    const key = `${id}:${seasonNumber}`;
    const cached = cacheGet(seasonsCache, key);
    if (cached !== undefined) return cached;
    const payload = await requestJson(
      `${SIMKL_API_URL}/anime/${id}?extended=full_anime_seasons&${simklParams(clientId)}`,
      {},
      fetchImpl
    );
    const seasons = Array.isArray(payload?.mapped_tvdb_seasons) ? payload.mapped_tvdb_seasons : [];
    const match = seasons.find((entry) => Number(entry?.tvdb_season) === seasonNumber);
    const sibling = Number(match?.simkl_id) || null;
    cacheSet(seasonsCache, key, sibling);
    return sibling;
  },

  /**
   * A multi-season anime can be split across Simkl entries. Prefer the entry that
   * matches the requested season so AniSkip is asked about the right cour.
   */
  async resolveSimklEntry(simklId, season = null, { fetchImpl, clientId } = {}) {
    let resolvedId = Number(simklId) || null;
    let details = await this.simklDetails(resolvedId, { fetchImpl, clientId });
    if (!details) return null;
    const detailsSeason = Number(details.season);
    const requestedSeason = Number(season);
    if (
      Number.isFinite(requestedSeason) &&
      requestedSeason > 1 &&
      (!Number.isFinite(detailsSeason) || detailsSeason !== requestedSeason)
    ) {
      const siblingId = await this.simklSeasonSibling(resolvedId, requestedSeason, {
        fetchImpl,
        clientId
      });
      if (siblingId && siblingId !== resolvedId) {
        const siblingDetails = await this.simklDetails(siblingId, { fetchImpl, clientId });
        if (siblingDetails) {
          details = siblingDetails;
          resolvedId = siblingId;
        }
      }
    }
    return { simklId: resolvedId, ...idsFromDetails(details) };
  },

  // Anime-Skip and AniSkip count episodes inside the anime, which is not always
  // the season/episode the add-on used. Simkl maps the difference.
  async resolveAnimeEpisode(
    { simklId = null, season = null, episode = null } = {},
    { fetchImpl = fetch, clientId = SIMKL_CLIENT_ID } = {}
  ) {
    const requestedEpisode = Number(episode);
    const requestedSeason = Number(season);
    const id = Number(simklId);
    if (
      !Number.isFinite(id) ||
      id <= 0 ||
      !Number.isFinite(requestedEpisode) ||
      requestedEpisode <= 0 ||
      !Number.isFinite(requestedSeason) ||
      requestedSeason <= 0 ||
      !clientId
    )
      return Number.isFinite(requestedEpisode) && requestedEpisode > 0 ? requestedEpisode : null;
    const cached = cacheGet(episodesCache, id);
    let episodes = cached;
    if (episodes === undefined) {
      const payload = await requestJson(
        `${SIMKL_API_URL}/anime/episodes/${id}?${simklParams(clientId)}`,
        {},
        fetchImpl
      );
      episodes = Array.isArray(payload) ? payload : [];
      cacheSet(episodesCache, id, episodes);
    }
    const match = (episodes || []).find(
      (entry) =>
        Number(entry?.tvdb?.season) === requestedSeason &&
        Number(entry?.tvdb?.episode) === requestedEpisode
    );
    const resolved = Number(match?.episode);
    return Number.isFinite(resolved) && resolved > 0 ? resolved : requestedEpisode;
  },

  clearCache() {
    idsCache.clear();
    detailsCache.clear();
    seasonsCache.clear();
    episodesCache.clear();
  }
};
