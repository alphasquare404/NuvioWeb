const MIB = 1024 ** 2;
let nextSession = 0;

export const metricSeconds = (value) =>
  Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
export const metricMiB = (bytes) => metricSeconds(bytes / MIB);
export const rangeAhead = (ranges, position) =>
  Math.max(
    0,
    (ranges?.find(([a, b]) => a <= position + 0.02 && b > position)?.[1] ?? position) - position
  );

export function createPlaybackMetrics(
  mode,
  read,
  {
    now = Date.now,
    log = globalThis.__NUVIO_PLAYBACK_STARTUP_DEBUG__ === true ? console.warn : null
  } = {}
) {
  if (!log) return () => {};
  const session = ++nextSession;
  const started = now();
  let previous = { at: started, counts: {}, markers: {} };
  let lastPeriodic = null;
  let lastWaiting = -Infinity;
  return (event = "sample", target) => {
    const at = now();
    const elapsed = (at - previous.at) / 1000;
    if (event === "sample") {
      if (at - (lastPeriodic ?? started) < (lastPeriodic == null ? 5000 : 10000)) return;
      lastPeriodic = at;
    }
    if (event === "waiting") {
      if (at - lastWaiting < 5000) return;
      lastWaiting = at;
    }
    const { network = {}, counts = {}, markers = {}, position, processing, player, state } = read();
    const timeMarkers = { ...markers, position };
    counts.receivedBytes = network.bytes;
    counts.busyMs =
      (network.rangeBusyMs || 0) +
      (network.rangeBusySinceMs == null ? 0 : Math.max(0, at - network.rangeBusySinceMs));
    const delta = (key, initial = 0) => {
      const value = counts[key],
        before = previous.counts[key] ?? initial;
      return Number.isFinite(value) && value >= before ? value - before : NaN;
    };
    const rate = (key, scale = 1, initial = 0) =>
      elapsed >= 0.25 ? metricSeconds(delta(key, initial) / scale / elapsed) : null;
    const mediaRate = (key) => {
      const value = timeMarkers[key],
        before = previous.markers[key];
      return event !== "seek" &&
        elapsed >= 0.25 &&
        Number.isFinite(value) &&
        Number.isFinite(before) &&
        value >= before
        ? metricSeconds((value - before) / elapsed)
        : null;
    };
    const busy = delta("busyMs"),
      received = delta("receivedBytes");
    log("[Playback metrics]", {
      session,
      mode,
      event,
      state,
      positionS: metricSeconds(position),
      ...(Number.isFinite(target) ? { targetS: metricSeconds(target) } : {}),
      windowS: metricSeconds(elapsed),
      download: {
        receivedMiB: metricMiB(network.bytes),
        fileMiB: metricMiB(network.size),
        mibPerS: rate("receivedBytes", MIB),
        mibPerActiveRangeS: busy >= 100 ? metricMiB((received * 1000) / busy) : null,
        sourceDiskMiB: metricMiB(network.sourceCacheBytes),
        sourceRamMiB: metricMiB(network.sourceCacheRamBytes),
        sourceAheadMiB: metricMiB(network.sourceCacheAheadBytes),
        sourcePrefetchMiB: metricMiB(network.sourcePrefetchBytes),
        sourcePrefetchRequestMiB: metricMiB(network.sourcePrefetchRequestBytes),
        sourcePrefetchWaitingForCache: network.sourcePrefetchCacheWait ?? null,
        sourcePrefetchMiBPerS: metricMiB(network.sourcePrefetchBytesPerSecond),
        estimatedSourceMiBPerS:
          network.sourceDurationS > 0 ? metricMiB(network.size / network.sourceDurationS) : null,
        sourcePrefetchUsedMiB: metricMiB(network.sourcePrefetchHitBytes),
        sourcePrefetchInFlight: network.sourcePrefetchInFlight ?? null,
        cachedAheadS: metricSeconds(network.cachedAheadS),
        lastRangeMiB: Number.isFinite(network.lastCompletedRangeEnd)
          ? [metricMiB(network.lastCompletedRangeStart), metricMiB(network.lastCompletedRangeEnd)]
          : null,
        pending: network.rangeRequestsInFlight ?? null,
        rangeAttempts: network.rangeAttempts ?? null,
        maxRangeMiB: metricMiB(network.maxNetworkRangeBytes),
        pendingRangeMs: network.rangeBusySinceMs == null ? null : at - network.rangeBusySinceMs,
        step: network.rangeStep ?? null,
        lastFailure: network.rangeLastFailure ?? null,
        lastHttp: network.lastRangeStatus || null,
        lastHeadersMs: network.lastRangeHeadersMs ?? null,
        lastBodyMs: network.lastRangeBodyMs ?? null,
        retries: network.rangeNetworkRetries ?? null,
        http400Retries: network.rangeHttp400Retries ?? 0,
        ...network.sourceHttp
      },
      processing: {
        ...processing,
        outputMiBPerS: rate("outputBytes", MIB),
        mediaSPerS: mediaRate("processedThroughS"),
        decodedFps: rate("decodedFrames"),
        stagingWriteWindowMs: metricSeconds(delta("stagingWriteMs"))
      },
      player: {
        ...player,
        playbackSPerS: mediaRate("position"),
        outputFps: rate("outputFrames", 1, NaN),
        droppedFps: rate("droppedFrames", 1, NaN),
        appendedMiBPerS: rate("appendedBytes", MIB),
        appendUpdateWindowMs: metricSeconds(delta("appendUpdateMs"))
      }
    });
    // A seek within MSE can reuse the session and counters. Report the event,
    // but start the next rate window at the actual seek position.
    if (event === "sample" || event === "seek") {
      previous = { at, counts, markers: event === "seek" ? {} : timeMarkers };
    }
  };
}
