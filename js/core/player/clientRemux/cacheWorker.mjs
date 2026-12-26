/* global __NUVIO_REMUX_ASSET_ID__ */
import { remux } from "./pipeline.mjs";
import { OutputFragments, IO_BYTES } from "./mediaFragments.mjs";
import { createRangeFetcher } from "./range.mjs";
import { isTorBoxCdnHost } from "./sourceHttpMetrics.mjs";
import { createMemorySourcePageReader, openSourcePageReader } from "./remuxSourceCache.mjs";
import { SHARED_SOURCE_READ_AHEAD_BYTES } from "./sourcePrefetchPolicy.mjs";
import { rangeErrorDetail } from "./errorDiagnostics.mjs";
let jobId = null,
  sequence = 0,
  stats,
  options,
  legacyDir,
  cacheDir,
  uncommitted = null,
  cacheMode = false,
  sourceReader;
const replies = new Map(),
  outstanding = new Map();
let wake;
const send = (type, value = {}) => postMessage({ type, jobId, ...value, stats });
function request(type, value = {}) {
  const requestId = String(++sequence);
  const promise = new Promise((resolve) => replies.set(requestId, resolve));
  send(type, { ...value, requestId });
  return promise;
}
async function credit(all = false) {
  while (
    outstanding.size >= (all ? 1 : options.prefetch ? 2 : 1) ||
    (!all && options.prefetch && stats.lastFragmentTimestamp >= options.prefetchEnd)
  )
    await new Promise((resolve) => (wake = resolve));
}
self.onmessage = ({ data }) => {
  if (data.type === "start") {
    if (data.version !== __NUVIO_REMUX_ASSET_ID__) {
      postMessage({ type: "error", jobId: data.jobId, reason: "remux-version-mismatch" });
      return;
    }
    if (jobId !== null) return;
    jobId = data.jobId;
    void start(data);
    return;
  }
  if (data.jobId !== jobId) return;
  if (data.type === "start-source-read-ahead") {
    sourceReader?.startReadAhead();
    return;
  }
  if (data.type === "warm-source") {
    sourceReader?.warmAhead();
    return;
  }
  if (data.type === "source-playback-window") {
    sourceReader?.updatePlaybackWindow(data);
    return;
  }
  if (data.type === "reply" || data.type === "ack") {
    const wait = replies.get(data.requestId);
    if (wait) {
      replies.delete(data.requestId);
      wait(data.value);
    }
    if (data.unitId) {
      outstanding.delete(data.unitId);
      stats.opfsBytes = [...outstanding.values()].reduce((n, b) => n + b, 0);
    }
  }
  if (data.type === "activate") options.prefetch = false;
  wake?.();
  wake = null;
};
async function deliverChunk(file, boundary) {
  stats.workerWaitingFor = "append-ack";
  try {
    await request("chunk", { file, boundary });
  } finally {
    stats.workerWaitingFor = null;
  }
}
async function legacy(bytes, boundary) {
  const began = performance.now();
  const name = `chunk-${stats.chunks++}`;
  const handle = await legacyDir.getFileHandle(name, { create: true }),
    access = await handle.createSyncAccessHandle();
  try {
    if (access.write(bytes, { at: 0 }) !== bytes.length) throw Error("short-opfs-write");
    access.flush();
  } finally {
    access.close();
  }
  stats.stagingWriteMs = (stats.stagingWriteMs || 0) + performance.now() - began;
  stats.opfsBytes = bytes.length;
  stats.peakOpfsBytes = Math.max(stats.peakOpfsBytes, bytes.length);
  await deliverChunk(await handle.getFile(), boundary);
  await legacyDir.removeEntry(name);
  stats.opfsBytes = 0;
}
async function store(unit) {
  const id = crypto.randomUUID(),
    entry = { id, runId: options.session, kind: unit.kind, bytes: unit.data.length };
  if (unit.kind === "media") {
    await credit();
    entry.seq = unit.seq;
    entry.timing = unit.timing;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!(await request("reserve", { entry }))) throw Error("cache-capacity-unavailable");
    uncommitted = id;
    let access;
    const began = performance.now();
    try {
      const handle = await cacheDir.getFileHandle(`${id}.bin`, { create: true });
      access = await handle.createSyncAccessHandle();
      for (let at = 0; at < unit.data.length; at += IO_BYTES) {
        const bytes = unit.data.subarray(at, at + IO_BYTES);
        if (access.write(bytes, { at }) !== bytes.length) throw Error("short-opfs-write");
      }
      access.flush();
      access.close();
      access = null;
      uncommitted = null;
      stats.stagingWriteMs = (stats.stagingWriteMs || 0) + performance.now() - began;
      stats.opfsBytes = unit.data.length;
      stats.peakOpfsBytes = Math.max(stats.peakOpfsBytes, unit.data.length);
      stats.chunks++;
      if (unit.kind === "media") outstanding.set(id, unit.data.length);
      send("unit", { entry });
      return;
    } catch (e) {
      access?.close();
      await cacheDir.removeEntry(`${id}.bin`).catch(() => {});
      uncommitted = null;
      await request("discard", { unitId: id });
      if (e.name !== "QuotaExceededError" || attempt === 1) throw e;
      await request("evict");
    }
  }
}
async function openStaging(data) {
  const root = await navigator.storage.getDirectory();
  legacyDir = await (
    await root.getDirectoryHandle("nuvio-remux-staging", { create: true })
  ).getDirectoryHandle(data.session, { create: true });
  if (data.cacheSession) {
    cacheDir = await (
      await (
        await (await root.getDirectoryHandle("nuvio-remux-cache")).getDirectoryHandle("v1")
      ).getDirectoryHandle(data.cacheSession)
    ).getDirectoryHandle(data.session);
    cacheMode = true;
  }
  const probeHandle = await legacyDir.getFileHandle("probe.bin", { create: true });
  const probeAccess = await probeHandle.createSyncAccessHandle();
  try {
    if (probeAccess.write(new Uint8Array([1]), { at: 0 }) !== 1)
      throw Error("staging-write-failed");
    probeAccess.flush();
  } finally {
    probeAccess.close();
  }
  await legacyDir.removeEntry("probe.bin");
  return root;
}
async function start(data) {
  options = data;
  stats = { opfsBytes: 0, peakOpfsBytes: 0, chunks: 0, pipelinePhase: "worker-storage" };
  const localSource = Boolean(data.sourceFile) || /^blob:/i.test(String(data.url || ""));
  const ticker = setInterval(() => {
      sourceReader?.measure();
      send("stats");
    }, 2000),
    splitter = new OutputFragments();
  try {
    const root = data.memoryStaging ? null : await openStaging(data);
    send("capabilities", {
      workerCapabilities: {
        opfs: Boolean(root),
        syncAccessHandle:
          Boolean(root) &&
          typeof FileSystemFileHandle.prototype.createSyncAccessHandle === "function"
      }
    });
    const fetchRange = createRangeFetcher(
      data.url,
      data.requestHeaders,
      data.hostMediaHeadAvailable
        ? async (url, requestOptions) => {
            try {
              return await fetch(url, requestOptions);
            } catch (error) {
              if (
                requestOptions.method !== "HEAD" ||
                error?.name !== "TypeError" ||
                requestOptions.signal?.aborted
              )
                throw error;
              const length = await request("resolve-media-head", { url });
              requestOptions.signal?.throwIfAborted();
              if (!length) throw error;
              stats.rangeHostHeadUsed = true;
              return new Response(null, { status: 200, headers: { "Content-Length": length } });
            }
          }
        : fetch,
      data.hostResolveAvailable
        ? async () => {
            stats.hostResolveAttempted = true;
            const url = await request("resolve-source");
            stats.hostResolveSucceeded = Boolean(url);
            return url;
          }
        : undefined,
      (event) => postMessage({ type: "source-http", jobId, event })
    );
    sourceReader =
      localSource || !data.sourceCacheId
        ? undefined
        : await openSourcePageReader(
            root,
            data.sourceCacheId,
            data.sourceCacheLimit,
            data.expectedSourceSize,
            stats,
            data.sourcePrefetchPages,
            data.transcode ? SHARED_SOURCE_READ_AHEAD_BYTES : undefined
          );
    if (sourceReader && data.expectedSourceSize) stats.size = data.expectedSourceSize;
    if (
      !localSource &&
      !data.adaptiveKind &&
      !sourceReader &&
      (data.transcode || data.memoryStaging || data.sourcePrefetchPages === "adaptive")
    )
      sourceReader = createMemorySourcePageReader(stats, data.sourcePrefetchPages);
    let timestampOffset = 0;
    await remux({
      url: data.url,
      sourceFile: data.sourceFile || null,
      start: data.start,
      audioIndex: data.audioIndex,
      expectedAudio: data.expectedAudio,
      transcode: data.transcode,
      adaptiveKind: data.adaptiveKind,
      requestHeaders: data.requestHeaders,
      onAdaptiveRequest: (target) =>
        postMessage({
          type: "source-http",
          jobId,
          event: { type: "request", at: Date.now(), torBoxCdn: isTorBoxCdnHost(target.hostname) }
        }),
      signal: new AbortController().signal,
      stats,
      fetcher: data.adaptiveKind ? fetch : fetchRange,
      cacheRead: sourceReader,
      metadata: (info) => {
        stats.sourceDurationS = info.duration;
        timestampOffset = info.timestampOffset || 0;
        if (info.mime.startsWith("video/webm;")) {
          if (options.prefetch) throw Error("cache-prefetch-unavailable");
          cacheMode = false;
        }
        return request("metadata", { info });
      },
      supportsOutput: (output) => request("supports-output", { output }),
      beforeEncode: async () => {
        stats.workerWaitingFor = "conversion-credit";
        try {
          await request("transcode-credit");
        } finally {
          stats.workerWaitingFor = null;
        }
      },
      beforePacket: async () => {
        if (cacheMode) await credit();
      },
      // The test page may stage one muxed chunk in RAM and wait for the same
      // acknowledgement used for disk, keeping outstanding output bounded.
      write: data.memoryStaging
        ? (bytes, boundary) => deliverChunk(new Blob([bytes]), boundary)
        : legacy,
      ...(cacheMode
        ? {
            writeOutput: async (bytes, _timing) => {
              // Keep splitting after a cache failure: an init or earlier media unit in
              // this same muxer write may already have been appended. Replay only the
              // failed unit through staging, with its complete init (including ftyp).
              for (const unit of splitter.split(bytes)) {
                if (timestampOffset && unit.kind === "media") {
                  const timing = unit.timing;
                  for (const track of ["video", "audio"])
                    timing[track] = timing[track].map(([start, end]) => [
                      start + timestampOffset,
                      end + timestampOffset
                    ]);
                  timing.randomAccessPoints = timing.randomAccessPoints.map(
                    (time) => time + timestampOffset
                  );
                }
                if (cacheMode) {
                  try {
                    await store(unit);
                    continue;
                  } catch (e) {
                    send("cache-failed", {
                      reason:
                        e.name === "QuotaExceededError" ? "quota-exceeded" : "cache-write-failed"
                    });
                    if (options.prefetch) throw Error("cache-prefetch-unavailable");
                    cacheMode = false;
                  }
                }
                for (let at = 0; at < unit.data.length; at += IO_BYTES)
                  await legacy(unit.data.subarray(at, at + IO_BYTES), {
                    writeBytes: unit.data.length,
                    first: at === 0,
                    last: at + IO_BYTES >= unit.data.length,
                    randomAccessPoints: unit.timing?.randomAccessPoints || [],
                    randomAccessGuardSeconds: unit.timing?.reorderGuardSeconds || 0
                  });
              }
            }
          }
        : {})
    });
    send("sealed-end");
    if (cacheMode) await credit(true);
    send("done");
  } catch (error) {
    if (error.message === "client-transcode-software-video-decode-failed") {
      stats.softwareVideoStage = error.softwareVideoStage;
      stats.softwareVideoCode = error.softwareVideoCode;
    }
    const detail = rangeErrorDetail(error, "worker");
    send("error", {
      reason:
        error?.name === "RangeError"
          ? "worker-range-error"
          : /^[a-z0-9-]+$/.test(error?.message || "")
            ? error.message
            : error.name,
      name: String(error?.name || ""),
      ...(detail ? { errorDetail: detail } : {})
    });
  } finally {
    clearInterval(ticker);
    sourceReader?.stopReadAhead();
    sourceReader = undefined;
    if (cacheDir && uncommitted) await cacheDir.removeEntry(`${uncommitted}.bin`).catch(() => {});
  }
}
