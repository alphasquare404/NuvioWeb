import test from "node:test";
import assert from "node:assert/strict";
import {
  mediaServerCollectionContext,
  mediaServerCollectionRoute,
  mediaServerCollectionRouteFromNode
} from "./mediaServerCollectionRoute.js";

const serverId = "media:jellyfin:https://fixture.test:person";
const boxSetId = "box-set-1";

function serverItemId() {
  return `server:${encodeURIComponent(serverId)}:${encodeURIComponent(boxSetId)}`;
}

test("a media-server BoxSet card opens a collection folder route, not Detail", () => {
  const route = mediaServerCollectionRoute({
    itemType: "collection",
    itemId: serverItemId(),
    title: "Holiday Films",
    poster: "https://fixture.test/poster",
    backdrop: "https://fixture.test/backdrop",
    logo: "https://fixture.test/logo"
  });
  assert.ok(route);
  assert.equal(route.collectionTitle, "Holiday Films");
  assert.equal(route.collectionId, `media-server-collection:${serverId}:${boxSetId}`);
  assert.equal(route.folderId, boxSetId);
  assert.deepEqual(route.serverCollection, {
    serverId,
    boxSetId,
    title: "Holiday Films",
    poster: "https://fixture.test/poster",
    backdrop: "https://fixture.test/backdrop",
    logo: "https://fixture.test/logo"
  });
});

test("only a server BoxSet is redirected; ordinary titles and local collections are not", () => {
  assert.equal(
    mediaServerCollectionRoute({
      itemType: "movie",
      itemId: serverItemId(),
      title: "A Movie"
    }),
    null
  );
  assert.equal(
    mediaServerCollectionRoute({
      itemType: "collection",
      itemId: "local-collection",
      title: "My Collection"
    }),
    null
  );
});

test("a BoxSet folder context uses the server watcher source in the regular folder shape", () => {
  const route = mediaServerCollectionRoute({
    itemType: "collection",
    itemId: serverItemId(),
    title: "Holiday Films",
    poster: "poster.jpg",
    backdrop: "backdrop.jpg",
    logo: "logo.png"
  });
  const context = mediaServerCollectionContext(route);
  assert.ok(context);
  assert.equal(context.collection.title, "Holiday Films");
  assert.equal(context.collection.showAllTab, false);
  assert.equal(context.collection.viewMode, "TABBED_GRID");
  assert.equal(context.collection.folders.length, 1);
  const [folder] = context.collection.folders;
  assert.equal(context.folder, folder);
  assert.equal(folder.title, "Holiday Films");
  assert.equal(folder.coverImageUrl, "poster.jpg");
  assert.equal(folder.heroBackdropUrl, "backdrop.jpg");
  assert.equal(folder.titleLogoUrl, "logo.png");
  assert.equal(folder.sources.length, 1);
  assert.equal(folder.sources[0].provider, "server");
  assert.equal(folder.sources[0].serverId, serverId);
  assert.equal(folder.sources[0].boxSetId, boxSetId);
  assert.equal(folder.sources[0].catalogName, "Holiday Films");
  assert.equal(mediaServerCollectionContext({}), null);
});

test("the route helper reads the same card dataset the browser screens use", () => {
  const route = mediaServerCollectionRouteFromNode({
    dataset: {
      itemId: serverItemId(),
      itemType: "collection",
      itemTitle: "Holiday Films",
      posterSrc: "poster.jpg",
      backdropSrc: "backdrop.jpg",
      logoSrc: "logo.png"
    }
  });
  assert.equal(route?.serverCollection?.title, "Holiday Films");
  assert.equal(route?.serverCollection?.boxSetId, boxSetId);
});
