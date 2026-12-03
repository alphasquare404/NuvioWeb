export const SOURCE_CACHE_PAGE_BYTES = 1024 * 1024;
export const DEFAULT_SOURCE_PREFETCH_PAGES = 4;
const PLAYBACK_RESERVE_SECONDS = 2;

export function adaptivePrefetchPages({
  fileBytes,
  duration,
  transferBytesPerSecond,
  bufferedAheadS,
  playbackRate = 1
}) {
  if (!(fileBytes > 0 && duration > 0 && transferBytesPerSecond > 0 && playbackRate > 0))
    return DEFAULT_SOURCE_PREFETCH_PAGES;
  const sourceBytesPerSecond = (fileBytes / duration) * playbackRate;
  const desiredPages = Math.ceil(sourceBytesPerSecond / SOURCE_CACHE_PAGE_BYTES);
  const availableSeconds = Math.max(0, bufferedAheadS / playbackRate - PLAYBACK_RESERVE_SECONDS);
  const deliverablePages = Math.floor(
    (transferBytesPerSecond * availableSeconds) / SOURCE_CACHE_PAGE_BYTES
  );
  const pages = Math.min(desiredPages, deliverablePages);
  return Number.isFinite(pages)
    ? Math.max(DEFAULT_SOURCE_PREFETCH_PAGES, pages)
    : DEFAULT_SOURCE_PREFETCH_PAGES;
}
