import test from "node:test";
import assert from "node:assert/strict";
import { clientRemuxFailureFacts, runStartupStep } from "./startupFailure.mjs";
test("a storage UnknownError is attributed without exposing browser messages or claiming memory exhaustion", async () => {
  const events = [];
  await assert.rejects(
    runStartupStep(
      "storage-cleanup",
      () => {
        throw new DOMException(
          "https://private.invalid/?token=secret e.g. out of memory",
          "UnknownError"
        );
      },
      (facts) => events.push(facts)
    ),
    (error) => {
      assert.equal(error.message, "client-startup-storage-cleanup-unknown-error");
      assert.equal(error.remuxStartupPhase, "storage-cleanup");
      assert.equal(error.cause, undefined);
      return true;
    }
  );
  assert.deepEqual(events, [
    { phase: "storage-cleanup", exception: "unknown-error", reason: "unknown-error" }
  ]);
});
test("nested stages keep the precise original worker failure and report once", async () => {
  const events = [],
    report = (facts) => events.push(facts);
  await assert.rejects(
    runStartupStep(
      "producer-start",
      () =>
        runStartupStep(
          "media-worker",
          () => {
            throw new DOMException("internal details", "SecurityError");
          },
          report
        ),
      report
    ),
    /client-startup-media-worker-security-error/
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].phase, "media-worker");
});
test("successful operations retain values and source-open timeout stays recognizable", async () => {
  assert.equal(
    await runStartupStep(
      "cache-run",
      async () => 42,
      () => assert.fail()
    ),
    42
  );
  await assert.rejects(
    runStartupStep(
      "renderer-open",
      () => {
        throw Error("sourceopen-timeout");
      },
      () => {}
    ),
    /client-startup-renderer-open-sourceopen-timeout/
  );
});
test("invalid stage and reporting failure cannot expose or replace the original operation category", async () => {
  await assert.rejects(
    runStartupStep("private-token", () => assert.fail()),
    /invalid-startup-phase/
  );
  await assert.rejects(
    runStartupStep(
      "renderer-open",
      () => {
        throw new DOMException("private", "UnknownError");
      },
      () => {
        throw Error("reporter");
      }
    ),
    /client-startup-renderer-open-unknown-error/
  );
});

test("remux failure exports playback and Range facts without arbitrary error text or source credentials", () => {
  const video = { error: { code: 4 }, readyState: 0, networkState: 2 };
  const error = new TypeError("https://source.example/private-token/video");
  assert.deepEqual(
    clientRemuxFailureFacts(
      "producer",
      error,
      {
        pipelinePhase: "source-open",
        rangeStep: "request",
        lastRangeStatus: 0,
        sourceUrl: error.message,
        video: "private-token"
      },
      video
    ),
    {
      phase: "producer",
      reason: "TypeError",
      errorName: "TypeError",
      nativeMediaErrorCode: 4,
      readyState: 0,
      networkState: 2,
      pipelinePhase: "source-open",
      rangeStep: "request",
      lastRangeStatus: 0
    }
  );
  assert.equal(
    clientRemuxFailureFacts("producer", new Error("private-token"), {}, video).reason,
    "operation-failed"
  );
});

test("the original WebCodecs error name survives the worker while its message stays private", () => {
  const video = { readyState: 0, networkState: 2 };
  const error = Error("EncodingError");
  error.workerErrorName = "EncodingError";
  const facts = clientRemuxFailureFacts(
    "producer",
    Object.assign(error, { privateDetail: "https://private.invalid/?token=secret" }),
    {},
    video
  );
  assert.equal(facts.reason, "operation-failed");
  assert.equal(facts.errorName, "EncodingError");
  assert.equal(JSON.stringify(facts).includes("private.invalid"), false);

  const unsafe = Error("EncodingError");
  unsafe.workerErrorName = "https://private.invalid/?token=secret";
  assert.equal(clientRemuxFailureFacts("producer", unsafe, {}, video).errorName, undefined);
});

test("RangeError facts carry only a sanitized bounded worker or main diagnostic", () => {
  const video = { readyState: 0, networkState: 2 };
  const direct = new RangeError(
    "Invalid typed array length: https://private.invalid/?token=secret"
  );
  direct.stack =
    "RangeError: Invalid typed array length: https://private.invalid/?token=secret\n    at decode (https://private.invalid/assets/worker.js?token=secret:1:2)";
  const main = clientRemuxFailureFacts("producer", direct, {}, video);
  assert.equal(main.reason, "RangeError");
  assert.equal(main.errorName, "RangeError");
  assert.equal(main.errorDetail.origin, "main");
  assert.equal(main.errorDetail.message, "Invalid typed array length: [url]");
  assert.equal(/private\.invalid|secret/.test(JSON.stringify(main)), false);

  const workerError = Error("worker-range-error");
  workerError.workerErrorName = "RangeError";
  workerError.workerErrorDetail = {
    origin: "worker",
    message: "Array buffer allocation failed",
    frames: ["at encode ([url]:1:2)"]
  };
  const worker = clientRemuxFailureFacts("producer", workerError, {}, video);
  assert.equal(worker.reason, "worker-range-error");
  assert.equal(worker.errorName, "RangeError");
  assert.deepEqual(worker.errorDetail, workerError.workerErrorDetail);

  const software = clientRemuxFailureFacts(
    "producer",
    Error("private-token"),
    { audioSoftwareRegistered: true },
    video
  );
  assert.equal(software.audioSoftwareRegistered, true);
});

test("cache rejection and out-of-range source starts remain observable", () => {
  const video = { readyState: 0, networkState: 2 };
  const cache = clientRemuxFailureFacts(
    "producer",
    Error("cache-entry-invalid"),
    { bytes: 64 * 1024 * 1024 },
    video
  );
  assert.equal(cache.reason, "cache-entry-invalid");
  assert.equal(cache.bytes, 64 * 1024 * 1024);
  const duration = clientRemuxFailureFacts(
    "producer",
    Error("seek-outside-duration"),
    { startSeconds: 1422.5, sourceDurationS: 1422.011 },
    video
  );
  assert.equal(duration.reason, "seek-outside-duration");
  assert.equal(duration.startSeconds, 1422.5);
  assert.equal(duration.sourceDurationS, 1422.011);
});

test("software decoder failure logs its allowlisted operation and numeric error code", () => {
  const video = { readyState: 0, networkState: 2 };
  const error = Error("client-transcode-software-video-decode-failed");
  const facts = clientRemuxFailureFacts(
    "producer",
    error,
    { softwareVideoStage: "receive", softwareVideoCode: -1094995529 },
    video
  );
  assert.equal(facts.reason, error.message);
  assert.equal(facts.softwareVideoStage, "receive");
  assert.equal(facts.softwareVideoCode, -1094995529);
  const unsafe = clientRemuxFailureFacts(
    "producer",
    error,
    { softwareVideoStage: "private-token", softwareVideoCode: "private-token" },
    video
  );
  assert.equal(unsafe.softwareVideoStage, undefined);
  assert.equal(unsafe.softwareVideoCode, undefined);
});

test("invalid Range response logs only safe response metadata", () => {
  const video = { readyState: 0, networkState: 2 };
  const stats = {
    lastRangeStatus: 200,
    invalidRangeHost: "cdn.example",
    invalidRangeContentType: "video/mp4",
    invalidRangeContentLength: 123
  };
  const facts = clientRemuxFailureFacts("producer", Error("range-response-invalid"), stats, video);
  assert.equal(facts.responseHost, "cdn.example");
  assert.equal(facts.responseContentType, "video/mp4");
  assert.equal(facts.responseContentLength, 123);
  const unsafe = clientRemuxFailureFacts(
    "producer",
    Error("range-response-invalid"),
    {
      ...stats,
      invalidRangeHost: "https://cdn.example/private",
      invalidRangeContentType: "private"
    },
    video
  );
  assert.equal(unsafe.responseHost, undefined);
  assert.equal(unsafe.responseContentType, undefined);
});
