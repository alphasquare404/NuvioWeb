import { uniqueNonEmptyValues } from "./homeUtils.js";
import { capTmdbImageSize } from "../../../core/media/tmdbImageSize.js";

import { buildHeroBackdropSources } from "../../../core/media/heroArtworkSources.js";
export { buildHeroBackdropSources } from "../../../core/media/heroArtworkSources.js";

export const homeArtworkLoaded = "this.dataset.artworkState='ready';";
export const homeArtworkLoadingAttributes = `data-artwork-state="loading" onload="${homeArtworkLoaded}"`;

export function setHomeArtworkSource(image, source) {
  if (image.dataset.artworkState && image.getAttribute("src") !== source) {
    image.dataset.artworkState = "loading";
  }
  image.src = source;
}

export function syncHomeArtworkStates(container) {
  // A Home update can reuse an already decoded image with freshly rendered attributes.
  container.querySelectorAll('img[data-artwork-state="loading"][src]').forEach((image) => {
    if (image.complete) {
      image.dataset.artworkState = image.naturalWidth > 0 ? "ready" : "error";
    }
  });
}

export function encodeHeroBackdropFallbacks(sources = []) {
  return sources.map((source) => encodeURIComponent(source)).join("|");
}

export function buildImageFallbackErrorHandler() {
  // Inside a <picture>, a matching <source> wins over `src`, so a fallback
  // assigned to `src` would never be shown. Dropping the sources first hands
  // the choice back to the img, and the queue works as it always has.
  return (
    "var p=this.parentElement;if(p&&p.tagName==='PICTURE'){p.querySelectorAll('source').forEach(function(s){s.remove();});}" +
    "var q=(this.dataset.fallbackSrcs||'').split('|').filter(Boolean);var next=q.shift();if(next){this.dataset.fallbackSrcs=q.join('|');this.src=decodeURIComponent(next);return;}this.dataset.artworkState='error';this.removeAttribute('src');this.classList.add('placeholder');"
  );
}

/**
 * The same list for a screen taller than it is wide.
 *
 * A backdrop is composed for a wide frame; filling a phone held upright with
 * one means cropping away most of the picture. A poster is already that shape,
 * so upright screens start from the poster plate and only fall back to the
 * wide artwork when a title has none.
 *
 * @param {import("./homeTypes.js").HomeMediaSourceLike | null | undefined} item
 * @returns {string[]}
 */
export function buildHeroPortraitSources(item = null) {
  // The plate, or nothing. An ordinary poster has the title printed on it, and
  // the hero prints its own logo underneath -- two titles, one of them crooked.
  // Without a plate the wide artwork is the better answer, even cropped, so the
  // rest of this list is the landscape one unchanged.
  return uniqueNonEmptyValues([
    capTmdbImageSize(item?.textlessPoster, "heroPoster"),
    ...buildHeroBackdropSources(item)
  ]);
}
