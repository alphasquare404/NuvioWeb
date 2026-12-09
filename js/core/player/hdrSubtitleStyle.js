// Android HDR subtitle styling: a separate color and brightness for HDR output,
// where plain white text often blooms or sits too dim against the content.
export const SUBTITLE_HDR_BRIGHTNESS_MIN = -50;
export const SUBTITLE_HDR_BRIGHTNESS_MAX = 50;
export const SUBTITLE_HDR_BRIGHTNESS_DEFAULT = 0;

export function normalizeSubtitleHdrBrightness(value) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) {
    return SUBTITLE_HDR_BRIGHTNESS_DEFAULT;
  }
  return Math.min(SUBTITLE_HDR_BRIGHTNESS_MAX, Math.max(SUBTITLE_HDR_BRIGHTNESS_MIN, number));
}

/** CSS filter factor: -50 -> 0.5, 0 -> 1, +50 -> 1.5. */
export function subtitleHdrBrightnessFactor(value) {
  return 1 + normalizeSubtitleHdrBrightness(value) / 100;
}

export function isHdrDisplayAvailable() {
  try {
    return globalThis.matchMedia?.("(video-dynamic-range: high)")?.matches === true;
  } catch (_error) {
    return false;
  }
}

/**
 * The style to actually draw. HDR overrides only apply when the viewer turned
 * HDR subtitle styling on *and* the display reports HDR; SDR keeps the normal
 * subtitle style untouched.
 */
export function resolveHdrSubtitleStyle(style = {}, options = {}) {
  const hdrDisplay =
    options.hdrDisplay === undefined ? isHdrDisplayAvailable() : options.hdrDisplay === true;
  const active = style.hdrStyleEnabled === true && hdrDisplay;
  return {
    active,
    textColor: active ? String(style.hdrTextColor || "#FFFFFF") : null,
    brightness: active ? subtitleHdrBrightnessFactor(style.hdrBrightness) : 1
  };
}
