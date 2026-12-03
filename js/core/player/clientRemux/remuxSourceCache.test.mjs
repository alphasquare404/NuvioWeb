import assert from "node:assert/strict";
import test from "node:test";
import { createMemorySourcePageReader, openSourcePageReader } from "./remuxSourceCache.mjs";
import { adaptivePrefetchPages } from "./sourcePrefetchPolicy.mjs";

const MIB = 1024 ** 2;
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

test("transcode can join an in-flight source page without downloading it twice", async (t) => {
  const stats = { size: 32 * MIB };
  const read = createMemorySourcePageReader(stats);
  t.after(read.stopReadAhead);
  const calls = [];
  let settle;
  const network = (start, end, signal) => {
    calls.push({ start, end, signal });
    if (!signal) return Promise.resolve(new Uint8Array(end - start));
    return new Promise((resolve, reject) => {
      settle = () => resolve(new Uint8Array(end - start).fill(7));
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  };
  await read(8, 20, network);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].end, 20);
  read.startReadAhead();
  await nextTurn();
  assert.equal(calls[1].start, MIB);
  assert.deepEqual(await read(40, 42, network), Uint8Array.of(0, 0));
  assert.equal(calls[2].start, 0);
  const urgent = read(MIB + 12, MIB + 14, network);
  await nextTurn();
  assert.equal(calls.filter(({ start }) => start === MIB).length, 1);
  settle();
  assert.deepEqual(await urgent, Uint8Array.of(7, 7));
  assert.equal(stats.sourcePrefetchHitBytes, 2);
  assert.equal(stats.sourcePrefetchBytes, MIB);
});

test("a nonsequential source miss cancels speculative I/O and goes directly to the network", async (t) => {
  const stats = { size: 80 * MIB };
  const read = createMemorySourcePageReader(stats);
  t.after(read.stopReadAhead);
  let backgroundSignal;
  const calls = [];
  const network = (start, end, signal) => {
    calls.push(start);
    if (!signal) return Promise.resolve(new Uint8Array(end - start).fill(3));
    backgroundSignal = signal;
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  };
  await read(0, 4, network);
  read.startReadAhead();
  await nextTurn();
  assert.equal(backgroundSignal.aborted, false);
  assert.deepEqual(await read(40 * MIB, 40 * MIB + 2, network), Uint8Array.of(3, 3));
  assert.equal(backgroundSignal.aborted, true);
  assert.deepEqual(calls, [0, MIB, 40 * MIB]);
});

test("four source pages share one look-ahead request and the same cached bytes", async (t) => {
  const stats = { size: 5 * MIB };
  const read = createMemorySourcePageReader(stats, 4);
  t.after(read.stopReadAhead);
  const calls = [];
  let resolveBatch;
  const network = (start, end, signal) => {
    calls.push([start, end]);
    if (!signal) return Promise.resolve(new Uint8Array(end - start));
    return new Promise((resolve) => {
      resolveBatch = resolve;
    });
  };
  await read(0, 8, network);
  read.startReadAhead();
  await nextTurn();
  const fromThirdPage = read(3 * MIB + 5, 3 * MIB + 7, network);
  await nextTurn();
  assert.deepEqual(calls, [
    [0, 8],
    [MIB, 5 * MIB]
  ]);

  const bytes = new Uint8Array(4 * MIB);
  for (let page = 0; page < 4; page++) bytes.fill(page + 1, page * MIB, (page + 1) * MIB);
  resolveBatch(bytes);
  assert.deepEqual(await fromThirdPage, Uint8Array.of(3, 3));
  await nextTurn();
  assert.deepEqual(await read(4 * MIB + 1, 4 * MIB + 3, network), Uint8Array.of(4, 4));
  assert.equal(stats.sourcePrefetchBytes, 4 * MIB);
  assert.equal(calls.length, 2);
});

test("adaptive reads size requests by duration and available playback time without a byte ceiling", () => {
  const profile = {
    fileBytes: 30_000_000_000,
    duration: 45 * 60,
    bufferedAheadS: 8,
    transferBytesPerSecond: 12 * MIB
  };
  assert.equal(adaptivePrefetchPages(profile), 11);
  assert.equal(adaptivePrefetchPages({ ...profile, duration: 120 * 60 }), 4);
  assert.equal(adaptivePrefetchPages({ ...profile, fileBytes: 18_000_000_000 }), 7);
  assert.equal(adaptivePrefetchPages({ ...profile, bufferedAheadS: 2 }), 4);
  assert.equal(adaptivePrefetchPages({ ...profile, transferBytesPerSecond: undefined }), 4);
  assert.equal(
    adaptivePrefetchPages({ ...profile, transferBytesPerSecond: 2 * MIB, bufferedAheadS: 5 }),
    6
  );
});

test("adaptive prefetch streams a request larger than the RAM cache without waiting for the whole response", async (t) => {
  const stats = { size: 30_000_000_000, sourceDurationS: 15 * 60 };
  const read = createMemorySourcePageReader(stats, "adaptive");
  t.after(read.stopReadAhead);
  const calls = [];
  let finishFirst;
  const network = async (start, end) => {
    calls.push([start, end]);
    return new Uint8Array(end - start);
  };
  network.streamPages = async (start, end, _signal, { pageBytes, onPage }) => {
    calls.push([start, end]);
    if (!finishFirst) await new Promise((resolve) => (finishFirst = resolve));
    for (let at = start; at < end; at += pageBytes)
      await onPage(at, new Uint8Array(pageBytes).fill(at / MIB));
  };
  await read(0, 8, network);
  read.updatePlaybackWindow({ bufferedAheadS: 30, playbackRate: 1, paused: false });
  read.startReadAhead();
  await nextTurn();
  assert.equal(stats.sourcePrefetchRequestBytes, 4 * MIB);

  const playback = read(4 * MIB + 8, 4 * MIB + 10, network);
  await nextTurn();
  finishFirst();
  assert.deepEqual(await playback, Uint8Array.of(4, 4));
  await nextTurn();
  assert.deepEqual(calls, [
    [0, 8],
    [MIB, 5 * MIB],
    [5 * MIB, 37 * MIB]
  ]);
  assert.equal(stats.sourcePrefetchRequestBytes, 32 * MIB);
  assert.equal(stats.sourcePrefetchInFlight, true);
  assert.equal(stats.sourcePrefetchCacheWait, true);
  assert.deepEqual(await read(5 * MIB + 8, 5 * MIB + 10, network), Uint8Array.of(5, 5));
  assert.equal(calls.length, 3);
  assert.ok(stats.sourceCacheRamBytes <= 16 * MIB);
});

test("Remux prefetch persists source pages on disk for another worker", async (t) => {
  const files = new Map();
  const dir = {
    async *keys() {
      yield* files.keys();
    },
    async getFileHandle(name) {
      return {
        async getFile() {
          return new Blob([files.get(name)]);
        },
        async createSyncAccessHandle() {
          return {
            write(bytes) {
              files.set(name, bytes.slice());
              return bytes.length;
            },
            close() {}
          };
        }
      };
    },
    async removeEntry(name) {
      files.delete(name);
    }
  };
  const root = { getDirectoryHandle: async () => ({ getDirectoryHandle: async () => dir }) };
  const stats = { size: 4 * MIB };
  const read = await openSourcePageReader(root, "session", 32 * MIB, null, stats);
  t.after(read.stopReadAhead);
  const network = async (start, end) => new Uint8Array(end - start).fill(start / MIB);
  await read(0, 8, network);
  read.startReadAhead();
  await nextTurn();
  assert.equal(stats.sourcePrefetchBytes, 3 * MIB);
  assert.equal(stats.sourceCacheBytes, 4 * MIB);
  assert.equal(stats.sourceCacheRamBytes, undefined);
  read.stopReadAhead();
  const next = await openSourcePageReader(root, "session", 32 * MIB, stats.size, stats);
  t.after(next.stopReadAhead);
  assert.deepEqual(
    await next(3 * MIB, 3 * MIB + 2, () => assert.fail("seek re-downloaded cached data")),
    Uint8Array.of(3, 3)
  );
});
