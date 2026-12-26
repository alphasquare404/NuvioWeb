import { REMUX_ENDPOINT, REMUX_MODE, TRANSCODE_ENDPOINT, TRANSCODE_MODE } from "../../config.js";
import { TranscodeSettingsStore } from "../../data/local/transcodeSettingsStore.js";
import { getDeviceCapabilities } from "../player/deviceCapabilities.js";
import { clientRemuxAssets, clientRemuxAvailable } from "../player/remuxClient.js";
import { buildRemuxUrl } from "../player/remuxSource.js";
import {
  buildTranscodeUrl,
  createTranscodeAccess,
  isTranscodeAccessGranted
} from "../player/transcodeSource.js";
import { isPrivateMediaUrl } from "../streams/privateMediaSource.js";
import {
  completeBrowserOfflineDownloadConversion,
  getBrowserOfflineFile,
  getOfflineDownload,
  listOfflineDownloads,
  resolveBrowserOfflineDownloadSource,
  updateBrowserOfflineDownload
} from "./browserOfflineDownloads.js";
import {
  OFFLINE_CONVERSION_METHODS,
  OFFLINE_CONVERSION_ROUTES,
  chooseOfflineConversionRoute,
  classifyOfflineDownloadForDevice,
  offlineConversionFileName,
  offlineConversionNeedsRun
} from "./offlineConversionPolicy.js";

const OPFS_DOWNLOADS_DIRECTORY = "nuvio-downloads";
const transcodeAccess = createTranscodeAccess({ endpoint: TRANSCODE_ENDPOINT });
let conversionSchedule = null;
let conversionScheduleRerun = false;
const liveSourceRequests = new Map();

function conversionError(error, fallback = "Conversion failed") {
  return String(error?.message || error || fallback);
}

export function rememberOfflineConversionSourceRequest(downloadId, request) {
  if (!downloadId || !request) return;
  liveSourceRequests.set(String(downloadId), request);
}

function forgetOfflineConversionSourceRequest(downloadId) {
  liveSourceRequests.delete(String(downloadId));
}

function createConversionWorker() {
  const { assetBase } = clientRemuxAssets();
  return new Worker(new URL("convert-worker.js", assetBase), { type: "module" });
}

function requestConversionWorker(worker, message, { timeoutMs = 0 } = {}) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve, reject) => {
    let timer = null;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      worker.removeEventListener("messageerror", onMessageError);
    };
    const onMessage = (event) => {
      const data = event.data || {};
      if (data.id !== id) return;
      cleanup();
      if (!data.ok) {
        reject(new Error(String(data.error || "Conversion worker failed")));
        return;
      }
      resolve(data);
    };
    const onError = (event) => {
      cleanup();
      reject(new Error(String(event?.message || "Conversion worker failed to load")));
    };
    const onMessageError = () => {
      cleanup();
      reject(new Error("Conversion worker could not be read"));
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.addEventListener("messageerror", onMessageError);
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        cleanup();
        reject(new Error("Conversion preparation timed out"));
      }, timeoutMs);
    }
    worker.postMessage({ ...message, id });
  });
}

async function resolveConversionSource(download) {
  const liveRequest = liveSourceRequests.get(String(download.downloadId));
  const request = liveRequest || download.queueRequest || {};
  const stream = request.stream || download.queueRequest?.stream || {};
  const resolved = await resolveBrowserOfflineDownloadSource(stream, request, {
    preferResolver: true
  }).catch((error) => {
    throw new Error(`Could not resolve the conversion source: ${conversionError(error)}`);
  });
  const sourceUrl = String(resolved?.url || "").trim();
  if (!/^https?:\/\//i.test(sourceUrl)) {
    throw new Error("The conversion source is not an HTTP stream");
  }
  return sourceUrl;
}

function serverRemuxAvailable() {
  return REMUX_MODE === "server" && Boolean(String(REMUX_ENDPOINT || "").trim());
}

function serverTranscodeAvailable() {
  return TRANSCODE_MODE === "server" && Boolean(String(TRANSCODE_ENDPOINT || "").trim());
}

async function serverTranscodeUrl(sourceUrl, method) {
  if (isPrivateMediaUrl(sourceUrl)) {
    throw new Error("The server cannot read a private media-server source");
  }
  const service = await transcodeAccess.resolve().catch(() => null);
  if (!service?.reachable) throw new Error("The server transcode bridge is unavailable");
  if (method === OFFLINE_CONVERSION_METHODS.TRANSCODE && !service.fullVideo) {
    throw new Error("The server transcode bridge does not offer full video conversion");
  }
  const token = String(TranscodeSettingsStore.get().token || "").trim();
  if (!isTranscodeAccessGranted({ mode: service.mode, token })) {
    throw new Error("Enter the transcode token in Settings to use server conversion");
  }
  const plan =
    method === OFFLINE_CONVERSION_METHODS.AUDIO_TRANSCODE
      ? { video: "copy", audio: "aac", height: 0, channels: 2, audioIndex: 0 }
      : { video: "h264", audio: "aac", height: 1080, channels: 2, audioIndex: 0 };
  const url = buildTranscodeUrl(sourceUrl, {
    endpoint: TRANSCODE_ENDPOINT,
    token,
    plan
  });
  if (!url) throw new Error("The server transcode URL could not be built");
  return url;
}

async function downloadConvertedFile(url, outputFileName) {
  const root = await navigator.storage.getDirectory();
  const directory = await root.getDirectoryHandle(OPFS_DOWNLOADS_DIRECTORY, { create: true });
  const handle = await directory.getFileHandle(outputFileName, { create: true });
  const writer = await handle.createWritable();
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Server conversion returned HTTP ${response.status}`);
    }
    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    if (contentType && !contentType.startsWith("video/")) {
      throw new Error("Server conversion returned an unexpected file type");
    }
    if (!response.body) {
      await writer.write(await response.arrayBuffer());
    } else {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value?.length) await writer.write(value);
      }
    }
    await writer.close();
    const file = await handle.getFile();
    if (!(file.size > 0)) throw new Error("Server conversion returned an empty file");
    return file.size;
  } catch (error) {
    await writer.abort().catch(() => {});
    await directory.removeEntry(outputFileName).catch(() => {});
    throw error;
  }
}

async function convertWithServer({ download, route, capabilities, outputFileName }) {
  const sourceUrl = await resolveConversionSource(download);
  let url;
  if (route.method === OFFLINE_CONVERSION_METHODS.REMUX) {
    url = buildRemuxUrl(sourceUrl, REMUX_ENDPOINT, { audioIndex: 0 });
    if (!url) throw new Error("The server remux endpoint is unavailable");
  } else {
    if (route.method === OFFLINE_CONVERSION_METHODS.TRANSCODE) {
      if (capabilities.h264 === false || capabilities.aac === false) {
        throw new Error("This device cannot play the server's H.264/AAC output");
      }
    } else if (capabilities.aac === false) {
      throw new Error("This device cannot play AAC audio");
    }
    url = await serverTranscodeUrl(sourceUrl, route.method);
  }
  await downloadConvertedFile(url, outputFileName);
  forgetOfflineConversionSourceRequest(download.downloadId);
}

async function convertOfflineDownloadForDevice(download) {
  const downloadId = String(download?.downloadId || "");
  if (!downloadId) return false;
  const current = await getOfflineDownload(downloadId);
  if (!offlineConversionNeedsRun(current)) {
    forgetOfflineConversionSourceRequest(downloadId);
    return false;
  }
  const sourceFileName = String(current.fileName || "");
  const outputFileName = offlineConversionFileName(downloadId);
  await updateBrowserOfflineDownload(downloadId, {
    offlineConversionStatus: "processing",
    offlineConversionError: "",
    offlineConversionStartedAt: Date.now()
  });
  const capabilities = getDeviceCapabilities();
  let route = null;
  let worker = null;
  try {
    const offline = await getBrowserOfflineFile(downloadId);
    if (!offline?.file) throw new Error("The offline file is unavailable");
    worker = createConversionWorker();
    const probe = await requestConversionWorker(
      worker,
      { type: "probe", sourceFile: offline.file },
      { timeoutMs: 20_000 }
    );
    const verdict = classifyOfflineDownloadForDevice({
      probe: probe.facts,
      capabilities
    });
    if (verdict.method === OFFLINE_CONVERSION_METHODS.DIRECT) {
      await completeBrowserOfflineDownloadConversion(downloadId, {
        sourceFileName,
        skipped: true
      });
      forgetOfflineConversionSourceRequest(downloadId);
      return true;
    }
    const clientAvailable =
      clientRemuxAvailable() &&
      (verdict.method === OFFLINE_CONVERSION_METHODS.TRANSCODE
        ? typeof globalThis.VideoEncoder === "function"
        : true);
    route = chooseOfflineConversionRoute({
      method: verdict.method,
      remuxMode: REMUX_MODE,
      transcodeMode: TRANSCODE_MODE,
      serverRemuxAvailable: serverRemuxAvailable(),
      serverTranscodeAvailable: serverTranscodeAvailable(),
      clientAvailable
    });
    if (!route?.route) {
      throw new Error("No configured remux or transcode route can convert this download");
    }
    if (route.route === OFFLINE_CONVERSION_ROUTES.CLIENT) {
      await requestConversionWorker(worker, {
        type: "convert",
        sourceFile: offline.file,
        outputFileName,
        method: route.method,
        capabilities
      });
      await completeBrowserOfflineDownloadConversion(downloadId, {
        sourceFileName,
        outputFileName,
        method: route.method,
        route: route.route
      });
      forgetOfflineConversionSourceRequest(downloadId);
      return true;
    }
    worker.terminate();
    worker = null;
    await convertWithServer({ download: current, route, capabilities, outputFileName });
    await completeBrowserOfflineDownloadConversion(downloadId, {
      sourceFileName,
      outputFileName,
      method: route.method,
      route: route.route
    });
    return true;
  } catch (error) {
    await completeBrowserOfflineDownloadConversion(downloadId, {
      sourceFileName,
      outputFileName,
      method: route?.method || "",
      route: route?.route || "",
      error: conversionError(error)
    }).catch(() => {});
    forgetOfflineConversionSourceRequest(downloadId);
    return false;
  } finally {
    worker?.terminate();
  }
}

export async function retryOfflineDownloadConversion(downloadId) {
  const current = await getOfflineDownload(String(downloadId || ""));
  if (
    !current ||
    current.status !== "completed" ||
    current.convertToSupportedFormat !== true ||
    String(current.offlineConversionStatus || "") !== "failed"
  )
    return false;
  await updateBrowserOfflineDownload(current.downloadId, {
    offlineConversionStatus: "pending",
    offlineConversionError: ""
  });
  void scheduleOfflineDownloadConversions();
  return true;
}

export function scheduleOfflineDownloadConversions() {
  if (conversionSchedule) {
    conversionScheduleRerun = true;
    return conversionSchedule;
  }
  conversionSchedule = (async () => {
    const attempted = new Set();
    for (;;) {
      const downloads = await listOfflineDownloads().catch(() => []);
      const next = downloads.find(
        (download) =>
          offlineConversionNeedsRun(download) && !attempted.has(String(download.downloadId))
      );
      if (!next) break;
      attempted.add(String(next.downloadId));
      await convertOfflineDownloadForDevice(next);
    }
  })()
    .catch(() => {})
    .finally(() => {
      conversionSchedule = null;
      if (conversionScheduleRerun) {
        conversionScheduleRerun = false;
        scheduleOfflineDownloadConversions();
      }
    });
  return conversionSchedule;
}
