import assert from "node:assert/strict";
import test from "node:test";
import {
  createSharedSourceCache,
  openSharedSourceCache,
  sharedSourceResponse
} from "./sharedSourceCache.mjs";

function fakeDirectory(files) {
  return {
    async getFileHandle(name) {
      const bytes = files.get(name);
      if (!bytes) {
        const error = Error("missing");
        error.name = "NotFoundError";
        throw error;
      }
      return {
        async getFile() {
          return new Blob([bytes]);
        }
      };
    }
  };
}

function sourceFiles() {
  return new Map([
    ["page-0.bin", new TextEncoder().encode("abcd")],
    ["page-4.bin", new TextEncoder().encode("efgh")],
    ["page-8.bin", new TextEncoder().encode("ij")]
  ]);
}

const text = (bytes) => new TextDecoder().decode(bytes);

test("the shared subtitle cache reads pages written by the media source cache", async () => {
  const files = sourceFiles();
  const cache = createSharedSourceCache(fakeDirectory(files), { pageBytes: 4, pageLimit: 2 });
  assert.equal(text(await cache.read(2, 9, { size: 10 })), "cdefghi");
  assert.equal(await cache.read(2, 11, { size: 10 }), null);
  assert.equal(await cache.read(-1, 2, { size: 10 }), null);
  files.delete("page-4.bin");
  const uncached = createSharedSourceCache(fakeDirectory(files), { pageBytes: 4 });
  assert.equal(await uncached.read(4, 8, { size: 10 }), null);
});

test("the subtitle worker resolves the same staging directory used by the media source cache", async () => {
  const files = sourceFiles();
  const names = [];
  const storage = {
    async getDirectory() {
      return {
        async getDirectoryHandle(name) {
          names.push(name);
          return {
            async getDirectoryHandle() {
              return fakeDirectory(files);
            }
          };
        }
      };
    }
  };
  const cache = await openSharedSourceCache("remux-source-test", {
    storage,
    pageBytes: 4
  });
  assert.deepEqual(names, ["nuvio-remux-staging"]);
  assert.equal(text(await cache.read(0, 4, { size: 10 })), "abcd");
});

test("an incomplete source page is treated as a cache miss, not as file data", async () => {
  const files = sourceFiles();
  files.set("page-8.bin", new TextEncoder().encode("i"));
  const cache = createSharedSourceCache(fakeDirectory(files), { pageBytes: 4 });
  assert.equal(await cache.read(8, 10, { size: 10 }), null);
  assert.equal(text(await cache.read(0, 8, { size: 10 })), "abcdefgh");
});

test("a cached range becomes a range response only when the whole range is available", async () => {
  const cache = {
    async read(start, end) {
      return start === 2 && end === 6 ? new TextEncoder().encode("cdef") : null;
    }
  };
  const hit = await sharedSourceResponse(cache, { Range: "bytes=2-5" }, 10);
  assert.equal(hit.status, 206);
  assert.equal(hit.headers.get("content-range"), "bytes 2-5/10");
  assert.equal(hit.headers.get("content-length"), "4");
  assert.equal(text(new Uint8Array(await hit.arrayBuffer())), "cdef");
  assert.equal(await sharedSourceResponse(cache, { Range: "bytes=2-6" }, 10), null);
  assert.equal(await sharedSourceResponse(cache, { Range: "bytes=2-" }, 10), null);
  assert.equal(await sharedSourceResponse(cache, {}, 10), null);
  assert.equal(await sharedSourceResponse(cache, { Range: "bytes=2-5" }, undefined), null);
});

test("a failing shared source read falls back to the normal network path", async () => {
  const cache = {
    async read() {
      throw Error("storage-failed");
    }
  };
  assert.equal(await sharedSourceResponse(cache, { Range: "bytes=0-3" }, 10), null);
});
