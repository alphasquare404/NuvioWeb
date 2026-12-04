export function normalizeMediabunnyMode(value, legacyEngine) {
  if (value === "decode" || value === "process") return value;
  return legacyEngine === "movi" ? "decode" : "process";
}

export function canUseDecodePlayback(scope = globalThis) {
  return Boolean(scope.isSecureContext && (scope.AudioContext || scope.webkitAudioContext));
}

export function adaptiveSourceKind(url, mime = "") {
  const value = String(url || "");
  if (!/^https?:\/\//i.test(value)) return null;
  const path = value.split(/[?#]/, 1)[0];
  if (/\/api\/(?:remux|transcode)(?:\/|$)/i.test(path)) return null;
  const type = String(mime || "")
    .toLowerCase()
    .split(";")[0]
    .trim();
  if (/\.mpd$/i.test(path) || type === "application/dash+xml") return "dash";
  if (
    /\.m3u8$/i.test(path) ||
    /^(?:application|audio)\/(?:vnd\.apple\.mpegurl|x-mpegurl|mpegurl)$/.test(type)
  )
    return "hls";
  return null;
}

export function usesAdaptiveProcessing(settings) {
  return settings?.mediabunnyEnabled !== false && settings?.useStreamingPlayerForAdaptive !== true;
}

export function shouldRouteToDecodePlayback(params, settings, scope = globalThis) {
  const source = String(params?.streamUrl || "");
  return Boolean(
    settings?.mediabunnyEnabled !== false &&
    settings?.mediabunnyMode === "decode" &&
    !params?.skipMediabunnyDecode &&
    !params?.externalFrameUrl &&
    /^(https?:|blob:)/i.test(source) &&
    !/\/api\/(?:remux|transcode)(?:[/?#]|$)/i.test(source) &&
    (!adaptiveSourceKind(source, params?.mediaSourceType) || usesAdaptiveProcessing(settings)) &&
    canUseDecodePlayback(scope)
  );
}
