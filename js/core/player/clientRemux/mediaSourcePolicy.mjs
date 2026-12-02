const REMUX_PREVIEW_HOST = "nuviotest.alphasquare.my.id";

export function classicRemuxMediaSource({ transcode, scope = globalThis } = {}) {
  const { location, navigator, MediaSource } = scope;
  const agent = navigator?.userAgent || "";
  if (
    transcode ||
    location?.hostname !== REMUX_PREVIEW_HOST ||
    !/\b(?:Macintosh|iPad)\b/.test(agent) ||
    !/\bAppleWebKit\//.test(agent) ||
    /\b(?:Chrome|Chromium|CriOS)\//.test(agent) ||
    typeof MediaSource?.isTypeSupported !== "function"
  )
    return null;
  return MediaSource;
}
