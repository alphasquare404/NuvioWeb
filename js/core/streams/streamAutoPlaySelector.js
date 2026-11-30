import { matchesReusableStream } from "./streamReusePreference.js";
import { indexOfPluginBingeMatch } from "./pluginBingeGroup.js";
import { filterFilenameStreams } from "./filenameStreamPolicy.js";
import { streamHdrStatus } from "./streamHdrPreference.js";
import { applyHdrPreference } from "./streamHdrPreference.js";
import {
  AUTOPLAY_SOURCE_GROUPS,
  autoplaySourceIdentity,
  normalizeAutoplaySourcePriority,
  orderedAutoplaySourceIds
} from "./autoplaySourcePolicy.js";

// Auto stream selection uses the same preference model as the original app. Given the list of
// streams shown in the picker and the user's auto-play settings, it returns the
// stream that should play automatically, or null to leave the picker open.

export const STREAM_AUTO_PLAY_MODE = {
  MANUAL: "MANUAL",
  FIRST_STREAM: "FIRST_STREAM",
  REGEX_MATCH: "REGEX_MATCH"
};

export const STREAM_AUTO_PLAY_SOURCE = {
  ALL_SOURCES: "ALL_SOURCES",
  INSTALLED_ADDONS_ONLY: "INSTALLED_ADDONS_ONLY",
  ENABLED_PLUGINS_ONLY: "ENABLED_PLUGINS_ONLY"
};

function normalizeMode(value) {
  const mode = String(value || "")
    .trim()
    .toUpperCase();
  return STREAM_AUTO_PLAY_MODE[mode] ? mode : STREAM_AUTO_PLAY_MODE.MANUAL;
}

function normalizeSource(value) {
  const source = String(value || "")
    .trim()
    .toUpperCase();
  return STREAM_AUTO_PLAY_SOURCE[source] ? source : STREAM_AUTO_PLAY_SOURCE.ALL_SOURCES;
}

export function isRegexSelectionConfigured(regexPattern) {
  const pattern = String(regexPattern || "").trim();
  if (!pattern || !/[a-z0-9]/i.test(pattern)) {
    return false;
  }
  try {
    new RegExp(pattern, "i");
    return true;
  } catch (_) {
    return false;
  }
}

// Whether auto-play is active for these settings. Default mode MANUAL is off, so
// existing users see no change unless they opt in.
export function isAutoPlayEffectivelyEnabled(settings = {}) {
  const mode = normalizeMode(settings.streamAutoPlayMode);
  if (mode === STREAM_AUTO_PLAY_MODE.FIRST_STREAM) {
    return true;
  }
  if (mode === STREAM_AUTO_PLAY_MODE.REGEX_MATCH) {
    return isRegexSelectionConfigured(settings.streamAutoPlayRegex);
  }
  return false;
}

// The two inputs `selectAutoPlayStream` needs that neither caller can compute
// on its own, and that both were computing identically.
//
// The stream screen built them for its own fetch; the background resolver then
// copied both, byte for byte, into the detail screen. Two copies of a rule is
// how they drift -- and this one is invisible when it does, because a wrong
// preferred binge group does not fail, it just quietly picks a worse stream.

// A remembered binge group guides the choice only when both of its settings are
// on. The saved entry is fetched through `lookup` rather than passed in, so the
// store is not consulted at all when the settings say it would be ignored --
// which is what the stream screen's own ternary was for.
export function resolvePreferredBingeGroup(settings = {}, lookup = () => null) {
  if (
    !settings?.streamAutoPlayPreferBingeGroupForNextEpisode ||
    !settings?.streamAutoPlayReuseBingeGroup
  ) {
    return "";
  }
  return String(lookup()?.bingeGroup || "").trim();
}

// Addon display names, as `selectAutoPlayStream` matches them for the
// "selected addons" source. A name is whatever the addon shows a person, since
// that is what the setting stored.
export function collectInstalledAddonNames(installedAddons = []) {
  return new Set(
    (Array.isArray(installedAddons) ? installedAddons : [])
      .map((addon) => String(addon?.displayName || addon?.name || "").trim())
      .filter(Boolean)
  );
}

// A stream is auto-playable when it can actually start playback. External-url
// only entries (e.g. an addon's "open this website" cast link) are skipped so
// auto-play never lands on a non-video page.
function isPlayableStream(stream = {}) {
  const resolve = stream?.clientResolve || stream?.raw?.clientResolve || {};
  const debridState = String(stream?.debridCacheStatus?.state || "")
    .trim()
    .toUpperCase();
  if (["CHECKING", "NOT_CACHED", "UNKNOWN"].includes(debridState)) {
    return false;
  }
  return Boolean(
    stream &&
    (stream.url ||
      stream.ytId ||
      stream.infoHash ||
      resolve.infoHash ||
      resolve.magnetUri ||
      stream.debridCacheStatus)
  );
}

function streamBingeGroup(stream = {}) {
  return String(
    stream?.behaviorHints?.bingeGroup || stream?.raw?.behaviorHints?.bingeGroup || ""
  ).trim();
}

function streamSearchableText(stream = {}) {
  const parts = [stream.addonName, stream.name, stream.title, stream.description, stream.url];
  if (stream.infoHash) {
    parts.push(stream.infoHash);
  }
  return parts.map((part) => String(part || "")).join(" ");
}

// Extract excluded words from negative lookaheads like (?!.*(CAM|TS)) so a
// pattern can both include and exclude.
function buildExcludeRegex(pattern) {
  const matches = String(pattern || "").match(/\(\?![^)]*?\(([^)]+)\)/g) || [];
  const words = matches
    .map((match) => {
      const inner = /\(\?![^)]*?\(([^)]+)\)/.exec(match);
      return inner ? inner[1] : "";
    })
    .join("|")
    .split("|")
    .map((word) => word.trim())
    .filter(Boolean);
  if (!words.length) {
    return null;
  }
  try {
    return new RegExp(`\\b(${words.join("|")})\\b`, "i");
  } catch (_) {
    return null;
  }
}

export function filterAutoPlaySourceStreams(streams, options = {}) {
  const list = Array.isArray(streams) ? streams.filter(Boolean) : [];
  if (!list.length) {
    return [];
  }
  const source = normalizeSource(options.source);
  const installedAddonNames =
    options.installedAddonNames instanceof Set
      ? options.installedAddonNames
      : new Set(Array.isArray(options.installedAddonNames) ? options.installedAddonNames : []);
  const selectedAddons =
    options.selectedAddons instanceof Set
      ? options.selectedAddons
      : new Set(Array.isArray(options.selectedAddons) ? options.selectedAddons : []);
  const selectedPlugins =
    options.selectedPlugins instanceof Set
      ? options.selectedPlugins
      : new Set(Array.isArray(options.selectedPlugins) ? options.selectedPlugins : []);
  const selectedServers = new Set(options.selectedServers || []);
  return list.filter((stream) => {
    const { group, id } = autoplaySourceIdentity(stream, installedAddonNames);
    if (options.sourcePolicy && !options.sourcePolicy.groups.includes(group)) return false;
    if (group === "servers")
      return (
        (options.sourcePolicy || source === STREAM_AUTO_PLAY_SOURCE.ALL_SOURCES) &&
        selectedServers.has(id)
      );
    if (group === "addons")
      return (
        (options.sourcePolicy || source !== STREAM_AUTO_PLAY_SOURCE.ENABLED_PLUGINS_ONLY) &&
        (selectedAddons.size ? selectedAddons.has(id) : !options.addonsDisabled)
      );
    return (
      (options.sourcePolicy || source !== STREAM_AUTO_PLAY_SOURCE.INSTALLED_ADDONS_ONLY) &&
      (selectedPlugins.size ? selectedPlugins.has(id) : !options.pluginsDisabled)
    );
  });
}

// The same hard source/regex constraints and preference order serve discovery,
// compatibility inspection, resume and final selection.
export function autoPlayCandidates(streams, options = {}) {
  const mode = normalizeMode(options.mode);
  if (mode === STREAM_AUTO_PLAY_MODE.MANUAL) return [];
  let scoped = filterFilenameStreams(
    filterAutoPlaySourceStreams(streams, options),
    options,
    options.capabilities
  ).filter(isPlayableStream);
  if (mode === STREAM_AUTO_PLAY_MODE.REGEX_MATCH) {
    const pattern = String(options.regexPattern || "").trim();
    let include;
    try {
      include = new RegExp(pattern, "i");
    } catch {
      return [];
    }
    const exclude = buildExcludeRegex(pattern);
    scoped = scoped.filter(
      (stream) =>
        include.test(streamSearchableText(stream)) &&
        (!exclude || !exclude.test(streamSearchableText(stream)))
    );
  }
  let candidates =
    options.sourcePolicy?.strategy === "FIRST_READY" && options.hdrPreference !== "AVOID"
      ? scoped
      : mode === STREAM_AUTO_PLAY_MODE.FIRST_STREAM || options.hdrPreference === "AVOID"
        ? applyHdrPreference(scoped, options)
        : scoped;
  const configuredPriority = normalizeAutoplaySourcePriority(options.sourcePriority);
  const priority =
    configuredPriority.length || !options.sourcePolicy
      ? configuredPriority
      : AUTOPLAY_SOURCE_GROUPS;
  if (
    priority.length &&
    (options.sourcePolicy?.strategy === "PRIORITY" ||
      (!options.sourcePolicy &&
        normalizeSource(options.source) === STREAM_AUTO_PLAY_SOURCE.ALL_SOURCES))
  ) {
    const installed = new Set(options.installedAddonNames || []);
    const rank = (stream) => priority.indexOf(autoplaySourceIdentity(stream, installed).group);
    const sourceRank = (stream) => {
      const { group, id } = autoplaySourceIdentity(stream, installed);
      if (!options.sourcePolicy) return Number.MAX_SAFE_INTEGER;
      const ids = options.providerOrder?.get(group)?.keys() || [];
      const index = orderedAutoplaySourceIds(options.sourcePolicy, group, [...ids]).indexOf(id);
      return index < 0 ? Number.MAX_SAFE_INTEGER : index;
    };
    const preferHdr =
      mode === STREAM_AUTO_PLAY_MODE.FIRST_STREAM && options.hdrPreference === "PREFER";
    const hdrRank = (stream) => (preferHdr && streamHdrStatus(stream, options) === true ? 0 : 1);
    candidates = [...candidates].sort(
      (a, b) =>
        rank(a) - rank(b) ||
        sourceRank(a) - sourceRank(b) ||
        hdrRank(a) - hdrRank(b) ||
        (installed.has(a.addonName) && installed.has(b.addonName)
          ? (a.addonOrderIndex ?? Number.MAX_SAFE_INTEGER) -
            (b.addonOrderIndex ?? Number.MAX_SAFE_INTEGER)
          : 0)
    );
  }
  if (options.sourcePolicy?.strategy === "FIRST_READY") return candidates;
  const group = String(options.preferredBingeGroup || "").trim();
  if (!options.preferBingeGroupInSelection || !group)
    return options.bingeGroupOnly ? [] : candidates;
  const preferredHdr =
    mode === STREAM_AUTO_PLAY_MODE.FIRST_STREAM &&
    options.hdrPreference === "PREFER" &&
    candidates.some((stream) => streamHdrStatus(stream, options) === true);
  let eligible = preferredHdr
    ? candidates.filter((stream) => streamHdrStatus(stream, options) === true)
    : candidates;
  if (options.sourcePolicy?.strategy === "PRIORITY" && candidates.length) {
    const first = autoplaySourceIdentity(candidates[0], options.installedAddonNames || new Set());
    eligible = eligible.filter((stream) => {
      const source = autoplaySourceIdentity(stream, options.installedAddonNames || new Set());
      return source.group === first.group && source.id === first.id;
    });
  }
  const groups = eligible.map(streamBingeGroup);
  const exact = eligible.filter((_, index) => groups[index] === group);
  const variantIndex = exact.length ? null : indexOfPluginBingeMatch(group, groups);
  const matches = variantIndex == null ? exact : [eligible[variantIndex]];
  return options.bingeGroupOnly
    ? matches
    : [...matches, ...candidates.filter((stream) => !matches.includes(stream))];
}

export function selectAutoPlayStream(streams, options = {}) {
  const candidates = autoPlayCandidates(streams, options);
  return (
    candidates.find((stream) => matchesReusableStream(stream, options.reusableStream)) ||
    candidates[0] ||
    null
  );
}
