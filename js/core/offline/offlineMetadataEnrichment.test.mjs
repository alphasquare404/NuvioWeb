import test from "node:test";
import assert from "node:assert/strict";
import {
  createOfflineMetadataEnricher,
  fetchOfflineDisplaySnapshot
} from "./offlineMetadataEnrichment.js";

test("movie downloads fetch metadata without a Detail screen", async () => {
  let requested;
  const snapshot = await fetchOfflineDisplaySnapshot(
    { contentType: "movie", mediaId: "tt1" },
    {
      settings: { enabled: false },
      repository: {
        getMetaFromAllAddons: async (...args) => {
          requested = args;
          return {
            status: "success",
            data: {
              name: "Movie",
              description: "Story",
              poster: "poster",
              background: "backdrop",
              logo: "logo"
            }
          };
        }
      }
    }
  );
  assert.deepEqual(requested, ["movie", "tt1"]);
  assert.equal(snapshot.overview, "Story");
  assert.equal(snapshot.logo, "logo");
  assert.equal(snapshot.episode, null);
});

test("episode downloads enrich only their own season and select the correct episode", async () => {
  let seasons;
  const snapshot = await fetchOfflineDisplaySnapshot(
    { contentType: "episode", seriesId: "tt2", seasonNumber: 2, episodeNumber: 3 },
    {
      settings: {
        enabled: true,
        useEpisodes: true,
        useArtwork: true,
        useBasicInfo: true,
        useDetails: true,
        useReleaseDates: true,
        language: "id-ID"
      },
      repository: {
        getMetaFromAllAddons: async () => ({
          status: "success",
          data: {
            name: "Series",
            videos: [
              { season: 1, episode: 3, title: "Wrong" },
              { season: 2, episode: 3, title: "Original" }
            ]
          }
        })
      },
      tmdb: { ensureTmdbId: async () => "123" },
      metadata: {
        fetchEnrichment: async () => ({
          poster: "series-poster",
          textlessPoster: "series-plate",
          backdrop: "series-backdrop",
          logo: "logo",
          runtime: "43 min"
        }),
        fetchEpisodeEnrichment: async (options) => {
          seasons = options.seasonNumbers;
          return new Map([
            [
              "2:3",
              {
                title: "Localized episode",
                overview: "Episode story",
                thumbnail: "still",
                runtime: 44,
                airDate: "2026-01-01"
              }
            ]
          ]);
        }
      }
    }
  );
  assert.deepEqual(seasons, [2]);
  assert.equal(snapshot.poster, "series-poster");
  assert.equal(snapshot.textlessPoster, "series-plate");
  assert.equal(snapshot.runtimeMinutes, 43);
  assert.equal(snapshot.episode.title, "Localized episode");
  assert.equal(snapshot.episode.still, "still");
  assert.equal(snapshot.episode.released, "2026-01-01");
});

test("an older enriched series without a plate can discover it when artwork is enabled", async () => {
  const snapshot = await fetchOfflineDisplaySnapshot(
    {
      contentType: "episode",
      seriesId: "tt2",
      seriesPackageId: "series-1",
      seasonNumber: 1,
      episodeNumber: 2,
      displaySnapshot: { episode: { title: "Episode Two" } }
    },
    {
      settings: { enabled: true, useArtwork: true },
      readSeries: async () => ({ metadataEnriched: true, title: "Series" }),
      repository: {
        getMetaFromAllAddons: async () => ({ status: "success", data: { name: "Series" } })
      },
      tmdb: { ensureTmdbId: async () => "123" },
      metadata: { fetchEnrichment: async () => ({ poster: "poster", textlessPoster: "plate" }) }
    }
  );
  assert.equal(snapshot.poster, "poster");
  assert.equal(snapshot.textlessPoster, "plate");
});

test("a series already checked for textless artwork reuses its no-plate result", async () => {
  let fetches = 0;
  const snapshot = await fetchOfflineDisplaySnapshot(
    {
      contentType: "episode",
      seriesId: "tt2",
      seriesPackageId: "series-1",
      displaySnapshot: { episode: { title: "Episode Two" } }
    },
    {
      settings: { enabled: true, useArtwork: true },
      readSeries: async () => ({
        metadataEnriched: true,
        textlessPosterChecked: true,
        title: "Series"
      }),
      repository: {
        getMetaFromAllAddons: async () => {
          fetches++;
          return null;
        }
      }
    }
  );
  assert.equal(fetches, 0);
  assert.equal(snapshot.textlessPosterChecked, true);
});

test("a later episode reuses enriched series metadata instead of fetching it again", async () => {
  let fetches = 0;
  const snapshot = await fetchOfflineDisplaySnapshot(
    {
      contentType: "episode",
      seriesId: "series-1",
      seriesPackageId: "series-1",
      seasonNumber: 1,
      episodeNumber: 2,
      displaySnapshot: {
        episode: { title: "Episode Two", still: "still-two" }
      }
    },
    {
      settings: { enabled: true },
      readSeries: async () => ({
        metadataEnriched: true,
        title: "The Series",
        overview: "Series story",
        releaseYear: "2024",
        year: "2024",
        genres: ["Drama"],
        runtimeMinutes: 45,
        poster: "series-poster",
        backdrop: "series-backdrop",
        logo: "series-logo"
      }),
      repository: {
        getMetaFromAllAddons: async () => {
          fetches++;
          return { status: "success", data: { name: "Network series" } };
        }
      }
    }
  );

  assert.equal(fetches, 0);
  assert.equal(snapshot.title, "The Series");
  assert.equal(snapshot.overview, "Series story");
  assert.equal(snapshot.backdrop, "series-backdrop");
  assert.equal(snapshot.episode.title, "Episode Two");
});

test("metadata failure does not discard available addon metadata", async () => {
  const snapshot = await fetchOfflineDisplaySnapshot(
    { contentType: "movie", mediaId: "tt1" },
    {
      settings: { enabled: true },
      repository: {
        getMetaFromAllAddons: async () => ({ status: "success", data: { name: "Saved" } })
      },
      tmdb: {
        ensureTmdbId: async () => {
          throw new Error("offline");
        }
      }
    }
  );
  assert.equal(snapshot.title, "Saved");
});

test("background enrichment deduplicates a download and skips deleted media", async () => {
  const record = { downloadId: "d1", status: "completed" };
  let saves = 0,
    fetches = 0;
  const enrich = createOfflineMetadataEnricher({
    read: async () => record,
    update: async (_id, patch) => Object.assign(record, patch),
    fetchSnapshot: async () => {
      fetches++;
      return { title: "Movie" };
    },
    save: async () => {
      saves++;
    }
  });
  const first = enrich(record);
  assert.equal(enrich(record), first);
  assert.equal(await first, true);
  assert.equal(fetches, 1);
  assert.equal(saves, 1);
  assert.equal(record.offlineMetadataStatus, "completed");
  await enrich(record);
  assert.equal(fetches, 1);
  const deleted = createOfflineMetadataEnricher({
    read: async () => null,
    fetchSnapshot: async () => {
      throw Error("must not fetch");
    }
  });
  assert.equal(await deleted(record), false);
});

test("timed-out metadata releases the background queue and cannot save late results", async () => {
  const records = new Map(
    ["slow", "next"].map((id) => [id, { downloadId: id, status: "completed" }])
  );
  let release,
    saved = [];
  const enrich = createOfflineMetadataEnricher({
    timeoutMs: 5,
    read: async (id) => records.get(id),
    update: async (id, patch) => Object.assign(records.get(id), patch),
    fetchSnapshot: (record) =>
      record.downloadId === "slow"
        ? new Promise((resolve) => {
            release = resolve;
          })
        : Promise.resolve({ title: "Next" }),
    save: async (id) => saved.push(id)
  });
  const slow = enrich(records.get("slow"));
  const next = enrich(records.get("next"));
  assert.equal(await slow, false);
  assert.equal(await next, true);
  release({ title: "Late" });
  await Promise.resolve();
  assert.deepEqual(saved, ["next"]);
  assert.equal(records.get("slow").status, "completed");
  assert.equal(records.get("slow").offlineMetadataStatus, "partial");
});
