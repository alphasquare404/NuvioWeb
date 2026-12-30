import test from "node:test";
import assert from "node:assert/strict";
import {
  hydrateEpisodeDownload,
  isSharedSeriesEpisode,
  mergeSeriesPackage,
  seriesPackageFromDownload,
  seriesPackageHasContent,
  sharedSeriesArtworkFileName,
  stripSeriesFromEpisode
} from "./offlineSeriesPackage.js";

function episodeRecord(overrides = {}) {
  return {
    downloadId: "episode-1",
    contentType: "episode",
    seriesId: "series-1",
    seriesPackageId: "series-1",
    title: "Episode One",
    seriesTitle: "The Series",
    description: "Series overview",
    year: "2008",
    genres: ["Drama"],
    runtimeMinutes: 43,
    backdrop: "https://images.example/series-backdrop.jpg",
    localSeriesPosterFile: "old-series-poster.image",
    localBackdropFile: "old-backdrop.image",
    localLogoFile: "old-logo.image",
    localPosterFile: "still.image",
    displaySnapshot: {
      title: "The Series",
      overview: "Series overview",
      year: "2008–2015",
      yearRange: "2008–2015",
      genres: ["Drama"],
      runtimeMinutes: 43,
      poster: "https://images.example/series-poster.jpg",
      backdrop: "https://images.example/series-backdrop.jpg",
      logo: "https://images.example/series-logo.png",
      episode: {
        title: "Episode One",
        overview: "Episode overview",
        runtimeMinutes: 44,
        still: "https://images.example/still.jpg"
      }
    },
    ...overrides
  };
}

test("textless series art round-trips once while the episode retains its still", () => {
  const original = episodeRecord();
  original.displaySnapshot.textlessPoster = "https://images.example/plate.jpg";
  original.localTextlessPosterFile = "series-plate.image";
  const series = seriesPackageFromDownload(original);
  const stored = stripSeriesFromEpisode(original);
  assert.equal(stored.displaySnapshot.textlessPoster, undefined);
  assert.equal(stored.localTextlessPosterFile, undefined);
  assert.equal(stored.localPosterFile, "still.image");
  const hydrated = hydrateEpisodeDownload(stored, series);
  assert.equal(hydrated.displaySnapshot.textlessPoster, original.displaySnapshot.textlessPoster);
  assert.equal(hydrated.localTextlessPosterFile, "series-plate.image");
  assert.equal(hydrated.localSeriesPosterFile, "old-series-poster.image");
});

test("series metadata and artwork are extracted from the first episode record", () => {
  const series = seriesPackageFromDownload(episodeRecord());

  assert.equal(series.seriesId, "series-1");
  assert.equal(series.title, "The Series");
  assert.equal(series.releaseYear, "2008");
  assert.equal(series.year, "2008–2015");
  assert.equal(series.poster, "https://images.example/series-poster.jpg");
  assert.equal(series.localSeriesPosterFile, "old-series-poster.image");
  assert.equal(series.localBackdropFile, "old-backdrop.image");
  assert.equal(series.localLogoFile, "old-logo.image");
});

test("episode storage drops duplicated series fields but keeps the episode snapshot", () => {
  const original = episodeRecord();
  const stored = stripSeriesFromEpisode(original);

  assert.equal(stored.seriesPackageId, "series-1");
  assert.equal(stored.title, "Episode One");
  assert.equal(stored.localPosterFile, "still.image");
  assert.equal(stored.seriesTitle, undefined);
  assert.equal(stored.description, undefined);
  assert.equal(stored.backdrop, undefined);
  assert.equal(stored.localSeriesPosterFile, undefined);
  assert.deepEqual(stored.displaySnapshot, {
    episode: {
      title: "Episode One",
      overview: "Episode overview",
      runtimeMinutes: 44,
      still: "https://images.example/still.jpg"
    }
  });
});

test("a stripped episode has no series payload to write back", () => {
  const stored = stripSeriesFromEpisode(episodeRecord());
  const incoming = seriesPackageFromDownload(stored);
  assert.equal(incoming.runtimeMinutes, 0);
  assert.equal(seriesPackageHasContent(incoming), false);
});

test("hydration restores the series fields and both artwork shapes for old readers", () => {
  const original = episodeRecord();
  const series = seriesPackageFromDownload(original);
  const stored = stripSeriesFromEpisode(original);
  const hydrated = hydrateEpisodeDownload(stored, series);

  assert.equal(hydrated.title, "Episode One");
  assert.equal(hydrated.seriesTitle, "The Series");
  assert.equal(hydrated.description, "Series overview");
  assert.equal(hydrated.year, "2008");
  assert.equal(hydrated.backdrop, "https://images.example/series-backdrop.jpg");
  assert.equal(hydrated.localSeriesPosterFile, "old-series-poster.image");
  assert.equal(hydrated.localPosterFile, "still.image");
  assert.equal(hydrated.displaySnapshot.title, "The Series");
  assert.equal(hydrated.displaySnapshot.yearRange, "2008–2015");
  assert.equal(hydrated.displaySnapshot.episode.title, "Episode One");
});

test("legacy episode records without a series package are left untouched", () => {
  const legacy = episodeRecord({ seriesPackageId: undefined });
  assert.equal(isSharedSeriesEpisode(legacy), false);
  assert.equal(seriesPackageFromDownload(legacy), null);
  assert.equal(stripSeriesFromEpisode(legacy), legacy);
  assert.equal(hydrateEpisodeDownload(legacy, null), legacy);
});

test("an episode record with no series runtime cannot erase the saved runtime", () => {
  const existing = {
    seriesId: "series-1",
    title: "The Series",
    runtimeMinutes: 45
  };
  const merged = mergeSeriesPackage(existing, {
    seriesId: "series-1",
    title: "",
    runtimeMinutes: 0
  });

  assert.equal(merged.title, "The Series");
  assert.equal(merged.runtimeMinutes, 45);
});

test("series metadata already enriched is not downgraded by a later episode", () => {
  const existing = mergeSeriesPackage(null, {
    seriesId: "series-1",
    title: "The Series",
    overview: "Rich overview",
    backdrop: "https://images.example/rich-backdrop.jpg",
    localBackdropFile: "rich-backdrop.image",
    metadataEnriched: true
  });
  const merged = mergeSeriesPackage(existing, {
    seriesId: "series-1",
    title: "The Series",
    overview: "Shorter overview",
    backdrop: "https://images.example/plain-backdrop.jpg",
    localBackdropFile: "new-backdrop.image",
    logo: "https://images.example/new-logo.png"
  });

  assert.equal(merged.overview, "Rich overview");
  assert.equal(merged.backdrop, "https://images.example/rich-backdrop.jpg");
  assert.equal(merged.localBackdropFile, "new-backdrop.image");
  assert.equal(merged.logo, "https://images.example/new-logo.png");
  assert.equal(merged.metadataEnriched, true);
});

test("the three series images are shared by URL while the episode still is not", () => {
  const first = {
    downloadId: "episode-a",
    contentType: "episode",
    seriesId: "series-1",
    seriesPackageId: "series-1"
  };
  const second = {
    ...first,
    downloadId: "episode-b"
  };

  for (const kind of ["backdrop", "series-poster", "logo"]) {
    assert.equal(
      sharedSeriesArtworkFileName(first, kind, "https://images.example/shared.jpg"),
      sharedSeriesArtworkFileName(second, kind, "https://images.example/shared.jpg")
    );
  }
  assert.notEqual(
    sharedSeriesArtworkFileName(first, "poster", "https://images.example/still-a.jpg"),
    sharedSeriesArtworkFileName(second, "poster", "https://images.example/still-b.jpg")
  );
});
