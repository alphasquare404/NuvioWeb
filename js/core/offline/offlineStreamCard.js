import { matchStreamBadges, mergeStreamBadges } from "../streams/streamBadgeRules.js";

// A stream's playback URL is a signed, short-lived secret. Download metadata
// must never keep it, but the Downloaded card still has to look exactly like
// the source card it came from. This snapshot keeps only the display fields the
// stream card (and its file badges) consumes.
const DISPLAY_PRESENTATION_KEYS = [
  "resolution",
  "quality",
  "encode",
  "size",
  "indexer",
  "releaseGroup",
  "type",
  "cached",
  "serviceShortName",
  "serviceName",
  "visualTags",
  "audioTags",
  "audioChannels",
  "languages",
  "languageEmojis"
];

const DISPLAY_PARSED_KEYS = [
  "rawTitle",
  "parsedTitle",
  "resolution",
  "quality",
  "codec",
  "edition",
  "group",
  "audio",
  "channels",
  "hdr"
];

const DISPLAY_BADGE_KEYS = ["name", "imageURL", "tagStyle", "tagColor", "borderColor", "textColor"];

function text(value) {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function finiteNumber(value, fallback = null) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function plainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function pickFields(source, keys) {
  const result = {};
  const object = plainObject(source);
  for (const key of keys) {
    if (!(key in object)) continue;
    const value = object[key];
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      result[key] = value;
      continue;
    }
    if (Array.isArray(value)) {
      const entries = value.filter(
        (entry) =>
          typeof entry === "string" || typeof entry === "number" || typeof entry === "boolean"
      );
      if (entries.length) result[key] = entries;
    }
  }
  return result;
}

function pickBehaviorHints(value) {
  const hints = plainObject(value);
  const result = {};
  const filename = text(hints.filename);
  if (filename) result.filename = filename;
  const videoSize = finiteNumber(hints.videoSize, 0);
  if (videoSize > 0) result.videoSize = videoSize;
  const bingeGroup = text(hints.bingeGroup);
  if (bingeGroup) result.bingeGroup = bingeGroup;
  return result;
}

function pickClientResolve(value) {
  const resolve = plainObject(value);
  const result = {};
  const filename = text(resolve.filename);
  if (filename) result.filename = filename;
  const torrentName = text(resolve.torrentName);
  if (torrentName) result.torrentName = torrentName;
  const type = text(resolve.type);
  if (type) result.type = type;
  const service = text(resolve.service);
  if (service) result.service = service;
  if (typeof resolve.isCached === "boolean") result.isCached = resolve.isCached;
  return result;
}

function pickDebridCacheStatus(value) {
  const status = plainObject(value);
  const result = {};
  const providerId = text(status.providerId);
  if (providerId) result.providerId = providerId;
  const cachedName = text(status.cachedName);
  if (cachedName) result.cachedName = cachedName;
  return result;
}

function pickBadges(value, resolveImageUrl = null) {
  if (!Array.isArray(value)) return [];
  return value
    .map((badge) => {
      const picked = pickFields(badge, DISPLAY_BADGE_KEYS);
      if (picked.imageURL && typeof resolveImageUrl === "function") {
        const resolved = resolveImageUrl(picked.imageURL);
        if (resolved) picked.imageURL = resolved;
      }
      return picked;
    })
    .filter((badge) => Object.keys(badge).length > 0);
}

function pickStreamOrigin(value) {
  const origin = plainObject(value);
  const result = {};
  for (const key of ["kind", "addonId", "addonName", "sourceProviderId"]) {
    const entry = text(origin[key]);
    if (entry) result[key] = entry;
  }
  const addonOrderIndex = finiteNumber(origin.addonOrderIndex);
  if (addonOrderIndex !== null) result.addonOrderIndex = addonOrderIndex;
  return result;
}

// Online cards also classify playback from the URL's filename when it exists.
// Keep that basename, but never the URL itself, so the saved card's playback
// badge does not silently change once the signed link is gone.
function filenameFromUrl(value) {
  try {
    const pathname = new URL(text(value)).pathname;
    const base = pathname.split("/").filter(Boolean).pop() || "";
    try {
      return decodeURIComponent(base);
    } catch (_) {
      return base;
    }
  } catch (_) {
    return "";
  }
}

export function createOfflineStreamCardSnapshot(
  stream = {},
  { badgeRules = null, resolveBadgeImageUrl = null } = {}
) {
  const source = plainObject(stream);
  const raw = plainObject(source.raw);
  const hints = source.behaviorHints || raw.behaviorHints || {};
  const resolve = source.clientResolve || raw.clientResolve || {};
  const presentation = source.streamPresentation || raw.streamPresentation || {};
  const parsed = raw.parsed || {};
  const urlFilename = filenameFromUrl(
    source.url ||
      source.externalUrl ||
      raw.url ||
      raw.externalUrl ||
      resolve.url ||
      resolve.stream?.url
  );
  const filename =
    text(source.filename) ||
    text(hints.filename) ||
    text(resolve.filename) ||
    text(raw.filename) ||
    urlFilename;
  const addonLogo = source.addonLogo ?? raw.addonLogo ?? "";
  const behaviorHints = pickBehaviorHints(hints);
  const streamPresentation = pickFields(presentation, DISPLAY_PRESENTATION_KEYS);
  const badges = mergeStreamBadges(
    source.badges || raw.badges,
    badgeRules ? matchStreamBadges(source, badgeRules) : []
  );
  const snapshot = {
    id: text(source.id || source.streamId),
    name: text(source.name),
    label: text(source.label),
    title: text(source.title),
    description: text(source.description),
    filename,
    quality: text(source.quality),
    qualityValue: finiteNumber(source.qualityValue, -1),
    addonId: text(source.addonId),
    addonName: text(source.addonName || raw.addonName),
    addonLogo: text(addonLogo),
    addonOrderIndex: finiteNumber(source.addonOrderIndex),
    sourceProviderId: text(source.sourceProviderId || source.sourceProvider),
    sourceType: text(
      source.sourceType ||
        source.mimeType ||
        source.type ||
        source.source ||
        raw.sourceType ||
        raw.mimeType ||
        raw.type ||
        raw.source
    ),
    mimeType: text(source.mimeType || raw.mimeType),
    type: text(source.type || raw.type),
    source: text(source.source || raw.source),
    behaviorHints,
    streamPresentation,
    clientResolve: pickClientResolve(resolve),
    badges: pickBadges(badges, resolveBadgeImageUrl),
    badgesFrozen: true,
    debridCacheStatus: pickDebridCacheStatus(source.debridCacheStatus || raw.debridCacheStatus),
    streamOrigin: pickStreamOrigin(source.streamOrigin || raw.streamOrigin),
    raw: {
      name: text(raw.name),
      title: text(raw.title),
      description: text(raw.description),
      filename: text(raw.filename),
      torrentName: text(raw.torrentName),
      quality: text(raw.quality),
      qualityValue: finiteNumber(raw.qualityValue, -1),
      addonName: text(raw.addonName),
      addonLogo: text(raw.addonLogo ?? ""),
      sourceType: text(raw.sourceType),
      mimeType: text(raw.mimeType),
      type: text(raw.type),
      source: text(raw.source),
      behaviorHints: pickBehaviorHints(raw.behaviorHints),
      parsed: pickFields(parsed, DISPLAY_PARSED_KEYS),
      streamPresentation: pickFields(
        raw.streamPresentation || presentation,
        DISPLAY_PRESENTATION_KEYS
      ),
      clientResolve: pickClientResolve(raw.clientResolve || resolve)
    }
  };
  if (Object.keys(pickBehaviorHints(raw.behaviorHints)).length === 0) {
    snapshot.raw.behaviorHints = behaviorHints;
  }
  return snapshot;
}
