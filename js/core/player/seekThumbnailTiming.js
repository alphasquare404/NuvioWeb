/**
 * The frame must belong to the second the label names, so the lookup timestamp is
 * the requested one. Snapping it to a coarse grid (it used to be every 5 s) showed
 * an older frame while the timestamp above it kept moving.
 */
export function thumbnailLookupSeconds(seconds) {
  const value = Number(seconds);
  return Number.isFinite(value) && value > 0 ? value : 0;
}
