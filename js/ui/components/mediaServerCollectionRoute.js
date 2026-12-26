import { mediaTitleRef } from "../../core/media/mediaConnections.js";

// A Jellyfin/Emby BoxSet is a collection, not a title. Opening it on Detail
// showed an empty movie page; send those cards through the same folder screen
// as the user's own collections.
export function mediaServerCollectionRoute(item = {}) {
  const itemType = String(item.itemType || item.type || "")
    .trim()
    .toLowerCase();
  if (itemType !== "collection") return null;
  const itemId = String(item.itemId || item.id || "").trim();
  const ref = mediaTitleRef(itemId);
  if (!ref) return null;
  const title = String(item.title || item.name || "Collection").trim() || "Collection";
  return {
    collectionId: `media-server-collection:${ref.connectionId}:${ref.itemId}`,
    folderId: ref.itemId,
    collectionTitle: title,
    serverCollection: {
      serverId: ref.connectionId,
      boxSetId: ref.itemId,
      title,
      poster: String(item.poster || item.posterSrc || "").trim(),
      backdrop: String(item.backdrop || item.backdropSrc || item.background || "").trim(),
      logo: String(item.logo || item.logoSrc || "").trim()
    }
  };
}

// Folder Detail normally resolves a collection from CollectionsStore. A BoxSet
// is not stored there, so build the same transient shape from the card's route
// data and let one server-backed source feed it.
export function mediaServerCollectionContext(params = {}) {
  const remote = params?.serverCollection;
  if (!remote?.serverId || !remote?.boxSetId) return null;
  const title =
    String(remote.title || params.collectionTitle || "Collection").trim() || "Collection";
  const collectionId = String(
    params.collectionId || `media-server-collection:${remote.serverId}:${remote.boxSetId}`
  );
  const folderId = String(params.folderId || remote.boxSetId);
  const folder = {
    id: folderId,
    title,
    coverImageUrl: String(remote.poster || "").trim(),
    heroBackdropUrl: String(remote.backdrop || "").trim(),
    titleLogoUrl: String(remote.logo || "").trim(),
    sources: [
      {
        provider: "server",
        serverId: String(remote.serverId),
        boxSetId: String(remote.boxSetId),
        title,
        catalogName: title,
        type: "movie",
        addonId: String(remote.serverId),
        addonName: title,
        addonBaseUrl: `nuvio-server://${encodeURIComponent(String(remote.serverId))}`
      }
    ]
  };
  return {
    collection: {
      id: collectionId,
      title,
      backdropImageUrl: String(remote.backdrop || "").trim(),
      showAllTab: false,
      viewMode: "TABBED_GRID",
      folders: [folder]
    },
    folder
  };
}

export function mediaServerCollectionRouteFromNode(node) {
  return mediaServerCollectionRoute({
    itemId: node?.dataset?.itemId,
    itemType: node?.dataset?.itemType,
    title: node?.dataset?.itemTitle,
    poster: node?.dataset?.posterSrc,
    backdrop: node?.dataset?.backdropSrc,
    logo: node?.dataset?.logoSrc
  });
}
