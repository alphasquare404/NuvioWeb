export function adaptivePlaybackPlan(attempt) {
  if (!attempt?.adaptiveKind || !["remux", "audio-transcode", "transcode"].includes(attempt.route))
    return null;
  return {
    route: "client",
    delivery: "mse",
    method: attempt.route,
    sourceUrl: attempt.sourceUrl,
    adaptiveKind: attempt.adaptiveKind,
    audioIndex: 0
  };
}

export function nextAdaptiveFallback(attempt, failure = {}) {
  if (!attempt?.adaptiveKind || attempt.route === "direct" || attempt.rawTried) return null;
  if (
    failure.startupStall ||
    failure.httpStatus ||
    /adaptive-|failed to fetch|networkerror|http\s+[45]\d\d/i.test(
      `${failure.reason || ""} ${failure.detail || ""}`
    )
  )
    return "direct";
  if (attempt.route === "decode" && !attempt.remuxTried) return "remux";
  if (
    attempt.route === "remux" &&
    !attempt.adaptiveAudioTranscodeTried &&
    /audio.*(?:unsupported|codec)|codec.*audio/i.test(
      `${failure.reason || ""} ${failure.detail || ""}`
    )
  )
    return "audio-transcode";
  if (["remux", "audio-transcode"].includes(attempt.route) && !attempt.adaptiveVideoTranscodeTried)
    return "transcode";
  return "direct";
}
