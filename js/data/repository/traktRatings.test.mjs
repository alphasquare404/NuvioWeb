import assert from "node:assert/strict";
import test from "node:test";

const entries = new Map();
globalThis.localStorage = {
  getItem: (key) => (entries.has(key) ? entries.get(key) : null),
  setItem: (key, value) => entries.set(key, String(value)),
  removeItem: (key) => entries.delete(key),
  clear: () => entries.clear()
};
globalThis.window ||= {
  addEventListener() {},
  removeEventListener() {},
  location: { origin: "http://127.0.0.1:4174" }
};

const { TraktRatings } = await import("./traktRatings.js");
const { TraktAuthService } = await import("./traktAuthService.js");

function jsonResponse(body, { pageCount = 1 } = {}) {
  return {
    ok: true,
    status: 200,
    headers: {
      get: (name) =>
        String(name).toLowerCase() === "x-pagination-page-count" ? String(pageCount) : null
    },
    text: async () => JSON.stringify(body)
  };
}

test("Trakt ratings are read for movies, shows and episodes and written back", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalToken = TraktAuthService.getValidAccessToken;
  const posts = [];
  TraktAuthService.getValidAccessToken = async () => "token";
  globalThis.fetch = async (url, options = {}) => {
    if (options.method === "POST") {
      posts.push({ url: String(url), body: JSON.parse(options.body) });
      return jsonResponse(
        String(url).endsWith("/remove")
          ? { deleted: { movies: 1 }, not_found: {} }
          : { added: { movies: 1, shows: 1, episodes: 1 }, not_found: {} }
      );
    }
    if (String(url).includes("/sync/ratings/movies")) {
      return jsonResponse([
        { type: "movie", rating: 8, movie: { ids: { imdb: "tt1", tmdb: 10 } } }
      ]);
    }
    if (String(url).includes("/sync/ratings/shows")) {
      return jsonResponse([{ type: "show", rating: 7, show: { ids: { imdb: "tt2" } } }]);
    }
    return jsonResponse([
      {
        type: "episode",
        rating: 9,
        show: { ids: { imdb: "tt2" } },
        episode: { season: 2, number: 1 }
      }
    ]);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    TraktAuthService.getValidAccessToken = originalToken;
    TraktRatings.__resetForTests();
  });

  await TraktRatings.refresh();
  assert.equal(
    TraktRatings.userRating({ itemType: "movie", imdbId: "tt1" }),
    8,
    "movie rating is matched by IMDb id"
  );
  assert.equal(
    TraktRatings.userRating({ itemType: "movie", tmdbId: 10 }),
    8,
    "movie rating is matched by TMDB id"
  );
  assert.equal(TraktRatings.userRating({ itemType: "series", imdbId: "tt2" }), 7);
  assert.equal(
    TraktRatings.userRating({ itemType: "series", imdbId: "tt2", season: 2, episode: 1 }),
    9,
    "episode rating uses the episode's season/number"
  );

  assert.equal(await TraktRatings.rate({ itemType: "movie", imdbId: "tt1" }, 6), true);
  assert.deepEqual(posts[0].body, { movies: [{ ids: { imdb: "tt1" }, rating: 6 }] });
  assert.equal(await TraktRatings.rate({ itemType: "movie", imdbId: "tt1" }, null), true);
  assert.match(posts[1].url, /\/sync\/ratings\/remove$/);
  assert.deepEqual(posts[1].body, { movies: [{ ids: { imdb: "tt1" } }] });

  assert.equal(
    await TraktRatings.rate({ itemType: "series", imdbId: "tt2", season: 2, episode: 1 }, 10),
    true
  );
  assert.deepEqual(posts[2].body, {
    shows: [
      {
        ids: { imdb: "tt2" },
        seasons: [{ number: 2, episodes: [{ number: 1, rating: 10 }] }]
      }
    ]
  });

  assert.equal(TraktRatings.supportsRating({ itemType: "movie" }), false);
  assert.equal(
    TraktRatings.supportsRating({ itemType: "series", imdbId: "tt2", season: 2, episode: 1 }),
    true
  );
  assert.equal(TraktRatings.supportsRating({ itemType: "series", imdbId: "tt2" }), true);
});
