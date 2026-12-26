// Offline downloads are often direct Debrid links without a filename extension,
// and many add-ons do not send a mimeType. The old "video/mp4" fallback labeled
// MKV bytes as MP4, so the built-in iOS player refused them before any decoder
// could see the real container. Keep this helper byte- and name-based; callers
// must never invent a video type from an unknown source.

const MEDIA_TYPE_BY_EXTENSION = Object.freeze({
  "3gp": "video/3gpp",
  aac: "audio/aac",
  avi: "video/x-msvideo",
  flac: "audio/flac",
  flv: "video/x-flv",
  m2ts: "video/mp2t",
  m3u8: "application/vnd.apple.mpegurl",
  m4v: "video/mp4",
  mkv: "video/x-matroska",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  mpd: "application/dash+xml",
  mpeg: "video/mpeg",
  mpg: "video/mpeg",
  ogg: "video/ogg",
  ogv: "video/ogg",
  ts: "video/mp2t",
  webm: "video/webm",
  wmv: "video/x-ms-wmv"
});

const MEDIA_TYPE_ALIASES = Object.freeze({
  aac: "audio/aac",
  dash: "application/dash+xml",
  flac: "audio/flac",
  flv: "video/x-flv",
  hls: "application/vnd.apple.mpegurl",
  m2ts: "video/mp2t",
  m3u8: "application/vnd.apple.mpegurl",
  m4v: "video/mp4",
  mkv: "video/x-matroska",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  mpd: "application/dash+xml",
  mpeg: "video/mpeg",
  mpg: "video/mpeg",
  ogv: "video/ogg",
  ts: "video/mp2t",
  webm: "video/webm",
  wmv: "video/x-ms-wmv"
});

const MEDIA_EXTENSION_BY_TYPE = Object.freeze({
  "video/3gpp": "3gp",
  "video/mp4": "mp4",
  "video/x-m4v": "m4v",
  "video/x-matroska": "mkv",
  "video/x-msvideo": "avi",
  "video/x-ms-wmv": "wmv",
  "video/x-flv": "flv",
  "video/mp2t": "ts",
  "video/mpeg": "mpg",
  "video/ogg": "ogv",
  "video/quicktime": "mov",
  "video/webm": "webm"
});

const GENERIC_MIME_TYPES = new Set([
  "application/octet-stream",
  "binary/octet-stream",
  "application/binary"
]);

const SNIFF_BYTES = 4096;

function text(value) {
  return String(value == null ? "" : value).trim();
}

export function mediaExtensionFromName(value = "") {
  const raw = text(value).split(/[?#]/, 1)[0];
  const match = raw.match(/\.([a-zA-Z0-9]{2,5})$/);
  return match ? match[1].toLowerCase() : "";
}

export function mediaMimeTypeFromName(value = "") {
  return MEDIA_TYPE_BY_EXTENSION[mediaExtensionFromName(value)] || "";
}

export function mediaMimeTypeFromUrl(value = "") {
  try {
    const url = new URL(text(value), "https://local.invalid/");
    return mediaMimeTypeFromName(url.pathname);
  } catch (_) {
    return "";
  }
}

export function mediaExtensionForMimeType(value = "") {
  const mimeType = text(value).toLowerCase().split(";", 1)[0].trim();
  return MEDIA_EXTENSION_BY_TYPE[mimeType] || "";
}

function normalizeDeclaredType(value = "") {
  const raw = text(value).toLowerCase().split(";", 1)[0].trim();
  if (!raw) return "";
  if (raw.includes("/")) {
    if (GENERIC_MIME_TYPES.has(raw)) return "";
    return raw;
  }
  return MEDIA_TYPE_ALIASES[raw] || "";
}

// A declared video type is authoritative until the bytes are inspected after
// download. sourceType/type from an add-on arrives either as a MIME type or as
// an extension alias, and the old code only handled the MIME spelling.
export function resolveMediaMimeType({
  declared = [],
  mimeType = "",
  sourceType = "",
  alias = "",
  filename = "",
  url = "",
  fallback = ""
} = {}) {
  const declarations = Array.isArray(declared) ? declared : [declared];
  for (const candidate of [...declarations, mimeType, sourceType, alias]) {
    const normalized = normalizeDeclaredType(candidate);
    if (normalized) return normalized;
  }
  return (
    mediaMimeTypeFromName(filename) || mediaMimeTypeFromUrl(url) || normalizeDeclaredType(fallback)
  );
}

function bytesMatch(bytes, offset, values) {
  if (!bytes || bytes.length < offset + values.length) return false;
  for (let index = 0; index < values.length; index++) {
    if (bytes[offset + index] !== values[index]) return false;
  }
  return true;
}

function bytesAscii(bytes, start, end) {
  let value = "";
  for (let index = start; index < Math.min(end, bytes.length); index++) {
    value += String.fromCharCode(bytes[index]);
  }
  return value;
}

export function detectMediaMimeTypeFromBytes(value) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value || []);
  if (!bytes.length) return "";
  // ISO BMFF: ftyp in the first box, usually at byte 4. "qt  " is QuickTime.
  if (bytes.length >= 12 && bytesMatch(bytes, 4, [0x66, 0x74, 0x79, 0x70])) {
    const brand = bytesAscii(bytes, 8, 12);
    return brand === "qt  " ? "video/quicktime" : "video/mp4";
  }
  // EBML magic. Matroska and WebM share it; the DocType settles the name.
  if (bytesMatch(bytes, 0, [0x1a, 0x45, 0xdf, 0xa3])) {
    const header = bytesAscii(bytes, 0, Math.min(bytes.length, SNIFF_BYTES)).toLowerCase();
    return header.includes("webm") ? "video/webm" : "video/x-matroska";
  }
  if (bytes.length >= 12 && bytesMatch(bytes, 0, [0x52, 0x49, 0x46, 0x46])) {
    return bytesMatch(bytes, 8, [0x41, 0x56, 0x49, 0x20]) ? "video/x-msvideo" : "";
  }
  if (bytesMatch(bytes, 0, [0x4f, 0x67, 0x67, 0x53])) return "video/ogg";
  if (bytesMatch(bytes, 0, [0x46, 0x4c, 0x56])) return "video/x-flv";
  // MPEG-TS: sync byte at 188-byte intervals. One byte alone is too weak.
  if (bytes.length >= 189 && bytes[0] === 0x47 && bytes[188] === 0x47) return "video/mp2t";
  return "";
}

export { SNIFF_BYTES };
