import { ALL_FORMATS, CustomSource, EncodedPacketSink, Input } from "mediabunny";
import { removeOwned } from "./opfsCache.mjs";
import { MAX_READ, readRange } from "./range.mjs";
import { cleanOrphanStaging, holdStaging } from "./stagingLease.mjs";

const MIB = 1024 * 1024;
const PAGE_BYTES = MIB;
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
  let windows = [];
  let retryAt = 0;
  let retryDelay = 1000;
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
    scan = null;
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

  function startPage(offset, capture) {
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
      disk: onDisk
    };
    if (retain) {
      pages.set(offset, page);
      if (onDisk) diskBytes += size;
      else ramBytes += size;
    }
    page.transfer = readRange(url, offset, offset + size, sourceSignal, stats, fetcher);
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
          await discard(page).catch(() => {});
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
    let page = pages.get(offset);
    if (page) {
      pages.delete(offset);
      pages.set(offset, page);
    } else {
      page = startPage(offset, capture);
    }
    page.readers++;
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
        if (pages.get(offset) === page) await discard(page).catch(() => {});
        throw error;
      }
    } catch (error) {
      if (capture || sourceSignal.aborted || !page.storageFailure) throw error;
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
      if (!retainedWindow(window)) continue;
      const previous = result.at(-1);
      if (previous && window.start <= previous[1] + TIMESTAMP_TOLERANCE) {
        previous[1] = Math.max(previous[1], window.end);
      } else if (window.end >= time) {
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
        ({ start, end }) => start <= time + WINDOW_SECONDS && end >= time - WINDOW_SECONDS
      );
    }
    return cached;
  }

  function update(time, origin, duration, videoId, audioId) {
    if (closed || time >= duration) return;
    enable();
    keepWindows((window) => window.end >= time - WINDOW_SECONDS);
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
      let input;
      let retained = false;
      try {
        await diskPromise;
        scanSignal.throwIfAborted();
        input = new Input({
          formats: ALL_FORMATS,
          source: new CustomSource({
            getSize: () => stats.size,
            maxCacheSize: 0,
            read: (from, to) => read(from, to, capture, scanSignal)
          })
        });
        const tracks = await input.getTracks();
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
      } catch (_) {
        // Downloading ahead is optional. Playback fetches its own missing data.
      } finally {
        input?.dispose();
        if (!retained) release(capture);
        if (scan === job) {
          scan = null;
          if (retained) {
            retryDelay = 1000;
          } else {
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
