export const SUBTITLE_AUTO_SYNC_MIN_CUES = 4;
// Android AutoSyncPreferences: the sync tolerance is a user setting, not a
// constant, so a person can accept a few hundred milliseconds of drift instead
// of having AutoSync retime an otherwise fine subtitle.
export const SUBTITLE_AUTO_SYNC_TOLERANCE_OPTIONS_MS = [0, 100, 200, 300, 400, 500];
export const SUBTITLE_AUTO_SYNC_TOLERANCE_MS = 300;

export function normalizeSubtitleAutoSyncToleranceMs(value) {
  const tolerance = Math.trunc(Number(value));
  return SUBTITLE_AUTO_SYNC_TOLERANCE_OPTIONS_MS.includes(tolerance)
    ? tolerance
    : SUBTITLE_AUTO_SYNC_TOLERANCE_MS;
}

// Limit the timing payload from add-ons independently of the renderer.
const MAX_TARGET_CUES = 16384;

export function chooseSubtitleAutoSyncReference(tracks, language, tried, normalizeLanguage) {
  return tracks
    .filter((track) => !tried.has(track.id))
    .map((track) => {
      const trackLanguage = normalizeLanguage(track.language).split("-")[0];
      const sameLanguage = language && trackLanguage === language.split("-")[0];
      return { id: track.id, priority: (sameLanguage ? 0 : 2) + (track.forced ? 1 : 0) };
    })
    .sort((a, b) => a.priority - b.priority)[0]?.id;
}

export function matchSubtitleAutoSync({ workerUrl, reference, target, signal }) {
  if (signal.aborted) return Promise.resolve(null);
  if (target.length > MAX_TARGET_CUES) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerUrl);
    const close = () => {
      signal.removeEventListener("abort", abort);
      worker.terminate();
    };
    const abort = () => {
      close();
      resolve(null);
    };
    worker.onmessage = ({ data }) => {
      close();
      resolve(data);
    };
    worker.onerror = () => {
      close();
      reject(Error("subtitle-autosync-worker-failed"));
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      worker.postMessage({
        reference,
        target: target.map(({ start, end }) => ({ start, end }))
      });
    } catch (error) {
      close();
      reject(error);
    }
  });
}
