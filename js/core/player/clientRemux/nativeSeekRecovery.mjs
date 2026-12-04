const BUFFERED_SEEK_TIMEOUT_MS = 3000;
const BUFFERED_SEEK_RETRY_MS = 750;
const BUFFERED_SEEK_RETRY_SECONDS = 0.05;

export function isTimeBuffered(video, time) {
  for (let i = 0; i < video.buffered.length; i++)
    if (time >= video.buffered.start(i) - 0.02 && time < video.buffered.end(i) - 0.02) return true;
  return false;
}

function bufferedSeekRetryTime(video, target) {
  const ranges = video.buffered;
  for (let i = 0; i < ranges.length; i++) {
    const start = ranges.start(i);
    const end = ranges.end(i);
    if (target < start || target >= end) continue;
    if (target + BUFFERED_SEEK_RETRY_SECONDS < end - 0.02) {
      return target + BUFFERED_SEEK_RETRY_SECONDS;
    }
    if (target - BUFFERED_SEEK_RETRY_SECONDS >= start) {
      return target - BUFFERED_SEEK_RETRY_SECONDS;
    }
    break;
  }
  return null;
}

export function waitForBufferedSeek(video, target, signal, retrySeek) {
  return new Promise((resolve) => {
    const events = ["seeked", "loadeddata", "canplay", "playing", "timeupdate"];
    let appliedTarget = target;
    const nearTarget = () => Math.abs(video.currentTime - target) <= 0.75;
    const ready = () =>
      !video.seeking && video.readyState >= (video.paused ? 2 : 3) && nearTarget();
    const check = () => {
      if (ready()) finish(true);
    };
    // With no completion event, a displayed frame can still be followed by a stall.
    const settledWithoutEvent = () =>
      ready() && (video.paused || video.currentTime > appliedTarget + 0.01);
    const cancel = () => finish(false);
    const timer = setTimeout(() => finish(settledWithoutEvent()), BUFFERED_SEEK_TIMEOUT_MS);
    const retryTimer = retrySeek
      ? setTimeout(() => {
          if (settledWithoutEvent()) {
            finish(true);
            return;
          }
          if (!nearTarget()) return;
          const retryTime = bufferedSeekRetryTime(video, target);
          if (retryTime === null) return;
          try {
            // A distinct target asks WebKit to run the seek again with the same MediaSource.
            appliedTarget = retryTime;
            retrySeek(retryTime);
          } catch {
            finish(false);
          }
        }, BUFFERED_SEEK_RETRY_MS)
      : null;
    function finish(ready) {
      clearTimeout(timer);
      clearTimeout(retryTimer);
      signal.removeEventListener("abort", cancel);
      for (const event of events) video.removeEventListener(event, check);
      resolve(ready);
    }
    for (const event of events) video.addEventListener(event, check);
    signal.addEventListener("abort", cancel, { once: true });
    // The caller sets currentTime immediately. Some seeks complete without an event.
    queueMicrotask(check);
  });
}

export function createNativeSeekRecovery({
  video,
  isActive,
  recover,
  autoplay = true,
  delayMs = 350,
  schedule = setTimeout,
  cancel = clearTimeout
}) {
  let seekTimer = null,
    pauseTimer = null,
    internalTarget = null,
    wantsPlay = autoplay,
    disposed = false;
  const clearSeek = () => {
    if (seekTimer !== null) cancel(seekTimer);
    seekTimer = null;
  };
  const clearPause = () => {
    if (pauseTimer !== null) cancel(pauseTimer);
    pauseTimer = null;
  };
  const onPlay = () => {
    if (!isActive()) return;
    clearPause();
    wantsPlay = true;
  };
  const onPause = () => {
    if (!isActive()) return;
    clearPause();
    // Native scrub controls may pause immediately before their seeking events.
    // A settled explicit pause is retained, while that transient pause is ignored.
    pauseTimer = schedule(() => {
      pauseTimer = null;
      if (!disposed && !seekTimer && !video.seeking) wantsPlay = false;
    }, delayMs);
  };
  const onSeeking = () => {
    if (disposed || !isActive()) return;
    const target = video.currentTime;
    if (internalTarget !== null && Math.abs(target - internalTarget) < 0.05) return;
    internalTarget = null;
    clearPause();
    clearSeek();
    if (!Number.isFinite(target) || target < 0 || isTimeBuffered(video, target)) return;
    if (!video.paused) wantsPlay = true;
    const shouldPlay = wantsPlay,
      rate = video.playbackRate;
    seekTimer = schedule(() => {
      seekTimer = null;
      if (disposed || !isActive() || isTimeBuffered(video, video.currentTime)) return;
      // Re-read the final target after coalescing the stream of slider events.
      const end = Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.05) : Infinity;
      recover({ time: Math.min(end, Math.max(0, video.currentTime)), autoplay: shouldPlay, rate });
    }, delayMs);
  };
  const onSeeked = () => {
    internalTarget = null;
  };
  for (const [type, fn] of [
    ["play", onPlay],
    ["pause", onPause],
    ["seeking", onSeeking],
    ["seeked", onSeeked]
  ])
    video.addEventListener(type, fn);
  return {
    get pending() {
      return seekTimer !== null;
    },
    noteInternalSeek(time) {
      internalTarget = time;
      clearSeek();
    },
    dispose() {
      disposed = true;
      clearSeek();
      clearPause();
      for (const [type, fn] of [
        ["play", onPlay],
        ["pause", onPause],
        ["seeking", onSeeking],
        ["seeked", onSeeked]
      ])
        video.removeEventListener(type, fn);
    }
  };
}
