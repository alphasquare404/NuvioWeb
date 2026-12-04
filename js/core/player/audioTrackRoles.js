import { normalizeTrackLanguageCode } from "./trackLanguage.js";

function flag(value) {
  return value === true || value === 1 || /^(?:1|true|yes)$/i.test(String(value ?? ""));
}

export function audioTrackRoles(track = {}) {
  const raw = track.raw || {};
  const attributes = track.attrs || raw.attrs || {};
  const sourceDefault = track.disposition?.sourceDefault ?? raw.disposition?.sourceDefault;
  const facts = [track, raw, track.disposition, raw.disposition, attributes];
  const has = (...keys) => facts.some((source) => keys.some((key) => flag(source?.[key])));
  const text = [
    track.kind,
    raw.kind,
    track.role,
    raw.role,
    raw.roles?.map?.((role) => role?.value ?? role),
    raw.accessibility?.map?.((entry) => entry?.value ?? entry),
    track.characteristics,
    raw.characteristics,
    attributes.CHARACTERISTICS,
    track.title,
    track.name,
    track.label
  ]
    .join(" ")
    .toLowerCase();
  return {
    default: sourceDefault ?? has("default", "isDefault", "DEFAULT"),
    original: has("original", "isOriginal"),
    commentary: has("comment", "commentary") || /\bcommentary\b/.test(text),
    description:
      has("visual_impaired", "visuallyImpaired", "audioDescription") ||
      /\b(?:audio.description|describes.video|descriptions|main-desc)\b/.test(text),
    dubbed: has("dub", "dubbed") || /\b(?:dub|dubbed|translation)\b/.test(text)
  };
}

export function rankPreferredAudioOptions(options, targets, matches) {
  const supported = options.filter((option) => option.supported);
  const normal = supported.filter((option) => {
    const roles = audioTrackRoles(option.entry?.track);
    return !roles.commentary && !roles.description;
  });
  const choices = normal.length ? normal : supported;
  for (const target of targets) {
    const eligible = choices.filter((option) =>
      target !== "original"
        ? matches(option, target)
        : audioTrackRoles(option.entry?.track).original
    );
    if (!eligible.length) continue;
    const rank = (option) => {
      const role = audioTrackRoles(option.entry?.track);
      return (
        (option.languageKey === target ? 0 : 8) +
        (role.dubbed ? 4 : 0) +
        (role.original ? 0 : 2) +
        (role.default ? 0 : 1)
      );
    };
    return eligible.reduce((best, option) => (rank(option) < rank(best) ? option : best));
  }
  return null;
}

export function mergeNativeAudioFacts(native, probeTracks = []) {
  if (!probeTracks.length) return native;
  const languageOf = (track) => normalizeTrackLanguageCode(track.language);
  return native.map((track) => {
    if (track.engine !== "native") return track;
    const language = languageOf(track);
    if (!language) return track;
    const matches = probeTracks.filter((candidate) => languageOf(candidate) === language);
    const title = String(track.label || "")
      .trim()
      .toLowerCase();
    const titles = title
      ? matches.filter(
          (candidate) =>
            String(candidate.title || "")
              .trim()
              .toLowerCase() === title
        )
      : [];
    const facts =
      titles.length === 1 &&
      native.filter(
        (candidate) =>
          String(candidate.label || "")
            .trim()
            .toLowerCase() === title
      ).length === 1
        ? titles[0]
        : matches.length === 1 &&
            native.filter((candidate) => languageOf(candidate) === language).length === 1
          ? matches[0]
          : null;
    return facts ? { ...facts, ...track } : track;
  });
}
