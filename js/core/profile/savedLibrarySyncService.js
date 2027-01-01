import { AuthManager } from "../auth/authManager.js";
import { isPrivateMediaKey } from "../streams/privateMediaSource.js";
import { SupabaseApi } from "../../data/remote/supabase/supabaseApi.js";
import {
  hasPendingSavedLibrarySync,
  savedLibraryRepository
} from "../../data/repository/savedLibraryRepository.js";
import {
  libraryStatusFromWire,
  withNewerStatusFrom,
  withPreservedLocalStatus
} from "../library/libraryStatusRules.js";
import { ProfileManager } from "./profileManager.js";

const PULL_RPC = "sync_pull_library";
const PUSH_RPC = "sync_push_library";
const PULL_PAGE_SIZE = 500;
const VALID_POSTER_SHAPES = new Set(["POSTER", "LANDSCAPE", "SQUARE"]);

function normalizePosterShape(value) {
  const shape = String(value || "")
    .trim()
    .toUpperCase();
  return VALID_POSTER_SHAPES.has(shape) ? shape : "POSTER";
}

function resolveProfileId(profileId = null) {
  const raw = Number(profileId ?? ProfileManager.getActiveProfileId() ?? 1);
  if (Number.isFinite(raw) && raw > 0) {
    return Math.trunc(raw);
  }
  return 1;
}

function libraryRowKey(item) {
  return `${String(item.contentType || "movie").toLowerCase()}:${String(item.contentId || "")}`;
}

export function mergePulledLibraryItems(remoteItems, startingItems, currentItems) {
  const startingKeys = new Set(startingItems.map(libraryRowKey));
  const localByKey = new Map(currentItems.map((item) => [libraryRowKey(item), item]));
  const remoteKeys = new Set(remoteItems.map(libraryRowKey));
  return [
    ...remoteItems
      .filter(
        (item) => !startingKeys.has(libraryRowKey(item)) || localByKey.has(libraryRowKey(item))
      )
      .map((item) => {
        const local = localByKey.get(libraryRowKey(item));
        return withNewerStatusFrom(withPreservedLocalStatus(item, local), local);
      }),
    ...currentItems.filter(
      (item) =>
        isPrivateMediaKey(item.contentId) ||
        (!startingKeys.has(libraryRowKey(item)) && !remoteKeys.has(libraryRowKey(item)))
    )
  ];
}

function mapRemoteItem(row = {}) {
  const contentId = row.content_id || row.contentId || row.id || "";
  const updatedAtRaw =
    row.added_at ||
    row.addedAt ||
    row.updated_at ||
    row.updatedAt ||
    row.created_at ||
    row.createdAt ||
    null;
  const updatedAt = Number(updatedAtRaw);
  return {
    contentId,
    contentType: row.content_type || row.contentType || "movie",
    title: row.name || row.title || "Untitled",
    poster: row.poster || null,
    posterShape: normalizePosterShape(row.poster_shape || row.posterShape),
    background: row.background || null,
    description: row.description || "",
    releaseInfo: row.release_info || row.releaseInfo || "",
    imdbRating: row.imdb_rating ?? row.imdbRating ?? null,
    genres: Array.isArray(row.genres) ? row.genres : [],
    addonBaseUrl: row.addon_base_url || row.addonBaseUrl || null,
    status: libraryStatusFromWire(row.status),
    statusUpdatedAt: Number(row.status_updated_at ?? row.statusUpdatedAt) || 0,
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now()
  };
}

function toRemoteItem(item = {}) {
  return {
    content_id: item.contentId,
    content_type: item.contentType || "movie",
    name: item.title || item.name || "Untitled",
    poster: item.poster || null,
    poster_shape: normalizePosterShape(item.posterShape || item.poster_shape),
    background: item.background || null,
    description: item.description || "",
    release_info: item.releaseInfo || "",
    imdb_rating: item.imdbRating == null ? null : Number(item.imdbRating),
    genres: Array.isArray(item.genres) ? item.genres : [],
    addon_base_url: item.addonBaseUrl || null,
    added_at: Number(item.updatedAt || item.addedAt || Date.now()),
    status: libraryStatusFromWire(item.status),
    status_updated_at: libraryStatusFromWire(item.status) ? Number(item.statusUpdatedAt) || 0 : null
  };
}

export const SavedLibrarySyncService = {
  async pull(profileId = null) {
    try {
      if (!AuthManager.isAuthenticated) {
        return [];
      }
      const sessionGeneration = AuthManager.getSessionGeneration();
      const resolvedProfileId = resolveProfileId(profileId);
      const localItems = await savedLibraryRepository.getAll(1000, resolvedProfileId);
      if (hasPendingSavedLibrarySync(resolvedProfileId)) return localItems;
      const rows = [];
      for (let offset = 0; ; offset += PULL_PAGE_SIZE) {
        const page = await SupabaseApi.rpc(
          PULL_RPC,
          {
            p_profile_id: resolvedProfileId,
            p_limit: PULL_PAGE_SIZE,
            p_offset: offset
          },
          true
        );
        if (!AuthManager.isSessionCurrent(sessionGeneration)) return [];
        const pageRows = Array.isArray(page) ? page : [];
        rows.push(...pageRows);
        if (pageRows.length < PULL_PAGE_SIZE) {
          break;
        }
      }
      const remoteItems = (rows || [])
        .map((row) => mapRemoteItem(row))
        .filter((item) => item.contentId && !isPrivateMediaKey(item.contentId));
      if (!AuthManager.isSessionCurrent(sessionGeneration)) return [];
      const currentItems = await savedLibraryRepository.getAll(1000, resolvedProfileId);
      if (!AuthManager.isSessionCurrent(sessionGeneration)) return [];
      if (!remoteItems.length && localItems.length) return currentItems;
      if (hasPendingSavedLibrarySync(resolvedProfileId)) return currentItems;
      const mergedItems = mergePulledLibraryItems(remoteItems, localItems, currentItems);
      await savedLibraryRepository.replaceAll(mergedItems, resolvedProfileId);
      return mergedItems;
    } catch (error) {
      console.warn("Saved library sync pull failed", error);
      return [];
    }
  },

  async push(profileId = null) {
    try {
      if (!AuthManager.isAuthenticated) {
        return false;
      }
      const sessionGeneration = AuthManager.getSessionGeneration();
      const resolvedProfileId = resolveProfileId(profileId);
      const items = (await savedLibraryRepository.getAll(1000, resolvedProfileId)).filter(
        (item) => !isPrivateMediaKey(item.contentId)
      );
      if (!items.length) {
        return true;
      }
      await SupabaseApi.rpc(
        PUSH_RPC,
        {
          p_profile_id: resolvedProfileId,
          p_items: items.map((item) => toRemoteItem(item))
        },
        true
      );
      if (!AuthManager.isSessionCurrent(sessionGeneration)) return false;
      return true;
    } catch (error) {
      console.warn("Saved library sync push failed", error);
      return false;
    }
  }
};
