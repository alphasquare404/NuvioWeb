import { LocalStore } from "../../core/storage/localStore.js";
import { ProfileManager } from "../../core/profile/profileManager.js";
import { registerAccountRuntimeResetHandler } from "../../core/auth/accountLocalDataReset.js";
import { CollectionsIdb } from "./collectionsIdb.js";

const KEY = "collectionsState";
const listeners = new Set();

function notifyListeners(profileId, collections) {
  const snapshot = cloneCollections(collections);
  listeners.forEach((listener) => {
    try {
      listener({ profileId: String(profileId), collections: snapshot });
    } catch (error) {
      console.warn("Collection store listener failed", error);
    }
  });
}

export const CollectionPosterShape = {
  POSTER: "POSTER",
  LANDSCAPE: "LANDSCAPE",
  SQUARE: "SQUARE"
};

export const CollectionFolderViewMode = {
  TABBED_GRID: "TABBED_GRID",
  ROWS: "ROWS",
  FOLLOW_LAYOUT: "FOLLOW_LAYOUT"
};

function stringOrEmpty(value) {
  return String(value || "").trim();
}

function resolveProfileId(profileId = null) {
  return String(profileId ?? ProfileManager.getActiveProfileId() ?? "1");
}

function stringOrNull(value) {
  const normalized = stringOrEmpty(value);
  return normalized || null;
}

function optionalGenre(value) {
  const genre = stringOrNull(value);
  return genre?.toLowerCase() === "none" ? null : genre;
}

function normalizePosterShape(value) {
  const normalized = stringOrEmpty(value).toUpperCase();
  if (normalized === "LANDSCAPE" || normalized === "WIDE") {
    return CollectionPosterShape.LANDSCAPE;
  }
  if (normalized === "POSTER") {
    return CollectionPosterShape.POSTER;
  }
  return CollectionPosterShape.SQUARE;
}

function normalizeFolderViewMode(value) {
  const normalized = stringOrEmpty(value).toUpperCase();
  if (normalized === "ROWS") {
    return CollectionFolderViewMode.ROWS;
  }
  if (normalized === "FOLLOW_LAYOUT") {
    return CollectionFolderViewMode.FOLLOW_LAYOUT;
  }
  return CollectionFolderViewMode.TABBED_GRID;
}

// Number(null) is 0 and Number("") is 0, so the old Number.isFinite(Number(value))
// guard turned "unset" into a real filter. That matters twice: it made
// normalization non-idempotent (a null written on the first pass became 0 on the
// next read, which readEnvelope persists), and 0 is not a harmless value for the
// TMDB bounds -- vote_average.lte=0 hides every title with a rating above zero,
// so collection folders opened up empty.
function nullableNumber(value) {
  if (value == null || (typeof value === "string" && value.trim() === "")) {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

// Zero is the stored spelling of "no rating bound": normalization used to turn a
// null bound into 0, and a real filter at 0 is meaningless (TMDB ratings start at
// zero). Treating it as unset also repairs profiles already written with the bad
// value instead of only fixing imports made from now on.
function nullableRatingBound(value) {
  const number = nullableNumber(value);
  return number !== null && number > 0 ? number : null;
}

function normalizeTmdbFilters(value = {}) {
  const raw = value && typeof value === "object" ? value : {};
  const voteCountGte = nullableNumber(raw.voteCountGte);
  return {
    withGenres: stringOrNull(raw.withGenres),
    withoutGenres: stringOrNull(raw.withoutGenres),
    releaseDateGte: stringOrNull(raw.releaseDateGte),
    releaseDateLte: stringOrNull(raw.releaseDateLte),
    voteAverageGte: nullableRatingBound(raw.voteAverageGte),
    voteAverageLte: nullableRatingBound(raw.voteAverageLte),
    voteCountGte: voteCountGte === null ? null : Math.trunc(voteCountGte),
    withOriginalLanguage: stringOrNull(raw.withOriginalLanguage),
    withOriginCountry: stringOrNull(raw.withOriginCountry),
    withKeywords: stringOrNull(raw.withKeywords),
    withoutKeywords: stringOrNull(raw.withoutKeywords),
    withCompanies: stringOrNull(raw.withCompanies),
    withoutCompanies: stringOrNull(raw.withoutCompanies),
    withNetworks: stringOrNull(raw.withNetworks),
    year:
      Number.isFinite(Number(raw.year)) && Number(raw.year) > 0
        ? Math.trunc(Number(raw.year))
        : null,
    watchRegion: stringOrNull(raw.watchRegion),
    withWatchProviders: stringOrNull(raw.withWatchProviders),
    withoutWatchProviders: stringOrNull(raw.withoutWatchProviders)
  };
}

function normalizeCollectionSource(source = {}) {
  const raw = source && typeof source === "object" ? source : {};
  const provider = stringOrEmpty(raw.provider || "addon").toLowerCase();
  if (provider === "tmdb") {
    const tmdbSourceType = stringOrEmpty(raw.tmdbSourceType).toUpperCase();
    if (!tmdbSourceType) {
      return null;
    }
    return {
      provider: "tmdb",
      tmdbSourceType,
      title: stringOrEmpty(
        raw.title || tmdbSourceType.replace(/^./, (match) => match.toUpperCase())
      ),
      tmdbId: Number.isFinite(Number(raw.tmdbId)) ? Math.trunc(Number(raw.tmdbId)) : null,
      mediaType: stringOrEmpty(raw.mediaType || "MOVIE").toUpperCase() === "TV" ? "TV" : "MOVIE",
      sortBy: stringOrEmpty(raw.sortBy || "popularity.desc") || "popularity.desc",
      filters: normalizeTmdbFilters(raw.filters)
    };
  }
  if (provider === "trakt") {
    const traktListId = Number(raw.traktListId);
    if (!Number.isFinite(traktListId) || traktListId <= 0) {
      return null;
    }
    return {
      provider: "trakt",
      title: stringOrEmpty(raw.title || `List ${Math.trunc(traktListId)}`),
      traktListId: Math.trunc(traktListId),
      mediaType: stringOrEmpty(raw.mediaType || "MOVIE").toUpperCase() === "TV" ? "TV" : "MOVIE",
      sortBy: stringOrEmpty(raw.sortBy || "rank") || "rank",
      sortHow: stringOrEmpty(raw.sortHow || "asc") || "asc"
    };
  }

  const addonBaseUrl = stringOrNull(
    raw.addonBaseUrl || raw.addon_base_url || raw.baseUrl || raw.base_url || raw.addonUrl || raw.url
  );
  const addonId = stringOrEmpty(raw.addonId || raw.addon_id || addonBaseUrl);
  const type = stringOrEmpty(raw.type || raw.apiType || raw.api_type).toLowerCase();
  const catalogId = stringOrEmpty(raw.catalogId || raw.catalog_id);
  if (!addonId || !type || !catalogId) {
    return null;
  }
  return {
    provider: "addon",
    addonId,
    addonBaseUrl,
    addonName: stringOrNull(raw.addonName || raw.addon_name || raw.providerName),
    type,
    catalogId,
    catalogName: stringOrNull(raw.catalogName || raw.catalog_name || raw.title || raw.name),
    title: stringOrEmpty(raw.title || raw.catalogName || raw.catalog_name || raw.name),
    genre: optionalGenre(raw.genre)
  };
}

export function getCollectionFolderSources(folder = {}) {
  const primary = Array.isArray(folder.sources) ? folder.sources : [];
  if (primary.length) {
    return primary.map((source) => normalizeCollectionSource(source)).filter(Boolean);
  }
  const catalogSources = Array.isArray(folder.catalogSources) ? folder.catalogSources : [];
  return catalogSources
    .map((source) => normalizeCollectionSource({ ...source, provider: "addon" }))
    .filter(Boolean);
}

function normalizeFolder(folder = {}) {
  const id = stringOrEmpty(folder.id);
  const title = stringOrEmpty(folder.title);
  if (!id || !title) {
    return null;
  }
  const sources = getCollectionFolderSources(folder);
  return {
    id,
    title,
    coverImageUrl: stringOrNull(folder.coverImageUrl),
    focusGifUrl: stringOrNull(folder.focusGifUrl),
    focusGifEnabled: folder.focusGifEnabled !== false,
    coverEmoji: stringOrNull(folder.coverEmoji),
    tileShape: normalizePosterShape(folder.tileShape),
    hideTitle: Boolean(folder.hideTitle),
    sources,
    catalogSources: sources
      .filter((source) => source.provider === "addon")
      .map((source) => ({
        addonId: source.addonId,
        addonBaseUrl: source.addonBaseUrl || null,
        addonName: source.addonName || null,
        type: source.type,
        catalogId: source.catalogId,
        catalogName: source.catalogName || null,
        title: source.title || source.catalogName || null,
        genre: source.genre || null
      })),
    heroBackdropUrl: stringOrNull(folder.heroBackdropUrl),
    heroVideoUrl: stringOrNull(folder.heroVideoUrl),
    titleLogoUrl: stringOrNull(folder.titleLogoUrl)
  };
}

export function normalizeCollection(collection = {}) {
  const id = stringOrEmpty(collection.id);
  const title = stringOrEmpty(collection.title);
  if (!id || !title) {
    return null;
  }
  return {
    id,
    title,
    backdropImageUrl: stringOrNull(collection.backdropImageUrl),
    pinToTop: Boolean(collection.pinToTop),
    focusGlowEnabled: collection.focusGlowEnabled !== false,
    viewMode: normalizeFolderViewMode(collection.viewMode),
    showAllTab: collection.showAllTab !== false,
    folders: (Array.isArray(collection.folders) ? collection.folders : [])
      .map((folder) => normalizeFolder(folder))
      .filter(Boolean)
  };
}

function normalizeState(value = {}) {
  const raw = Array.isArray(value)
    ? { collections: value }
    : value && typeof value === "object"
      ? value
      : {};
  return {
    collections: (Array.isArray(raw.collections) ? raw.collections : [])
      .map((collection) => normalizeCollection(collection))
      .filter(Boolean)
  };
}

// Collection state lives in IndexedDB, keyed by profile id. The rest of the app
// keeps its synchronous API: reads come from an in-memory cache that hydrate()
// fills once at startup, writes update the cache first and persist after.
// flush() is what a pull awaits to know the write actually landed.
const LEGACY_STORAGE_VERSION_KEY = "collectionsStorageVersion";
const STORAGE_VERSION = 2;

let cache = null;
let hydratePromise = null;
const pendingWrites = new Map();

function ensureCache() {
  if (!cache) {
    cache = new Map();
  }
  return cache;
}

function cloneCollections(collections = []) {
  return JSON.parse(JSON.stringify(Array.isArray(collections) ? collections : []));
}

function normalizeCollections(value) {
  return normalizeState({ collections: value }).collections;
}

function generateId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `collection_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

// The pre-IndexedDB shape: a profile-scoped envelope under localStorage, or a
// bare array/object from before profiles existed. The bare shape belonged to
// whichever profile was active when it was first read, and this migration keeps
// that behaviour instead of inventing a wider distribution.
function readLegacyCollections() {
  const raw = LocalStore.get(KEY, null);
  if (raw == null) {
    return null;
  }
  if (raw && typeof raw === "object" && raw.__profileScoped === true && raw.profiles) {
    const profiles = {};
    Object.entries(raw.profiles || {}).forEach(([profileId, slice]) => {
      profiles[String(profileId)] = normalizeCollections(slice?.collections || slice || []);
    });
    return { profiles };
  }
  return { profiles: { [resolveProfileId(null)]: normalizeCollections(raw) } };
}

function clearLegacyCollections() {
  try {
    LocalStore.remove(KEY);
    LocalStore.set(LEGACY_STORAGE_VERSION_KEY, STORAGE_VERSION);
  } catch (_error) {
    // Diagnostic marker only.
  }
}

// Browsers without IndexedDB fall back to one localStorage envelope. That can
// fail for size, and the failure is reported rather than ignored so a pull is
// never recorded as persisted when it was not.
function persistLegacyEnvelope() {
  const envelope = { __profileScoped: true, version: 1, profiles: {} };
  ensureCache().forEach((collections, profileId) => {
    envelope.profiles[String(profileId)] = { collections };
  });
  return LocalStore.set(KEY, envelope) !== false;
}

function persistProfile(profileId, collections) {
  const write = CollectionsIdb.save(profileId, collections).then((saved) => {
    if (saved) {
      return true;
    }
    return CollectionsIdb.isAvailable() ? false : persistLegacyEnvelope();
  });
  pendingWrites.set(String(profileId), write);
  return write;
}

async function hydrateInternal() {
  const memory = ensureCache();
  const fromIdb = await CollectionsIdb.loadAll();
  if (fromIdb) {
    Object.entries(fromIdb).forEach(([profileId, collections]) => {
      memory.set(String(profileId), normalizeCollections(collections));
    });
  }
  const legacy = readLegacyCollections();
  if (legacy) {
    Object.entries(legacy.profiles).forEach(([profileId, collections]) => {
      if (!memory.has(String(profileId)) && collections.length) {
        memory.set(String(profileId), collections);
        void persistProfile(String(profileId), collections);
      }
    });
    clearLegacyCollections();
  }
  const activeProfileId = resolveProfileId(null);
  notifyListeners(activeProfileId, memory.get(activeProfileId) || []);
  return memory;
}

function readProfile(profileId) {
  const memory = ensureCache();
  const resolvedProfileId = resolveProfileId(profileId);
  if (!hydratePromise) {
    void hydrate();
  }
  if (!memory.has(resolvedProfileId)) {
    return null;
  }
  return memory.get(resolvedProfileId);
}

function queueCollectionSync(profileId = null, mutation = null) {
  import("../../core/profile/collectionSyncService.js")
    .then(({ CollectionSyncService }) => CollectionSyncService.triggerPush(profileId, mutation))
    .catch((error) => {
      console.warn("Collection sync enqueue failed", error);
    });
}

export function hydrate() {
  if (!hydratePromise) {
    hydratePromise = hydrateInternal().catch((error) => {
      console.warn("Collection hydration failed", error);
      hydratePromise = null;
      return ensureCache();
    });
  }
  return hydratePromise;
}

export function buildCollectionHomeKey(collection = {}) {
  return `collection_${stringOrEmpty(collection.id)}`;
}

export const CollectionsStore = {
  generateId,

  hydrate,

  getState() {
    return { collections: cloneCollections(readProfile(null) || []) };
  },

  getStateForProfile(profileId) {
    return { collections: cloneCollections(readProfile(profileId) || []) };
  },

  get() {
    return cloneCollections(readProfile(null) || []);
  },

  getForProfile(profileId) {
    return cloneCollections(readProfile(profileId) || []);
  },

  subscribe(listener) {
    if (typeof listener !== "function") {
      return () => {};
    }
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  replaceForProfile(profileId, collections = [], { silentSync = false } = {}) {
    const memory = ensureCache();
    const resolvedProfileId = resolveProfileId(profileId);
    const previous = memory.get(resolvedProfileId) || [];
    const normalized = normalizeCollections(collections);
    memory.set(resolvedProfileId, normalized);
    notifyListeners(resolvedProfileId, normalized);
    void persistProfile(resolvedProfileId, normalized);
    if (!silentSync) {
      queueCollectionSync(resolvedProfileId, {
        before: cloneCollections(previous),
        after: cloneCollections(normalized)
      });
    }
    return cloneCollections(normalized);
  },

  replace(collections = [], options = {}) {
    return this.replaceForProfile(options.profileId, collections, options);
  },

  exportToJson(collections = []) {
    return JSON.stringify(normalizeCollections(collections));
  },

  importFromJson(json = "") {
    if (!stringOrEmpty(json)) {
      return [];
    }
    try {
      const parsed = JSON.parse(String(json));
      return normalizeState(parsed).collections;
    } catch (_) {
      return [];
    }
  },

  exportCurrentProfileJson(profileId = null) {
    return this.exportToJson(this.getForProfile(profileId));
  },

  upsertCollection(collection, options = {}) {
    const normalized = normalizeCollection(collection);
    if (!normalized) {
      return this.getForProfile(options.profileId);
    }
    const current = this.getForProfile(options.profileId);
    const next = current.filter((entry) => entry.id !== normalized.id);
    next.push(normalized);
    return this.replaceForProfile(options.profileId, next, options);
  },

  removeCollection(collectionId, options = {}) {
    const id = stringOrEmpty(collectionId);
    const next = this.getForProfile(options.profileId).filter((entry) => entry.id !== id);
    return this.replaceForProfile(options.profileId, next, options);
  },

  /** Settle every queued write. False when one of them did not land. */
  async flush() {
    const writes = Array.from(pendingWrites.values());
    pendingWrites.clear();
    if (!writes.length) {
      return true;
    }
    const settled = await Promise.allSettled(writes);
    return settled.every((entry) => entry.status === "fulfilled" && entry.value !== false);
  },

  async removeProfile(profileId) {
    const resolvedProfileId = resolveProfileId(profileId);
    ensureCache().delete(resolvedProfileId);
    pendingWrites.delete(resolvedProfileId);
    notifyListeners(resolvedProfileId, []);
    if (CollectionsIdb.isAvailable()) {
      await CollectionsIdb.remove(resolvedProfileId);
    } else {
      persistLegacyEnvelope();
    }
  },

  async resetAll() {
    if (cache) {
      cache.clear();
    }
    pendingWrites.clear();
    try {
      LocalStore.remove(KEY);
      LocalStore.remove(LEGACY_STORAGE_VERSION_KEY);
    } catch (_error) {
      // Nothing left to clear.
    }
    await CollectionsIdb.clear();
    // Signing out must leave the next account to hydrate from scratch.
    hydratePromise = null;
    notifyListeners(resolveProfileId(null), []);
  }
};

registerAccountRuntimeResetHandler(() => CollectionsStore.resetAll());
