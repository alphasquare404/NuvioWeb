import assert from "node:assert/strict";
import test from "node:test";
import { createDecodeNetworkBuffer } from "./decodeNetworkBuffer.mjs";

const MIB = 1024 ** 2;
const URL = "https://video.example/sample.mkv";
const duration = 45 * 60;
const ready = { bufferedAheadS: 20, playbackRate: 1 };
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

function testBuffer(t, fetcher) {
  const stats = { size: 30_000_000_000 };
  const buffer = createDecodeNetworkBuffer({
    url: URL,
    stats,
    fetcher: (_url, options) => fetcher(options, stats.size)
  });
  // Enable the network cache at a position where no packet scan is needed.
  buffer.update(duration - 0.01, 0, duration, 1, null, ready);
  t.after(buffer.close);
  return { buffer, stats };
}

function response(range, size) {
  const [, start, last] = /^bytes=(\d+)-(\d+)$/.exec(range).map(Number);
  let next = start;
  return new Response(
    new ReadableStream({
      pull(controller) {
        const length = Math.min(MIB, last + 1 - next);
        if (!length) return controller.close();
        controller.enqueue(new Uint8Array(length).fill(Math.floor(next / MIB)));
        next += length;
      }
    }),
    { status: 206, headers: { "Content-Range": `bytes ${start}-${last}/${size}` } }
  );
}

async function read(buffer, offset) {
  return new Uint8Array(await new Response(buffer.read(offset, offset + 2)).arrayBuffer());
}

async function finishBatch(stats) {
  for (let turn = 0; turn < 25 && stats.sourcePrefetchInFlight; turn++) await nextTurn();
  assert.equal(stats.sourcePrefetchInFlight, false);
}

test("Decode Only uses adaptive ranges before its first decoded frame", async (t) => {
  const requests = [];
  const stats = { size: 30_000_000_000 };
  const buffer = createDecodeNetworkBuffer({
    url: URL,
    stats,
    fetcher: (_url, { headers }) => {
      requests.push(headers.Range);
      return response(headers.Range, stats.size);
    },
    readDirect: () => assert.fail("startup should use the adaptive reader")
  });
  t.after(buffer.close);
  buffer.prepare(duration, 1);
  const start = 400 * MIB;
  assert.deepEqual(await read(buffer, start), Uint8Array.of(400 % 256, 400 % 256));
  await finishBatch(stats);
  assert.deepEqual(await read(buffer, start + 3 * MIB), Uint8Array.of(403 % 256, 403 % 256));
  assert.deepEqual(requests, [`bytes=${start}-${start + 4 * MIB - 1}`]);
});

test("Decode Only streams a shared adaptive range and reuses completed source blocks", async (t) => {
  const requests = [];
  const { buffer, stats } = testBuffer(t, ({ headers }, size) => {
    requests.push(headers.Range);
    return response(headers.Range, size);
  });
  assert.deepEqual(await read(buffer, 8), Uint8Array.of(0, 0));
  await finishBatch(stats);
  assert.deepEqual(await read(buffer, 3 * MIB + 8), Uint8Array.of(3, 3));
  assert.deepEqual(requests, [`bytes=0-${4 * MIB - 1}`]);

  const position = 64 * MIB;
  assert.deepEqual(await read(buffer, position + 8), Uint8Array.of(64, 64));
  await finishBatch(stats);
  assert.equal(requests[1], `bytes=${position}-${position + 11 * MIB - 1}`);
  assert.deepEqual(await read(buffer, position + 10 * MIB + 8), Uint8Array.of(74, 74));
  assert.equal(requests.length, 2);
  assert.equal(stats.maxRead, MIB);
});

test("a new Decode seek cancels an outstanding batch and urgent reads can continue", async (t) => {
  const requests = [];
  let firstSignal;
  const { buffer } = testBuffer(t, ({ headers, signal }, size) => {
    requests.push(headers.Range);
    if (requests.length === 1) {
      firstSignal = signal;
      return new Promise(() => {});
    }
    return response(headers.Range, size);
  });
  const pending = read(buffer, 8);
  await nextTurn();
  assert.ok(firstSignal);
  assert.equal(buffer.seek(10), false);
  const target = 22 * MIB + 8;
  assert.deepEqual(await read(buffer, target), Uint8Array.of(22, 22));
  assert.deepEqual(await pending, Uint8Array.of(0, 0));
  assert.equal(firstSignal.aborted, true);
  assert.ok(requests.includes(`bytes=${22 * MIB}-${23 * MIB - 1}`));
});
