import { createWakeLock } from "../player/movi/wakeLock.js";
import { PlayerSettingsStore } from "../../data/local/playerSettingsStore.js";
import { listOfflineDownloads, subscribeToOfflineDownloads } from "./browserOfflineDownloads.js";

const ACTIVE_CONVERSION_STATUSES = new Set(["pending", "processing"]);
const ACTIVE_DOWNLOAD_STATUSES = new Set(["downloading", "queued"]);

export function downloadKeepsScreenAwake(download = {}) {
  const status = String(download?.status || "");
  if (ACTIVE_DOWNLOAD_STATUSES.has(status)) return true;
  if (status !== "completed") return false;
  if (
    download?.convertToSupportedFormat === true &&
    (!download.offlineConversionStatus ||
      ACTIVE_CONVERSION_STATUSES.has(String(download.offlineConversionStatus)))
  ) {
    return true;
  }
  // The post-video subtitle step is part of the same download pipeline.
  return String(download?.offlineSubtitleStatus || "") === "processing";
}

export function downloadWakeLockEnabled(settings = {}) {
  return settings?.keepScreenAwakeOnDownloads !== false;
}

/**
 * Keep the screen awake while a download is running, but only when the user
 * has left the Downloads setting enabled. The actual Screen Wake Lock call is
 * delegated to the player's wake-lock helper, including its visibility
 * handling and browsers without the API.
 */
export function createDownloadWakeLockController({
  createLock = () => createWakeLock(),
  getSettings = () => PlayerSettingsStore.get(),
  listDownloads = () => listOfflineDownloads(),
  subscribeDownloads = (listener) => subscribeToOfflineDownloads(listener),
  subscribeSettings = (listener) => PlayerSettingsStore.subscribe(listener)
} = {}) {
  let lock = null;
  let lockWanted = false;
  let started = false;
  let removeDownloads = null;
  let removeSettings = null;
  let syncing = null;
  let rerun = false;

  async function apply() {
    let enabled = false;
    try {
      enabled = downloadWakeLockEnabled(getSettings());
    } catch {
      enabled = false;
    }

    let downloads = [];
    if (enabled) {
      try {
        downloads = await listDownloads();
      } catch {
        downloads = [];
      }
    }

    const wanted = enabled && Array.isArray(downloads) && downloads.some(downloadKeepsScreenAwake);
    if (wanted && !lockWanted) {
      if (!lock) lock = createLock();
      lockWanted = true;
      await lock.start();
    } else if (!wanted && lockWanted) {
      lockWanted = false;
      await lock.stop();
    }
    return wanted;
  }

  function sync() {
    if (syncing) {
      rerun = true;
      return syncing;
    }
    syncing = (async () => {
      let wanted = false;
      do {
        rerun = false;
        wanted = await apply();
      } while (rerun);
      return wanted;
    })()
      .catch(() => false)
      .finally(() => {
        syncing = null;
      });
    return syncing;
  }

  function start() {
    if (!started) {
      started = true;
      removeDownloads = subscribeDownloads(() => void sync()) || null;
      removeSettings = subscribeSettings(() => void sync()) || null;
    }
    return sync();
  }

  function stop() {
    removeDownloads?.();
    removeDownloads = null;
    removeSettings?.();
    removeSettings = null;
    started = false;
    lockWanted = false;
    return lock?.stop?.() || Promise.resolve();
  }

  return {
    start,
    stop,
    sync,
    isWanted: () => Boolean(lock?.isWanted?.()),
    isHeld: () => Boolean(lock?.isHeld?.())
  };
}

const controller = createDownloadWakeLockController();

export function initializeDownloadWakeLock() {
  return controller.start();
}

export function syncDownloadWakeLock() {
  return controller.sync();
}
