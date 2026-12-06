// Skip segments, shared by every source we read.
//
// NuvioWeb learns timestamps from three places that upstream NuvioTVSmart also
// uses (IntroDB, AniSkip, Anime-Skip) plus the chapters inside the file we are
// already probing. They disagree in shape, so each source maps into one interval
// shape here, and only this module decides which source wins a category. Everything
// is pure and returns [] on bad input: a missing source must never stop playback.

export const OPEN_ENDED_END_SECONDS = Number.MAX_SAFE_INTEGER;

// One category per segment, so two providers describing the same opening cannot
// both be applied. Post-credits is its own category because it is not a skip
// target: it is the scene the credits skip must stop before.
export function segmentCategory(type) {
  switch (
    String(type || "")
      .trim()
      .toLowerCase()
  ) {
    case "intro":
    case "op":
    case "mixed-op":
    case "opening":
      return "opening";
    case "outro":
    case "ed":
    case "mixed-ed":
    case "credits":
    case "ending":
    case "movie-credits":
      return "ending";
    case "recap":
      return "recap";
    case "post-credits":
      return "post-credits";
    default:
      return null;
  }
}

// The three settings the player exposes. Post-credits is deliberately absent:
// its whole purpose is to be skipped *to*, never over.
export function skipIntervalAutoSkipCategory(interval) {
  switch (segmentCategory(interval?.type)) {
    case "opening":
      return "intro";
    case "recap":
      return "recap";
    case "ending":
      return "outro";
    default:
      return null;
  }
}

function normalizeInterval(value, provider) {
  if (!value || typeof value !== "object") return null;
  const startTime = Number(value.startTime);
  const endTime = Number(value.endTime);
  const type = String(value.type || "").trim();
  if (!type || !Number.isFinite(startTime) || !Number.isFinite(endTime)) return null;
  if (startTime < 0 || endTime <= startTime) return null;
  return { startTime, endTime, type, provider: value.provider || provider };
}

function sortIntervals(intervals) {
  return intervals
    .filter(Boolean)
    .sort((left, right) => left.startTime - right.startTime || left.endTime - right.endTime);
}

function introDbInterval(segment, type) {
  if (!segment || typeof segment !== "object") return null;
  const start = Number.isFinite(Number(segment.start_sec))
    ? Number(segment.start_sec)
    : Number.isFinite(Number(segment.start_ms))
      ? Number(segment.start_ms) / 1000
      : NaN;
  const end = Number.isFinite(Number(segment.end_sec))
    ? Number(segment.end_sec)
    : Number.isFinite(Number(segment.end_ms))
      ? Number(segment.end_ms) / 1000
      : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return null;
  return { startTime: start, endTime: end, type, provider: "introdb" };
}

// Episodes get the three settings the player exposes. A film reports its end
// credits and a possible post-credits scene, which is why the movie branch trims
// the credits where the scene starts instead of skipping over the scene too.
export function mapIntroDbSegmentsToSkipIntervals(data = {}, { isMovie = false } = {}) {
  if (!isMovie) {
    return sortIntervals([
      introDbInterval(data?.intro, "intro"),
      introDbInterval(data?.recap, "recap"),
      introDbInterval(data?.outro, "outro")
    ]);
  }
  const credits = introDbInterval(data?.outro, "movie-credits");
  const scene = introDbInterval(data?.post_credits, "post-credits");
  const safeCredits =
    credits && scene && scene.startTime < credits.endTime && scene.endTime > credits.startTime
      ? { ...credits, endTime: scene.startTime }
      : credits;
  return sortIntervals([safeCredits, scene]);
}

export function mapAniSkipPayload(payload = {}) {
  if (!payload?.found || !Array.isArray(payload.results)) return [];
  return sortIntervals(
    payload.results.map((result) => {
      const type = String(result?.skipType || "").trim();
      const startTime = Number(result?.interval?.startTime);
      const endTime = Number(result?.interval?.endTime);
      if (!type || !Number.isFinite(startTime) || !Number.isFinite(endTime)) return null;
      return normalizeInterval({ startTime, endTime, type, provider: "aniskip" }, "aniskip");
    })
  );
}

export function animeSkipType(name) {
  switch (
    String(name || "")
      .trim()
      .toLowerCase()
  ) {
    case "intro":
    case "new intro":
      return "op";
    case "credits":
    case "new credits":
      return "ed";
    case "mixed intro":
      return "mixed-op";
    case "mixed credits":
      return "mixed-ed";
    case "recap":
      return "recap";
    default:
      return null;
  }
}

// Anime-Skip only says where a segment starts. An ending may run to the end of
// the episode, and only when it starts in its second half: an opening or recap
// without a following timestamp is dropped instead of swallowing the episode.
export function animeSkipTimestampsToIntervals(timestamps = [], baseDuration = null) {
  const sorted = (Array.isArray(timestamps) ? timestamps : [])
    .map((timestamp) => ({ at: Number(timestamp?.at), name: timestamp?.type?.name }))
    .filter((timestamp) => Number.isFinite(timestamp.at) && timestamp.at >= 0)
    .sort((left, right) => left.at - right.at);
  const duration = Number(baseDuration) > 0 ? Number(baseDuration) : null;
  const intervals = [];
  sorted.forEach((timestamp, index) => {
    const type = animeSkipType(timestamp.name);
    if (!type) return;
    const next = sorted[index + 1] || null;
    let endTime = null;
    if (next && next.at > timestamp.at) {
      endTime = next.at;
    } else if (
      segmentCategory(type) === "ending" &&
      (duration == null || timestamp.at >= duration / 2)
    ) {
      endTime = duration ?? OPEN_ENDED_END_SECONDS;
    }
    if (endTime == null || endTime <= timestamp.at) return;
    intervals.push({
      startTime: timestamp.at,
      endTime,
      type,
      provider: "animeskip"
    });
  });
  return sortIntervals(intervals);
}

// A show can hold several community entries for one episode and some are
// incomplete. Prefer the one covering the most categories, then the most segments.
export function bestAnimeSkipIntervals(episodes = []) {
  let best = [];
  (Array.isArray(episodes) ? episodes : []).forEach((episode) => {
    const intervals = animeSkipTimestampsToIntervals(
      episode?.timestamps,
      Number(episode?.baseDuration) || null
    );
    if (!intervals.length) return;
    const categories = new Set(
      intervals.map((interval) => segmentCategory(interval.type)).filter(Boolean)
    );
    const bestCategories = new Set(
      best.map((interval) => segmentCategory(interval.type)).filter(Boolean)
    );
    if (
      !best.length ||
      categories.size > bestCategories.size ||
      (categories.size === bestCategories.size && intervals.length > best.length)
    ) {
      best = intervals;
    }
  });
  return best;
}

// Lists must be passed in priority order. The first source that has a category
// wins it, so a curated answer is never diluted by a community guess.
export function mergeSkipIntervalsByPriority(providerLists = []) {
  const chosen = new Map();
  (Array.isArray(providerLists) ? providerLists : []).forEach((intervals) => {
    (Array.isArray(intervals) ? intervals : []).forEach((raw) => {
      const interval = normalizeInterval(raw, raw?.provider || "");
      const category = segmentCategory(interval?.type);
      if (!interval || !category || chosen.has(category)) return;
      chosen.set(category, interval);
    });
  });
  return sortIntervals([...chosen.values()]);
}

// Chapter titles, not timestamps. Only titles that name a known segment are
// mapped: "Chapter 01" is a panel entry, never a skip target. A title that says
// the wrong thing at the wrong end of the film is dropped by position rules
// instead of being trusted.
export function chapterTitleToSkipType(title) {
  const value = String(title || "")
    .trim()
    .toLowerCase()
    .replace(/[._]+/g, " ");
  if (!value) return null;
  if (/^(?:post[ -]?credits?|after[ -]?credits?)\b/.test(value)) return "post-credits";
  if (/^(?:opening|op(?:ening)?[ -]?\d*|intro(?:duction)?|title(?: sequence)?)\b/.test(value))
    return "intro";
  if (/^(?:recap|previously)\b/.test(value)) return "recap";
  if (
    /^(?:ending|ed(?:nding)?[ -]?\d*|outro|credits?|end[ -]?credits?|closing[ -]?credits?|closing)\b/.test(
      value
    )
  )
    return "outro";
  return null;
}

function chapterInterval(value, index, chapters, durationSeconds) {
  if (!value || typeof value !== "object") return null;
  const startTime = Number(value.startTime);
  const endTime = Number(value.endTime);
  const nextStart = Number(chapters[index + 1]?.startTime);
  const resolvedEnd =
    Number.isFinite(endTime) && endTime > startTime
      ? endTime
      : Number.isFinite(nextStart) && nextStart > startTime
        ? nextStart
        : durationSeconds > 0 && durationSeconds > startTime
          ? durationSeconds
          : NaN;
  if (!Number.isFinite(startTime) || startTime < 0 || !Number.isFinite(resolvedEnd)) return null;
  if (resolvedEnd <= startTime) return null;
  return { startTime, endTime: resolvedEnd, title: String(value.title || "").trim() };
}

// Chapters become skip segments only when the title and the position agree:
// an opening belongs in the first half, credits and endings in the second. This
// keeps an "Opening Credits" chapter at 00:30 from being taken for end credits.
export function mapChaptersToSkipIntervals(
  chapters = [],
  { durationSeconds = 0, isMovie = false } = {}
) {
  const duration = Number(durationSeconds) > 0 ? Number(durationSeconds) : 0;
  const sorted = (Array.isArray(chapters) ? chapters : [])
    .map((chapter, index, list) => chapterInterval(chapter, index, list, duration))
    .filter(Boolean)
    .sort((left, right) => left.startTime - right.startTime);
  const intervals = [];
  sorted.forEach((chapter) => {
    const type = chapterTitleToSkipType(chapter.title);
    if (!type) return;
    const category = segmentCategory(type);
    if (category === "post-credits") {
      if (isMovie) intervals.push({ ...chapter, type, provider: "chapter" });
      return;
    }
    if (duration > 0) {
      if (category === "opening" && chapter.startTime >= duration / 2) return;
      if (category === "ending" && chapter.startTime < duration / 2) return;
      if (category === "recap" && chapter.startTime >= duration / 2) return;
    }
    if (isMovie && category === "ending" && type === "outro") {
      intervals.push({ ...chapter, type: "movie-credits", provider: "chapter" });
      return;
    }
    intervals.push({ ...chapter, type, provider: "chapter" });
  });
  return sortIntervals(intervals);
}

// Post-credits is a destination, not a skip target, so it never becomes active.
export function findActiveSkipInterval(intervals = [], positionSeconds = 0) {
  const position = Number(positionSeconds);
  if (!Number.isFinite(position)) return null;
  return (
    (Array.isArray(intervals) ? intervals : []).find((interval) => {
      if (segmentCategory(interval?.type) === "post-credits") return false;
      const start = Number(interval?.startTime);
      const end = Number(interval?.endTime);
      return (
        Number.isFinite(start) && Number.isFinite(end) && position >= start && position < end - 0.5
      );
    }) || null
  );
}
