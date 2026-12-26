import { PLAYBACK_METHODS, classifyPlayback } from "../player/playbackMethod.js";
import {
  offlineAudioCodecName,
  offlineContainerName,
  offlineVideoCodecName
} from "../player/clientRemux/conversionFormat.mjs";

export const OFFLINE_CONVERSION_METHODS = Object.freeze({
  DIRECT: "direct",
  REMUX: "remux",
  AUDIO_TRANSCODE: "audio-transcode",
  TRANSCODE: "transcode"
});

export const OFFLINE_CONVERSION_ROUTES = Object.freeze({
  CLIENT: "client",
  SERVER: "server"
});

export function offlineConversionNeedsRun(download = {}) {
  return Boolean(
    download?.status === "completed" &&
    download?.convertToSupportedFormat === true &&
    (!download?.offlineConversionStatus ||
      ["pending", "processing"].includes(String(download.offlineConversionStatus)))
  );
}

export function offlineConversionFileName(downloadId = "") {
  const safe = String(downloadId || "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${safe || "offline-download"}-converted.mp4`;
}

/**
 * Turn local file facts into the same method the player would use. The player's
 * classification is the single source of truth for direct/remux/audio/full
 * transcode; this wrapper only gives the worker facts a shape it expects and
 * resolves the few "unknown" cases to a conservative full transcode.
 */
export function classifyOfflineDownloadForDevice({ probe = null, capabilities = {} } = {}) {
  const normalizedProbe = probe
    ? {
        container: offlineContainerName(probe.formatMimeType || probe.mimeType),
        videoCodec: offlineVideoCodecName(probe.videoCodec),
        audioCodec: offlineAudioCodecName(probe.audioCodec),
        audioChannels: Number(probe.audioChannels) || 0,
        hasAudio: probe.hasAudio !== false,
        audioStreams: Array.isArray(probe.audioStreams) ? probe.audioStreams : []
      }
    : null;
  const verdict = classifyPlayback({
    probe: normalizedProbe,
    capabilities,
    clientRemux: true,
    clientTranscode: true
  });
  if (verdict.method === PLAYBACK_METHODS.DIRECT) {
    return { ...verdict, method: OFFLINE_CONVERSION_METHODS.DIRECT };
  }
  if (verdict.method === PLAYBACK_METHODS.REMUX) {
    return { ...verdict, method: OFFLINE_CONVERSION_METHODS.REMUX };
  }
  if (verdict.method === PLAYBACK_METHODS.AUDIO_TRANSCODE) {
    return { ...verdict, method: OFFLINE_CONVERSION_METHODS.AUDIO_TRANSCODE };
  }
  // "unknown" is not a licence to write a file whose codecs we could not judge.
  // Full transcode to H.264/AAC is the safe output for this case.
  return { ...verdict, method: OFFLINE_CONVERSION_METHODS.TRANSCODE };
}

/**
 * Pick the configured route for the operation the file actually needs. Remux is
 * preferred when only the container is wrong; if no remux route is configured
 * or installed, a transcode route may still produce the safe H.264/AAC result.
 */
export function chooseOfflineConversionRoute({
  method = OFFLINE_CONVERSION_METHODS.TRANSCODE,
  remuxMode = "off",
  transcodeMode = "none",
  serverRemuxAvailable = false,
  serverTranscodeAvailable = false,
  clientAvailable = false
} = {}) {
  if (method === OFFLINE_CONVERSION_METHODS.DIRECT) {
    return { route: null, method: OFFLINE_CONVERSION_METHODS.DIRECT };
  }
  if (method === OFFLINE_CONVERSION_METHODS.REMUX) {
    if (remuxMode === "server" && serverRemuxAvailable) {
      return { route: OFFLINE_CONVERSION_ROUTES.SERVER, method: OFFLINE_CONVERSION_METHODS.REMUX };
    }
    if (remuxMode === "client" && clientAvailable) {
      return { route: OFFLINE_CONVERSION_ROUTES.CLIENT, method: OFFLINE_CONVERSION_METHODS.REMUX };
    }
    if (transcodeMode === "server" && serverTranscodeAvailable) {
      return {
        route: OFFLINE_CONVERSION_ROUTES.SERVER,
        method: OFFLINE_CONVERSION_METHODS.TRANSCODE
      };
    }
    if (transcodeMode === "client" && clientAvailable) {
      return {
        route: OFFLINE_CONVERSION_ROUTES.CLIENT,
        method: OFFLINE_CONVERSION_METHODS.TRANSCODE
      };
    }
  }
  if (method === OFFLINE_CONVERSION_METHODS.AUDIO_TRANSCODE) {
    if (transcodeMode === "server" && serverTranscodeAvailable) {
      return {
        route: OFFLINE_CONVERSION_ROUTES.SERVER,
        method: OFFLINE_CONVERSION_METHODS.AUDIO_TRANSCODE
      };
    }
    if (transcodeMode === "client" && clientAvailable) {
      return {
        route: OFFLINE_CONVERSION_ROUTES.CLIENT,
        method: OFFLINE_CONVERSION_METHODS.AUDIO_TRANSCODE
      };
    }
    return { route: null, method };
  }
  if (method === OFFLINE_CONVERSION_METHODS.TRANSCODE) {
    if (transcodeMode === "server" && serverTranscodeAvailable) {
      return {
        route: OFFLINE_CONVERSION_ROUTES.SERVER,
        method: OFFLINE_CONVERSION_METHODS.TRANSCODE
      };
    }
    if (transcodeMode === "client" && clientAvailable) {
      return {
        route: OFFLINE_CONVERSION_ROUTES.CLIENT,
        method: OFFLINE_CONVERSION_METHODS.TRANSCODE
      };
    }
  }
  return { route: null, method };
}
