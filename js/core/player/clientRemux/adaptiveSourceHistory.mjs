import { PLAYBACK_HISTORY_SECONDS } from "../playbackBufferPolicy.mjs";

// Each UrlSource already has a byte limit. Cap the number of retained sources,
// including separate audio segments, so short fragments cannot grow memory unbounded.
const MAX_SOURCES = 48;
// A segment may have been read before it reached the screen.
const READ_AHEAD_MARGIN_SECONDS = 6;

export function retainAdaptiveSourceHistory(input, signal) {
  const sources = new Map();
  let position = 0;

  function release(source, entry) {
    sources.delete(source);
    entry.stopListening();
    entry.ref.free();
  }

  const stopListening = input.on("source", ({ source, isRoot }) => {
    if (isRoot || sources.has(source)) return;
    const entry = { time: position, ref: source.ref() };
    entry.stopListening = source.on("read", () => {
      entry.time = position;
      sources.delete(source);
      sources.set(source, entry);
    });
    sources.set(source, entry);
    if (sources.size > MAX_SOURCES) {
      const [oldest, history] = sources.entries().next().value;
      release(oldest, history);
    }
  });

  function close() {
    stopListening();
    signal?.removeEventListener("abort", close);
    for (const [source, entry] of sources) release(source, entry);
  }

  if (signal?.aborted) close();
  else signal?.addEventListener("abort", close, { once: true });

  return {
    update(time) {
      position = time;
      const cutoff = time - PLAYBACK_HISTORY_SECONDS - READ_AHEAD_MARGIN_SECONDS;
      for (const [source, entry] of sources) {
        if (entry.time < cutoff) release(source, entry);
      }
    },
    close
  };
}
