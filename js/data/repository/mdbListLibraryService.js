import { MdbListAuthService } from "./mdbListAuthService.js";
import { ProfileManager } from "../../core/profile/profileManager.js";

const WATCHLIST_KEY = "watchlist";
const LIBRARY_TTL_MS = 15 * 60_000;

let cache = null;
const inFlight = new Map();
const mutations = new Map();
const cooldowns = new Map();
let generation = 0;

function activeProfileId() {
  return String(ProfileManager.getActiveProfileId() || "1");
}

function firstNonEmpty(...values) {
  for (const value of values) {
    const normalized = String(value ?? "").trim();
    if (normalized) return normalized;
  }
  return "";
}

function numberOrNull(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function imageUrl(value, size) {
  const normalized = String(value || "").trim();
  if (!normalized) return "";
  if (/^https?:\/\//i.test(normalized)) return normalized;
  if (normalized.startsWith("/") && !normalized.startsWith("//")) {
    return `https://image.tmdb.org/t/p/${size}${normalized}`;
  }
  return "";
}

function itemSource(row = {}) {
  const movie = row.movie && typeof row.movie === "object" ? row.movie : null;
  const show = row.show && typeof row.show === "object" ? row.show : null;
  const source = movie || show || row;
  const declared = String(
    row.mediatype || row.media_type || row.type || (movie ? "movie" : show ? "show" : "")
  ).toLowerCase();
  const contentType = ["show", "series", "tv", "anime"].includes(declared) ? "series" : "movie";
  return { source, contentType };
}

function canonicalContentId(row = {}, source = {}) {
  const ids = source.ids && typeof source.ids === "object" ? source.ids : row.ids || {};
  const imdb = firstNonEmpty(
    row.imdb_id,
    row.imdbId,
    source.imdb_id,
    source.imdbId,
    ids.imdb,
    ids.imdbid
  );
  const tmdb = numberOrNull(
    row.id ?? row.tmdb_id ?? source.id ?? source.tmdb_id ?? ids.tmdb ?? ids.tmdbid
  );
  const trakt = numberOrNull(row.trakt_id ?? source.trakt_id ?? ids.trakt);
  if (/^tt\d+$/i.test(imdb)) {
    return { contentId: imdb, imdb, tmdb: tmdb > 0 ? tmdb : null, trakt: trakt > 0 ? trakt : null };
  }
  if (tmdb > 0) return { contentId: `tmdb:${tmdb}`, imdb: null, tmdb, trakt: null };
  if (trakt > 0) return { contentId: `trakt:${trakt}`, imdb: null, tmdb: null, trakt };
  const tvdb = numberOrNull(row.tvdb_id ?? source.tvdb_id ?? ids.tvdb ?? ids.tvdbid);
  if (tvdb > 0) return { contentId: `tvdb:${tvdb}`, imdb: null, tmdb: null, trakt: null };
  const mdblist = firstNonEmpty(ids.mdblist);
  if (mdblist) return { contentId: `mdblist:${mdblist}`, imdb: null, tmdb: null, trakt: null };
  return null;
}

function parseDate(value) {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseMdbListWatchlist(payload, listKey = WATCHLIST_KEY) {
  const root = payload;
  const rows = Array.isArray(root)
    ? root
    : root && typeof root === "object"
      ? Array.isArray(root.items)
        ? root.items
        : [
            ...(Array.isArray(root.movies)
              ? root.movies.map((row) => ({ ...row, mediatype: row.mediatype || "movie" }))
              : []),
            ...(Array.isArray(root.shows)
              ? root.shows.map((row) => ({ ...row, mediatype: row.mediatype || "show" }))
              : [])
          ]
      : [];
  return rows
    .map((row) => {
      if (!row || typeof row !== "object") return null;
      const { source, contentType } = itemSource(row);
      const ids = canonicalContentId(row, source);
      if (!ids) return null;
      const title = firstNonEmpty(source.title, source.name, row.title, row.name, ids.contentId);
      const year = numberOrNull(source.release_year ?? source.year ?? row.release_year ?? row.year);
      const listedAt =
        parseDate(
          row.listed_at ??
            row.added_at ??
            row.watchlist_at ??
            row.last_updated_at ??
            source.listed_at
        ) || Date.now();
      return {
        id: ids.contentId,
        type: contentType,
        contentId: ids.contentId,
        contentType,
        title,
        name: title,
        year,
        releaseInfo: year ? String(year) : "",
        poster: imageUrl(source.poster ?? row.poster, "w500"),
        background: imageUrl(source.backdrop ?? source.background ?? row.backdrop, "w1280"),
        description: firstNonEmpty(
          source.description,
          source.overview,
          row.description,
          row.overview
        ),
        imdbRating: null,
        genres: Array.isArray(row.genres)
          ? row.genres
              .map((genre) =>
                typeof genre === "string" ? genre : firstNonEmpty(genre?.name, genre?.slug)
              )
              .filter(Boolean)
          : [],
        addonBaseUrl: null,
        imdbId: ids.imdb,
        tmdbId: ids.tmdb,
        traktId: ids.trakt,
        source: "mdblist_library",
        listedAt,
        updatedAt: listedAt,
        listKeys: [listKey],
        listMeta: { [listKey]: { listedAt, traktRank: null } }
      };
    })
    .filter(Boolean);
}

export function parseMdbListUserLists(payload, category = "list", accountId = null) {
  const rows = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray(payload.lists)
      ? payload.lists
      : [];
  return rows
    .map((row) => {
      if (!row || typeof row !== "object") return null;
      const id = numberOrNull(
        row.id ??
          row.list_id ??
          (Array.isArray(row.ids) && row.ids.length === 1 ? row.ids[0] : null)
      );
      if (!Number.isSafeInteger(id) || id < 1) return null;
      const mediaType = row.mediatype == null ? null : String(row.mediatype).toLowerCase();
      const supportedType =
        mediaType === "movie"
          ? "movie"
          : ["show", "series", "tv", "anime"].includes(mediaType)
            ? "series"
            : null;
      if (mediaType && !supportedType) return null;
      const type = String(row.type || "static").toLowerCase();
      const dynamic = row.dynamic === true || type === "dynamic";
      if (
        ["list", "dynamic"].includes(category) &&
        accountId &&
        row.user_id != null &&
        String(row.user_id) !== String(accountId)
      )
        return null;
      if (category === "list" && (dynamic || type !== "static")) return null;
      if (category === "dynamic" && !dynamic) return null;
      if (category === "liked" && accountId && String(row.user_id) === String(accountId))
        return null;
      const title = firstNonEmpty(row.name, row.title, `List ${id}`);
      return {
        key: category === "list" ? `list:${id}` : `mdblist:${category}:${id}`,
        listId: id,
        title,
        type: category === "list" ? "personal" : "external",
        isMembershipDestination: category === "list",
        category,
        supportedContentTypes: supportedType ? [supportedType] : ["movie", "series"],
        description: firstNonEmpty(row.description),
        privacy: row.private === true ? "private" : "public",
        sortBy: firstNonEmpty(row.sort_by, "ranked") || null,
        sortHow: firstNonEmpty(row.sort_how, "asc") || null,
        updatedAt: parseDate(row.updated_at ?? row.last_updated_at ?? row.created_at)
      };
    })
    .filter(Boolean);
}

function membershipBody(item = {}, { watchlist = true } = {}) {
  const contentId = String(item.itemId || item.id || item.contentId || "").trim();
  const imdb = firstNonEmpty(
    item.imdbId,
    item.imdb_id,
    /^tt\d+$/i.test(contentId) ? contentId : ""
  );
  const tmdb = numberOrNull(
    item.tmdbId ?? item.tmdb_id ?? (contentId.match(/^tmdb:(\d+)$/i)?.[1] || null)
  );
  const trakt = numberOrNull(
    item.traktId ?? item.trakt_id ?? (contentId.match(/^trakt:(\d+)$/i)?.[1] || null)
  );
  const ids = {
    ...(imdb ? { imdb } : {}),
    ...(tmdb > 0 ? { tmdb } : {}),
    ...(trakt > 0 ? { trakt } : {})
  };
  if (!Object.keys(ids).length) return null;
  const isSeries = ["series", "show", "tv"].includes(
    String(item.itemType || item.type || "movie").toLowerCase()
  );
  return {
    [isSeries ? "shows" : "movies"]: [watchlist ? { ids } : ids]
  };
}

function normalizeMembership(changes = {}) {
  return changes && typeof changes === "object" ? changes : {};
}

function listQuery() {
  return {
    limit: 1000,
    unified: "true",
    append_to_response: "poster,description,genres"
  };
}

function scope() {
  const auth = MdbListAuthService.getCurrentAuthState();
  return {
    profile: activeProfileId(),
    account: String(auth.userId || auth.username || auth.accessToken || ""),
    userId: auth.userId,
    generation
  };
}

function checkScope(expected) {
  const current = scope();
  if (
    current.profile !== expected.profile ||
    current.account !== expected.account ||
    current.generation !== expected.generation ||
    !MdbListAuthService.isAuthenticated()
  ) {
    throw Object.assign(new Error("MDBList account changed"), { code: "mdblist_scope_changed" });
  }
}

async function request(expected, path, options) {
  checkScope(expected);
  const result = await MdbListAuthService.apiRequest(path, options);
  checkScope(expected);
  if (!result.response.ok) {
    const retryAfter = result.response.headers?.get?.("Retry-After");
    throw Object.assign(new Error(`MDBList request failed (${result.response.status})`), {
      status: result.response.status,
      retryAfter
    });
  }
  return result;
}

function nextPage(payload, response) {
  const page = payload?.pagination || payload || {};
  const cursor = page.next_cursor || response?.headers?.get?.("X-Next-Cursor");
  if (cursor) return { cursor: String(cursor) };
  const offset = Number(page.offset),
    limit = Number(page.limit),
    total = Number(page.total);
  const more =
    page.has_more ??
    (page.offset != null && page.limit != null && page.total != null && offset + limit < total);
  if (more) {
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      offset + limit > 2147483647
    )
      throw new Error("Invalid MDBList pagination");
    return { offset: String(offset + limit) };
  }
  if (String(response?.headers?.get?.("X-Has-More")).toLowerCase() === "true")
    throw new Error("Invalid MDBList pagination");
  return null;
}

async function pages(expected, path, initial, decode, { readOnly = false } = {}) {
  let query = initial;
  const seen = new Set(),
    entries = [],
    ids = new Set();
  for (let i = 0; i < 100; i++) {
    const fingerprint = JSON.stringify(query);
    if (seen.has(fingerprint)) throw new Error("Invalid MDBList pagination");
    seen.add(fingerprint);
    const { response, payload } = await request(expected, path, { query });
    const page = decode(payload);
    const before = entries.length;
    for (const entry of page) {
      const id = entry.contentId ? `${entry.type}:${entry.contentId}` : entry.key;
      if (!ids.has(id)) {
        ids.add(id);
        entries.push(entry);
      }
    }
    if (readOnly && page.length && before === entries.length) return entries;
    const next = nextPage(payload, response);
    if (!next) return entries;
    query = { ...initial, ...next };
  }
  throw new Error("Invalid MDBList pagination");
}

function itemsPath(list) {
  if (list.key === WATCHLIST_KEY) return "/watchlist/items";
  return `/${list.category === "external" ? "external/lists" : "lists"}/${list.listId}/items`;
}

function mergeLibraryItems(entries) {
  const merged = new Map();
  entries.forEach((entry) => {
    const key = `${entry.type}:${entry.contentId}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...entry, listKeys: [...entry.listKeys], listMeta: { ...entry.listMeta } });
      return;
    }
    entry.listKeys.forEach((listKey) => {
      if (!existing.listKeys.includes(listKey)) existing.listKeys.push(listKey);
      existing.listMeta[listKey] = entry.listMeta[listKey];
    });
    existing.listedAt = Math.max(Number(existing.listedAt || 0), Number(entry.listedAt || 0));
  });
  return [...merged.values()];
}

async function fetchLibrary(expected, previous, force) {
  const owned = await pages(
    expected,
    "/lists/user",
    { unified: "false", sort: "ranked" },
    (payload) => [
      ...parseMdbListUserLists(payload, "list", expected.userId),
      ...parseMdbListUserLists(payload, "dynamic", expected.userId)
    ]
  );
  const lists = [...owned];
  for (const category of ["external", "liked"]) {
    try {
      const path = category === "external" ? "/external/lists/user" : "/lists/liked";
      lists.push(
        ...(await pages(expected, path, { limit: "100", offset: "0" }, (payload) =>
          parseMdbListUserLists(payload, category, expected.userId)
        ))
      );
    } catch (error) {
      if (error.status === 429 || error.code === "mdblist_scope_changed") throw error;
      lists.push(...(previous?.lists || []).filter((list) => list.category === category));
    }
  }
  const watchlist = {
    key: WATCHLIST_KEY,
    title: "Watchlist",
    type: "watchlist",
    isMembershipDestination: true,
    traktListId: null,
    slug: null
  };
  const byList = {};
  for (const list of [watchlist, ...lists]) {
    const old = previous?.lists?.find((entry) => entry.key === list.key);
    if (
      !force &&
      list.updatedAt &&
      old?.updatedAt === list.updatedAt &&
      previous?.byList?.[list.key]
    ) {
      byList[list.key] = previous.byList[list.key];
      continue;
    }
    byList[list.key] = await pages(
      expected,
      itemsPath(list),
      listQuery(),
      (payload) => parseMdbListWatchlist(payload, list.key),
      { readOnly: list.type === "external" }
    );
    byList[list.key].forEach((item, rank) => {
      item.listMeta[list.key].traktRank = rank;
    });
  }
  return {
    tabs: [watchlist, ...lists],
    lists,
    byList,
    items: mergeLibraryItems(Object.values(byList).flat())
  };
}

async function ensureLibrary({ maxAgeMs = LIBRARY_TTL_MS, force = false } = {}) {
  if (!MdbListAuthService.isAuthenticated()) return { items: [], tabs: [] };
  const expected = scope();
  const same = (entry) =>
    entry &&
    entry.scope.profile === expected.profile &&
    entry.scope.account === expected.account &&
    entry.scope.generation === expected.generation;
  const previous = same(cache) ? cache : null;
  const age = Date.now() - Number(previous?.fetchedAt || 0);
  if (!force && previous && age >= 0 && age < maxAgeMs) return previous;
  const key = JSON.stringify(expected);
  const cooldown = cooldowns.get(key);
  if (cooldown && Date.now() < cooldown.until) {
    if (!force && previous) return previous;
    throw cooldown.error;
  }
  if (inFlight.has(key)) return inFlight.get(key);
  const task = fetchLibrary(expected, previous, force)
    .then((library) => {
      checkScope(expected);
      cache = { ...library, scope: expected, fetchedAt: Date.now() };
      return cache;
    })
    .catch((error) => {
      checkScope(expected);
      if (error.status === 429) {
        const seconds = Number(error.retryAfter);
        const delay =
          seconds > 0
            ? seconds * 1000
            : Math.max(0, Date.parse(error.retryAfter || "") - Date.now()) || 60_000;
        cooldowns.set(key, { error, until: Date.now() + Math.min(delay, LIBRARY_TTL_MS) });
        while (cooldowns.size > 12) cooldowns.delete(cooldowns.keys().next().value);
      }
      if (!force && previous) return previous;
      throw error;
    })
    .finally(() => {
      if (inFlight.get(key) === task) inFlight.delete(key);
    });
  inFlight.set(key, task);
  return task;
}

function itemMatches(entry, item) {
  const contentId = String(item.itemId || item.id || item.contentId || "").trim();
  const type = String(item.itemType || item.type || "").toLowerCase();
  if (type && entry.type !== (["show", "tv"].includes(type) ? "series" : type)) return false;
  const imdb = firstNonEmpty(item.imdbId, item.imdb_id);
  const tmdb = numberOrNull(item.tmdbId ?? item.tmdb_id ?? contentId.match(/^tmdb:(\d+)$/i)?.[1]);
  const trakt = numberOrNull(item.traktId ?? item.trakt_id);
  return (
    entry.contentId === contentId ||
    (imdb && entry.imdbId === imdb) ||
    (tmdb > 0 && Number(entry.tmdbId) === tmdb) ||
    (trakt > 0 && Number(entry.traktId) === trakt)
  );
}

function clearCache() {
  cache = null;
  generation++;
  cooldowns.clear();
}

function metadataBody(name, description, privacy) {
  if (
    !String(name || "").trim() ||
    String(description || "").trim() ||
    !["private", "public"].includes(privacy)
  ) {
    throw new Error("Invalid MDBList list details");
  }
  return { name: String(name).trim(), private: privacy === "private" };
}

function writableId(library, key) {
  const match = /^list:([1-9]\d*)$/.exec(key);
  if (
    !match ||
    !library.tabs.some(
      (tab) => tab.key === key && tab.type === "personal" && tab.isMembershipDestination === true
    )
  ) {
    throw new Error("Invalid MDBList list");
  }
  return match[1];
}

async function mutation(operation) {
  const initial = scope();
  const key = JSON.stringify([initial.profile, initial.account]);
  const previous = mutations.get(key) || Promise.resolve();
  const task = previous
    .catch(() => {})
    .then(async () => {
      const expected = scope();
      if (expected.profile !== initial.profile || expected.account !== initial.account) {
        throw Object.assign(new Error("MDBList account changed"), {
          code: "mdblist_scope_changed"
        });
      }
      const library = await ensureLibrary();
      checkScope(expected);
      try {
        const result = await operation(expected, library);
        checkScope(expected);
        return result;
      } finally {
        // A multi-item write may have partly succeeded, even when a later request failed.
        if (scope().profile === expected.profile && scope().account === expected.account)
          clearCache();
      }
    });
  mutations.set(key, task);
  return task.finally(() => {
    if (mutations.get(key) === task) mutations.delete(key);
  });
}

export const MdbListLibraryService = {
  async getItems({ maxAgeMs = LIBRARY_TTL_MS } = {}) {
    return (await ensureLibrary({ maxAgeMs })).items || [];
  },

  async getListTabs({ maxAgeMs = LIBRARY_TTL_MS } = {}) {
    return (await ensureLibrary({ maxAgeMs })).tabs || [];
  },

  async refresh() {
    const expected = scope();
    const pending = inFlight.get(JSON.stringify(expected));
    if (pending) await pending;
    checkScope(expected);
    return (await ensureLibrary({ force: true })).items;
  },

  clearCache,

  async getMembershipSnapshot(item = {}) {
    const { items = [], tabs = [] } = await ensureLibrary();
    const matched = items.find((entry) => itemMatches(entry, item));
    return {
      listMembership: Object.fromEntries(
        tabs.map((tab) => [
          tab.key,
          tab.isMembershipDestination === true && Boolean(matched?.listKeys?.includes(tab.key))
        ])
      )
    };
  },

  async applyMembershipChanges(item = {}, changes = {}) {
    const desired = normalizeMembership(changes).desiredMembership || {};
    if (!Object.keys(desired).length) return;
    return mutation(async (expected, library) => {
      for (const [key, value] of Object.entries(desired)) {
        if (/^mdblist:(dynamic|external|liked):[1-9]\d*$/.test(key)) continue;
        const id = key === WATCHLIST_KEY ? null : writableId(library, key);
        const body = membershipBody(item, { watchlist: key === WATCHLIST_KEY });
        if (!body) throw new Error("An external movie or show ID is required");
        const action = value ? "add" : "remove";
        const path =
          key === WATCHLIST_KEY ? `/watchlist/items/${action}` : `/lists/${id}/items/${action}`;
        await request(expected, path, { method: "POST", body });
      }
    });
  },

  async createList(name, description = "", privacy = "private") {
    const body = metadataBody(name, description, privacy);
    return mutation(async (expected) => {
      const { payload } = await request(expected, "/lists/user/add", { method: "POST", body });
      const id = Number(payload?.id);
      if (!Number.isSafeInteger(id) || id < 1) throw new Error("Invalid MDBList response");
      return `list:${id}`;
    });
  },

  async updateList(key, name, description = "", privacy = "private") {
    const body = metadataBody(name, description, privacy);
    return mutation(async (expected, library) => {
      const id = writableId(library, key);
      const { payload } = await request(expected, `/lists/${id}`, { method: "PUT", body });
      if (payload?.success !== true || String(payload.id) !== id)
        throw new Error("Invalid MDBList response");
    });
  },

  async deleteList(key) {
    return mutation(async (expected, library) => {
      const id = writableId(library, key);
      const { payload, response } = await request(expected, `/lists/${id}`, { method: "DELETE" });
      if (response.status !== 204 && (payload?.success !== true || String(payload.id) !== id))
        throw new Error("Invalid MDBList response");
    });
  },

  parseWatchlist: parseMdbListWatchlist,
  parseUserLists: parseMdbListUserLists
};
