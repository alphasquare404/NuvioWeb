import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createDownloadWakeLockController,
  downloadKeepsScreenAwake,
  downloadWakeLockEnabled
} from "./downloadWakeLock.js";

test("download wake lock follows active transfers and conversions only", () => {
  assert.equal(downloadKeepsScreenAwake({ status: "downloading" }), true);
  assert.equal(downloadKeepsScreenAwake({ status: "queued" }), true);
  assert.equal(downloadKeepsScreenAwake({ status: "paused" }), false);
  assert.equal(downloadKeepsScreenAwake({ status: "interrupted" }), false);
  assert.equal(downloadKeepsScreenAwake({ status: "failed" }), false);
  assert.equal(downloadKeepsScreenAwake({ status: "completed" }), false);
  assert.equal(
    downloadKeepsScreenAwake({
      status: "completed",
      convertToSupportedFormat: true,
      offlineConversionStatus: "processing"
    }),
    true
  );
  assert.equal(
    downloadKeepsScreenAwake({
      status: "completed",
      convertToSupportedFormat: true,
      offlineConversionStatus: "failed"
    }),
    false
  );
  assert.equal(
    downloadKeepsScreenAwake({ status: "completed", offlineSubtitleStatus: "processing" }),
    true
  );
});

test("download wake lock setting is on by default", () => {
  assert.equal(downloadWakeLockEnabled({}), true);
  assert.equal(downloadWakeLockEnabled({ keepScreenAwakeOnDownloads: true }), true);
  assert.equal(downloadWakeLockEnabled({ keepScreenAwakeOnDownloads: false }), false);
});

test("download wake lock follows active jobs and the setting", async () => {
  let downloads = [{ downloadId: "one", status: "downloading" }];
  let settings = { keepScreenAwakeOnDownloads: true };
  let downloadListener = null;
  let settingsListener = null;
  const calls = { start: 0, stop: 0 };
  const lock = {
    async start() {
      calls.start += 1;
      return true;
    },
    async stop() {
      calls.stop += 1;
    }
  };
  const controller = createDownloadWakeLockController({
    createLock: () => lock,
    getSettings: () => settings,
    listDownloads: () => Promise.resolve(downloads),
    subscribeDownloads: (listener) => {
      downloadListener = listener;
      return () => {};
    },
    subscribeSettings: (listener) => {
      settingsListener = listener;
      return () => {};
    }
  });

  await controller.start();
  assert.equal(calls.start, 1);
  assert.equal(calls.stop, 0);

  downloads = [{ downloadId: "one", status: "paused" }];
  downloadListener();
  await controller.sync();
  assert.equal(calls.stop, 1);

  downloads = [{ downloadId: "one", status: "downloading" }];
  downloadListener();
  await controller.sync();
  assert.equal(calls.start, 2);

  settings = { keepScreenAwakeOnDownloads: false };
  settingsListener();
  await controller.sync();
  assert.equal(calls.stop, 2);

  downloads = [];
  settings = { keepScreenAwakeOnDownloads: true };
  settingsListener();
  await controller.sync();
  assert.equal(calls.start, 2);

  await controller.stop();
});

test("the browser download queue initializes the wake lock manager", async () => {
  const source = await readFile(
    new URL("./browserOfflineDownloadQueue.js", import.meta.url),
    "utf8"
  );
  assert.match(source, /import \{ initializeDownloadWakeLock \} from "\.\/downloadWakeLock\.js";/);
  assert.match(source, /initializeDownloadWakeLock\(\);/);
});
