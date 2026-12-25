import {
  getEffectiveTmdbApiKey,
  normalizeTmdbLanguageCode,
  TmdbSettingsStore
} from "../../data/local/tmdbSettingsStore.js";

const TMDB_BASE_URL = "https://api.themoviedb.org/3";
const TMDB_SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const TMDB_SEARCH_CACHE_MAX_ENTRIES = 40;
const tmdbSearchCache = new Map();

export function isTmdbSearchAvailable() {
  const settings = TmdbSettingsStore.get();
  return Boolean(
    settings.enabled && settings.searchSuggestions !== false && getEffectiveTmdbApiKey()
  );
}

function tmdbPosterUrl(path) {
  const raw = String(path || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://image.tmdb.org/t/p/w185${raw.startsWith("/") ? raw : `/${raw}`}`;
}

function normalizeTmdbSearchItem(item) {
  if (!item || (item.media_type !== "movie" && item.media_type !== "tv")) {
    return null;
  }
  const type = item.media_type;
  const date = type === "tv" ? item.first_air_date : item.release_date;
  const yearMatch = /^(\d{4})/.exec(String(date || ""));
  return {
    id: String(item.id || ""),
    type,
    title: String(
      type === "tv"
        ? item.name || item.original_name || ""
        : item.title || item.original_title || ""
    ).trim(),
    year: yearMatch ? yearMatch[1] : "",
    poster: tmdbPosterUrl(item.poster_path)
  };
}

function getContentType(type) {
  const normalized = String(type || "").toLowerCase();
  if (normalized === "series" || normalized === "tv" || normalized === "show") {
    return "tv";
  }
  return "movie";
}

export const TmdbService = {
  async searchTitles(query, { signal, limit = 6 } = {}) {
    const settings = TmdbSettingsStore.get();
    const apiKey = getEffectiveTmdbApiKey();
    const normalizedQuery = String(query || "").trim();
    if (
      !settings.enabled ||
      settings.searchSuggestions === false ||
      !apiKey ||
      normalizedQuery.length < 2
    ) {
      return [];
    }
    const language = normalizeTmdbLanguageCode(settings.language);
    const cacheKey = `${language}\u0000${normalizedQuery.toLowerCase()}`;
    const cached = tmdbSearchCache.get(cacheKey);
    if (cached && Date.now() - cached.at < TMDB_SEARCH_CACHE_TTL_MS) {
      return cached.items.slice(0, limit);
    }
    const params = new URLSearchParams({
      api_key: apiKey,
      query: normalizedQuery,
      language,
      include_adult: "false",
      page: "1"
    });
    const response = await fetch(`${TMDB_BASE_URL}/search/multi?${params}`, { signal });
    if (!response.ok) return [];
    const data = await response.json();
    const items = (Array.isArray(data?.results) ? data.results : [])
      .map(normalizeTmdbSearchItem)
      .filter((item) => item?.title);
    tmdbSearchCache.set(cacheKey, { at: Date.now(), items });
    while (tmdbSearchCache.size > TMDB_SEARCH_CACHE_MAX_ENTRIES) {
      tmdbSearchCache.delete(tmdbSearchCache.keys().next().value);
    }
    return items.slice(0, limit);
  },

  async getOriginalLanguage({ tmdbId, imdbId, itemType, signal }) {
    const apiKey = getEffectiveTmdbApiKey();
    if (!TmdbSettingsStore.get().enabled || !apiKey || (!tmdbId && !imdbId)) return null;
    const id = tmdbId || (await this.ensureTmdbId(imdbId, itemType, { signal }));
    if (!/^\d+$/.test(String(id || ""))) return null;
    const url = `${TMDB_BASE_URL}/${getContentType(itemType)}/${id}?api_key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, { signal });
    return response.ok ? (await response.json()).original_language || null : null;
  },

  async ensureTmdbId(id, type = "movie", options = {}) {
    const settings = TmdbSettingsStore.get();
    const requireEnabled = options?.requireEnabled !== false;
    const apiKey = getEffectiveTmdbApiKey();
    if (requireEnabled && !settings.enabled) {
      return null;
    }

    const rawId = String(id || "").trim();
    if (!rawId) {
      return null;
    }

    const idPart = rawId
      .replace(/^tmdb:/i, "")
      .replace(/^movie:/i, "")
      .replace(/^series:/i, "")
      .trim();
    const normalizedIdPart = idPart.split(":")[0]?.split("/")[0]?.trim() || "";

    if (/^\d+$/.test(normalizedIdPart)) {
      return normalizedIdPart;
    }

    const tvdb = /^tvdb:(\d+)(?::|$)/i.exec(rawId)?.[1];
    if ((!tvdb && !/^tt\d+$/i.test(normalizedIdPart)) || !apiKey) {
      return null;
    }

    const contentType = getContentType(type);
    const url = `${TMDB_BASE_URL}/find/${encodeURIComponent(tvdb || normalizedIdPart)}?external_source=${tvdb ? "tvdb_id" : "imdb_id"}&api_key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, { signal: options.signal });
    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    const list = contentType === "tv" ? data.tv_results : data.movie_results;
    const first = Array.isArray(list) ? list[0] : null;
    if (!first?.id) {
      return null;
    }

    return String(first.id);
  },

  async tmdbToImdb(tmdbId, type = "movie") {
    return (await TmdbService.externalIds(tmdbId, type))?.imdbId || null;
  },

  async externalIds(tmdbId, type = "movie", { signal } = {}) {
    const apiKey = getEffectiveTmdbApiKey();
    const numericId = String(tmdbId || "").trim();
    if (!apiKey || !/^\d+$/.test(numericId)) {
      return null;
    }

    const contentType = getContentType(type);
    const url = `${TMDB_BASE_URL}/${contentType}/${encodeURIComponent(numericId)}/external_ids?api_key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, { signal });
    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    const imdbId = String(data?.imdb_id || "").trim();
    const tvdbId = String(data?.tvdb_id || "").trim();
    return {
      imdbId: /^tt\d+$/i.test(imdbId) ? imdbId : null,
      tvdbId: /^\d+$/.test(tvdbId) ? tvdbId : null
    };
  }
};
