import assert from "node:assert/strict";
import test from "node:test";
import { computeOpenSubtitlesHash, parseContentDispositionFilename } from "./openSubtitlesHash.js";

const CHUNK = 64 * 1024;
const FILE_SIZE = 200_000;

function makeBytes(start, length) {
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) {
    bytes[index] = (start + index) % 251;
  }
  return bytes;
}

function expectedHash(size, first, last) {
  const reads = [first, last];
  let total = 0n;
  for (const bytes of reads) {
    for (let offset = 0; offset + 8 <= bytes.length; offset += 8) {
      let word = 0n;
      for (let index = 7; index >= 0; index -= 1) {
        word = (word << 8n) | BigInt(bytes[offset + index]);
      }
      total += word;
    }
  }
  total = (total + BigInt(size)) & 0xffffffffffffffffn;
  return total.toString(16).padStart(16, "0");
}

function response(body, status, headers = {}) {
  return new Response(body, { status, headers });
}

function installFetch({ ignoreRange = false } = {}) {
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || "GET", headers: options.headers });
    if ((options.method || "GET").toUpperCase() === "HEAD") {
      return response(null, 200, {
        "content-length": String(FILE_SIZE),
        "content-disposition": 'attachment; filename="Movie.2024.1080p.WEB-DL.mkv"'
      });
    }
    const range = String(options.headers?.Range || "");
    const match = /^bytes=(\d+)-(\d+)$/.exec(range);
    assert.ok(match, "range header expected");
    const start = Number(match[1]);
    const end = Number(match[2]);
    const length = end - start + 1;
    const bytes = makeBytes(start, length);
    if (ignoreRange) {
      return response(makeBytes(0, FILE_SIZE), 200);
    }
    return response(bytes, 206, {
      "content-range": `bytes ${start}-${end}/${FILE_SIZE}`
    });
  };
  return calls;
}

test("hash is the size plus the first and last 64 KB, read through two ranges", async () => {
  const calls = installFetch();
  const result = await computeOpenSubtitlesHash("https://cdn.example/movie.mkv");
  assert.ok(result);
  assert.equal(result.fileSize, FILE_SIZE);
  assert.equal(
    result.hash,
    expectedHash(FILE_SIZE, makeBytes(0, CHUNK), makeBytes(FILE_SIZE - CHUNK, CHUNK))
  );
  assert.equal(result.hash.length, 16);
  assert.equal(result.filename, "Movie.2024.1080p.WEB-DL.mkv");
  assert.equal(calls.filter((call) => call.method === "HEAD").length, 1);
  assert.equal(calls.filter((call) => /bytes=/.test(String(call.headers?.Range || ""))).length, 2);
});

test("a server that ignores Range leaves the lookup without a hash", async () => {
  installFetch({ ignoreRange: true });
  const result = await computeOpenSubtitlesHash("https://cdn.example/movie.mkv");
  assert.equal(result, null);
});

test("only direct http(s) files are probed", async () => {
  let called = 0;
  globalThis.fetch = async () => {
    called += 1;
    return response(null, 500);
  };
  assert.equal(await computeOpenSubtitlesHash("http://127.0.0.1:11470/movie.mkv"), null);
  assert.equal(await computeOpenSubtitlesHash("magnet:?xt=urn:btih:abc"), null);
  assert.equal(await computeOpenSubtitlesHash(""), null);
  assert.equal(called, 0);
});

test("content-disposition filenames are decoded, including RFC 5987", () => {
  assert.equal(parseContentDispositionFilename('attachment; filename="a b.mkv"'), "a b.mkv");
  assert.equal(
    parseContentDispositionFilename("attachment; filename*=UTF-8''Movie%20%E2%9C%85.mkv"),
    "Movie ✅.mkv"
  );
  assert.equal(
    parseContentDispositionFilename('attachment; filename="dir\\\\file.mkv"'),
    "file.mkv"
  );
  assert.equal(parseContentDispositionFilename(""), null);
});
