import { getBrowserOfflineFile } from "./browserOfflineDownloads.js";

export function isCompletedConvertedMp4(download = {}) {
  return (
    download?.offlineConversionStatus === "completed" &&
    String(download?.mimeType || "")
      .split(";")[0]
      .trim()
      .toLowerCase() === "video/mp4"
  );
}

export async function createBrowserOfflinePlayback(downloadId, dependencies = {}) {
  const getFile = dependencies.getOfflineFile || getBrowserOfflineFile;
  const createObjectUrl = dependencies.createObjectUrl || globalThis.URL?.createObjectURL;
  const offline = await getFile(downloadId);
  if (!offline?.file || typeof createObjectUrl !== "function") return null;
  const convertedMp4 = isCompletedConvertedMp4(offline.download);
  const file =
    convertedMp4 && offline.file.type !== "video/mp4"
      ? offline.file.slice(0, offline.file.size, "video/mp4")
      : offline.file;
  return {
    download: offline.download,
    objectUrl: createObjectUrl(file)
  };
}

export function releaseBrowserOfflinePlayback(playback = null) {
  const objectUrl = String(playback?.objectUrl || "");
  const revokeObjectUrl = globalThis.URL?.revokeObjectURL;
  if (!objectUrl || typeof revokeObjectUrl !== "function") return;
  revokeObjectUrl(objectUrl);
}
