import assert from "node:assert/strict";
import test from "node:test";
import { cleanOrphanStaging } from "./stagingLease.mjs";

test("a cleanup failure leaves active staging alone and allows other orphan removal", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const removed = [];
  const directory = {
    async *keys() {
      yield* ["bad-orphan", "active", "stale", "keep.bin"];
    },
    async removeEntry(name) {
      if (name === "bad-orphan") throw new DOMException("private details", "UnknownError");
      removed.push(name);
    }
  };
  const storage = {
    async getDirectory() {
      return { getDirectoryHandle: async () => directory };
    }
  };
  const locks = {
    request(name, options, callback) {
      assert.equal(options.ifAvailable, true);
      return callback(name.endsWith("-active") ? null : {});
    }
  };
  const sweep = cleanOrphanStaging({ storage, locks });
  assert.equal(cleanOrphanStaging({ storage, locks }), sweep);
  await sweep;
  assert.deepEqual(removed, ["stale"]);
  assert.deepEqual(warn.mock.calls[0].arguments, [
    "[ClientRemux] staging cleanup incomplete",
    { error: "UnknownError", skipped: 1 }
  ]);
});

test("failure to open the orphan directory resolves and permits a later sweep", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const locks = { request: () => assert.fail("No directory was opened") };
  await cleanOrphanStaging({
    locks,
    storage: {
      async getDirectory() {
        throw new DOMException("storage busy", "UnknownError");
      }
    }
  });
  await cleanOrphanStaging({
    locks,
    storage: {
      async getDirectory() {
        return {
          async getDirectoryHandle(_name, options) {
            assert.equal(options, undefined);
            throw new DOMException("No orphans", "NotFoundError");
          }
        };
      }
    }
  });
  assert.equal(warn.mock.callCount(), 1);
});
