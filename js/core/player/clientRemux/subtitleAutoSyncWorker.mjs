import { findAutoSyncTimeline } from "./subtitleAutoSyncEngine.mjs";

self.onmessage = ({ data: { reference, target } }) => {
  const match = findAutoSyncTimeline(reference, target);
  self.postMessage(
    match?.confident
      ? {
          scale: match.scale,
          offsetSeconds: match.interceptMs / 1000,
          maxShiftMs: match.maxShiftMs
        }
      : null
  );
};
