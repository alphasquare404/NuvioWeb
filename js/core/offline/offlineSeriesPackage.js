// An episode download needs the series title, artwork and overview to render
// its card and detail page, but those facts are identical for every episode of
// that series. Keep them once in a series package; episode records reference it
// and only store their own episode facts and still.

const SERIES_SNAPSHOT_KEYS = [
  "title",
  "originalTitle",
  "overview",
  "releaseYear",
  "year",
  "yearRange",
  "genres",
  "writers",
  "directors",
  "rating",
  "runtimeMinutes",
  "country",
  "language",
  "poster",
  "textlessPoster",
  "textlessPosterChecked",
  "backdrop",
  "logo"
];

const SERIES_DOWNLOAD_FIELDS = [
  "seriesTitle",
  "description",
  "genres",
  "runtimeMinutes",
  "year",
  "backdrop",
  "localSeriesPosterFile",
  "localTextlessPosterFile",
  "localBackdropFile",
  "localLogoFile"
];

const SERIES_PACKAGE_FILE_FIELDS = [
  "localSeriesPosterFile",
  "localTextlessPosterFile",
  "localBackdropFile",
  "localLogoFile"
];

const SERIES_METADATA_FIELDS = SERIES_SNAPSHOT_KEYS.filter(
  (key) => !SERIES_PACKAGE_FILE_FIELDS.includes(key)
);

function text(value) {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function list(value) {
  return Array.isArray(value) ? value.map((entry) => text(entry)).filter(Boolean) : [];
}

function hasValue(value) {
  if (Array.isArray(value)) return value.length > 0;
  return value !== undefined && value !== null && value !== "";
}

function hasSeriesValue(key, value) {
  // A stripped episode knows no series runtime; its placeholder zero must not
  // erase the real duration recorded in the shared package.
  if (key === "runtimeMinutes") return Number(value) > 0;
  return hasValue(value);
}

function first(...values) {
  return values.map(text).find(Boolean) || "";
}

function safeIdentityPart(value) {
  return text(value)
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function hashText(value) {
  let hash = 2166136261;
  for (const character of String(value || "")) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function isSharedSeriesEpisode(download = {}) {
  return download?.contentType === "episode" && Boolean(text(download.seriesPackageId));
}

/**
 * The artwork file name for a shared-series episode. Including the source URL
 * hash means a second episode (or the post-enrichment capture of the same one)
 * can detect the already-cached file and skip fetching the same image again.
 * The episode still stays per download; the three series images are shared.
 */
export function sharedSeriesArtworkFileName(download = {}, kind = "poster", sourceUrl = "") {
  const url = text(sourceUrl);
  const hash = hashText(url);
  if (kind === "poster") {
    return `still-${safeIdentityPart(download.downloadId) || "download"}-${hash}.image`;
  }
  return `series-${safeIdentityPart(download.seriesId) || "series"}-${hashText(String(download.seriesId || ""))}-${kind}-${hash}.image`;
}

function seriesSnapshotFromPackage(series = {}) {
  return {
    title: text(series.title),
    originalTitle: text(series.originalTitle),
    overview: text(series.overview),
    year: first(series.year, series.releaseYear),
    yearRange: text(series.yearRange),
    genres: list(series.genres),
    writers: list(series.writers),
    directors: list(series.directors),
    rating: series.rating ?? null,
    runtimeMinutes: Number(series.runtimeMinutes || 0) || 0,
    country: text(series.country),
    language: text(series.language),
    poster: text(series.poster),
    textlessPoster: text(series.textlessPoster),
    ...(series.textlessPosterChecked === true ? { textlessPosterChecked: true } : {}),
    backdrop: text(series.backdrop),
    logo: text(series.logo)
  };
}

export function offlineSeriesDisplaySnapshot(series = {}) {
  return seriesSnapshotFromPackage(series);
}

/** Extract the series-owned fields from a full download record. */
export function seriesPackageFromDownload(download = {}) {
  if (!isSharedSeriesEpisode(download)) return null;
  const snapshot = download.displaySnapshot || {};
  return {
    seriesId: text(download.seriesPackageId || download.seriesId),
    title: first(snapshot.title, download.seriesTitle),
    originalTitle: text(snapshot.originalTitle),
    overview: first(snapshot.overview, download.description),
    releaseYear: first(download.year),
    year: first(snapshot.year),
    yearRange: text(snapshot.yearRange),
    genres: list(snapshot.genres).length ? list(snapshot.genres) : list(download.genres),
    writers: list(snapshot.writers),
    directors: list(snapshot.directors),
    rating: snapshot.rating ?? null,
    runtimeMinutes: Number(snapshot.runtimeMinutes || download.runtimeMinutes || 0) || 0,
    country: text(snapshot.country),
    language: text(snapshot.language),
    poster: text(snapshot.poster),
    textlessPoster: text(snapshot.textlessPoster),
    ...(snapshot.textlessPosterChecked === true ? { textlessPosterChecked: true } : {}),
    backdrop: first(snapshot.backdrop, download.backdrop),
    logo: text(snapshot.logo),
    localSeriesPosterFile: text(download.localSeriesPosterFile),
    localTextlessPosterFile: text(download.localTextlessPosterFile),
    localBackdropFile: text(download.localBackdropFile),
    localLogoFile: text(download.localLogoFile)
  };
}

export function seriesPackageHasContent(series = {}) {
  if (!series) return false;
  return (
    SERIES_METADATA_FIELDS.some((key) => hasSeriesValue(key, series[key])) ||
    SERIES_PACKAGE_FILE_FIELDS.some((key) => hasValue(series[key]))
  );
}

/** Remove series-owned fields from an episode record before it is stored. */
export function stripSeriesFromEpisode(download = {}) {
  if (!isSharedSeriesEpisode(download)) return download;
  const record = { ...download };
  for (const key of SERIES_DOWNLOAD_FIELDS) {
    delete record[key];
  }
  if (record.displaySnapshot && typeof record.displaySnapshot === "object") {
    const episodeOnly = {};
    for (const [key, value] of Object.entries(record.displaySnapshot)) {
      if (!SERIES_SNAPSHOT_KEYS.includes(key)) {
        episodeOnly[key] = value;
      }
    }
    record.displaySnapshot = episodeOnly;
  }
  return record;
}

export function mergeSeriesPackage(existing = null, incoming = null) {
  if (!existing && !incoming) return null;
  const base = existing || {};
  const next = incoming || {};
  const locked = base.metadataEnriched === true;
  const result = {
    seriesId: first(next.seriesId, base.seriesId),
    metadataEnriched: Boolean(base.metadataEnriched || next.metadataEnriched)
  };
  for (const key of SERIES_METADATA_FIELDS) {
    const preferExisting = locked ? hasSeriesValue(key, base[key]) : false;
    const source = preferExisting ? base : next;
    const fallback = preferExisting ? next : base;
    result[key] = hasSeriesValue(key, source[key])
      ? source[key]
      : hasSeriesValue(key, fallback[key])
        ? fallback[key]
        : source[key];
  }
  for (const key of SERIES_PACKAGE_FILE_FIELDS) {
    result[key] = hasValue(next[key])
      ? next[key]
      : hasValue(base[key])
        ? base[key]
        : text(next[key] || base[key]);
  }
  return result;
}

/**
 * Rebuild the download shape existing readers expect. New episode records keep
 * only the episode snapshot; the shared facts come from the series package.
 */
export function hydrateEpisodeDownload(raw = {}, series = null) {
  if (!raw || !isSharedSeriesEpisode(raw) || !series) return raw;
  const rawSnapshot = raw.displaySnapshot || {};
  const episode = rawSnapshot.episode || null;
  return {
    ...raw,
    seriesTitle: first(series.title, raw.seriesTitle),
    description: first(series.overview, raw.description),
    genres: list(series.genres).length ? list(series.genres) : list(raw.genres),
    runtimeMinutes: Number(series.runtimeMinutes || raw.runtimeMinutes || 0) || 0,
    year: first(series.releaseYear, series.year, raw.year),
    backdrop: first(series.backdrop, raw.backdrop),
    poster: first(raw.poster, series.poster),
    localSeriesPosterFile: first(series.localSeriesPosterFile, raw.localSeriesPosterFile),
    localTextlessPosterFile: first(series.localTextlessPosterFile, raw.localTextlessPosterFile),
    localBackdropFile: first(series.localBackdropFile, raw.localBackdropFile),
    localLogoFile: first(series.localLogoFile, raw.localLogoFile),
    displaySnapshot: {
      ...rawSnapshot,
      ...seriesSnapshotFromPackage(series),
      episode
    }
  };
}
