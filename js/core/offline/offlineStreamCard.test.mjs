import test from "node:test";
import assert from "node:assert/strict";
import { createOfflineStreamCardSnapshot } from "./offlineStreamCard.js";

test("download card snapshots keep the display fields the online card renders", () => {
  const snapshot = createOfflineStreamCardSnapshot({
    id: "source-1",
    name: "Movie.2024.2160p.HDR.mkv",
    title: "Movie 2024",
    description: "2160p HDR\nDolby Vision",
    quality: "2160p",
    qualityValue: 2160,
    addonId: "addon-1",
    addonName: "Example Addon",
    addonLogo: "https://addon.example/logo.png",
    sourceType: "debrid",
    url: "https://cdn.example/Movie.2024.2160p.HDR.mkv?token=secret",
    behaviorHints: {
      filename: "Movie.2024.2160p.HDR.mkv",
      videoSize: 21474836480,
      bingeGroup: "group-a"
    },
    streamPresentation: {
      resolution: "2160p",
      quality: "BluRay",
      encode: "HEVC",
      visualTags: ["DV", "HDR10"],
      audioTags: ["DTS-HD"],
      audioChannels: ["7.1"],
      languages: ["en"]
    },
    clientResolve: {
      filename: "Movie.2024.2160p.HDR.mkv",
      torrentName: "Movie.2024",
      type: "debrid",
      service: "torbox",
      isCached: true
    },
    raw: {
      parsed: {
        rawTitle: "Movie 2024 2160p HDR",
        resolution: "2160p",
        codec: "hevc",
        audio: ["dts"],
        channels: ["7.1"],
        hdr: ["dv"]
      }
    }
  });

  assert.equal(snapshot.id, "source-1");
  assert.equal(snapshot.name, "Movie.2024.2160p.HDR.mkv");
  assert.equal(snapshot.title, "Movie 2024");
  assert.equal(snapshot.description, "2160p HDR\nDolby Vision");
  assert.equal(snapshot.quality, "2160p");
  assert.equal(snapshot.qualityValue, 2160);
  assert.equal(snapshot.addonName, "Example Addon");
  assert.equal(snapshot.addonLogo, "https://addon.example/logo.png");
  assert.equal(snapshot.sourceType, "debrid");
  assert.deepEqual(snapshot.behaviorHints, {
    filename: "Movie.2024.2160p.HDR.mkv",
    videoSize: 21474836480,
    bingeGroup: "group-a"
  });
  assert.deepEqual(snapshot.streamPresentation.visualTags, ["DV", "HDR10"]);
  assert.deepEqual(snapshot.streamPresentation.audioChannels, ["7.1"]);
  assert.equal(snapshot.clientResolve.torrentName, "Movie.2024");
  assert.equal(snapshot.clientResolve.isCached, true);
  assert.deepEqual(snapshot.raw.parsed.hdr, ["dv"]);
  assert.deepEqual(snapshot.raw.parsed.channels, ["7.1"]);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot);
});

test("download card snapshots never retain the playback URL or request secrets", () => {
  const snapshot = createOfflineStreamCardSnapshot({
    id: "source-secret",
    name: "Movie.2024.1080p.mkv",
    url: "https://cdn.example/Movie.2024.1080p.mkv?token=top-secret",
    externalUrl: "https://external.example/play?api_key=top-secret",
    behaviorHints: {
      proxyHeaders: {
        request: {
          Authorization: "Bearer top-secret",
          Cookie: "session=top-secret"
        }
      }
    },
    clientResolve: {
      infoHash: "hash-should-not-be-saved",
      sources: ["https://tracker.example/announce?passkey=top-secret"],
      filename: "Movie.2024.1080p.mkv"
    },
    streamOrigin: {
      kind: "mediaServer",
      addonName: "Jellyfin",
      addonBaseUrl: "https://jellyfin.example/?api_key=top-secret"
    },
    raw: {
      url: "https://raw.example/signed?token=top-secret",
      externalUrl: "https://raw.example/external?token=top-secret",
      clientResolve: {
        url: "https://raw.example/stream?token=top-secret",
        sources: ["https://tracker.example/announce?passkey=top-secret"]
      }
    }
  });

  const serialized = JSON.stringify(snapshot);
  assert.doesNotMatch(serialized, /top-secret/);
  assert.doesNotMatch(
    serialized,
    /cdn\.example|external\.example|raw\.example|tracker\.example|jellyfin\.example/
  );
  assert.doesNotMatch(serialized, /Authorization|Cookie|proxyHeaders|infoHash/);
  assert.equal(snapshot.clientResolve.filename, "Movie.2024.1080p.mkv");
  assert.equal(snapshot.streamOrigin.kind, "mediaServer");
  assert.equal(snapshot.streamOrigin.addonName, "Jellyfin");
  // The URL basename survives as plain text so the saved card still has the
  // same filename facts for its playback badge.
  assert.equal(snapshot.filename, "Movie.2024.1080p.mkv");
});

test("download card snapshots tolerate missing stream data", () => {
  const snapshot = createOfflineStreamCardSnapshot();
  assert.equal(snapshot.name, "");
  assert.equal(snapshot.addonName, "");
  assert.deepEqual(snapshot.behaviorHints, {});
  assert.deepEqual(snapshot.streamPresentation, {});
  assert.deepEqual(snapshot.raw.parsed, {});
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot);
});

test("download card snapshots freeze the badge presentation shown by the source card", () => {
  const snapshot = createOfflineStreamCardSnapshot(
    {
      id: "badge-source",
      name: "Movie.2024.2160p.HDR.mkv",
      addonName: "Example Addon",
      streamPresentation: { resolution: "2160p", quality: "BluRay" },
      raw: { parsed: { quality: "BluRay", hdr: ["DV"] } }
    },
    {
      badgeRules: {
        imports: [
          {
            sourceUrl: "https://badges.example/rules.json",
            isActive: true,
            filters: [
              {
                name: "4K",
                pattern: "\\b2160p\\b",
                imageURL: "https://badges.example/4k.png",
                tagColor: "#112233"
              },
              {
                name: "DV",
                pattern: "\\bDV\\b",
                imageURL: "https://badges.example/dv.png"
              }
            ]
          }
        ]
      },
      resolveBadgeImageUrl: (url) =>
        url === "https://badges.example/4k.png" ? "data:image/png;base64,4k" : url
    }
  );

  assert.deepEqual(
    snapshot.badges.map((badge) => badge.name),
    ["4K", "DV"]
  );
  assert.equal(snapshot.badges[0].imageURL, "data:image/png;base64,4k");
  assert.equal(snapshot.badges[0].tagColor, "#112233");
  assert.equal(snapshot.badges[1].imageURL, "https://badges.example/dv.png");
  assert.equal(snapshot.badgesFrozen, true);
});
