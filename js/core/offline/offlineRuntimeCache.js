import { clientRemuxAssets } from "../player/remuxClient.js";
import {
  isBrowserOfflineDownloadSupported,
  listOfflineDownloads,
  subscribeToOfflineDownloads
} from "./browserOfflineDownloads.js";

export const OFFLINE_RUNTIME_CACHE_PREFIX = "nuvio-offline-runtime-";
let warmupStarted = false;
let warmupPromise = null;

export function offlineRuntimeCacheName(version) {
  return `${OFFLINE_RUNTIME_CACHE_PREFIX}${String(version || "").trim()}`;
}

async function deleteStaleRuntimeCaches(caches, currentName) {
  try {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((name) => name.startsWith(OFFLINE_RUNTIME_CACHE_PREFIX) && name !== currentName)
        .map((name) => caches.delete(name))
    );
  } catch (_) {
    // An older runtime cache is only storage; failing to prune it must not stop
    // the current assets from being cached.
  }
}

// The remux/decode runtime is large and stays out of the app-shell precache.
// Fetch the generated manifest only when this browser actually has offline
// media, then keep a versioned copy in Cache Storage for the service worker.
export async function cacheOfflinePlaybackRuntime({
  version,
  assetBase,
  force = false,
  caches = globalThis.caches,
  fetchImpl = globalThis.fetch
} = {}) {
  if (!version || !assetBase || !caches || typeof fetchImpl !== "function") return false;
  const cacheName = offlineRuntimeCacheName(version);
  let files;
  try {
    const response = await fetchImpl(new URL("manifest.json", assetBase).href, {
      cache: "no-store"
    });
    if (!response?.ok) return false;
    const manifest = await response.json();
    files = Array.isArray(manifest)
      ? manifest.filter((name) => typeof name === "string" && /^[a-z0-9._-]+$/i.test(name))
      : [];
  } catch (_) {
    return false;
  }
  if (!files.length) return false;
  const urls = files.map((name) => new URL(name, assetBase).href);
  try {
    const cache = await caches.open(cacheName);
    const cached = force ? [] : await Promise.all(urls.map((url) => cache.match(url)));
    if (cached.length === urls.length && cached.every(Boolean)) {
      await deleteStaleRuntimeCaches(caches, cacheName);
      return true;
    }
    await cache.addAll(urls.map((url) => new Request(url, { cache: "reload" })));
    await deleteStaleRuntimeCaches(caches, cacheName);
    return true;
  } catch (_) {
    return false;
  }
}

async function warmOfflinePlaybackRuntime() {
  if (warmupPromise) return warmupPromise;
  const { version, assetBase } = clientRemuxAssets();
  warmupPromise = cacheOfflinePlaybackRuntime({ version, assetBase }).finally(() => {
    warmupPromise = null;
  });
  return warmupPromise;
}

export function startOfflinePlaybackRuntimeWarmup() {
  if (warmupStarted) return;
  warmupStarted = true;
  if (!isBrowserOfflineDownloadSupported()) return;

  const warmIfDownloaded = async () => {
    const downloads = await listOfflineDownloads().catch(() => []);
    if (downloads.some((download) => download?.status === "completed")) {
      await warmOfflinePlaybackRuntime();
    }
  };

  void warmIfDownloaded();
  subscribeToOfflineDownloads((download) => {
    if (download?.status === "completed") void warmOfflinePlaybackRuntime();
  });
  // A PWA can start offline and come back online later. Retry on reconnect so
  // an existing download does not depend on the next full reload.
  globalThis.addEventListener?.("online", () => {
    void warmIfDownloaded();
  });
}
