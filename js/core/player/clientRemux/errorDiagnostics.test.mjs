import test from "node:test";
import assert from "node:assert/strict";
import { rangeErrorDetail } from "./errorDiagnostics.mjs";

test("RangeError diagnostics keep only a bounded sanitized message and stack frames", () => {
  const error = new RangeError("Invalid typed array length: https://private.invalid/?token=secret");
  error.stack = [
    "RangeError: Invalid typed array length: https://private.invalid/?token=secret",
    "    at decode (https://private.invalid/assets/cache-worker.js?token=secret:1:2)",
    "    at run (https://private.invalid/assets/cache-worker.js:3:4)",
    "    at extra (https://private.invalid/assets/cache-worker.js:5:6)",
    "    at ignored (https://private.invalid/assets/cache-worker.js:7:8)"
  ].join("\n");
  const detail = rangeErrorDetail(error, "worker");
  assert.equal(detail.origin, "worker");
  assert.equal(detail.message, "Invalid typed array length: [url]");
  assert.equal(detail.frames.length, 3);
  assert.equal(detail.frames[0], "at decode (/assets/cache-worker.js:1:2)");
  assert.equal(/private\.invalid|secret/.test(JSON.stringify(detail)), false);
});

test("Safari's function@url stack format keeps its location without credentials", () => {
  const error = new RangeError("frameCount out of range");
  error.stack = [
    "RangeError: frameCount out of range",
    "encode@https://private.invalid/assets/cache-worker.js?token=secret:1:2",
    "run@https://private.invalid/assets/cache-worker.js:3:4"
  ].join("\n");
  const detail = rangeErrorDetail(error, "worker");
  assert.equal(detail.frames.length, 2);
  assert.equal(detail.frames[0], "encode@/assets/cache-worker.js:1:2");
  assert.equal(/private\.invalid|secret/.test(JSON.stringify(detail)), false);
});

test("only RangeError errors expose detailed diagnostics", () => {
  assert.equal(rangeErrorDetail(new TypeError("Invalid value"), "main"), undefined);
  assert.equal(
    rangeErrorDetail(
      Object.assign(new Error("EncodingError"), { workerErrorName: "EncodingError" }),
      "main"
    ),
    undefined
  );
});
