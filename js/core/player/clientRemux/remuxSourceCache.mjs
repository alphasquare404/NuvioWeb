import { cacheBudget } from "./cacheIndex.mjs";
import { holdStaging } from "./stagingLease.mjs";
import { removeOwned } from "./opfsCache.mjs";

const PAGE_BYTES = 1024 * 1024;
const READ_AHEAD_BYTES = 16 * PAGE_BYTES;

export async function openRemuxSourceCache(maxBytes) {
  const { storage, locks } = navigator;
  if (!maxBytes || !locks?.request) return null;
  const id = "remux-source-" + crypto.randomUUID();
  let lease;
  try {
    const limit = Math.min(cacheBudget(await storage.estimate()), maxBytes);
    if (!limit) return null;
    const root = await storage.getDirectory();
    const parent = await root.getDirectoryHandle("nuvio-remux-staging", { create: true });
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
export async function openSourcePageReader(root, id, limit, expectedSize, stats) {
  let dir;
  const pages = new Map();
  try {
    dir = await (await root.getDirectoryHandle("nuvio-remux-staging")).getDirectoryHandle(id);
    for await (const name of dir.keys()) {
      const match = /^page-(\d+)\.bin$/.exec(name);
      if (match) pages.set(Number(match[1]), { prefetched: false });
    }
  } catch {
    return undefined;
  }
  return createPageReader({ dir, pages, limit, expectedSize, stats });
}

// Transcode keeps its output on disk. Input read-ahead uses a short RAM window
// so the same media does not need a second persistent cache.
export function createMemorySourcePageReader(stats) {
  return createPageReader({ pages: new Map(), limit: READ_AHEAD_BYTES, stats });
}

function createPageReader({ dir, pages, limit, expectedSize, stats }) {
  const maxPages = Math.floor(limit / PAGE_BYTES);
  const aheadBytes = Math.min(READ_AHEAD_BYTES, Math.floor(limit / 2));
  const name = (offset) => `page-${offset}.bin`;
  let enabled = maxPages > 0;
  let activeReadAhead = false;
  let stopped = false;
  let foreground;
  let aheadJob;
  let reads = Promise.resolve();
  let storage = Promise.resolve();
  let retryAfter = 0;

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

  function warmAhead(extend = false) {
    if (!enabled || stopped || aheadJob || !foreground || performance.now() < retryAfter) return;
    if (!activeReadAhead && !extend) return;
    const first = Math.ceil(foreground.end / PAGE_BYTES) * PAGE_BYTES;
    const window = extend && dir ? Math.min(stats.size / 2, limit * 0.75) : aheadBytes;
    const end = Math.min(stats.size, first + window);
    let offset = first;
    while (offset < end && pages.has(offset)) offset += PAGE_BYTES;
    if (offset >= end) return;

    const { network } = foreground;
    const controller = new AbortController();
    const data = Promise.resolve().then(() =>
      network(offset, Math.min(offset + PAGE_BYTES, stats.size), controller.signal)
    );
    const job = (aheadJob = { offset, controller, data });
    stats.sourcePrefetchInFlight = true;
    void data
      .then((bytes) => {
        if (!controller.signal.aborted) {
          stats.sourcePrefetchBytes = (stats.sourcePrefetchBytes || 0) + bytes.length;
          return savePage(offset, bytes, job);
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          retryAfter = performance.now() + Math.max(5000, error?.retryAfterMs || 0);
      })
      .finally(() => {
        aheadJob = null;
        stats.sourcePrefetchInFlight = false;
        warmAhead();
      });
  }

  async function cachedRead(start, end, network) {
    foreground = { end, network };
    if (
      !enabled ||
      (expectedSize != null && stats.size !== expectedSize) ||
      (!dir && !activeReadAhead)
    )
      return network(start, end);
    if (aheadJob && (aheadJob.offset + PAGE_BYTES <= start || aheadJob.offset > end + aheadBytes)) {
      retryAfter = performance.now() + 1000;
      aheadJob.controller.abort();
    }
    const result = new Uint8Array(end - start);
    for (let at = start; at < end;) {
      const offset = Math.floor(at / PAGE_BYTES) * PAGE_BYTES;
      const pageEnd = Math.min(offset + PAGE_BYTES, stats.size);
      const stop = Math.min(pageEnd, end);
      let bytes = await readStored(offset, at - offset, stop - offset);
      if (!bytes) {
        if (!enabled) {
          result.set(await network(at, end), at - start);
          return result;
        }
        const prefetched = aheadJob?.offset === offset && !aheadJob.controller.signal.aborted;
        const loading = prefetched ? aheadJob.data : network(offset, pageEnd);
        // Start the next fetch only after the needed fetch has been queued.
        // A different look-ahead page never sits ahead of the urgent read.
        warmAhead();
        const page = await loading;
        bytes = page.subarray(at - offset, stop - offset);
        if (prefetched)
          stats.sourcePrefetchHitBytes = (stats.sourcePrefetchHitBytes || 0) + bytes.length;
        else await savePage(offset, page);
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
