import { ALL_FORMATS, CustomSource, EncodedPacketSink, Input } from "mediabunny";
import { removeOwned } from "./opfsCache.mjs";
import { MAX_READ, readRange, readRangePages } from "./range.mjs";
import { cleanOrphanStaging, holdStaging } from "./stagingLease.mjs";
import { PLAYBACK_HISTORY_SECONDS } from "../playbackBufferPolicy.mjs";
import {
  adaptivePrefetchPages,
  SOURCE_CACHE_PAGE_BYTES as PAGE_BYTES
} from "./sourcePrefetchPolicy.mjs";

const MIB = 1024 * 1024;
const HOT_PAGES = 8;
const DISK_LIMIT = 2 * 1024 * MIB;
const WINDOW_SECONDS = 6;
const MIN_AHEAD_SECONDS = 30;
const TIMESTAMP_TOLERANCE = 0.02;

async function openDiskCache(signal) {
  const { storage, locks } = globalThis.navigator ?? {};
  if (!storage?.getDirectory || !locks?.request) return null;
  let lease;
  try {
    const { quota, usage } = await storage.estimate();
    const limit = Math.min(DISK_LIMIT, Math.floor((quota - usage) / 4));
    if (!Number.isFinite(limit) || limit < 64 * MIB) return null;
    void cleanOrphanStaging();
    signal.throwIfAborted();
    const root = await storage.getDirectory();
    const parent = await root.getDirectoryHandle("nuvio-remux-staging", { create: true });
    const id = "decode-" + crypto.randomUUID();
    lease = await holdStaging(id);
    signal.throwIfAborted();
    const directory = await parent.getDirectoryHandle(id, { create: true });
    return { parent, id, directory, lease, limit };
  } catch {
    lease?.release();
    return null;
  }
}

export function createDecodeNetworkBuffer({ url, signal, stats, fetcher, readDirect }) {
  const abort = new AbortController();
  const sourceSignal = signal ? AbortSignal.any([signal, abort.signal]) : abort.signal;
  const pages = new Map();
  const hotPages = new Map();
  const tasks = new Set();
  const ramLimit = globalThis.navigator?.deviceMemory >= 8 ? 192 * MIB : 64 * MIB;
  let enabled = false;
  let diskPromise;
  let disk;
  let diskWritable = false;
  let diskBytes = 0;
  let ramBytes = 0;
  let scan;
  let scanner;
  let windows = [];
  let retryAt = 0;
  let retryDelay = 1000;
  let rangeBatch;
  let transferBytesPerSecond;
  let playbackWindow;
  let pageId = 0;
  let closed = false;

  function discard(page) {
    pages.delete(page.offset);
    hotPages.delete(page);
    if (page.disk) {
      diskBytes -= page.size;
      return removeOwned(disk.directory, page.name);
    }
    ramBytes -= page.size;
  }

  function keepHot(page, bytes) {
    hotPages.delete(page);
    hotPages.set(page, bytes);
    if (hotPages.size > HOT_PAGES) hotPages.delete(hotPages.keys().next().value);
    return bytes;
  }

  function release(capture) {
    for (const page of capture) page.pins--;
  }

  function cancelScan() {
    scan?.abort();
    if (!scan) scanner?.input.dispose();
    scanner = null;
    rangeBatch?.controller.abort();
    for (const page of pages.values()) {
      if (!page.neededForPlayback && page.transfer) page.speculation?.abort();
    }
    scan = null;
    playbackWindow = undefined;
    stats.decodeScanState = "idle";
    retryAt = 0;
    retryDelay = 1000;
  }

  function keepWindows(predicate) {
    windows = windows.filter((window) => {
      if (predicate(window) && retainedWindow(window)) return true;
      release(window.pages);
      return false;
    });
  }

  function reset() {
    cancelScan();
    keepWindows(() => false);
  }

  function enable() {
    if (enabled) return;
    enabled = true;
    diskPromise = openDiskCache(sourceSignal).then((result) => {
      disk = result;
      diskWritable = Boolean(result);
    });
  }

  function findBatch(offset, capture) {
    if (rangeBatch && !rangeBatch.signal.aborted) {
      return offset >= rangeBatch.next && offset < rangeBatch.end ? rangeBatch : null;
    }
    if (!capture && !playbackWindow?.starting && !(playbackWindow?.bufferedAheadS > 2)) return null;
    const batchPages = adaptivePrefetchPages({
      fileBytes: stats.size,
      duration: stats.sourceDurationS,
      transferBytesPerSecond,
      ...playbackWindow
    });
    const requestedEnd = Math.min(stats.size, offset + batchPages * PAGE_BYTES);
    let end = offset + PAGE_BYTES;
    while (end < requestedEnd && !pages.has(end)) end += PAGE_BYTES;
    end = Math.min(end, stats.size);
    if (end - offset <= PAGE_BYTES) return null;

    const controller = new AbortController();
    const signal = AbortSignal.any([sourceSignal, controller.signal]);
    const batch = { next: offset, end, controller, signal, pages: new Map() };
    rangeBatch = batch;
    stats.sourcePrefetchInFlight = true;
    stats.sourcePrefetchRequestBytes = end - offset;
    const began = performance.now();
    const task = Promise.resolve().then(async () => {
      let failure;
      try {
        await readRangePages(url, offset, end, signal, stats, fetcher, {
          pageBytes: PAGE_BYTES,
          async onPage(at, bytes) {
            signal.throwIfAborted();
            batch.next = at + bytes.length;
            if (!batch.pages.has(at)) {
              if (pages.has(at)) return;
              try {
                startPage(at, true, batch);
              } catch (error) {
                controller.abort(error);
                throw error;
              }
            }
            const pending = batch.pages.get(at);
            batch.pages.delete(at);
            pending.resolve(bytes);
            try {
              await pending.page.load;
            } catch (error) {
              controller.abort(error);
              throw error;
            }
            stats.sourcePrefetchBytes = (stats.sourcePrefetchBytes || 0) + bytes.length;
          }
        });
        const observed = (1000 * (end - offset)) / Math.max(1, performance.now() - began);
        transferBytesPerSecond =
          transferBytesPerSecond == null ? observed : (transferBytesPerSecond + observed) / 2;
        stats.sourcePrefetchBytesPerSecond = transferBytesPerSecond;
      } catch (error) {
        failure = error;
        if (!signal.aborted && rangeBatch === batch) {
          transferBytesPerSecond = undefined;
          stats.sourcePrefetchBytesPerSecond = undefined;
        }
      } finally {
        for (const page of batch.pages.values())
          page.reject(failure ?? Error("range-body-truncated"));
        batch.pages.clear();
        if (rangeBatch === batch) {
          rangeBatch = null;
          stats.sourcePrefetchInFlight = false;
        }
      }
    });
    tasks.add(task);
    void task.then(() => tasks.delete(task));
    return batch;
  }

  function startPage(offset, capture, batch = null) {
    const size = Math.min(PAGE_BYTES, stats.size - offset);
    const onDisk = diskWritable;
    const used = () => (onDisk ? diskBytes : ramBytes);
    const limit = onDisk ? disk.limit : ramLimit;
    const deletions = [];
    // Move touched pages to the back. Retained windows and in-flight readers
    // cannot be evicted, even when a seek needs an uncached page right away.
    for (const page of pages.values()) {
      if (used() + size <= limit) break;
      if (page.disk === onDisk && !page.pins && !page.readers && !page.pending) {
        const deletion = discard(page);
        if (deletion)
          deletions.push(
            deletion.catch(() => {
              diskWritable = false;
            })
          );
      }
    }
    const retain = used() + size <= limit;
    if (!retain && capture) throw Error("decode-cache-full");
    const page = {
      offset,
      size,
      name: `page-${++pageId}.bin`,
      pins: 0,
      readers: 0,
      pending: true,
      neededForPlayback: !capture,
      disk: onDisk,
      batch
    };
    if (retain) {
      pages.set(offset, page);
      if (onDisk) diskBytes += size;
      else ramBytes += size;
    }
    if (batch) {
      page.transfer = new Promise((resolve, reject) => {
        batch.pages.set(offset, { page, resolve, reject });
      });
    } else {
      if (capture) page.speculation = new AbortController();
      const transferSignal = page.speculation
        ? AbortSignal.any([sourceSignal, page.speculation.signal])
        : sourceSignal;
      page.transfer = readRange(url, offset, offset + size, transferSignal, stats, fetcher);
    }
    page.load = (async () => {
      try {
        const bytes = await page.transfer;
        if (retain && onDisk) {
          try {
            await Promise.all(deletions);
            const handle = await disk.directory.getFileHandle(page.name, { create: true });
            const writable = await handle.createWritable();
            try {
              await writable.write(bytes);
              await writable.close();
            } catch (error) {
              await writable.abort().catch(() => {});
              throw error;
            }
            page.file = await handle.getFile();
            keepHot(page, bytes);
          } catch (error) {
            page.storageFailure = true;
            diskWritable = false;
            throw error;
          }
        } else if (retain) {
          page.data = bytes;
        }
        return retain && page.file ? null : bytes;
      } catch (error) {
        if (retain) {
          await Promise.resolve(discard(page)).catch(() => {});
        }
        throw error;
      } finally {
        page.pending = false;
        page.transfer = null;
      }
    })();
    tasks.add(page.load);
    void page.load.then(
      () => tasks.delete(page.load),
      () => tasks.delete(page.load)
    );
    return page;
  }

  async function readPage(offset, start, end, capture) {
    let page = pages.get(offset) ?? rangeBatch?.pages.get(offset)?.page;
    if (page) {
      if (pages.has(offset)) {
        pages.delete(offset);
        pages.set(offset, page);
      } else if (capture) {
        throw Error("decode-cache-full");
      }
    } else {
      const batch = findBatch(offset, capture);
      try {
        page = startPage(offset, capture, batch);
      } catch (error) {
        if (batch?.next === offset && !batch.pages.size) batch.controller.abort(error);
        throw error;
      }
    }
    page.readers++;
    if (!capture) page.neededForPlayback = true;
    if (capture && !capture.has(page)) {
      page.pins++;
      capture.add(page);
    }
    try {
      // Playback can use the network response immediately. The scanner waits
      // for the disk write so it only publishes ranges the cache retained.
      if (!capture && page.transfer) {
        return (await page.transfer).subarray(start, end);
      }
      const loaded = page.pending ? await page.load : page.data;
      if (!page.file) return loaded.subarray(start, end);
      try {
        let bytes = hotPages.get(page);
        if (!bytes) {
          page.warmup ??= page.file.arrayBuffer().then((data) => new Uint8Array(data));
          try {
            bytes = await page.warmup;
          } finally {
            page.warmup = null;
          }
        }
        return keepHot(page, bytes).subarray(start, end);
      } catch (error) {
        page.storageFailure = true;
        if (pages.get(offset) === page) await Promise.resolve(discard(page)).catch(() => {});
        throw error;
      }
    } catch (error) {
      if (
        capture ||
        sourceSignal.aborted ||
        (!page.storageFailure && !page.speculation?.signal.aborted && !page.batch?.signal.aborted)
      )
        throw error;
      // A cache/quota failure never prevents a foreground read.
      return readRange(url, offset + start, offset + end, sourceSignal, stats, fetcher);
    } finally {
      page.readers--;
    }
  }

  function read(start, end, capture = null, scanSignal = sourceSignal) {
    if (!enabled && end - start <= MAX_READ) return readDirect(start, end);
    let cursor = start;
    return new ReadableStream(
      {
        async pull(controller) {
          scanSignal.throwIfAborted();
          const offset = Math.floor(cursor / PAGE_BYTES) * PAGE_BYTES;
          const next = Math.min(offset + PAGE_BYTES, end);
          const bytes = enabled
            ? await readPage(offset, cursor - offset, next - offset, capture)
            : await readDirect(cursor, next);
          scanSignal.throwIfAborted();
          controller.enqueue(bytes);
          cursor = next;
          if (cursor === end) controller.close();
        }
      },
      { highWaterMark: 0 }
    );
  }

  function ranges(time) {
    const result = [];
    for (const window of windows) {
      if (window.end < time - PLAYBACK_HISTORY_SECONDS || !retainedWindow(window)) continue;
      const previous = result.at(-1);
      if (previous && window.start <= previous[1] + TIMESTAMP_TOLERANCE) {
        previous[1] = Math.max(previous[1], window.end);
      } else {
        result.push([window.start, window.end]);
      }
    }
    return result;
  }
  function retainedWindow(window) {
    for (const page of window.pages) if (pages.get(page.offset) !== page) return false;
    return true;
  }

  function seek(time) {
    const cached = ranges(time).some(
      ([start, end]) => start <= time + TIMESTAMP_TOLERANCE && end > time
    );
    if (!cached) {
      cancelScan();
      // Release distant pins so they cannot starve the new seek. The bytes
      // remain available until the ordinary cache eviction needs their space.
      keepWindows(
        ({ start, end }) => start <= time + WINDOW_SECONDS && end >= time - PLAYBACK_HISTORY_SECONDS
      );
    }
    return cached;
  }

  function update(time, origin, duration, videoId, audioId, window) {
    if (closed || time >= duration) return;
    playbackWindow = window;
    stats.sourceDurationS = duration;
    enable();
    keepWindows((window) => window.end >= time - PLAYBACK_HISTORY_SECONDS);
    const buffered = ranges(time).find(
      ([start, end]) => start <= time + TIMESTAMP_TOLERANCE && end >= time
    );
    const start = buffered?.[1] ?? time;
    const goal = Math.min(
      duration,
      time + (diskWritable ? Math.max(MIN_AHEAD_SECONDS, duration / 2) : MIN_AHEAD_SECONDS)
    );
    if (scan || start >= goal - TIMESTAMP_TOLERANCE || performance.now() < retryAt) return;
    const job = new AbortController();
    scan = job;
    const task = (async () => {
      const capture = new Set();
      const scanSignal = AbortSignal.any([sourceSignal, job.signal]);
      let context;
      let retained = false;
      stats.decodeScanState = "scanning";
      try {
        await diskPromise;
        scanSignal.throwIfAborted();
        if (!scanner) {
          const next = {};
          next.input = new Input({
            formats: ALL_FORMATS,
            source: new CustomSource({
              getSize: () => stats.size,
              maxCacheSize: 0,
              read: (from, to) => read(from, to, next.capture, next.signal)
            })
          });
          scanner = next;
        }
        context = scanner;
        context.capture = capture;
        context.signal = scanSignal;
        context.tracks ||= await context.input.getTracks();
        const tracks = context.tracks;
        const video = tracks.find(({ id }) => id === videoId);
        const audio = tracks.find(({ id }) => id === audioId);
        if (!video || (audioId != null && !audio)) return;
        const target = Math.min(goal, start + (buffered ? WINDOW_SECONDS : 3));
        const videoEnd = await readTrack(video, origin + start, origin + target, scanSignal, true);
        const audioEnd = audio
          ? await readTrack(audio, origin + start, Math.min(videoEnd, origin + target), scanSignal)
          : videoEnd;
        const end = Math.min(videoEnd, audioEnd, origin + goal) - origin;
        if (scan === job && capture.size && end > start + TIMESTAMP_TOLERANCE) {
          windows.push({ start, end, pages: capture });
          windows.sort((a, b) => a.start - b.start);
          retained = true;
        }
      } catch (error) {
        if (scan === job) {
          stats.decodeScanState = "backoff";
          stats.decodeScanError = /^[a-z0-9-]{1,64}$/.test(error?.message || "")
            ? error.message
            : "decode-scan-read-failed";
        }
        if (scanner === context) scanner = null;
      } finally {
        if (context && scanner !== context) context.input.dispose();
        if (!retained) release(capture);
        if (scan === job) {
          scan = null;
          if (retained) {
            retryDelay = 1000;
            stats.decodeScanState = "ready";
            stats.decodeScanError = null;
          } else {
            stats.decodeScanState = "backoff";
            stats.decodeScanError ||= "no-contiguous-media";
            retryAt = performance.now() + retryDelay;
            retryDelay = Math.min(12000, retryDelay * 2);
          }
        }
      }
    })();
    tasks.add(task);
    void task.then(() => tasks.delete(task));
  }

  return {
    prepare(duration, playbackRate) {
      if (closed) return;
      stats.sourceDurationS = duration;
      playbackWindow = { starting: true, bufferedAheadS: 0, playbackRate };
      enable();
    },
    read,
    ranges,
    storage: () => ({ diskBytes, ramBytes }),
    update,
    seek,
    reset,
    close() {
      if (closed) return;
      closed = true;
      abort.abort();
      reset();
      void (async () => {
        await diskPromise;
        await Promise.allSettled([...tasks]);
        pages.clear();
        hotPages.clear();
        if (!disk) return;
        try {
          await removeOwned(disk.parent, disk.id);
        } finally {
          disk.lease.release();
        }
      })().catch(() => {});
    }
  };
}

async function readTrack(track, start, target, signal, video = false) {
  if (target <= start) return start;
  const sink = new EncodedPacketSink(track);
  let packet =
    (await (video ? sink.getKeyPacket(start) : sink.getPacket(start))) ??
    (await sink.getFirstPacket());
  const intervals = [];
  for (let count = 0; packet && count < 15000; count++) {
    signal.throwIfAborted();
    // Read video through a decode-order boundary before measuring coverage;
    // a high presentation timestamp alone may precede earlier B-frames.
    if (packet.timestamp >= target && (!video || packet.type === "key")) break;
    intervals.push([packet.timestamp, Math.max(0, packet.duration)]);
    packet = await sink.getNextPacket(packet);
  }
  let end = start;
  intervals.sort((a, b) => a[0] - b[0]);
  let typicalDuration = intervals.find(([, duration]) => duration > 0)?.[1] || 0;
  for (const [index, [from, duration]] of intervals.entries()) {
    if (from - end > TIMESTAMP_TOLERANCE + 0.000001) break;
    if (duration) typicalDuration = duration;
    // Some Matroska blocks report zero duration. Their next timestamp can
    // establish one normal packet of coverage without joining across a gap.
    const inferred = Math.min(typicalDuration, (intervals[index + 1]?.[0] ?? from) - from);
    end = Math.max(end, from + (duration || inferred));
  }
  return Math.min(end, target);
}
