import {
  hasWatchProgressStarted,
  isWatchProgressCompleted,
  isWatchProgressInProgress
} from "../../domain/model/watchProgress.js";
import { watchedItemIdentityValues, watchedItemsShareIdentity } from "./watchedIdentity.js";

export function isSeriesType(type) {
  const normalized = String(type || "").toLowerCase();
  return normalized === "series" || normalized === "tv";
}

export function episodeNumbers(item = {}) {
  if (item?.season == null || item?.episode == null) return null;
  const season = Number(item.season);
  const episode = Number(item.episode);
  return Number.isFinite(season) && Number.isFinite(episode) && episode > 0
    ? { season, episode }
    : null;
}

export function episodeAtOrAfter(candidate, target) {
  const left = episodeNumbers(candidate);
  const right = episodeNumbers(target);
  return Boolean(
    left &&
    right &&
    (left.season > right.season || (left.season === right.season && left.episode >= right.episode))
  );
}

export function shouldTreatAsInProgressForContinueWatching(item = {}) {
  if (isWatchProgressInProgress(item)) {
    return true;
  }
  if (isWatchProgressCompleted(item)) {
    return false;
  }
  return hasWatchProgressStarted(item);
}

/**
 * Collapses a merged progress list down to one card per title.
 *
 * Continue Watching combines local playback rows with the selected tracker's
 * own records, and the two sides are free to identify the same title
 * differently: SIMKL may return `mal:1234` where the addon that played it used
 * `tt0903747`. Matching on identity sets rather than the raw contentId is what
 * keeps those from becoming two cards.
 *
 * Films and series are deduplicated separately so a movie can never collapse
 * into a show that happens to share an id in some provider's namespace.
 */
export function deduplicateContinueWatchingItems(
  items = [],
  { nextUpFromFurthestEpisode = true } = {}
) {
  const nonSeriesItems = [];
  const latestSeriesItems = [];
  const seenSeriesIdentities = new Set();
  const seenNonSeriesIdentities = new Set();

  const input = Array.isArray(items) ? items : [];
  const resumes = nextUpFromFurthestEpisode
    ? input.filter(
        (item) =>
          isSeriesType(item?.contentType) && shouldTreatAsInProgressForContinueWatching(item)
      )
    : [];
  input
    .filter((item) => {
      if (!isSeriesType(item?.contentType) || !isWatchProgressCompleted(item)) return true;
      if (!episodeNumbers(item)) return true;
      return !resumes.some((resume) => {
        return (
          episodeNumbers(resume) &&
          !episodeAtOrAfter(item, resume) &&
          Number(resume.updatedAt || 0) < Number(item.updatedAt || 0) &&
          watchedItemsShareIdentity(resume, item)
        );
      });
    })
    .sort((left, right) => Number(right.updatedAt || 0) - Number(left.updatedAt || 0))
    .forEach((item) => {
      const isSeries = isSeriesType(item?.contentType);
      const seenIdentities = isSeries ? seenSeriesIdentities : seenNonSeriesIdentities;
      const identities = Array.from(watchedItemIdentityValues(item));
      if (!identities.length || identities.some((identity) => seenIdentities.has(identity))) {
        return;
      }
      identities.forEach((identity) => seenIdentities.add(identity));
      // Eligibility is decided only after the newest record for a title has
      // won. Checking it first would drop a completed newest record and let an
      // older partial one resurface, putting a title you already finished back
      // into Continue Watching beside its real Next Up.
      if (shouldTreatAsInProgressForContinueWatching(item)) {
        (isSeries ? latestSeriesItems : nonSeriesItems).push(item);
      }
    });

  return [...nonSeriesItems, ...latestSeriesItems].sort(
    (left, right) => Number(right.updatedAt || 0) - Number(left.updatedAt || 0)
  );
}
