import { SOURCE_CACHE_PAGE_BYTES } from "./sourcePrefetchPolicy.mjs";
import { SOURCE_CACHE_STAGING_DIRECTORY, sourceCachePageName } from "./remuxSourceCache.mjs";

const SOURCE_CACHE_PAGE_LIMIT = 8;

// The media producer keeps recently downloaded raw MKV pages in OPFS so seeks
// and replay can reuse them. The subtitle worker reads the same directory:
// any block already downloaded for video can be parsed without another HTTP
// range request.
export function createSharedSourceCache(
  dir,
  { pageBytes = SOURCE_CACHE_PAGE_BYTES, pageLimit = SOURCE_CACHE_PAGE_LIMIT } = {}
) {
  const pages = new Map();
  async function readPage(base, expected, signal) {
    signal?.throwIfAborted();
    const cached = pages.get(base);
    if (cached) {
      pages.delete(base);
      pages.set(base, cached);
      return cached;
    }
    try {
      const file = await (await dir.getFileHandle(sourceCachePageName(base))).getFile();
      if (file.size !== expected) return null;
      const bytes = new Uint8Array(await file.arrayBuffer());
      pages.set(base, bytes);
      while (pages.size > pageLimit) pages.delete(pages.keys().next().value);
      return bytes;
    } catch (error) {
      if (signal?.aborted) throw error;
      return null;
    }
  }
  return {
    async read(start, end, { size, signal } = {}) {
      signal?.throwIfAborted();
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        !Number.isFinite(size) ||
        start < 0 ||
        end <= start ||
        end > size
      )
        return null;
      const out = new Uint8Array(end - start);
      for (let at = start; at < end;) {
        const base = Math.floor(at / pageBytes) * pageBytes;
        const expected = Math.min(pageBytes, size - base);
        if (!(expected > 0)) return null;
        const page = await readPage(base, expected, signal);
        if (!page) return null;
        const stop = Math.min(end, base + expected);
        out.set(page.subarray(at - base, stop - base), at - start);
        at = stop;
      }
      return out;
    }
  };
}

// Resolves the directory once per subtitle worker. A missing source cache is
// normal (storage unavailable, adaptive sources); callers fall back to network.
export async function openSharedSourceCache(id, options = {}) {
  const storage = options.storage ?? globalThis.navigator?.storage;
  if (!id || !storage?.getDirectory) return null;
  try {
    const root = await storage.getDirectory();
    const staging = await root.getDirectoryHandle(SOURCE_CACHE_STAGING_DIRECTORY);
    const dir = await staging.getDirectoryHandle(id);
    return createSharedSourceCache(dir, options);
  } catch {
    return null;
  }
}

// Convert a fetch-style Range into bytes served from the shared source cache.
// Returning null means "not cached", so the caller uses its normal range path.
export async function sharedSourceResponse(cache, headers, size, signal) {
  if (!cache) return null;
  try {
    signal?.throwIfAborted();
    if (!Number.isFinite(size)) return null;
    const value = new Headers(headers).get("range")?.trim();
    const match = value && /^bytes=(\d+)-(\d*)$/.exec(value);
    if (!match) return null;
    const start = Number(match[1]);
    const end = match[2] === "" ? size : Number(match[2]) + 1;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end <= start ||
      end > size
    )
      return null;
    const bytes = await cache.read(start, end, { size, signal });
    if (!bytes) return null;
    return new Response(bytes, {
      status: 206,
      headers: {
        "Content-Range": `bytes ${start}-${end - 1}/${size}`,
        "Content-Length": String(end - start)
      }
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}
