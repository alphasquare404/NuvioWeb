export function classicRemuxMediaSource({ transcode, scope = globalThis } = {}) {
  const { navigator, MediaSource } = scope;
  const agent = navigator?.userAgent || "";
  if (
    transcode ||
    !/\b(?:Macintosh|iPad)\b/.test(agent) ||
    !/\bAppleWebKit\//.test(agent) ||
    /\b(?:Chrome|Chromium|CriOS)\//.test(agent) ||
    typeof MediaSource?.isTypeSupported !== "function"
  )
    return null;
  return MediaSource;
}
