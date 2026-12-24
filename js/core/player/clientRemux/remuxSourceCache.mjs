import { cacheBudget } from "./cacheIndex.mjs";
import { holdStaging } from "./stagingLease.mjs";
import { removeOwned } from "./opfsCache.mjs";
import {
  adaptivePrefetchPages,
  DEFAULT_SOURCE_PREFETCH_PAGES as DEFAULT_BATCH_PAGES,
  SOURCE_CACHE_PAGE_BYTES as PAGE_BYTES
} from "./sourcePrefetchPolicy.mjs";

const READ_AHEAD_BYTES = 16 * PAGE_BYTES;
export const SOURCE_CACHE_STAGING_DIRECTORY = "nuvio-remux-staging";
export const sourceCachePageName = (offset) => `page-${offset}.bin`;

export async function openRemuxSourceCache(maxBytes) {
  const { storage, locks } = navigator;
  if (!maxBytes || !locks?.request) return null;
  const id = "remux-source-" + crypto.randomUUID();
  let lease;
  try {
    const limit = Math.min(cacheBudget(await storage.estimate()), maxBytes);
    if (!limit) return null;
    const root = await storage.getDirectory();
    const parent = await root.getDirectoryHandle(SOURCE_CACHE_STAGING_DIRECTORY, { create: true });
    lease = await holdStaging(id);
    await parent.getDirectoryHandle(id, { create: true });
    return {
      id,
      limit,
      async close() {
        try {
          await removeOwned(parent, id);
        } finally {
          lease.release();
          await lease.finished();
        }
      }
    };
  } catch {
    lease?.release();
    return null;
  }
}

// One producer owns the directory at a time. A new producer can reuse source
// pages after a seek, regardless of which packets the previous muxer output.
export async function openSourcePageReader(
  root,
  id,
  limit,
  expectedSize,
  stats,
  prefetchPages = 1,
  readAheadBytes
) {
  let dir;
  const pages = new Map();
  try {
    dir = await (
      await root.getDirectoryHandle(SOURCE_CACHE_STAGING_DIRECTORY)
    ).getDirectoryHandle(id);
    for await (const name of dir.keys()) {
      const match = /^page-(\d+)\.bin$/.exec(name);
      if (match) pages.set(Number(match[1]), { prefetched: false });
    }
  } catch {
    return undefined;
  }
  return createPageReader({
    dir,
    pages,
    limit,
    expectedSize,
    stats,
    prefetchPages,
    readAheadBytes
  });
}

// Fallback input cache when persistent source staging is unavailable. The
// shared OPFS source cache is preferred so subtitle reads can reuse raw MKV
// pages that the media producer already downloaded.
export function createMemorySourcePageReader(stats, prefetchPages = 1, readAheadBytes) {
  return createPageReader({
    pages: new Map(),
    limit: READ_AHEAD_BYTES,
    stats,
    prefetchPages,
    readAheadBytes
  });
}

function createPageReader({
  dir,
  pages,
  limit,
  expectedSize,
  stats,
  prefetchPages,
  readAheadBytes
}) {
  const adaptive = prefetchPages === "adaptive";
  const fixedBatchPages = prefetchPages === DEFAULT_BATCH_PAGES ? DEFAULT_BATCH_PAGES : 1;
  const maxPages = Math.floor(limit / PAGE_BYTES);
  const aheadBytes = Math.min(readAheadBytes ?? READ_AHEAD_BYTES, Math.floor(limit / 2));
  const name = sourceCachePageName;
  let enabled = maxPages > 0;
  let activeReadAhead = false;
  let stopped = false;
  let foreground;
  let aheadJob;
  let reads = Promise.resolve();
  let storage = Promise.resolve();
  let retryAfter = 0;
  let playbackWindow;
  let transferBytesPerSecond;

  const updateUsage = () => {
    if (dir) stats.sourceCacheBytes = pages.size * PAGE_BYTES;
    else stats.sourceCacheRamBytes = pages.size * PAGE_BYTES;
  };
  if (dir) stats.sourceCacheLimitBytes = limit;
  else stats.sourceCacheRamLimitBytes = limit;
  updateUsage();

  function withStorage(operation) {
    const result = storage.then(operation);
    storage = result.catch(() => {});
    return result;
  }

  function readStored(offset, from, to) {
    return withStorage(async () => {
      const entry = pages.get(offset);
      if (!enabled || !entry) return null;
      try {
        let bytes;
        if (dir) {
          const file = await (await dir.getFileHandle(name(offset))).getFile();
          if (file.size !== Math.min(PAGE_BYTES, stats.size - offset))
            throw Error("source-cache-page-invalid");
          bytes = new Uint8Array(await file.slice(from, to).arrayBuffer());
        } else {
          bytes = entry.bytes.subarray(from, to);
        }
        pages.delete(offset);
        pages.set(offset, entry);
        stats.sourceCacheHitBytes = (stats.sourceCacheHitBytes || 0) + bytes.length;
        if (entry.prefetched)
          stats.sourcePrefetchHitBytes = (stats.sourcePrefetchHitBytes || 0) + bytes.length;
        return bytes;
      } catch {
        // A seek can terminate a worker partway through a write. Discard that
        // page and let the current reader fetch it again.
        pages.delete(offset);
        updateUsage();
        if (dir) await dir.removeEntry(name(offset)).catch(() => {});
        return null;
      }
    });
  }

  function savePage(offset, bytes, job) {
    return withStorage(async () => {
      if (!enabled || stopped || job?.controller.signal.aborted || pages.has(offset)) return;
      try {
        if (pages.size >= maxPages) {
          const victim = pages.keys().next().value;
          if (dir) await dir.removeEntry(name(victim));
          pages.delete(victim);
        }
        if (dir) {
          const file = await dir.getFileHandle(name(offset), { create: true });
          const access = await file.createSyncAccessHandle();
          try {
            if (access.write(bytes, { at: 0 }) !== bytes.length) throw Error("short-opfs-write");
          } finally {
            access.close();
          }
        }
        pages.set(offset, { prefetched: Boolean(job), bytes: dir ? undefined : bytes });
      } catch {
        enabled = false;
        aheadJob?.controller.abort();
        if (dir) await dir.removeEntry(name(offset)).catch(() => {});
      } finally {
        updateUsage();
      }
    });
  }

  function notifyPrefetch(job) {
    for (const wake of job.waiters) wake();
    job.waiters.clear();
  }

  function waitForPrefetch(job) {
    return new Promise((resolve) => job.waiters.add(resolve));
  }

  async function saveStreamedPage(job, offset, bytes) {
    const { signal } = job.controller;
    // Pause consumption when the ahead cache is full instead of buffering
    // the whole response or evicting data that playback has yet to read.
    while (
      offset + bytes.length > foreground.end + Math.max(PAGE_BYTES, aheadBytes) &&
      !signal.aborted
    ) {
      stats.sourcePrefetchCacheWait = true;
      await waitForPrefetch(job);
    }
    stats.sourcePrefetchCacheWait = false;
    signal.throwIfAborted();
    await savePage(offset, bytes, job);
    signal.throwIfAborted();
    job.receivedThrough = offset + bytes.length;
    stats.sourcePrefetchBytes = (stats.sourcePrefetchBytes || 0) + bytes.length;
    notifyPrefetch(job);
  }

  async function readStreamedPage(job, offset, from, to) {
    while (job.receivedThrough <= offset && !job.done && !job.controller.signal.aborted)
      await waitForPrefetch(job);
    if (job.receivedThrough <= offset && job.error) throw job.error;
    return readStored(offset, from, to);
  }

  function warmAhead(extend = false) {
    if (!enabled || stopped || aheadJob || !foreground || performance.now() < retryAfter) return;
    if (!activeReadAhead && !extend) return;
    const first = Math.ceil(foreground.end / PAGE_BYTES) * PAGE_BYTES;
    const window = extend && dir ? Math.min(stats.size / 2, limit * 0.75) : aheadBytes;
    const end = Math.min(stats.size, first + window);
    let offset = first;
    while (offset < end && pages.has(offset)) offset += PAGE_BYTES;
    if (offset >= end) return;
    const began = performance.now();
    const playbackRate = playbackWindow?.playbackRate ?? 1;
    const elapsed =
      playbackWindow && !playbackWindow.paused ? (began - playbackWindow.at) / 1000 : 0;
    const batchPages = adaptive
      ? adaptivePrefetchPages({
          fileBytes: stats.size,
          duration: stats.sourceDurationS,
          transferBytesPerSecond,
          bufferedAheadS: (playbackWindow?.bufferedAheadS ?? 0) - elapsed * playbackRate,
          playbackRate
        })
      : fixedBatchPages;
    const requestEnd = Math.min(adaptive ? stats.size : end, offset + batchPages * PAGE_BYTES);
    let batchEnd = offset + PAGE_BYTES;
    while (batchEnd < requestEnd && !pages.has(batchEnd)) {
      batchEnd += PAGE_BYTES;
    }
    batchEnd = Math.min(batchEnd, stats.size);

    const { network } = foreground;
    const controller = new AbortController();
    const job = (aheadJob = {
      offset,
      end: batchEnd,
      receivedThrough: offset,
      controller,
      waiters: new Set()
    });
    controller.signal.addEventListener("abort", () => notifyPrefetch(job), { once: true });
    job.data = Promise.resolve().then(() =>
      adaptive
        ? network.streamPages(offset, batchEnd, controller.signal, {
            pageBytes: PAGE_BYTES,
            onPage: (at, bytes) => saveStreamedPage(job, at, bytes)
          })
        : network(offset, batchEnd, controller.signal)
    );
    stats.sourcePrefetchInFlight = true;
    stats.sourcePrefetchRequestBytes = batchEnd - offset;
    void job.data
      .then(async (bytes) => {
        if (controller.signal.aborted) return;
        if (adaptive) {
          const sample = (1000 * (batchEnd - offset)) / Math.max(1, performance.now() - began);
          transferBytesPerSecond =
            transferBytesPerSecond == null ? sample : (transferBytesPerSecond + sample) / 2;
          stats.sourcePrefetchBytesPerSecond = transferBytesPerSecond;
          return;
        }
        stats.sourcePrefetchBytes = (stats.sourcePrefetchBytes || 0) + bytes.length;
        for (let at = 0; at < bytes.length; at += PAGE_BYTES) {
          const page = bytes.length <= PAGE_BYTES ? bytes : bytes.slice(at, at + PAGE_BYTES);
          await savePage(offset + at, page, job);
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          job.error = error;
          transferBytesPerSecond = undefined;
          stats.sourcePrefetchBytesPerSecond = undefined;
          retryAfter = performance.now() + Math.max(5000, error?.retryAfterMs || 0);
        }
      })
      .finally(() => {
        job.done = true;
        aheadJob = null;
        stats.sourcePrefetchInFlight = false;
        notifyPrefetch(job);
        warmAhead();
      });
  }

  async function cachedRead(start, end, network) {
    foreground = { end, network };
    const demandRead = async (from, to) => {
      const bytes = await network(from, to);
      stats.sourceDemandNetworkBytes = (stats.sourceDemandNetworkBytes || 0) + bytes.length;
      return bytes;
    };
    if (
      !enabled ||
      (expectedSize != null && stats.size !== expectedSize) ||
      (!dir && !activeReadAhead)
    )
      return demandRead(start, end);
    if (aheadJob && (aheadJob.end <= start || aheadJob.offset > end + aheadBytes)) {
      retryAfter = performance.now() + 1000;
      aheadJob.controller.abort();
    }
    if (adaptive && aheadJob) notifyPrefetch(aheadJob);
    const result = new Uint8Array(end - start);
    for (let at = start; at < end;) {
      const offset = Math.floor(at / PAGE_BYTES) * PAGE_BYTES;
      const pageEnd = Math.min(offset + PAGE_BYTES, stats.size);
      const stop = Math.min(pageEnd, end);
      let bytes = await readStored(offset, at - offset, stop - offset);
      if (!bytes) {
        if (!enabled) {
          result.set(await demandRead(at, end), at - start);
          return result;
        }
        const batch = aheadJob;
        const prefetched =
          batch && offset >= batch.offset && offset < batch.end && !batch.controller.signal.aborted;
        if (adaptive && prefetched)
          bytes = await readStreamedPage(batch, offset, at - offset, stop - offset);
        if (!bytes) {
          const joinFixedBatch = prefetched && !adaptive;
          const loading = joinFixedBatch ? batch.data : demandRead(offset, pageEnd);
          // Queue the needed fetch before starting any other background read.
          warmAhead();
          const page = await loading;
          const pageStart = joinFixedBatch ? batch.offset : offset;
          bytes = page.subarray(at - pageStart, stop - pageStart);
          if (joinFixedBatch)
            stats.sourcePrefetchHitBytes = (stats.sourcePrefetchHitBytes || 0) + bytes.length;
          else await savePage(offset, page);
        }
      }
      result.set(bytes, at - start);
      at = stop;
    }
    warmAhead();
    return result;
  }

  const read = (start, end, network) => {
    const result = reads.then(() => cachedRead(start, end, network));
    reads = result.catch(() => {});
    return result;
  };
  read.startReadAhead = () => {
    activeReadAhead = true;
    warmAhead();
  };
  read.warmAhead = () => warmAhead(true);
  read.updatePlaybackWindow = ({ bufferedAheadS, playbackRate, paused }) => {
    if (adaptive) playbackWindow = { bufferedAheadS, playbackRate, paused, at: performance.now() };
  };
  read.stopReadAhead = () => {
    stopped = true;
    aheadJob?.controller.abort();
  };
  read.measure = () => {
    if (!foreground) return;
    let end = Math.floor(foreground.end / PAGE_BYTES) * PAGE_BYTES;
    while (end < stats.size && pages.has(end)) end += PAGE_BYTES;
    stats.sourceCacheAheadBytes = Math.max(0, Math.min(end, stats.size) - foreground.end);
  };
  return read;
}
