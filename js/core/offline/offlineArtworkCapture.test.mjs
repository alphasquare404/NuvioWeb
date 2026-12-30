import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { offlineArtworkNeedsCapture } from "./browserOfflineDownloads.js";

const image = (name) => `https://image.example.test/${name}.jpg`;

test("completed downloads missing any saved artwork are queued for capture", () => {
  const movie = {
    status: "completed",
    contentType: "movie",
    poster: image("poster"),
    backdrop: image("backdrop"),
    displaySnapshot: { poster: image("poster"), backdrop: image("backdrop"), logo: image("logo") }
  };
  assert.equal(offlineArtworkNeedsCapture(movie), true);
  assert.equal(offlineArtworkNeedsCapture({ ...movie, status: "downloading" }), false);
  assert.equal(offlineArtworkNeedsCapture({ status: "completed", contentType: "movie" }), false);
  assert.equal(
    offlineArtworkNeedsCapture({
      ...movie,
      localPosterFile: "poster.image",
      localBackdropFile: "backdrop.image",
      localLogoFile: "logo.image"
    }),
    false
  );
});

test("an episode needs its still, series poster, backdrop and logo", () => {
  const episode = {
    status: "completed",
    contentType: "episode",
    displaySnapshot: {
      poster: image("series-poster"),
      backdrop: image("backdrop"),
      logo: image("logo"),
      episode: { still: image("still") }
    }
  };
  assert.equal(offlineArtworkNeedsCapture(episode), true);
  const fullyCached = {
    ...episode,
    localPosterFile: "still.image",
    localSeriesPosterFile: "series-poster.image",
    localBackdropFile: "backdrop.image",
    localLogoFile: "logo.image"
  };
  assert.equal(offlineArtworkNeedsCapture(fullyCached), false);
  assert.equal(
    offlineArtworkNeedsCapture({
      ...fullyCached,
      localPosterFile: ""
    }),
    true
  );
});

test("a distinct textless plate is captured independently of ordinary artwork", () => {
  const download = {
    status: "completed",
    contentType: "episode",
    localPosterFile: "still.image",
    localSeriesPosterFile: "poster.image",
    localBackdropFile: "backdrop.image",
    localLogoFile: "logo.image",
    displaySnapshot: {
      poster: image("poster"),
      textlessPoster: image("plate"),
      episode: { still: image("still") }
    }
  };
  assert.equal(offlineArtworkNeedsCapture(download), true);
  assert.equal(
    offlineArtworkNeedsCapture({ ...download, localTextlessPosterFile: "plate.image" }),
    false
  );
  assert.equal(
    offlineArtworkNeedsCapture({
      ...download,
      displaySnapshot: { ...download.displaySnapshot, textlessPoster: image("poster") }
    }),
    false
  );
});

test("artwork fetch bypasses an image already cached without CORS approval", async () => {
  const source = await readFile(new URL("./browserOfflineDownloads.js", import.meta.url), "utf8");
  assert.match(source, /fetch\(url,\s*\{[^}]*cache:\s*"reload"[^}]*\}\)/s);
});

test("shared series artwork checks its cached file before fetching again", async () => {
  const source = await readFile(new URL("./browserOfflineDownloads.js", import.meta.url), "utf8");
  assert.match(source, /sharedSeriesArtworkFileName\(download,\s*kind,\s*url\)/);
  assert.match(source, /if \(await artworkFileExists\(fileName\)\) return fileName;/);
  assert.match(source, /const artworkFileJobs = new Map\(\);/);
});
