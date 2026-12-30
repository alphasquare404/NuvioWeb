import assert from "node:assert/strict";
import test from "node:test";
import { createBrowserOfflinePlayback, isCompletedConvertedMp4 } from "./browserOfflinePlayback.js";

test("completed converted MP4 gets a typed Blob URL without changing ordinary downloads", async () => {
  const file = new Blob([new Uint8Array([0, 0, 0, 20, 102, 116, 121, 112])]);
  const download = {
    downloadId: "converted",
    offlineConversionStatus: "completed",
    mimeType: "video/mp4"
  };
  let urlFile;
  const dependencies = {
    getOfflineFile: async () => ({ file, download }),
    createObjectUrl: (blob) => {
      urlFile = blob;
      return "blob:test";
    }
  };
  const converted = await createBrowserOfflinePlayback("converted", dependencies);
  assert.equal(converted.objectUrl, "blob:test");
  assert.equal(urlFile.type, "video/mp4");
  assert.deepEqual(await urlFile.arrayBuffer(), await file.arrayBuffer());
  download.offlineConversionStatus = "";
  const ordinary = await createBrowserOfflinePlayback("original", dependencies);
  assert.equal(ordinary.objectUrl, "blob:test");
  assert.equal(isCompletedConvertedMp4(null), false);
  assert.equal(urlFile, file);
  assert.equal(
    isCompletedConvertedMp4({
      ...download,
      offlineConversionStatus: "completed",
      mimeType: "video/x-matroska"
    }),
    false
  );
});
