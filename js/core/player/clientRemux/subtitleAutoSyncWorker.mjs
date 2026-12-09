import { findAutoSyncTimeline } from "./subtitleAutoSyncEngine.mjs";

self.onmessage = ({ data: { reference, target } }) => {
  const match = findAutoSyncTimeline(reference, target);
  self.postMessage(
    match?.confident
      ? {
          scale: match.scale,
          offsetSeconds: match.interceptMs / 1000,
          maxShiftMs: match.maxShiftMs,
          // The start-up search compares candidates, so the match quality has to
          // cross the worker boundary too.
          activityScore: match.activityScore,
          targetCoverage: match.targetCoverage,
          referenceCoverage: match.referenceCoverage,
          averageMatchCost: match.averageMatchCost,
          coverageSegmentsPassed: match.coverageSegmentsPassed,
          matchedTargetCues: match.matchedTargetCues
        }
      : null
  );
};
