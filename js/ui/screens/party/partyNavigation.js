import { Router } from "../../navigation/router.js";
import { mediaKeyOf, partyStreamToEntry } from "../../../core/party/partyModels.js";

/**
 * Player params for a party's media. When the host shared a stream for that media,
 * it travels as the initial candidate so the guest does not have to pick a source
 * again. The backend only carries media identity; this is the local route shape.
 */
export function partyMediaParams(media, stream = null, resumePositionMs = 0) {
  if (!media) return null;
  const type = media.meta_type === "movie" ? "movie" : "series";
  // `itemId` must be the party's meta id: the player derives the party media key
  // from params.itemId, and the native clients key the party by meta_id. Using the
  // episode/video id here made the guest's local media key differ from the party,
  // so the sync tick ignored every host command (pause/seek) while still showing
  // the notice.
  const metaId = String(media.meta_id || media.video_id || "");
  const videoId = String(media.video_id || media.meta_id || "");
  const params = {
    itemId: metaId,
    itemType: type,
    videoId,
    season: type === "series" ? (media.season ?? null) : null,
    episode: type === "series" ? (media.episode ?? null) : null,
    itemTitle: media.title || "",
    playerTitle: media.title || "",
    episodeTitle: media.episode_title || "",
    playerSubtitle: media.episode_title || "",
    itemPoster: media.poster || "",
    itemBackground: media.background || ""
  };
  if (/^tt\d+$/i.test(metaId)) params.imdbId = metaId;
  const resumeSeconds = Math.max(0, Number(resumePositionMs) || 0) / 1000;
  if (resumeSeconds > 0) params.resumePositionMs = Math.round(resumeSeconds * 1000);
  if (stream && (!stream.media_key || stream.media_key === mediaKeyOf(media))) {
    const entry = partyStreamToEntry(stream);
    params.streamCandidates = [entry];
    params.preferredStreamId = entry.id;
    params.requestHeaders = entry.behaviorHints?.proxyHeaders?.request || null;
  }
  return params;
}

export function openPartyMedia(media, stream = null, resumePositionMs = 0) {
  const params = partyMediaParams(media, stream, resumePositionMs);
  if (!params) return Promise.resolve(false);
  // Without a shared source the guest still has to pick one. Opening the player
  // directly would leave it on "Opening player…" forever because no stream was
  // selected, so the party opens the source picker exactly like a normal play.
  const route = params.streamCandidates?.length ? "player" : "stream";
  return Router.navigate(route, params);
}
