const CONTAINER_MAP = new Map([
  ["video/mp4", "mp4"],
  ["video/webm", "webm"],
  ["video/x-matroska", "mkv"],
  ["video/x-msvideo", "avi"],
  ["video/avi", "avi"],
  ["video/mp2t", "ts"]
]);

const VIDEO_CODEC_MAP = new Map([
  ["avc", "h264"],
  ["avc1", "h264"],
  ["h264", "h264"],
  ["hevc", "hevc"],
  ["h265", "hevc"],
  ["vp8", "vp8"],
  ["vp9", "vp9"],
  ["av1", "av1"],
  ["prores", "prores"],
  ["mpeg4", "mpeg4"],
  ["vvc", "vvc"]
]);

const AUDIO_CODEC_MAP = new Map([
  ["aac", "aac"],
  ["ac3", "ac3"],
  ["eac3", "eac3"],
  ["truehd", "truehd"],
  ["dts", "dts"],
  ["opus", "opus"],
  ["flac", "flac"],
  ["vorbis", "vorbis"],
  ["pcm", "pcm"],
  ["mp3", "mp3"]
]);

export function offlineContainerName(mimeType = "") {
  const normalized = String(mimeType || "")
    .trim()
    .toLowerCase();
  return CONTAINER_MAP.get(normalized) || (normalized.includes("matroska") ? "mkv" : "unknown");
}

export function offlineVideoCodecName(codec = "") {
  return (
    VIDEO_CODEC_MAP.get(
      String(codec || "")
        .trim()
        .toLowerCase()
    ) ||
    String(codec || "")
      .trim()
      .toLowerCase() ||
    "unknown"
  );
}

export function offlineAudioCodecName(codec = "") {
  return (
    AUDIO_CODEC_MAP.get(
      String(codec || "")
        .trim()
        .toLowerCase()
    ) ||
    String(codec || "")
      .trim()
      .toLowerCase() ||
    "unknown"
  );
}

/**
 * Answer whether an Output format/configuration can be handed to this device.
 * The remux/audio paths may copy codecs; the full-transcode path must end in
 * H.264 + AAC, because that is the promise this setting makes.
 */
export function offlineDeviceSupportsOutput({
  mime = "",
  capabilities = {},
  profile = "device"
} = {}) {
  const normalized = String(mime || "")
    .trim()
    .toLowerCase();
  if (!normalized.startsWith("video/mp4;")) return false;
  if (capabilities.containers?.mp4 !== true) return false;
  const codecText = /codecs="([^"]*)"/.exec(normalized)?.[1] || "";
  const codecs = codecText
    .split(",")
    .map((codec) => codec.trim().toLowerCase())
    .filter(Boolean);
  const videoPattern = /^(?:avc[13]|hvc1|hev1|av01|vp0?[89]|prores|mp4v)/;
  const video = codecs.find((codec) => videoPattern.test(codec));
  if (!video) return false;
  const audio = codecs.find((codec) => !videoPattern.test(codec));
  if (profile === "h264-aac") {
    if (!/^avc[13]/.test(video)) return false;
    if (audio && !/^mp4a\./.test(audio)) return false;
    if (capabilities.h264 === false || (audio && capabilities.aac === false)) return false;
    return true;
  }
  const videoLabel = /^(?:avc[13])/.test(video)
    ? "h264"
    : /^(?:hvc1|hev1)/.test(video)
      ? "hevc"
      : /^av01/.test(video)
        ? "av1"
        : /^vp0?9/.test(video)
          ? "vp9"
          : /^vp8/.test(video)
            ? "vp8"
            : /^prores/.test(video)
              ? "prores"
              : "mpeg4";
  if (capabilities[videoLabel] !== true) return false;
  if (!audio) return true;
  const audioLabel = /^mp4a\./.test(audio)
    ? "aac"
    : /^ec-3/.test(audio)
      ? "eac3"
      : /^ac-3/.test(audio)
        ? "ac3"
        : /^opus/.test(audio)
          ? "opus"
          : /^flac/.test(audio)
            ? "flac"
            : /^vorbis/.test(audio)
              ? "vorbis"
              : /^mp3/.test(audio)
                ? "mp3"
                : audio.split(".")[0];
  return capabilities[audioLabel] === true;
}
