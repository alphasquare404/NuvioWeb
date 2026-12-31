import {
  getEffectiveTmdbApiKey,
  normalizeTmdbLanguageCode,
  TmdbSettingsStore
} from "../../data/local/tmdbSettingsStore.js";
import { TmdbService } from "./tmdbService.js";

const TMDB_BASE_URL = "https://api.themoviedb.org/3";
const SERIES_FINALE_REQUEST_TIMEOUT_MS = 8000;
const TMDB_IMAGE_SIZES = {
  poster: "w342",
  // A portrait hero fills a phone screen with this one image, so it needs more
  // than the width a poster card is given.
  posterHero: "w780",
  // Match Android TV: hero backdrops need enough source pixels for a 1080p TV.
  backdrop: "w1280",
  logo: "w300",
  // Match Android TV: episode cards are wider than 300px on the TV layout.
  still: "w500"
};
const TMDB_TRAILER_FALLBACK_LANGUAGE = "en-US";

function resolveType(contentType) {
  const normalized = String(contentType || "").toLowerCase();
  if (normalized === "series" || normalized === "tv" || normalized === "show") {
    return "tv";
  }
  return "movie";
}

function toImageUrl(path, kind = "backdrop") {
  if (!path) {
    return null;
  }
  const normalizedPath = String(path);
  if (/^https?:\/\//i.test(normalizedPath)) {
    return normalizedPath;
  }
  const size = TMDB_IMAGE_SIZES[kind] || kind;
  return `https://image.tmdb.org/t/p/${size}${normalizedPath}`;
}

function normalizeTmdbArtworkLanguage(language = "") {
  const normalized = normalizeTmdbLanguageCode(language);
  const [rawLanguage = "en", rawRegion = ""] = normalized.split("-", 2);
  const languageCode = rawLanguage.toLowerCase() || "en";
  const regionCode =
    rawRegion.length === 2
      ? rawRegion.toUpperCase()
      : languageCode === "pt"
        ? "PT"
        : languageCode === "es"
          ? "ES"
          : "";
  return {
    locale: regionCode ? `${languageCode}-${regionCode}` : languageCode,
    languageCode,
    regionCode
  };
}

function buildTmdbImageLanguageFilter(language = "") {
  const { locale, languageCode } = normalizeTmdbArtworkLanguage(language);
  return [...new Set([languageCode, locale, "en", "null"])].join(",");
}

/**
 * The best image in a list that carries no language at all.
 *
 * TMDB marks artwork with the language of the text printed on it; an entry with
 * no language is the clean plate, with no title across it. The request already
 * asks for those (`include_image_language` ends in `null`), so this is a choice
 * among images that have already arrived rather than another round trip.
 */
export function selectTextlessImagePath(images = []) {
  const textless = (Array.isArray(images) ? images : []).filter(
    (image) => image?.file_path && !String(image?.iso_639_1 || "").trim()
  );
  if (!textless.length) {
    return null;
  }
  // Votes first, size as the tie-break: a well-rated plate is a better picture
  // than a large one nobody chose.
  const ranked = textless
    .map((image, index) => ({
      image,
      index,
      votes: Number(image?.vote_average || 0),
      width: Number(image?.width || 0)
    }))
    .sort((a, b) => b.votes - a.votes || b.width - a.width || a.index - b.index);
  return ranked[0].image.file_path;
}

function selectBestLocalizedLogoPath(logos = [], language = "") {
  const { languageCode, regionCode } = normalizeTmdbArtworkLanguage(language);
  const ranked = (Array.isArray(logos) ? logos : [])
    .map((logo, index) => {
      const logoLanguage = String(logo?.iso_639_1 || "").toLowerCase();
      const logoRegion = String(logo?.iso_3166_1 || "").toUpperCase();
      let priority = -1;
      if (logoLanguage === languageCode && regionCode && logoRegion === regionCode) {
        priority = 5;
      } else if (logoLanguage === languageCode && !logoRegion) {
        priority = 4;
      } else if (logoLanguage === languageCode) {
        priority = 3;
      } else if (logoLanguage === "en") {
        priority = 2;
      } else if (!logoLanguage) {
        priority = 1;
      }
      return {
        logo,
        index,
        priority,
        voteAverage: Number(logo?.vote_average || 0)
      };
    })
    // Never select artwork explicitly tagged with an unrelated language.
    .filter((entry) => entry.priority >= 0 && entry.logo?.file_path)
    .sort(
      (left, right) =>
        right.priority - left.priority ||
        right.voteAverage - left.voteAverage ||
        left.index - right.index
    );
  return ranked[0]?.logo?.file_path || null;
}

function normalizeTmdbTrailerLanguage(language = "") {
  const normalized = String(language || "")
    .trim()
    .replace(/_/g, "-");
  if (!normalized) {
    return TMDB_TRAILER_FALLBACK_LANGUAGE;
  }
  if (normalized.includes("-")) {
    const [locale, region] = normalized.split("-", 2);
    return region ? `${locale.toLowerCase()}-${region.toUpperCase()}` : locale.toLowerCase();
  }
  if (normalized.toLowerCase() === "en") {
    return TMDB_TRAILER_FALLBACK_LANGUAGE;
  }
  return normalized.toLowerCase();
}

function videoTypePriority(type = "") {
  const normalized = String(type || "")
    .trim()
    .toLowerCase();
  if (normalized === "trailer") return 0;
  if (normalized === "teaser") return 1;
  return 2;
}

function parsePublishedAtEpoch(value = "") {
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : Number.MIN_SAFE_INTEGER;
}

function rankTmdbVideoCandidates(results = []) {
  return (Array.isArray(results) ? results : [])
    .filter((entry) => String(entry?.site || "").toLowerCase() === "youtube")
    .filter((entry) => Boolean(String(entry?.key || "").trim()))
    .filter((entry) => {
      const normalizedType = String(entry?.type || "")
        .trim()
        .toLowerCase();
      return normalizedType === "trailer" || normalizedType === "teaser";
    })
    .sort((left, right) => {
      const typeDiff = videoTypePriority(left?.type) - videoTypePriority(right?.type);
      if (typeDiff !== 0) return typeDiff;
      const officialDiff = Number(Boolean(right?.official)) - Number(Boolean(left?.official));
      if (officialDiff !== 0) return officialDiff;
      const sizeDiff = Number(right?.size || 0) - Number(left?.size || 0);
      if (sizeDiff !== 0) return sizeDiff;
      return parsePublishedAtEpoch(right?.published_at) - parsePublishedAtEpoch(left?.published_at);
    });
}

async function fetchTmdbVideos({ type, tmdbId, apiKey, language }) {
  const url = `${TMDB_BASE_URL}/${type}/${encodeURIComponent(String(tmdbId))}/videos?api_key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(language)}`;
  const response = await fetch(url);
  if (!response.ok) {
    return [];
  }
  const data = await response.json();
  return Array.isArray(data?.results) ? data.results : [];
}

async function resolveTrailerCandidates({ type, tmdbId, apiKey, language, initialResults = [] }) {
  const preferredLanguage = normalizeTmdbTrailerLanguage(language);
  const preferred = rankTmdbVideoCandidates(initialResults);
  if (preferred.length || preferredLanguage === TMDB_TRAILER_FALLBACK_LANGUAGE) {
    return preferred;
  }
  const fallback = await fetchTmdbVideos({
    type,
    tmdbId,
    apiKey,
    language: TMDB_TRAILER_FALLBACK_LANGUAGE
  });
  return rankTmdbVideoCandidates(fallback);
}

function mapTrailerCandidates(items = []) {
  return (Array.isArray(items) ? items : [])
    .map((entry) => {
      const key = String(entry?.key || "").trim();
      return {
        ytId: key,
        youtubeId: key,
        source: key ? `https://www.youtube.com/watch?v=${key}` : "",
        type: entry?.type || "Trailer",
        name: entry?.name || "Trailer",
        official: Boolean(entry?.official),
        publishedAt: entry?.published_at || "",
        size: Number(entry?.size || 0) || 0
      };
    })
    .filter((entry) => entry.ytId);
}

function mapCompanies(items = []) {
  return (Array.isArray(items) ? items : [])
    .map((company) => ({
      name: company?.name || "",
      logo: toImageUrl(company?.logo_path || company?.logo || null, "logo")
    }))
    .filter((company) => company.name || company.logo);
}

function selectAgeRating(data = {}, type = "movie") {
  if (type === "tv") {
    const ratings = Array.isArray(data?.content_ratings?.results)
      ? data.content_ratings.results
      : [];
    const preferred =
      ratings.find((item) => String(item?.iso_3166_1 || "").toUpperCase() === "US") ||
      ratings.find((item) => String(item?.rating || "").trim());
    return String(preferred?.rating || "").trim() || null;
  }
  const releases = Array.isArray(data?.release_dates?.results) ? data.release_dates.results : [];
  const preferred =
    releases.find((item) => String(item?.iso_3166_1 || "").toUpperCase() === "US") ||
    releases.find((item) => Array.isArray(item?.release_dates) && item.release_dates.length);
  const certification = (Array.isArray(preferred?.release_dates) ? preferred.release_dates : [])
    .map((entry) => String(entry?.certification || "").trim())
    .find(Boolean);
  return certification || null;
}

export const TmdbMetadataService = {
  async fetchSeriesFinale({ tmdbId, imdbId } = {}) {
    const apiKey = getEffectiveTmdbApiKey();
    if (!TmdbSettingsStore.get().enabled || !apiKey) return null;

    const id = /^(?:tmdb:)?([1-9]\d*)$/i.exec(String(tmdbId || "").trim())?.[1];
    const imdb = /^tt\d+$/i.test(String(imdbId || "").trim()) ? String(imdbId).trim() : "";
    if (!id && !imdb) return null;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SERIES_FINALE_REQUEST_TIMEOUT_MS);
    try {
      const resolvedId =
        id || (await TmdbService.ensureTmdbId(imdb, "series", { signal: controller.signal }));
      if (!/^[1-9]\d*$/.test(String(resolvedId || ""))) return null;

      const url = `${TMDB_BASE_URL}/tv/${encodeURIComponent(resolvedId)}?api_key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return null;

      const data = await response.json();
      const status = String(data?.status || "")
        .trim()
        .toLowerCase();
      const season = Number(data?.last_episode_to_air?.season_number);
      const episode = Number(data?.last_episode_to_air?.episode_number);
      if (
        !["ended", "canceled"].includes(status) ||
        !Number.isInteger(season) ||
        season <= 0 ||
        !Number.isInteger(episode) ||
        episode <= 0
      )
        return null;

      return {
        status: status === "ended" ? "Ended" : "Canceled",
        last_episode_to_air: { season_number: season, episode_number: episode }
      };
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  },

  async fetchEnrichment({ tmdbId, contentType, language = null } = {}) {
    const settings = TmdbSettingsStore.get();
    const apiKey = getEffectiveTmdbApiKey();
    if (!settings.enabled || !apiKey || !tmdbId) {
      return null;
    }

    const type = resolveType(contentType);
    const lang = normalizeTmdbLanguageCode(language || settings.language);
    const imageLanguages = buildTmdbImageLanguageFilter(lang);
    const params = `api_key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}&append_to_response=images,credits,release_dates,content_ratings,videos,external_ids&include_image_language=${encodeURIComponent(imageLanguages)}`;
    const url = `${TMDB_BASE_URL}/${type}/${encodeURIComponent(String(tmdbId))}?${params}`;

    const response = await fetch(url);
    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    const logoPath = selectBestLocalizedLogoPath(data?.images?.logos, lang);
    const releaseYear =
      type === "tv"
        ? String(data.first_air_date || "").slice(0, 4)
        : String(data.release_date || "").slice(0, 4);
    const companies = mapCompanies(data?.production_companies);
    const networks = mapCompanies(data?.networks);
    const spokenLanguage = Array.isArray(data?.spoken_languages) ? data.spoken_languages[0] : null;
    const countryValue =
      Array.isArray(data?.origin_country) && data.origin_country.length
        ? data.origin_country.join(", ")
        : Array.isArray(data?.production_countries)
          ? data.production_countries
              .map((item) => item?.iso_3166_1 || item?.name || "")
              .filter(Boolean)
              .join(", ")
          : "";
    const runtimeValue =
      type === "tv"
        ? Number((Array.isArray(data?.episode_run_time) ? data.episode_run_time[0] : 0) || 0)
        : Number(data?.runtime || 0);
    const trailerCandidates = await resolveTrailerCandidates({
      type,
      tmdbId,
      apiKey,
      language: lang,
      initialResults: Array.isArray(data?.videos?.results) ? data.videos.results : []
    });
    const trailers = mapTrailerCandidates(trailerCandidates);

    return {
      localizedTitle: data.title || data.name || null,
      description: data.overview || null,
      backdrop: toImageUrl(data.backdrop_path, "backdrop"),
      poster: toImageUrl(data.poster_path, "poster"),
      // The plates, kept beside the ordinary artwork rather than replacing it:
      // a hero that fills the screen wants no title printed across it, while a
      // card in a row still wants the poster the addon chose. Either can be
      // absent -- plenty of titles have no textless image at all.
      textlessBackdrop: toImageUrl(selectTextlessImagePath(data?.images?.backdrops), "backdrop"),
      textlessPoster: toImageUrl(selectTextlessImagePath(data?.images?.posters), "posterHero"),
      logo: toImageUrl(logoPath, "logo"),
      genres: Array.isArray(data.genres)
        ? data.genres.map((genre) => genre.name).filter(Boolean)
        : [],
      rating: typeof data.vote_average === "number" ? data.vote_average : null,
      releaseInfo: releaseYear || null,
      released: type === "tv" ? data.first_air_date || null : data.release_date || null,
      runtime: Number.isFinite(runtimeValue) && runtimeValue > 0 ? `${runtimeValue} min` : null,
      status: data?.status || null,
      ageRating: selectAgeRating(data, type),
      country: countryValue || null,
      language: spokenLanguage?.iso_639_1 || spokenLanguage?.english_name || null,
      originalLanguage: data?.original_language || null,
      imdbId: data?.external_ids?.imdb_id || null,
      credits: data.credits || null,
      companies,
      productionCompanies: companies,
      networks,
      trailers,
      trailerYtIds: trailers.map((entry) => entry.ytId).filter(Boolean),
      collectionId: data?.belongs_to_collection?.id ? String(data.belongs_to_collection.id) : null,
      collectionName: data?.belongs_to_collection?.name || null
    };
  },

  async fetchSeasonRatings({ tmdbId, seasonNumber, language = null } = {}) {
    const settings = TmdbSettingsStore.get();
    const apiKey = getEffectiveTmdbApiKey();
    if (!settings.enabled || !apiKey || !tmdbId || !Number.isFinite(Number(seasonNumber))) {
      return [];
    }

    const lang = normalizeTmdbLanguageCode(language || settings.language);
    const url = `${TMDB_BASE_URL}/tv/${encodeURIComponent(String(tmdbId))}/season/${encodeURIComponent(String(seasonNumber))}?api_key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}`;
    const response = await fetch(url);
    if (!response.ok) {
      return [];
    }
    const data = await response.json();
    const episodes = Array.isArray(data?.episodes) ? data.episodes : [];
    return episodes
      .map((episode) => ({
        episode: Number(episode?.episode_number || 0),
        rating:
          typeof episode?.vote_average === "number" ? Number(episode.vote_average.toFixed(1)) : null
      }))
      .filter((item) => item.episode > 0);
  },

  async fetchEpisodeEnrichment({ tmdbId, seasonNumbers = [], language = null } = {}) {
    const settings = TmdbSettingsStore.get();
    const apiKey = getEffectiveTmdbApiKey();
    if (!settings.enabled || !settings.useEpisodes || !apiKey || !tmdbId) {
      return new Map();
    }

    const lang = normalizeTmdbLanguageCode(language || settings.language);
    const seasons = [
      ...new Set(
        (Array.isArray(seasonNumbers) ? seasonNumbers : [])
          .map((season) => Number(season))
          .filter((season) => Number.isFinite(season) && season >= 0)
      )
    ];
    if (!seasons.length) {
      return new Map();
    }

    const entries = await Promise.all(
      seasons.map(async (seasonNumber) => {
        const url = `${TMDB_BASE_URL}/tv/${encodeURIComponent(String(tmdbId))}/season/${encodeURIComponent(String(seasonNumber))}?api_key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}`;
        const response = await fetch(url);
        if (!response.ok) {
          return [];
        }
        const data = await response.json();
        return (Array.isArray(data?.episodes) ? data.episodes : [])
          .map((episode) => ({
            key: `${seasonNumber}:${Number(episode?.episode_number || 0)}`,
            title: episode?.name || "",
            overview: episode?.overview || "",
            airDate: episode?.air_date || "",
            thumbnail: toImageUrl(episode?.still_path || null, "still"),
            runtime: Number(episode?.runtime || 0) || null
          }))
          .filter((episode) => !episode.key.endsWith(":0"));
      })
    );

    const map = new Map();
    entries.flat().forEach((episode) => {
      map.set(episode.key, episode);
    });
    return map;
  },

  async fetchMovieCollection({ collectionId, language = null } = {}) {
    const settings = TmdbSettingsStore.get();
    const apiKey = getEffectiveTmdbApiKey();
    if (!settings.enabled || !apiKey || !collectionId) {
      return [];
    }

    const lang = normalizeTmdbLanguageCode(language || settings.language);
    const url = `${TMDB_BASE_URL}/collection/${encodeURIComponent(String(collectionId))}?api_key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}`;
    const response = await fetch(url);
    if (!response.ok) {
      return [];
    }
    const data = await response.json();
    return (Array.isArray(data?.parts) ? data.parts : [])
      .map((item) => ({
        id: item?.id ? `tmdb:${String(item.id)}` : "",
        type: "movie",
        name: item?.title || item?.name || "Untitled",
        poster: toImageUrl(item?.poster_path || null, "poster"),
        background: toImageUrl(item?.backdrop_path || null, "backdrop"),
        landscapePoster: toImageUrl(item?.backdrop_path || null, "backdrop"),
        releaseInfo: String(item?.release_date || "").slice(0, 4) || ""
      }))
      .filter((item) => item.id);
  },

  async fetchRecommendations({ tmdbId, contentType, language = null } = {}) {
    const settings = TmdbSettingsStore.get();
    const apiKey = getEffectiveTmdbApiKey();
    if (!settings.enabled || !settings.useMoreLikeThis || !apiKey || !tmdbId) {
      return [];
    }

    const type = resolveType(contentType);
    const lang = normalizeTmdbLanguageCode(language || settings.language);
    const url = `${TMDB_BASE_URL}/${type}/${encodeURIComponent(String(tmdbId))}/recommendations?api_key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}&page=1`;
    const response = await fetch(url);
    if (!response.ok) {
      return [];
    }
    const data = await response.json();
    return (Array.isArray(data?.results) ? data.results : [])
      .map((item) => ({
        id: item?.id ? `tmdb:${String(item.id)}` : "",
        type: type === "tv" ? "series" : "movie",
        name: item?.title || item?.name || "Untitled",
        poster: toImageUrl(item?.poster_path || null, "poster"),
        background: toImageUrl(item?.backdrop_path || null, "backdrop"),
        backdrop: toImageUrl(item?.backdrop_path || null, "backdrop"),
        landscapePoster: toImageUrl(item?.backdrop_path || null, "backdrop"),
        description: item?.overview || "",
        releaseInfo:
          String(type === "tv" ? item?.first_air_date || "" : item?.release_date || "").slice(
            0,
            4
          ) || "",
        tmdbRating:
          typeof item?.vote_average === "number" ? Number(item.vote_average.toFixed(1)) : null
      }))
      .filter((item) => item.id);
  }
};
