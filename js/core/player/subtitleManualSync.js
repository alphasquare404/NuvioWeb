// Manual subtitle sync: the person hears a dialog line, presses Sync, and picks
// the matching line from the subtitle file. The delay is the gap between what
// they heard and the line's own start, minus a fixed allowance for reaction
// time. Pure functions so the arithmetic and the cue window stay testable.
export const SUBTITLE_MANUAL_SYNC_REACTION_MS = 300;
export const SUBTITLE_MANUAL_SYNC_MARGIN_MS = 3 * 60 * 1000;
export const SUBTITLE_MANUAL_SYNC_MAX_CUES = 90;
export const SUBTITLE_MANUAL_SYNC_DELAY_MIN_MS = -180000;
export const SUBTITLE_MANUAL_SYNC_DELAY_MAX_MS = 180000;

export function calculateSubtitleManualSyncDelayMs(capturedMs, cueStartMs, options = {}) {
  const captured = Number(capturedMs);
  const cueStart = Number(cueStartMs);
  if (!Number.isFinite(captured) || !Number.isFinite(cueStart)) {
    return 0;
  }
  const minimum = Number(options.minMs ?? SUBTITLE_MANUAL_SYNC_DELAY_MIN_MS);
  const maximum = Number(options.maxMs ?? SUBTITLE_MANUAL_SYNC_DELAY_MAX_MS);
  const reaction = Number(options.reactionMs ?? SUBTITLE_MANUAL_SYNC_REACTION_MS);
  const delay = Math.trunc(captured - cueStart - reaction);
  return Math.max(minimum, Math.min(maximum, delay));
}

function absoluteDistance(left, right) {
  return Math.abs(Number(left || 0) - Number(right || 0));
}

function takeCentered(items, centerIndex, maxItems) {
  if (items.length <= maxItems) {
    return items;
  }
  const half = Math.floor(maxItems / 2);
  let start = Math.max(0, centerIndex - half);
  const end = Math.min(items.length, start + maxItems);
  if (end - start < maxItems) {
    start = Math.max(0, end - maxItems);
  }
  return items.slice(start, end);
}

/**
 * The cues worth showing for a captured moment: everything inside the margin,
 * centred on the nearest line, capped so the list stays readable.
 */
export function selectSubtitleManualSyncCues(cues, anchorMs, options = {}) {
  const marginMs = Math.max(0, Number(options.marginMs ?? SUBTITLE_MANUAL_SYNC_MARGIN_MS));
  const maxCues = Math.max(1, Math.trunc(Number(options.maxCues ?? SUBTITLE_MANUAL_SYNC_MAX_CUES)));
  const sorted = (Array.isArray(cues) ? cues : [])
    .filter((cue) => cue && Number.isFinite(Number(cue.startMs)))
    .slice()
    .sort((left, right) => Number(left.startMs) - Number(right.startMs));
  if (!sorted.length) {
    return [];
  }
  const anchor = Number.isFinite(Number(anchorMs)) ? Number(anchorMs) : 0;
  const inWindow = sorted.filter(
    (cue) => Number(cue.startMs) >= anchor - marginMs && Number(cue.startMs) <= anchor + marginMs
  );
  if (inWindow.length) {
    if (inWindow.length <= maxCues) {
      return inWindow;
    }
    const nearestIndex = inWindow.reduce(
      (bestIndex, cue, index, list) =>
        absoluteDistance(cue.startMs, anchor) < absoluteDistance(list[bestIndex]?.startMs, anchor)
          ? index
          : bestIndex,
      0
    );
    return takeCentered(inWindow, nearestIndex, maxCues);
  }
  const nearestIndex = sorted.reduce(
    (bestIndex, cue, index, list) =>
      absoluteDistance(cue.startMs, anchor) < absoluteDistance(list[bestIndex]?.startMs, anchor)
        ? index
        : bestIndex,
    0
  );
  return takeCentered(sorted, nearestIndex, maxCues);
}

/** Nearest cue to the captured moment, as an index into the passed list. */
export function nearestSubtitleManualSyncCueIndex(cues, anchorMs) {
  if (!Array.isArray(cues) || !cues.length) {
    return 0;
  }
  const anchor = Number(anchorMs) || 0;
  return cues.reduce(
    (bestIndex, cue, index, list) =>
      absoluteDistance(cue.startMs, anchor) < absoluteDistance(list[bestIndex]?.startMs, anchor)
        ? index
        : bestIndex,
    0
  );
}

export function formatSubtitleManualSyncTimestamp(positionMs) {
  const totalSeconds = Math.max(0, Math.trunc(Number(positionMs) || 0) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
