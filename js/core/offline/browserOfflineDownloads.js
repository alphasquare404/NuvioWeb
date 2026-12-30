import { DirectDebridResolver } from "../debrid/directDebridResolver.js";
import { clientMediaUrlResolver } from "../streams/clientMediaUrlResolver.js";
import { getCachedAddonLogoDisplayUrl } from "../media/addonLogoCache.js";
import { StreamBadgeSettingsStore } from "../../data/local/streamBadgeSettingsStore.js";
import { subtitleReleaseName } from "../../domain/model/subtitle.js";
import {
  createOfflineMediaId,
  createOfflineDownloadId,
  createOfflineSourceFingerprint,
  groupDownloadedMovies,
  groupDownloadedSeries
} from "./offlineDownloadIdentity.js";
import {
  createOfflineSubtitleFingerprint,
  createOfflineSubtitleId,
  decodeOfflineSubtitleBytes,
  detectOfflineSubtitleFormat,
  isOfflineSubtitleTextLoadable,
  offlineSubtitleExtension
} from "./offlineSubtitleIdentity.js";
import { summarizeBrowserOfflineStorage } from "./browserOfflineStorageState.js";
import {
  createOfflineDisplaySnapshot,
  mergeOfflineDisplaySnapshot
} from "./offlineDisplaySnapshot.js";
import { createOfflineStreamCardSnapshot } from "./offlineStreamCard.js";
import {
  hydrateEpisodeDownload,
  isSharedSeriesEpisode,
  mergeSeriesPackage,
  seriesPackageFromDownload,
  seriesPackageHasContent,
  sharedSeriesArtworkFileName,
  stripSeriesFromEpisode
} from "./offlineSeriesPackage.js";
import {
  createBrowserOfflineDownloadRequestInit,
  getBrowserOfflineResumePlan,
  writeBrowserOfflineDownloadResponse
} from "./browserOfflineDownloadResume.js";
import { fetchOfflineMedia } from "./offlineDownloadRelay.js";
import {
  detectMediaMimeTypeFromBytes,
  resolveMediaMimeType,
  SNIFF_BYTES
} from "./offlineMediaType.js";

export {
  createOfflineMediaId,
  createOfflineDownloadId,
  createOfflineSourceFingerprint,
  groupDownloadedMovies,
  groupDownloadedSeries
} from "./offlineDownloadIdentity.js";
export {
  createOfflineSubtitleFingerprint,
  createOfflineSubtitleId,
  decodeOfflineSubtitleBytes,
  detectOfflineSubtitleFormat,
  getOfflineSubtitleIdentityParts,
  isOfflineSubtitleFormatSupported,
  isOfflineSubtitleTextLoadable
} from "./offlineSubtitleIdentity.js";

const DATABASE_NAME = "nuvio-offline-downloads";
const DATABASE_VERSION = 3;
const DOWNLOAD_STORE = "downloads";
const SUBTITLE_STORE = "subtitles";
const SERIES_STORE = "series";
const OPFS_DIRECTORY_NAME = "nuvio-downloads";
const OPFS_SUBTITLE_DIRECTORY_NAME = "subtitles";
const OPFS_ARTWORK_DIRECTORY_NAME = "artwork";
const PROGRESS_PERSIST_INTERVAL_MS = 750;

const listeners = new Set();
const activeDownloads = new Map();
let databasePromise = null;
let initializationPromise = null;

function now() {
  return Date.now();
}

function text(value) {
  return String(value || "").trim();
}

function safeIdentityPart(value) {
  return text(value)
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function safePublicUrl(value) {
  try {
    const url = new URL(text(value));
    return `${url.protocol}//${url.host}${url.pathname}`;
  } catch (_) {
    return "";
  }
}

function isHttpUrl(value) {
  try {
    const url = new URL(text(value));
    return url.protocol === "https:" || url.protocol === "http:";
  } catch (_) {
    return false;
  }
}

function isMagnetUrl(value) {
  return text(value).toLowerCase().startsWith("magnet:");
}

function isSegmentedPlayback(stream = {}, url = "") {
  const descriptor = [
    url,
    stream.mimeType,
    stream.sourceType,
    stream.raw?.mimeType,
    stream.raw?.sourceType
  ]
    .map((value) => text(value).toLowerCase())
    .join(" ");
  return /\.m3u8(?:$|[?#])|\.mpd(?:$|[?#])|mpegurl|dash\+xml/.test(descriptor);
}

function normalizeContentType(value) {
  const type = text(value).toLowerCase();
  return type === "series" || type === "tv" || type === "episode" ? "episode" : "movie";
}

function fileNameForDownload(downloadId) {
  return `${safeIdentityPart(downloadId) || "download"}.media`;
}

function notify(download) {
  const snapshot = download ? { ...download } : null;
  listeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch (_) {
      // An observer must never interrupt an active media transfer.
    }
  });
}

function openDatabase() {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error("IndexedDB is unavailable."));
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(DOWNLOAD_STORE)) {
          database.createObjectStore(DOWNLOAD_STORE, { keyPath: "downloadId" });
        }
        if (!database.objectStoreNames.contains(SUBTITLE_STORE)) {
          database.createObjectStore(SUBTITLE_STORE, { keyPath: "subtitleId" });
        }
        if (!database.objectStoreNames.contains(SERIES_STORE)) {
          database.createObjectStore(SERIES_STORE, { keyPath: "seriesId" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open offline storage."));
    });
  }
  return databasePromise;
}

async function withStore(mode, callback) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(DOWNLOAD_STORE, mode);
    const store = transaction.objectStore(DOWNLOAD_STORE);
    let result;
    try {
      result = callback(store);
    } catch (error) {
      reject(error);
      return;
    }
    transaction.oncomplete = () => resolve(result?.result ?? result);
    transaction.onerror = () =>
      reject(transaction.error || result?.error || new Error("Offline storage failed."));
    transaction.onabort = () => reject(transaction.error || new Error("Offline storage aborted."));
  });
}

async function withSubtitleStore(mode, callback) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(SUBTITLE_STORE, mode);
    const store = transaction.objectStore(SUBTITLE_STORE);
    let result;
    try {
      result = callback(store);
    } catch (error) {
      reject(error);
      return;
    }
    transaction.oncomplete = () => resolve(result?.result ?? result);
    transaction.onerror = () =>
      reject(transaction.error || result?.error || new Error("Offline subtitle storage failed."));
    transaction.onabort = () =>
      reject(transaction.error || new Error("Offline subtitle storage aborted."));
  });
}

async function readDownload(downloadId) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database
      .transaction(DOWNLOAD_STORE, "readonly")
      .objectStore(DOWNLOAD_STORE)
      .get(downloadId);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Could not read offline download."));
  });
}

async function listAllDownloads() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database
      .transaction(DOWNLOAD_STORE, "readonly")
      .objectStore(DOWNLOAD_STORE)
      .getAll();
    request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
    request.onerror = () => reject(request.error || new Error("Could not list offline downloads."));
  });
}

async function withSeriesStore(mode, callback) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(SERIES_STORE, mode);
    const store = transaction.objectStore(SERIES_STORE);
    let result;
    try {
      result = callback(store);
    } catch (error) {
      reject(error);
      return;
    }
    transaction.oncomplete = () => resolve(result?.result ?? result);
    transaction.onerror = () =>
      reject(transaction.error || result?.error || new Error("Offline series storage failed."));
    transaction.onabort = () =>
      reject(transaction.error || result?.error || new Error("Offline series storage aborted."));
  });
}

async function readSeriesRecord(seriesId) {
  const id = text(seriesId);
  if (!id) return null;
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database
      .transaction(SERIES_STORE, "readonly")
      .objectStore(SERIES_STORE)
      .get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Could not read offline series."));
  });
}

async function listSeriesRecords() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database
      .transaction(SERIES_STORE, "readonly")
      .objectStore(SERIES_STORE)
      .getAll();
    request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
    request.onerror = () => reject(request.error || new Error("Could not list offline series."));
  });
}

async function writeSeriesRecord(series) {
  if (!series?.seriesId) return null;
  await withSeriesStore("readwrite", (store) => store.put(series));
  return series;
}

async function removeSeriesRecord(seriesId) {
  if (!seriesId) return;
  await withSeriesStore("readwrite", (store) => store.delete(seriesId));
}

async function markSeriesMetadataEnriched(seriesId) {
  const id = text(seriesId);
  if (!id) return null;
  const existing = await readSeriesRecord(id);
  if (!existing || existing.metadataEnriched === true) return existing;
  return writeSeriesRecord({ ...existing, metadataEnriched: true });
}

async function readSeriesForDownload(raw) {
  if (!isSharedSeriesEpisode(raw)) return null;
  return readSeriesRecord(raw.seriesPackageId);
}

function hydrateStoredDownload(raw, seriesById = null) {
  if (!isSharedSeriesEpisode(raw)) return raw;
  const seriesId = text(raw.seriesPackageId);
  const series =
    seriesById instanceof Map
      ? seriesById.get(seriesId)
      : seriesById?.seriesId === seriesId
        ? seriesById
        : null;
  return series ? hydrateEpisodeDownload(raw, series) : raw;
}

async function hydrateDownload(raw) {
  if (!raw) return raw;
  return hydrateStoredDownload(raw, await readSeriesForDownload(raw));
}

async function writeDownload(download) {
  let stored = download;
  let series = null;
  if (isSharedSeriesEpisode(download)) {
    const incoming = seriesPackageFromDownload(download);
    const existing = await readSeriesRecord(download.seriesPackageId);
    if (!existing || seriesPackageHasContent(incoming)) {
      const merged = mergeSeriesPackage(existing, incoming);
      if (merged) series = await writeSeriesRecord(merged);
    } else {
      series = existing;
    }
    stored = stripSeriesFromEpisode(download);
  }
  await withStore("readwrite", (store) => store.put(stored));
  const hydrated = hydrateStoredDownload(
    stored,
    series ? new Map([[series.seriesId, series]]) : null
  );
  notify(hydrated);
  return hydrated;
}

async function removeMetadata(downloadId) {
  await withStore("readwrite", (store) => store.delete(downloadId));
  notify({ downloadId, status: "idle" });
}

async function listAllOfflineSubtitles() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database
      .transaction(SUBTITLE_STORE, "readonly")
      .objectStore(SUBTITLE_STORE)
      .getAll();
    request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
    request.onerror = () => reject(request.error || new Error("Could not list offline subtitles."));
  });
}

async function readOfflineSubtitle(subtitleId) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database
      .transaction(SUBTITLE_STORE, "readonly")
      .objectStore(SUBTITLE_STORE)
      .get(subtitleId);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Could not read offline subtitle."));
  });
}

async function writeOfflineSubtitle(subtitle) {
  await withSubtitleStore("readwrite", (store) => store.put(subtitle));
  return subtitle;
}

async function getDownloadsDirectory(create = true) {
  const root = await globalThis.navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_DIRECTORY_NAME, { create });
}

async function getSubtitlesDirectory(create = true) {
  const downloads = await getDownloadsDirectory(create);
  return downloads.getDirectoryHandle(OPFS_SUBTITLE_DIRECTORY_NAME, { create });
}

async function getArtworkDirectory(create = true) {
  const downloads = await getDownloadsDirectory(create);
  return downloads.getDirectoryHandle(OPFS_ARTWORK_DIRECTORY_NAME, { create });
}

function artworkFileName(downloadId, kind) {
  return `${safeIdentityPart(downloadId) || "download"}-${kind}.image`;
}

async function artworkFileExists(fileName) {
  if (!fileName) return false;
  try {
    await (await getArtworkDirectory(false)).getFileHandle(fileName);
    return true;
  } catch (error) {
    if (error?.name === "NotFoundError") return false;
    throw error;
  }
}

function offlineArtworkTargets(download = {}) {
  const snapshot = download.displaySnapshot || {};
  const episode = download.contentType === "episode";
  return {
    poster: episode
      ? snapshot.episode?.still || download.poster
      : snapshot.poster || download.poster,
    backdrop: snapshot.backdrop || download.backdrop,
    seriesPoster: episode ? snapshot.poster : "",
    textlessPoster:
      snapshot.textlessPoster !== (episode ? snapshot.poster : snapshot.poster || download.poster)
        ? snapshot.textlessPoster
        : "",
    logo: snapshot.logo
  };
}

function artworkUrl(value) {
  const url = safePublicUrl(value);
  return url && isHttpUrl(url) ? url : "";
}

export function offlineArtworkNeedsCapture(download = {}) {
  if (download?.status !== "completed") return false;
  const targets = offlineArtworkTargets(download);
  return Boolean(
    (!download.localPosterFile && artworkUrl(targets.poster)) ||
    (!download.localBackdropFile && artworkUrl(targets.backdrop)) ||
    (!download.localSeriesPosterFile && artworkUrl(targets.seriesPoster)) ||
    (!download.localTextlessPosterFile && artworkUrl(targets.textlessPoster)) ||
    (!download.localLogoFile && artworkUrl(targets.logo))
  );
}

async function fetchArtworkFile(download, kind, url, fileName) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  let image;
  try {
    // An image the page already drew is in the HTTP cache without CORS approval.
    // A normal cross-origin fetch can then be rejected even though the server
    // sends Access-Control-Allow-Origin. Bypass that cached copy.
    const response = await fetch(url, { signal: controller.signal, cache: "reload" });
    if (!response.ok) return "";
    image = await response.blob();
  } finally {
    clearTimeout(timeout);
  }
  if (
    !image.size ||
    !String(image.type || "")
      .toLowerCase()
      .startsWith("image/")
  )
    return "";
  const directory = await getArtworkDirectory(true);
  const writable = await (
    await directory.getFileHandle(fileName, { create: true })
  ).createWritable();
  try {
    await writable.write(image);
  } finally {
    await writable.close();
  }
  return fileName;
}

const artworkFileJobs = new Map();

async function cacheArtwork(download, kind, sourceUrl) {
  const url = safePublicUrl(sourceUrl);
  if (!url || !isHttpUrl(url)) return "";
  if (!isSharedSeriesEpisode(download)) {
    return fetchArtworkFile(download, kind, url, artworkFileName(download.downloadId, kind));
  }
  const fileName = sharedSeriesArtworkFileName(download, kind, url);
  if (await artworkFileExists(fileName)) return fileName;
  const pending = artworkFileJobs.get(fileName);
  if (pending) return pending;
  const job = (async () => {
    if (await artworkFileExists(fileName)) return fileName;
    return fetchArtworkFile(download, kind, url, fileName);
  })();
  artworkFileJobs.set(fileName, job);
  try {
    return await job;
  } finally {
    if (artworkFileJobs.get(fileName) === job) artworkFileJobs.delete(fileName);
  }
}

const artworkJobs = new Map();
function captureOfflineArtwork(download) {
  const id = download.downloadId;
  const job = (artworkJobs.get(id) || Promise.resolve())
    .catch(() => {})
    .then(() => captureOfflineArtworkFiles(download));
  artworkJobs.set(id, job);
  void job.finally(() => {
    if (artworkJobs.get(id) === job) artworkJobs.delete(id);
  });
  return job;
}
async function captureOfflineArtworkFiles(download) {
  try {
    const targets = offlineArtworkTargets(download);
    const results = await Promise.allSettled([
      cacheArtwork(download, "poster", targets.poster),
      cacheArtwork(download, "backdrop", targets.backdrop),
      cacheArtwork(download, "series-poster", targets.seriesPoster),
      cacheArtwork(download, "logo", targets.logo),
      cacheArtwork(download, "textless-poster", targets.textlessPoster)
    ]);
    const keys = [
      "localPosterFile",
      "localBackdropFile",
      "localSeriesPosterFile",
      "localLogoFile",
      "localTextlessPosterFile"
    ];
    const patch = Object.fromEntries(
      results.flatMap((result, index) =>
        result.status === "fulfilled" && result.value ? [[keys[index], result.value]] : []
      )
    );
    if (Object.keys(patch).length) await updateBrowserOfflineDownload(download.downloadId, patch);
  } catch (_) {
    // Artwork is optional enrichment; a media copy must remain usable without it.
  }
}

export async function getBrowserOfflineArtwork(downloadId, kind = "poster") {
  const download = await getOfflineDownload(downloadId);
  const fileName =
    kind === "backdrop"
      ? download?.localBackdropFile
      : kind === "seriesPoster"
        ? download?.localSeriesPosterFile
        : kind === "textlessPoster"
          ? download?.localTextlessPosterFile
          : kind === "logo"
            ? download?.localLogoFile
            : download?.localPosterFile;
  if (download?.status !== "completed" || !fileName) return null;
  try {
    const file = await (
      await getArtworkDirectory(false)
    )
      .getFileHandle(fileName)
      .then((handle) => handle.getFile());
    return { download, file };
  } catch (_) {
    return null;
  }
}

async function removeOfflineSubtitleFile(fileName) {
  if (!fileName) return;
  try {
    const directory = await getSubtitlesDirectory(false);
    await directory.removeEntry(fileName);
  } catch (error) {
    if (error?.name !== "NotFoundError") throw error;
  }
}

async function removeOpfsFile(fileName) {
  if (!fileName) return;
  try {
    const directory = await getDownloadsDirectory(false);
    await directory.removeEntry(fileName);
  } catch (error) {
    if (error?.name !== "NotFoundError") throw error;
  }
}

async function removeArtworkFile(fileName) {
  if (!fileName) return;
  try {
    await (await getArtworkDirectory(false)).removeEntry(fileName);
  } catch (error) {
    if (error?.name !== "NotFoundError") throw error;
  }
}

async function getOpfsFileSize(fileName) {
  if (!fileName) return 0;
  try {
    const directory = await getDownloadsDirectory(false);
    const file = await (await directory.getFileHandle(fileName)).getFile();
    return Number(file?.size || 0) || 0;
  } catch (error) {
    if (error?.name === "NotFoundError") return 0;
    throw error;
  }
}

async function detectOpfsMediaType(download) {
  if (!download?.fileName) return "";
  try {
    const directory = await getDownloadsDirectory(false);
    const file = await (await directory.getFileHandle(download.fileName)).getFile();
    const bytes = new Uint8Array(
      await file.slice(0, Math.min(Number(file.size) || 0, SNIFF_BYTES)).arrayBuffer()
    );
    return detectMediaMimeTypeFromBytes(bytes);
  } catch {
    return "";
  }
}

async function getOfflineSubtitleFileSize(fileName) {
  if (!fileName) return 0;
  try {
    const directory = await getSubtitlesDirectory(false);
    const file = await (await directory.getFileHandle(fileName)).getFile();
    return Number(file?.size || 0) || 0;
  } catch (error) {
    if (error?.name === "NotFoundError") return 0;
    throw error;
  }
}

function parsedContentRange(response) {
  const value = text(response?.headers?.get?.("content-range"));
  const match = value.match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
  if (!match) return null;
  return {
    start: Number(match[1]),
    end: Number(match[2]),
    total: match[3] === "*" ? null : Number(match[3])
  };
}

function totalBytesFromResponse(response, offset = 0) {
  const range = parsedContentRange(response);
  if (Number.isFinite(range?.total) && range.total > 0) {
    return range.total;
  }
  const length = Number(response?.headers?.get?.("content-length"));
  return Number.isFinite(length) && length > 0 ? length + Math.max(0, offset) : null;
}

function buildMetadata(input, downloadId, fileName) {
  const subtitleSelection = getOfflineSubtitleSelection(input);
  const contentType = normalizeContentType(input.contentType || input.itemType);
  const seriesId = text(input.seriesId || input.itemId || input.mediaId);
  const seasonNumber = Number(input.seasonNumber ?? input.season);
  const episodeNumber = Number(input.episodeNumber ?? input.episode);
  return {
    downloadId,
    mediaIdentity: createOfflineMediaId(input),
    sourceFingerprint: text(input.sourceFingerprint || createOfflineSourceFingerprint(input)),
    status: "downloading",
    createdAt: now(),
    completedAt: null,
    title: text(input.title || input.playerTitle || input.itemTitle),
    poster: safePublicUrl(input.poster || input.posterUrl),
    backdrop: safePublicUrl(input.backdrop || input.backdropUrl),
    description: text(input.description || input.overview),
    genres: Array.isArray(input.genres) ? input.genres.filter(Boolean).slice(0, 8) : [],
    runtimeMinutes: Number(input.runtimeMinutes || input.runtime || 0) || 0,
    episodeOverview: text(input.episodeOverview || input.overview),
    episodeRuntimeMinutes: Number(input.episodeRuntimeMinutes || input.runtimeMinutes || 0) || 0,
    displaySnapshot: createOfflineDisplaySnapshot(input.displaySnapshot || input),
    offlineMetadataStatus: "pending",
    year:
      text(input.year || input.releaseYear || input.releaseInfo).match(/\b(19|20)\d{2}\b/)?.[0] ||
      "",
    contentType,
    mediaId: text(input.mediaId || input.itemId || input.tmdbId || input.imdbId),
    mediaIdType: text(
      input.mediaIdType || (input.tmdbId ? "tmdb" : input.imdbId ? "imdb" : "item")
    ),
    movieId: contentType === "movie" ? text(input.movieId || input.mediaId || input.itemId) : "",
    seriesId: contentType === "episode" ? seriesId : "",
    seriesPackageId: contentType === "episode" ? seriesId : "",
    seriesTitle:
      contentType === "episode" ? text(input.seriesTitle || input.itemTitle || input.title) : "",
    seasonNumber: contentType === "episode" && Number.isFinite(seasonNumber) ? seasonNumber : null,
    episodeNumber:
      contentType === "episode" && Number.isFinite(episodeNumber) ? episodeNumber : null,
    episodeId: contentType === "episode" ? text(input.episodeId || input.videoId) : "",
    sourceName: text(input.sourceName || input.addonName),
    // The Downloaded section on StreamScreen renders the same card as the
    // source list. Save its display data with the copy instead of hoping the
    // source is still returned online after a restart. The presented badge set
    // is frozen here too: it may come from imported Fusion rules, and those
    // images are not guaranteed to be fetchable when the card is read offline.
    streamCard: createOfflineStreamCardSnapshot(input.stream, {
      badgeRules: StreamBadgeSettingsStore.snapshot().rules,
      resolveBadgeImageUrl: (url) => getCachedAddonLogoDisplayUrl(url) || url
    }),
    sourceAddonId: text(input.stream?.addonId || input.stream?.streamOrigin?.addonId),
    quality: text(input.stream?.quality || input.stream?.qualityValue),
    videoSize:
      Number(input.stream?.behaviorHints?.videoSize || input.stream?.videoSize || 0) || null,
    filename: text(input.filename),
    mimeType: resolveMediaMimeType({
      declared: input.mimeType,
      filename: input.filename,
      url: input.stream?.url || input.stream?.externalUrl || input.stream?.raw?.url || ""
    }),
    convertToSupportedFormat: input.convertToSupportedFormat === true,
    offlineConversionStatus: input.convertToSupportedFormat === true ? "pending" : "",
    downloadedBytes: 0,
    // Stream metadata is the durable total when a cross-origin response hides
    // Content-Length. It lets a later 206 range response pass the exact
    // remainder validation without ever appending an ambiguous response.
    totalBytes:
      Number(
        input.stream?.behaviorHints?.videoSize || input.stream?.videoSize || input.videoSize || 0
      ) || null,
    opfsPath: `${OPFS_DIRECTORY_NAME}/${fileName}`,
    fileName,
    offlineSubtitle: subtitleSelection.descriptors[0] || null,
    offlineSubtitleMode: subtitleSelection.mode,
    offlineSubtitleLanguage: text(input.offlineSubtitleLanguage),
    offlineSubtitleDescriptors: subtitleSelection.descriptors,
    offlineSubtitleStatus: subtitleSelection.descriptors.length ? "pending" : "none"
  };
}

function safeTrackerSources(sources = []) {
  return (Array.isArray(sources) ? sources : [])
    .map((source) => {
      const value = text(source);
      if (!value || value.toLowerCase().startsWith("dht:")) return value;
      try {
        const url = new URL(value.replace(/^tracker:/i, ""));
        return `${url.protocol}//${url.host}${url.pathname}`;
      } catch (_) {
        return "";
      }
    })
    .filter(Boolean);
}

function safeQueuedStreamDescriptor(stream = {}) {
  const resolve = stream.clientResolve || stream.raw?.clientResolve || {};
  const hints = stream.behaviorHints || stream.raw?.behaviorHints || {};
  return {
    addonId: text(stream.addonId),
    addonName: text(stream.addonName),
    infoHash: text(stream.infoHash || resolve.infoHash),
    fileIdx: stream.fileIdx ?? resolve.fileIdx ?? null,
    quality: text(stream.quality || stream.qualityValue),
    url: safeQueueDirectUrl(stream),
    behaviorHints: {
      filename: text(hints.filename || resolve.filename),
      videoSize: Number(hints.videoSize || stream.videoSize || 0) || null
    },
    clientResolve: {
      type: text(resolve.type),
      service: text(resolve.service),
      isCached: resolve.isCached === true,
      infoHash: text(resolve.infoHash || stream.infoHash),
      fileIdx: resolve.fileIdx ?? stream.fileIdx ?? null,
      filename: text(resolve.filename || hints.filename),
      torrentName: text(resolve.torrentName || stream.title || stream.name),
      sources: safeTrackerSources(resolve.sources || stream.sources)
    }
  };
}

function safeQueueDirectUrl(stream = {}) {
  const value = directUrlForStream(stream);
  try {
    const url = new URL(value);
    // Signed browser links normally carry credentials in query parameters. Only
    // retain a plain static URL that can safely survive an application restart.
    return url.search || url.hash || url.username || url.password ? "" : url.toString();
  } catch (_) {
    return "";
  }
}

function safeOfflineSubtitleDescriptor(subtitle = null) {
  if (!subtitle || typeof subtitle !== "object") return null;
  const fingerprint = text(subtitle.fingerprint || createOfflineSubtitleFingerprint(subtitle));
  if (!fingerprint) return null;
  return {
    addonId: text(subtitle.addonId),
    fingerprint,
    providerSubtitleId: text(subtitle.providerSubtitleId),
    urlIdentity: text(subtitle.urlIdentity),
    lang: text(subtitle.lang || subtitle.language),
    fileName: text(subtitle.fileName || subtitle.filename),
    forced: subtitle.forced === true,
    sdh: subtitle.sdh === true || subtitle.hearingImpaired === true
  };
}

function normalizeOfflineSubtitleMode(value, descriptors = []) {
  const mode = text(value).toLowerCase();
  if (["none", "preferred", "all", "language", "specific"].includes(mode)) return mode;
  return descriptors.length ? "specific" : "none";
}

export function getSafeOfflineSubtitleDescriptors(values = []) {
  const seen = new Set();
  return (Array.isArray(values) ? values : [values])
    .map((subtitle) => safeOfflineSubtitleDescriptor(subtitle))
    .filter((subtitle) => {
      if (!subtitle || seen.has(subtitle.fingerprint)) return false;
      seen.add(subtitle.fingerprint);
      return true;
    });
}

export function getOfflineSubtitleSelection(input = {}) {
  const descriptors = getSafeOfflineSubtitleDescriptors(
    input.offlineSubtitleDescriptors || input.offlineSubtitles || input.offlineSubtitle
  );
  const mode = normalizeOfflineSubtitleMode(
    input.offlineSubtitleMode || input.subtitleMode,
    descriptors
  );
  return { mode, descriptors: mode === "none" ? [] : descriptors };
}

function queuedRequestForInput(input = {}) {
  const subtitleSelection = getOfflineSubtitleSelection(input);
  const episode = normalizeContentType(input.contentType || input.itemType) === "episode";
  return {
    contentType: text(input.contentType),
    itemType: text(input.itemType),
    itemId: text(input.itemId),
    mediaId: text(input.mediaId),
    tmdbId: text(input.tmdbId),
    imdbId: text(input.imdbId),
    seriesId: text(input.seriesId),
    // The shared series package owns these facts. The queue record already
    // exists when a queued episode starts, so it can be hydrated from there.
    seriesTitle: episode ? "" : text(input.seriesTitle),
    season: input.season ?? null,
    episode: input.episode ?? null,
    videoId: text(input.videoId),
    title: text(input.title),
    year: episode ? "" : text(input.year),
    poster: text(input.poster),
    textlessPoster: text(input.textlessPoster),
    backdrop: episode ? "" : text(input.backdrop),
    sourceName: text(input.sourceName),
    filename: text(input.filename),
    mimeType: text(input.mimeType),
    convertToSupportedFormat: input.convertToSupportedFormat === true,
    offlineSubtitle: subtitleSelection.descriptors[0] || null,
    offlineSubtitleMode: subtitleSelection.mode,
    offlineSubtitleLanguage: text(input.offlineSubtitleLanguage),
    offlineSubtitleDescriptors: subtitleSelection.descriptors,
    stream: safeQueuedStreamDescriptor(input.stream)
  };
}

function directUrlForStream(stream = {}) {
  const candidates = [stream.url, stream.externalUrl, stream.raw?.url, stream.raw?.externalUrl];
  return (
    candidates.find(
      (candidate) =>
        isHttpUrl(candidate) && !isMagnetUrl(candidate) && !isSegmentedPlayback(stream, candidate)
    ) || ""
  );
}

function resolvedStreamMetadata(stream = {}, result = {}) {
  return {
    ...stream,
    url: result.stream?.url || stream.url || "",
    mimeType: result.stream?.mimeType || stream.mimeType || stream.raw?.mimeType || "",
    behaviorHints:
      result.stream?.behaviorHints || stream.behaviorHints || stream.raw?.behaviorHints || {}
  };
}

export function isBrowserOfflineDownloadSupported() {
  const storage = globalThis.navigator?.storage;
  return Boolean(
    storage &&
    typeof storage.getDirectory === "function" &&
    globalThis.indexedDB &&
    typeof globalThis.fetch === "function"
  );
}

export function canResolveBrowserOfflineDownload(stream = {}, context = {}) {
  if (!isBrowserOfflineDownloadSupported()) return false;
  if (directUrlForStream(stream)) return true;
  return DirectDebridResolver.canResolveStream(stream, {
    season: context.season ?? null,
    episode: context.episode ?? null
  });
}

export async function initializeBrowserOfflineDownloads() {
  if (!isBrowserOfflineDownloadSupported()) {
    return { supported: false, persistent: false, usage: null, quota: null };
  }
  if (!initializationPromise) {
    initializationPromise = (async () => {
      const storage = globalThis.navigator.storage;
      let persistent = false;
      try {
        persistent = (await storage.persisted?.()) === true;
      } catch (_) {
        // Persistence is best effort; OPFS remains usable when the browser declines.
      }
      let estimate = {};
      try {
        estimate = (await storage.estimate?.()) || {};
      } catch (_) {}
      await openDatabase();
      await getDownloadsDirectory(true);
      const legacyDownloads = (await listAllDownloads()).filter(
        (download) => download && !download.mediaIdentity
      );
      await Promise.all(
        legacyDownloads.map((download) =>
          writeDownload({
            ...download,
            mediaIdentity: createOfflineMediaId(download),
            // Existing media-only records remain playable, but never falsely match a live row.
            sourceFingerprint: text(download.sourceFingerprint)
          })
        )
      );
      const interrupted = (await listAllDownloads()).filter(
        (download) => download?.status === "downloading"
      );
      await Promise.all(
        interrupted.map(async (download) => {
          const downloadedBytes = await getOpfsFileSize(download.fileName).catch(() => 0);
          await writeDownload({
            ...download,
            status: "interrupted",
            completedAt: null,
            downloadedBytes,
            error: "Download interrupted"
          });
        })
      );
      // Older completed downloads were stored with the old "video/mp4" fallback.
      // Read a few bytes once so MKV files are named and routed as MKV, without
      // forcing the user to download them again.
      const unverified = (await listAllDownloads()).filter(
        (download) =>
          download?.status === "completed" && download.fileName && !download.mediaTypeVerified
      );
      for (const download of unverified) {
        const detected = await detectOpfsMediaType(download);
        if (detected) {
          await writeDownload({ ...download, mimeType: detected, mediaTypeVerified: true });
        }
      }
      // Artwork is captured after the download and after metadata enrichment.
      // If the app closed between those steps, or an image request failed, the
      // missing pictures are tried again on the next online start.
      if (globalThis.navigator?.onLine !== false) {
        const missingArtwork = (await listOfflineDownloads()).filter((download) =>
          offlineArtworkNeedsCapture(download)
        );
        for (const download of missingArtwork) {
          void captureOfflineArtwork(download);
        }
      }
      return {
        supported: true,
        persistent,
        usage: Number.isFinite(Number(estimate.usage)) ? Number(estimate.usage) : null,
        quota: Number.isFinite(Number(estimate.quota)) ? Number(estimate.quota) : null
      };
    })();
  }
  return initializationPromise;
}

export async function resolveBrowserOfflineDownloadSource(
  stream = {},
  context = {},
  { preferResolver = false } = {}
) {
  const directUrl = directUrlForStream(stream);
  const resolverContext = { season: context.season ?? null, episode: context.episode ?? null };
  const canResolve = DirectDebridResolver.canResolveStream(stream, resolverContext);
  if (directUrl && (!preferResolver || !canResolve)) {
    return resolvedStreamMetadata(stream, { stream: { url: directUrl } });
  }
  if (!canResolve) {
    throw new Error("This source cannot be downloaded in the browser.");
  }
  const result = await DirectDebridResolver.resolve(stream, resolverContext);
  if (
    result?.status !== "success" ||
    !isHttpUrl(result.stream?.url) ||
    isSegmentedPlayback(result.stream, result.stream?.url)
  ) {
    throw new Error("Could not resolve a downloadable media source.");
  }
  return resolvedStreamMetadata(stream, result);
}

export async function getOfflineDownload(downloadId) {
  if (!downloadId || !isBrowserOfflineDownloadSupported()) return null;
  return hydrateDownload(await readDownload(downloadId));
}

export async function listOfflineDownloads() {
  if (!isBrowserOfflineDownloadSupported()) return [];
  const [downloads, series] = await Promise.all([listAllDownloads(), listSeriesRecords()]);
  const seriesById = new Map(series.map((record) => [text(record.seriesId), record]));
  return downloads.map((download) => hydrateStoredDownload(download, seriesById));
}

export async function getOfflineSeriesPackage(seriesId) {
  if (!isBrowserOfflineDownloadSupported()) return null;
  return readSeriesRecord(seriesId);
}

export async function isMovieDownloaded(mediaId) {
  return (await listOfflineDownloads()).some(
    (download) =>
      download.status === "completed" &&
      download.mediaIdentity === createOfflineMediaId({ contentType: "movie", mediaId })
  );
}

export async function isEpisodeDownloaded(seriesId, seasonNumber, episodeNumber) {
  const mediaIdentity = createOfflineMediaId({
    contentType: "episode",
    seriesId,
    seasonNumber,
    episodeNumber
  });
  return (await listOfflineDownloads()).some(
    (download) => download.status === "completed" && download.mediaIdentity === mediaIdentity
  );
}

export async function listOfflineDownloadsForMedia(input = {}) {
  const mediaIdentity = createOfflineMediaId(input);
  return (await listOfflineDownloads()).filter(
    (download) =>
      download.status === "completed" &&
      (download.mediaIdentity || createOfflineMediaId(download)) === mediaIdentity
  );
}

export async function listOfflineSubtitles(input = {}) {
  if (!isBrowserOfflineDownloadSupported()) return [];
  const mediaIdentity = text(input.mediaIdentity || createOfflineMediaId(input));
  const offlineCopyId = text(input.offlineCopyId || input.downloadId);
  return (await listAllOfflineSubtitles()).filter(
    (subtitle) =>
      subtitle?.status === "completed" &&
      (!mediaIdentity || subtitle.mediaIdentity === mediaIdentity) &&
      (!offlineCopyId || subtitle.offlineCopyId === offlineCopyId)
  );
}

export async function getOfflineSubtitle(subtitleId) {
  if (!subtitleId || !isBrowserOfflineDownloadSupported()) return null;
  return readOfflineSubtitle(subtitleId);
}

export async function downloadBrowserOfflineSubtitle(input = {}) {
  const track = input.track || {};
  if (!isBrowserOfflineDownloadSupported()) {
    throw new Error("Offline subtitles are unavailable in this browser.");
  }
  if (!isHttpUrl(track.url)) {
    throw new Error("This subtitle format cannot be downloaded.");
  }
  const mediaIdentity = text(input.mediaIdentity || createOfflineMediaId(input));
  const offlineCopyId = text(input.offlineCopyId || input.downloadId);
  if (!mediaIdentity || !offlineCopyId) {
    throw new Error("A completed offline video copy is required.");
  }
  const fingerprint = createOfflineSubtitleFingerprint(track);
  const subtitleId = createOfflineSubtitleId({ mediaIdentity, fingerprint });
  if (!subtitleId) throw new Error("Could not identify subtitle.");
  const existing = await readOfflineSubtitle(subtitleId);
  if (existing?.status === "completed") return existing;

  const declaredFormat = offlineSubtitleExtension(track);
  const baseMetadata = {
    subtitleId,
    mediaIdentity,
    offlineCopyId,
    sourceFingerprint: text(input.sourceFingerprint),
    fingerprint,
    status: "downloading",
    createdAt: existing?.createdAt || now(),
    completedAt: null,
    lang: text(track.lang || track.language) || "unknown",
    addonName: text(track.addonName || track.provider) || "Subtitle",
    addonLogo: safePublicUrl(track.addonLogo),
    // Provider IDs are often derived from a signed URL. The local subtitle
    // identity is sufficient for selection, so retain no remote identifier.
    displayId: "",
    fileName: subtitleReleaseName(track),
    extension: declaredFormat,
    format: "",
    opfsPath: "",
    opfsFileName: "",
    byteLength: 0,
    error: ""
  };
  await writeOfflineSubtitle(baseMetadata);
  let writtenFileName = "";
  try {
    const response = await fetch(track.url, {
      headers:
        input.requestHeaders && typeof input.requestHeaders === "object"
          ? input.requestHeaders
          : undefined
    });
    if (!response.ok) throw new Error(`Subtitle download failed (${response.status})`);
    const sourceBytes = await response.arrayBuffer();
    const decoded = decodeOfflineSubtitleBytes(sourceBytes);
    const body = decoded.text;
    const detectedFormat = detectOfflineSubtitleFormat(body);
    const loadable = isOfflineSubtitleTextLoadable(body);
    if (!body.trim()) throw new Error("Subtitle download was empty.");
    if (!loadable) {
      const reason =
        detectedFormat === "ass"
          ? "Offline ASS/SSA subtitle files are not supported yet."
          : "Subtitle response is not a supported text track.";
      throw new Error(reason);
    }
    const extension = detectedFormat;
    const fileName = `${safeIdentityPart(subtitleId) || "subtitle"}.${extension}`;
    writtenFileName = fileName;
    const bytes = new Blob([sourceBytes], { type: "text/plain" });
    const directory = await getSubtitlesDirectory(true);
    const writable = await (
      await directory.getFileHandle(fileName, { create: true })
    ).createWritable();
    await writable.write(bytes);
    await writable.close();
    const completed = await writeOfflineSubtitle({
      ...baseMetadata,
      status: "completed",
      completedAt: now(),
      extension,
      format: detectedFormat,
      opfsPath: `${OPFS_DIRECTORY_NAME}/${OPFS_SUBTITLE_DIRECTORY_NAME}/${fileName}`,
      opfsFileName: fileName,
      byteLength: bytes.size,
      mimeType: detectedFormat === "vtt" ? "text/vtt" : "text/plain",
      encoding: decoded.encoding
    });
    return completed;
  } catch (error) {
    await removeOfflineSubtitleFile(writtenFileName).catch(() => {});
    await writeOfflineSubtitle({
      ...baseMetadata,
      status: "failed",
      error: text(error?.message || "Subtitle download failed")
    });
    throw error;
  }
}

// The startup retry and the write-off below have to agree on what "unfinished"
// means, or a subtitle gets retired by one and never picked up by the other.
export function isOfflineSubtitleStepUnfinished(status) {
  return ["pending", "downloading", "partial"].includes(text(status) || "pending");
}

// A subtitle that has just been written off is only recoverable if something
// asks for it again. The retry that already runs at startup looks at downloads
// whose subtitle step is unfinished, and a download that once succeeded stays
// marked completed forever -- so on its own, marking the subtitle failed retires
// it permanently: the record says failed, every list filters it out, and nothing
// ever tries again. Handing the parent back to that retry closes the loop.
async function reopenOfflineSubtitleStep(offlineCopyId) {
  const downloadId = text(offlineCopyId);
  if (!downloadId) return;
  try {
    const download = await readDownload(downloadId);
    if (!download || isOfflineSubtitleStepUnfinished(download.offlineSubtitleStatus)) return;
    await writeDownload({ ...download, offlineSubtitleStatus: "partial" });
  } catch (_) {
    // Recovery is best effort; it must never take down the read that asked.
  }
}

export async function getBrowserOfflineSubtitleFile(subtitleId) {
  const subtitle = await getOfflineSubtitle(subtitleId);
  if (subtitle?.status !== "completed" || !subtitle.opfsFileName) return null;
  try {
    const directory = await getSubtitlesDirectory(false);
    const file = await (await directory.getFileHandle(subtitle.opfsFileName)).getFile();
    return { subtitle, file };
  } catch (_) {
    await writeOfflineSubtitle({
      ...subtitle,
      status: "failed",
      completedAt: null,
      error: "Offline subtitle file is unavailable"
    }).catch(() => {});
    await reopenOfflineSubtitleStep(subtitle.offlineCopyId);
    return null;
  }
}

export async function deleteBrowserOfflineSubtitle(subtitleId) {
  const subtitle = await getOfflineSubtitle(subtitleId);
  if (!subtitle) return;
  await removeOfflineSubtitleFile(subtitle.opfsFileName);
  await withSubtitleStore("readwrite", (store) => store.delete(subtitleId));
}

async function deleteOfflineSubtitlesForCopy(downloadId) {
  const subtitles = await listAllOfflineSubtitles();
  await Promise.all(
    subtitles
      .filter((subtitle) => subtitle?.offlineCopyId === downloadId)
      .map((subtitle) => deleteBrowserOfflineSubtitle(subtitle.subtitleId))
  );
}

export async function listDownloadedMovies() {
  return groupDownloadedMovies(await listOfflineDownloads());
}

export async function listDownloadedSeries() {
  return groupDownloadedSeries(await listOfflineDownloads());
}

export async function getBrowserOfflineStorageSummary() {
  const supported = isBrowserOfflineDownloadSupported();
  if (!supported) return { supported: false };
  const [downloads, subtitles] = await Promise.all([listAllDownloads(), listAllOfflineSubtitles()]);
  const measuredDownloads = await Promise.all(
    downloads.map(async (download) => ({
      download,
      bytes: await getOpfsFileSize(download.fileName).catch(() => 0)
    }))
  );
  const measuredSubtitles = await Promise.all(
    subtitles.map(async (subtitle) => ({
      subtitle,
      bytes: await getOfflineSubtitleFileSize(subtitle.opfsFileName).catch(() => 0)
    }))
  );
  const summary = summarizeBrowserOfflineStorage(
    downloads,
    subtitles,
    new Map(measuredDownloads.map(({ download, bytes }) => [download.downloadId, bytes])),
    new Map(measuredSubtitles.map(({ subtitle, bytes }) => [subtitle.subtitleId, bytes]))
  );
  let estimate = {};
  let persistent = null;
  try {
    estimate = (await globalThis.navigator.storage.estimate?.()) || {};
    persistent =
      typeof globalThis.navigator.storage.persisted === "function"
        ? await globalThis.navigator.storage.persisted()
        : null;
  } catch (_) {}
  return {
    supported: true,
    ...summary,
    usage: Number.isFinite(Number(estimate.usage)) ? Number(estimate.usage) : null,
    quota: Number.isFinite(Number(estimate.quota)) ? Number(estimate.quota) : null,
    persistent,
    canRequestPersistent: typeof globalThis.navigator.storage.persist === "function"
  };
}

export async function requestBrowserOfflinePersistentStorage() {
  if (
    !isBrowserOfflineDownloadSupported() ||
    typeof globalThis.navigator.storage.persist !== "function"
  )
    return null;
  return (await globalThis.navigator.storage.persist()) === true;
}

function assertNoActiveOfflineDownloads(downloads = []) {
  if (
    downloads.some(
      (download) => download.status === "downloading" || activeDownloads.has(download.downloadId)
    )
  ) {
    throw new Error("Pause or finish the active download before cleaning offline storage.");
  }
}

export async function deleteBrowserOfflineIncompleteDownloads() {
  const downloads = await listAllDownloads();
  assertNoActiveOfflineDownloads(downloads);
  const incomplete = downloads.filter((download) => download.status !== "completed");
  await Promise.all(
    incomplete.map((download) => deleteBrowserOfflineDownload(download.downloadId))
  );
  return incomplete.length;
}

export async function deleteAllBrowserOfflineSubtitles() {
  const subtitles = await listAllOfflineSubtitles();
  await Promise.all(subtitles.map((subtitle) => deleteBrowserOfflineSubtitle(subtitle.subtitleId)));
  notify({ downloadId: "offline-subtitles", status: "changed" });
  return subtitles.length;
}

export async function deleteAllBrowserOfflineMedia() {
  const downloads = await listAllDownloads();
  assertNoActiveOfflineDownloads(downloads);
  await Promise.all(downloads.map((download) => deleteBrowserOfflineDownload(download.downloadId)));
  return downloads.length;
}

export function subscribeToOfflineDownloads(listener) {
  if (typeof listener !== "function") return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function canQueueBrowserOfflineDownload(input = {}) {
  const stream = input.stream || {};
  return Boolean(
    createOfflineDownloadId(input) &&
    canResolveBrowserOfflineDownload(stream, {
      season: input.season ?? null,
      episode: input.episode ?? null
    })
  );
}

export async function createQueuedBrowserOfflineDownload(input = {}, queueSequence) {
  const capabilities = await initializeBrowserOfflineDownloads();
  if (!capabilities.supported)
    throw new Error("Offline downloads are unavailable in this browser.");
  if (!canQueueBrowserOfflineDownload(input)) {
    throw new Error("This source cannot be queued safely in the browser.");
  }
  const downloadId = createOfflineDownloadId(input);
  const existingRaw = await readDownload(downloadId);
  if (["completed", "downloading", "queued"].includes(String(existingRaw?.status || ""))) {
    return { status: "existing", download: await hydrateDownload(existingRaw) };
  }
  const existing = await hydrateDownload(existingRaw);
  const subtitleSelection = getOfflineSubtitleSelection(input);
  const metadata = {
    ...buildMetadata(input, downloadId, existing?.fileName || fileNameForDownload(downloadId)),
    ...(existing || {}),
    downloadId,
    mediaIdentity: createOfflineMediaId(input),
    sourceFingerprint: createOfflineSourceFingerprint(input),
    status: "queued",
    completedAt: null,
    error: "",
    offlineSubtitle: subtitleSelection.descriptors[0] || null,
    offlineSubtitleMode: subtitleSelection.mode,
    offlineSubtitleLanguage: text(input.offlineSubtitleLanguage),
    offlineSubtitleDescriptors: subtitleSelection.descriptors,
    offlineSubtitleStatus: subtitleSelection.descriptors.length ? "pending" : "none",
    offlineSubtitleError: "",
    queueSequence: Number(queueSequence),
    queuedAt: now(),
    queueRequest: queuedRequestForInput(input)
  };
  await writeDownload(metadata);
  return { status: "queued", download: metadata };
}

export async function updateBrowserOfflineDownload(downloadId, patch = {}) {
  const current = await readDownload(downloadId);
  if (!current) return null;
  return writeDownload({ ...current, ...patch, downloadId });
}

export async function enrichBrowserOfflineDownloadDisplay(downloadId, displaySnapshot = {}) {
  await artworkJobs.get(downloadId)?.catch(() => {});
  const current = await getOfflineDownload(downloadId);
  if (!current) return null;
  const snapshot = mergeOfflineDisplaySnapshot(current.displaySnapshot || {}, displaySnapshot);
  const isEpisode = current.contentType === "episode";
  const next = await writeDownload({
    ...current,
    displaySnapshot: snapshot,
    title: (isEpisode ? snapshot.episode?.title : snapshot.title) || current.title,
    seriesTitle: isEpisode ? snapshot.title || current.seriesTitle : current.seriesTitle,
    description: snapshot.overview || current.description,
    genres: snapshot.genres?.length ? snapshot.genres : current.genres,
    runtimeMinutes: snapshot.runtimeMinutes || current.runtimeMinutes,
    episodeOverview: isEpisode
      ? snapshot.episode?.overview || current.episodeOverview
      : current.episodeOverview,
    episodeRuntimeMinutes: isEpisode
      ? snapshot.episode?.runtimeMinutes || current.episodeRuntimeMinutes
      : current.episodeRuntimeMinutes,
    poster: (isEpisode ? snapshot.episode?.still : snapshot.poster) || current.poster,
    backdrop: snapshot.backdrop || current.backdrop,
    year: String(snapshot.year || "").match(/\b(19|20)\d{2}\b/)?.[0] || current.year
  });
  await captureOfflineArtwork({
    ...next,
    poster:
      next.contentType === "episode"
        ? next.displaySnapshot?.episode?.still || next.poster
        : next.displaySnapshot?.poster || next.poster,
    backdrop: next.displaySnapshot?.backdrop || next.backdrop
  });
  if (next.contentType === "episode" && next.seriesPackageId) {
    await markSeriesMetadataEnriched(next.seriesPackageId);
  }
  return next;
}

export async function startBrowserOfflineDownload(input = {}) {
  const capabilities = await initializeBrowserOfflineDownloads();
  if (!capabilities.supported)
    throw new Error("Offline downloads are unavailable in this browser.");
  const downloadId = createOfflineDownloadId(input);
  if (!downloadId) throw new Error("This media does not have a stable offline download identity.");
  const existingRaw = await readDownload(downloadId);
  if (existingRaw?.status === "completed") {
    return { status: "already-completed", download: await hydrateDownload(existingRaw) };
  }
  const existing = await hydrateDownload(existingRaw);
  if (activeDownloads.has(downloadId)) return activeDownloads.get(downloadId).promise;

  const initialMetadata = buildMetadata(
    input,
    downloadId,
    existing?.fileName || fileNameForDownload(downloadId)
  );
  if (
    existing &&
    (existing.mediaIdentity !== initialMetadata.mediaIdentity ||
      existing.sourceFingerprint !== initialMetadata.sourceFingerprint)
  ) {
    throw new Error("The current source does not match this offline copy.");
  }
  const controller = new AbortController();
  const task = { controller, pauseRequested: false, cancelRequested: false, promise: null };
  task.promise = (async () => {
    let writable = null;
    let metadata = {
      ...initialMetadata,
      ...(existing || {}),
      totalBytes: Number(existing?.totalBytes || initialMetadata.totalBytes || 0) || null,
      downloadId,
      mediaIdentity: initialMetadata.mediaIdentity,
      sourceFingerprint: initialMetadata.sourceFingerprint,
      status: "queued",
      completedAt: null,
      error: ""
    };
    let completed = false;
    let lastPersistAt = 0;
    try {
      let retainedBytes = await getOpfsFileSize(metadata.fileName).catch(() => 0);
      const knownOriginalTotal = Number(metadata.totalBytes);
      if (knownOriginalTotal > 0 && retainedBytes > knownOriginalTotal) {
        await removeOpfsFile(metadata.fileName);
        retainedBytes = 0;
      }
      metadata.downloadedBytes = retainedBytes;
      await writeDownload({ ...metadata });

      let offset = retainedBytes;
      let resolved = await resolveBrowserOfflineDownloadSource(input.stream, input, {
        preferResolver: offset > 0
      });
      const resolvedSourceFingerprint = createOfflineSourceFingerprint(resolved);
      if (offset > 0 && resolvedSourceFingerprint !== metadata.sourceFingerprint) {
        throw new Error("The resolved source no longer matches the retained offline copy.");
      }
      metadata = {
        ...metadata,
        filename: text(
          input.filename ||
            resolved.behaviorHints?.filename ||
            resolved.raw?.behaviorHints?.filename
        ),
        mimeType: text(resolved.mimeType) || metadata.mimeType,
        status: "downloading"
      };
      await writeDownload(metadata);

      const fetchResponse = async (source, rangeOffset) => {
        const requestInit = createBrowserOfflineDownloadRequestInit(controller.signal, rangeOffset);
        const link = await clientMediaUrlResolver.resolve(source.url, {
          signal: controller.signal
        });
        const response = await fetchOfflineMedia(link.ok ? link.url : source.url, requestInit, {
          offset: rangeOffset
        });
        if ([401, 403, 410].includes(response.status))
          clientMediaUrlResolver.invalidate(source.url);
        return {
          rangeHeaderPresent: Boolean(requestInit.headers?.Range),
          response
        };
      };
      let fetchResult = await fetchResponse(resolved, offset);
      let response = fetchResult.response;
      let resumePlan = getBrowserOfflineResumePlan(
        response,
        offset,
        metadata.totalBytes,
        fetchResult.rangeHeaderPresent
      );
      if (offset > 0 && [401, 403].includes(Number(response?.status || 0))) {
        // Resolved URLs can expire. Re-resolve from the current stream descriptor,
        // never from a persisted signed URL, before deciding whether to restart.
        resolved = await resolveBrowserOfflineDownloadSource(input.stream, input, {
          preferResolver: true
        });
        const refreshedSourceFingerprint = createOfflineSourceFingerprint(resolved);
        if (refreshedSourceFingerprint !== metadata.sourceFingerprint) {
          throw new Error("The re-resolved source no longer matches the retained offline copy.");
        }
        fetchResult = await fetchResponse(resolved, offset);
        response = fetchResult.response;
        resumePlan = getBrowserOfflineResumePlan(
          response,
          offset,
          metadata.totalBytes,
          fetchResult.rangeHeaderPresent
        );
      }
      if (offset > 0 && !resumePlan.valid) {
        await response?.body?.cancel?.().catch(() => {});
        // A full response to a range request would corrupt the retained partial
        // file if appended. Discard only after detecting that safe resume is
        // impossible, then restart the same verified copy from byte zero.
        await removeOpfsFile(metadata.fileName);
        offset = 0;
        metadata = { ...metadata, downloadedBytes: 0, totalBytes: null, status: "downloading" };
        await writeDownload(metadata);
        fetchResult = await fetchResponse(resolved, 0);
        response = fetchResult.response;
        resumePlan = getBrowserOfflineResumePlan(
          response,
          0,
          metadata.totalBytes,
          fetchResult.rangeHeaderPresent
        );
      }
      if (!response?.ok || !resumePlan.valid) {
        throw new Error(`Download request failed (${response?.status || "unavailable"}).`);
      }

      metadata.totalBytes = resumePlan.totalBytes || totalBytesFromResponse(response, offset);
      const directory = await getDownloadsDirectory(true);
      const fileHandle = await directory.getFileHandle(metadata.fileName, { create: true });
      const prefixSkipTarget = resumePlan.prefixBytes || 0;
      const initialFileSize = offset;
      writable = await fileHandle.createWritable({ keepExistingData: offset > 0 });
      if (offset > 0) {
        await writable.seek(offset);
      }
      const reader = response.body.getReader();
      const transfer = await writeBrowserOfflineDownloadResponse({
        reader,
        prefixBytes: prefixSkipTarget,
        write: async (chunk) => {
          await writable.write(chunk);
          metadata.downloadedBytes = offset + chunk.byteLength;
          offset = metadata.downloadedBytes;
          if (now() - lastPersistAt >= PROGRESS_PERSIST_INTERVAL_MS) {
            lastPersistAt = now();
            await writeDownload({ ...metadata });
          }
        }
      });
      if (transfer.remainingPrefixBytes > 0) {
        throw new Error("The verified full response ended before its retained prefix was skipped.");
      }
      await writable.close();
      writable = null;
      const finalFileSize = await getOpfsFileSize(metadata.fileName).catch(() => 0);
      if (prefixSkipTarget > 0) {
        const expectedSuffixBytes = metadata.totalBytes - initialFileSize;
        const invariantsMatch =
          transfer.prefixBytesDiscarded === initialFileSize &&
          transfer.suffixBytesWritten === expectedSuffixBytes &&
          finalFileSize === metadata.totalBytes;
        if (!invariantsMatch) {
          throw new Error(
            "Offline download skip-prefix invariants did not match the verified source."
          );
        }
      } else if (metadata.totalBytes && finalFileSize !== metadata.totalBytes) {
        throw new Error("Offline download size did not match the verified source total.");
      }
      const detectedMediaType = await detectOpfsMediaType(metadata);
      if (detectedMediaType) {
        metadata = { ...metadata, mimeType: detectedMediaType, mediaTypeVerified: true };
      }
      completed = true;
      metadata = {
        ...metadata,
        status: "completed",
        completedAt: now(),
        queueSequence: null,
        queuedAt: null
      };
      await writeDownload(metadata);
      void captureOfflineArtwork(metadata);
      return { status: "completed", download: metadata };
    } catch (error) {
      try {
        if (writable && task.pauseRequested) {
          await writable.close();
          writable = null;
        } else if (writable) {
          await writable.abort();
          writable = null;
        }
      } catch (_) {}
      if (task.pauseRequested) {
        metadata = {
          ...metadata,
          status: "paused",
          completedAt: null,
          queueSequence: null,
          queuedAt: null,
          downloadedBytes: await getOpfsFileSize(metadata.fileName).catch(
            () => metadata.downloadedBytes || 0
          ),
          error: ""
        };
        await writeDownload(metadata).catch(() => {});
        return { status: "paused", download: metadata };
      }
      if (task.cancelRequested || error?.name === "AbortError") {
        await removeOpfsFile(metadata.fileName).catch(() => {});
        await removeMetadata(downloadId).catch(() => {});
        return { status: "cancelled", downloadId };
      }
      const failed = {
        ...metadata,
        status: "failed",
        completedAt: null,
        queueSequence: null,
        queuedAt: null,
        downloadedBytes: await getOpfsFileSize(metadata.fileName).catch(
          () => metadata.downloadedBytes || 0
        ),
        error: "Download failed"
      };
      await writeDownload(failed).catch(() => {});
      throw error;
    } finally {
      if (!completed && writable) {
        try {
          await writable.abort();
        } catch (_) {}
      }
      activeDownloads.delete(downloadId);
    }
  })();
  activeDownloads.set(downloadId, task);
  return task.promise;
}

export async function cancelBrowserOfflineDownload(downloadId) {
  const active = activeDownloads.get(downloadId);
  if (!active) return false;
  active.cancelRequested = true;
  active.controller.abort();
  try {
    await active.promise;
  } catch (_) {}
  return true;
}

export async function pauseBrowserOfflineDownload(downloadId) {
  const active = activeDownloads.get(downloadId);
  if (!active) return false;
  active.pauseRequested = true;
  active.controller.abort();
  try {
    await active.promise;
  } catch (_) {}
  return true;
}

async function cleanupUnusedSeriesPackage(seriesId) {
  const id = text(seriesId);
  if (!id) return;
  const remaining = await listAllDownloads();
  if (remaining.some((download) => text(download?.seriesPackageId) === id)) return;
  const series = await readSeriesRecord(id);
  if (series) {
    await Promise.all([
      removeArtworkFile(series.localSeriesPosterFile),
      removeArtworkFile(series.localTextlessPosterFile),
      removeArtworkFile(series.localBackdropFile),
      removeArtworkFile(series.localLogoFile)
    ]);
  }
  await removeSeriesRecord(id);
}

export async function deleteBrowserOfflineDownload(downloadId) {
  if (!downloadId) return;
  await cancelBrowserOfflineDownload(downloadId);
  const download = await getOfflineDownload(downloadId);
  const sharedSeriesId = isSharedSeriesEpisode(download) ? download.seriesPackageId : "";
  await deleteOfflineSubtitlesForCopy(downloadId);
  if (download?.fileName) await removeOpfsFile(download.fileName);
  if (sharedSeriesId) {
    await removeArtworkFile(download?.localPosterFile);
    await removeMetadata(downloadId);
    await cleanupUnusedSeriesPackage(sharedSeriesId);
    return;
  }
  await Promise.all([
    removeArtworkFile(download?.localPosterFile),
    removeArtworkFile(download?.localBackdropFile),
    removeArtworkFile(download?.localSeriesPosterFile),
    removeArtworkFile(download?.localTextlessPosterFile),
    removeArtworkFile(download?.localLogoFile)
  ]);
  await removeMetadata(downloadId);
}

export async function getBrowserOfflineFile(downloadId) {
  let download = await getOfflineDownload(downloadId);
  if (download?.status !== "completed" || !download.fileName) return null;
  try {
    const directory = await getDownloadsDirectory(false);
    const file = await (await directory.getFileHandle(download.fileName)).getFile();
    if (!download.mediaTypeVerified) {
      const bytes = new Uint8Array(
        await file.slice(0, Math.min(Number(file.size) || 0, SNIFF_BYTES)).arrayBuffer()
      );
      const detected = detectMediaMimeTypeFromBytes(bytes);
      if (detected) {
        download = await writeDownload({
          ...download,
          mimeType: detected,
          mediaTypeVerified: true
        });
      }
    }
    return { download, file };
  } catch (_) {
    await writeDownload({
      ...download,
      status: "failed",
      completedAt: null,
      error: "Offline file is unavailable"
    }).catch(() => {});
    return null;
  }
}

// A conversion is only committed after its producer finished and the output
// exists. The original file stays in place on failure, and is removed only after
// the metadata points at the verified replacement.
export async function completeBrowserOfflineDownloadConversion(
  downloadId,
  {
    sourceFileName = "",
    outputFileName = "",
    skipped = false,
    method = "",
    route = "",
    error = ""
  } = {}
) {
  const current = await readDownload(downloadId);
  const stale = Boolean(
    !current ||
    current.status !== "completed" ||
    (sourceFileName && current.fileName !== sourceFileName)
  );
  if (stale) {
    if (outputFileName) await removeOpfsFile(outputFileName).catch(() => {});
    return null;
  }
  if (error) {
    if (outputFileName) await removeOpfsFile(outputFileName).catch(() => {});
    return writeDownload({
      ...current,
      offlineConversionStatus: "failed",
      offlineConversionError: String(error).slice(0, 600),
      offlineConversionMethod: method || current.offlineConversionMethod || "",
      offlineConversionRoute: route || current.offlineConversionRoute || "",
      offlineConversionFinishedAt: now()
    });
  }
  if (skipped) {
    return writeDownload({
      ...current,
      offlineConversionStatus: "skipped",
      offlineConversionError: "",
      offlineConversionMethod: "direct",
      offlineConversionRoute: "none",
      offlineConversionFinishedAt: now()
    });
  }
  const outputSize = await getOpfsFileSize(outputFileName).catch(() => 0);
  if (!(outputSize > 0)) {
    if (outputFileName) await removeOpfsFile(outputFileName).catch(() => {});
    return writeDownload({
      ...current,
      offlineConversionStatus: "failed",
      offlineConversionError: "Converted file is empty",
      offlineConversionMethod: method || current.offlineConversionMethod || "",
      offlineConversionRoute: route || current.offlineConversionRoute || "",
      offlineConversionFinishedAt: now()
    });
  }
  const previousFileName = current.fileName;
  const updated = await writeDownload({
    ...current,
    fileName: outputFileName,
    opfsPath: `${OPFS_DIRECTORY_NAME}/${outputFileName}`,
    downloadedBytes: outputSize,
    totalBytes: outputSize,
    mimeType: "video/mp4",
    mediaTypeVerified: true,
    offlineConversionStatus: "completed",
    offlineConversionError: "",
    offlineConversionMethod: method || "transcode",
    offlineConversionRoute: route || "",
    offlineConversionSourceFileName: previousFileName || "",
    offlineConversionSourceMimeType: current.mimeType || "",
    offlineConversionFinishedAt: now()
  });
  if (previousFileName && previousFileName !== outputFileName) {
    await removeOpfsFile(previousFileName).catch(() => {});
  }
  return updated;
}
