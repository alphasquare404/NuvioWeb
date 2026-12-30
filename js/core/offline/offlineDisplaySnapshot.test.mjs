import test from "node:test";
import assert from "node:assert/strict";
import {
  applyOfflineDetailArtwork,
  applyOfflineDisplaySnapshot,
  createOfflineDisplaySnapshot,
  mergeOfflineDisplaySnapshot,
  retainOfflineDetailArtwork
} from "./offlineDisplaySnapshot.js";

test("normalized Series Detail metadata produces a canonical offline display snapshot", () => {
  const snapshot = createOfflineDisplaySnapshot({
    name: "The Mentalist",
    description: "Overview",
    releaseInfo: "2008–2015",
    genres: ["Drama", "Crime"],
    writers: ["Bruno Heller"],
    imdbRating: 8.2,
    runtime: 43,
    country: "US",
    language: "English",
    poster: "https://images.example/poster.jpg",
    background: "https://images.example/backdrop.jpg",
    episode: {
      title: "Red John's Friends",
      overview: "Episode overview",
      runtimeMinutes: 44,
      thumbnail: "https://images.example/still.jpg"
    }
  });
  assert.equal(snapshot.overview, "Overview");
  assert.equal(snapshot.runtimeMinutes, 43);
  assert.equal(snapshot.episode.still, "https://images.example/still.jpg");
  assert.deepEqual(snapshot.genres, ["Drama", "Crime"]);
});

test("remote empty fields do not erase useful local display fields or episode still", () => {
  const local = createOfflineDisplaySnapshot({
    description: "Saved overview",
    genres: ["Drama"],
    runtime: 43,
    episode: { thumbnail: "still.jpg" }
  });
  const merged = mergeOfflineDisplaySnapshot(local, {
    overview: "",
    genres: [],
    episode: { still: "" }
  });
  assert.equal(merged.overview, "Saved overview");
  assert.deepEqual(merged.genres, ["Drama"]);
  assert.equal(merged.episode.still, "still.jpg");
  assert.equal(
    applyOfflineDisplaySnapshot({ name: "Title" }, merged).description,
    "Saved overview"
  );
});

test("offline, the snapshot does not hand back a logo that cannot be fetched", () => {
  // The remembered logo is a remote URL. With no connection it drew a broken
  // image box above the title -- worse than the plain text it replaced.
  const snapshot = { logo: "https://images.example/logo.png", title: "The Wire" };

  const online = applyOfflineDisplaySnapshot({ logo: null }, snapshot);
  assert.equal(online.logo, "https://images.example/logo.png");

  const offline = applyOfflineDisplaySnapshot({ logo: null }, snapshot, {
    allowRemoteArtwork: false
  });
  assert.equal(offline.logo, null);

  // A logo already resolved to a local copy survives either way.
  const local = applyOfflineDisplaySnapshot({ logo: "blob:local-logo" }, snapshot, {
    allowRemoteArtwork: false
  });
  assert.equal(local.logo, "blob:local-logo");
});

test("offline detail artwork fills both hero shapes from the downloaded files", () => {
  const artwork = {
    poster: "blob:local-poster",
    backdrop: "blob:local-backdrop",
    logo: "blob:local-logo"
  };
  const meta = applyOfflineDetailArtwork(
    {
      poster: "https://image.tmdb.org/poster.jpg",
      background: "https://image.tmdb.org/backdrop.jpg",
      textlessPoster: "https://image.tmdb.org/plate.jpg",
      textlessBackdrop: "https://image.tmdb.org/wide.jpg",
      landscapePoster: "https://image.tmdb.org/landscape.jpg",
      logo: "https://image.tmdb.org/logo.png"
    },
    artwork,
    { offline: true }
  );

  assert.equal(meta.poster, artwork.poster);
  assert.equal(meta.background, artwork.backdrop);
  assert.equal(meta.textlessPoster, artwork.poster);
  assert.equal(meta.textlessBackdrop, artwork.backdrop);
  assert.equal(meta.landscapePoster, null);
  assert.equal(meta.logo, artwork.logo);
  assert.equal(meta.offlineArtwork, true);
});

test("offline detail artwork clears remote hero URLs when nothing was cached", () => {
  const meta = applyOfflineDetailArtwork(
    {
      poster: "https://image.tmdb.org/poster.jpg",
      background: "https://image.tmdb.org/backdrop.jpg",
      textlessPoster: "https://image.tmdb.org/plate.jpg",
      textlessBackdrop: "https://image.tmdb.org/wide.jpg",
      logo: "https://image.tmdb.org/logo.png"
    },
    {},
    { offline: true }
  );

  assert.equal(meta.poster, null);
  assert.equal(meta.background, null);
  assert.equal(meta.logo, null);
  assert.equal(meta.textlessPoster, null);
  assert.equal(meta.textlessBackdrop, null);
  assert.equal(meta.offlineArtwork, true);
});

test("late enrichment cannot replace downloaded hero artwork", () => {
  const localMeta = applyOfflineDetailArtwork(
    {},
    {
      poster: "blob:local-poster",
      backdrop: "blob:local-backdrop",
      logo: "blob:local-logo"
    },
    { offline: true }
  );
  const enriched = {
    name: "Remote title",
    poster: "https://image.tmdb.org/poster.jpg",
    background: "https://image.tmdb.org/backdrop.jpg",
    logo: "https://image.tmdb.org/logo.png",
    textlessPoster: "https://image.tmdb.org/plate.jpg",
    textlessBackdrop: "https://image.tmdb.org/wide.jpg",
    offlineArtwork: false
  };

  const kept = retainOfflineDetailArtwork(enriched, localMeta);
  assert.equal(kept.name, "Remote title");
  assert.equal(kept.poster, "blob:local-poster");
  assert.equal(kept.background, "blob:local-backdrop");
  assert.equal(kept.logo, "blob:local-logo");
  assert.equal(kept.textlessPoster, "blob:local-poster");
  assert.equal(kept.textlessBackdrop, "blob:local-backdrop");
  assert.equal(kept.offlineArtwork, true);
});

test("a local textless plate is preferred only for the detail portrait", () => {
  const meta = applyOfflineDetailArtwork(
    {},
    {
      poster: "blob:poster",
      textlessPoster: "blob:plate",
      backdrop: "blob:backdrop"
    },
    { offline: true }
  );
  assert.equal(meta.poster, "blob:poster");
  assert.equal(meta.textlessPoster, "blob:plate");
  assert.equal(meta.background, "blob:backdrop");
  assert.equal(
    applyOfflineDetailArtwork({}, { poster: "blob:poster" }, { offline: true }).textlessPoster,
    "blob:poster"
  );
});
