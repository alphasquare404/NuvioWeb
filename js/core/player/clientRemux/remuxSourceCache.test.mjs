import assert from "node:assert/strict";
import test from "node:test";
import { createMemorySourcePageReader, openSourcePageReader } from "./remuxSourceCache.mjs";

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
