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

const { decodeMdbRatings, MdbListRatings, mdbRatingPayload } = await import("./mdbListRatings.js");

test("MDBList ratings decode movie, show and episode rows and skip unreadable rows", () => {
  const records = decodeMdbRatings({
    movies: [
      {
        rating: 8,
        movie: { ids: { imdb: "tt0111161", tmdb: 278 }, title: "Shawshank" }
      }
    ],
    shows: [{ rating_precise: 7.5, show: { ids: { tmdb: 1399 } } }],
    seasons: [{ rating: 6, season: { number: 2 }, show: { ids: { tmdb: 1399 } } }],
    episodes: [
      {
        rating: 9,
        episode: { season: 1, number: 3, ids: { tmdb: 63058 } },
        show: { ids: { tmdb: 1399 } }
      },
      {
        rating: 11,
        episode: { season: 1, number: 4 },
        show: { ids: { tmdb: 1399 } }
      },
      { rating: 5, episode: { season: 1, number: 5 } }
    ]
  });
  assert.deepEqual(
    records.map((row) => [row.type, row.rating, row.season, row.episode]),
    [
      ["movie", 8, null, null],
      ["show", 7.5, null, null],
      ["episode", 9, 1, 3]
    ]
  );
});

test("MDBList rating payload follows the movie/show/episode buckets", () => {
  const ids = { imdb: "tt1", tmdb: 10 };
  assert.deepEqual(mdbRatingPayload({ type: "movie", ids }, 8), {
    movies: [{ ids, rating: 8 }]
  });
  assert.deepEqual(mdbRatingPayload({ type: "show", ids }, null), {
    shows: [{ ids }]
  });
  assert.deepEqual(mdbRatingPayload({ type: "episode", ids, season: 1, episode: 2 }, 6), {
    shows: [
      {
        ids,
        seasons: [{ number: 1, episodes: [{ number: 2, rating: 6 }] }]
      }
    ]
  });
});

test("MDBList supports titles with a shared id and complete episode numbering", () => {
  assert.equal(MdbListRatings.supportsRating({ itemType: "movie", imdbId: "tt1" }), true);
  assert.equal(MdbListRatings.supportsRating({ itemType: "movie" }), false);
  assert.equal(
    MdbListRatings.supportsRating({ itemType: "series", imdbId: "tt1", season: 1, episode: 2 }),
    true
  );
  assert.equal(MdbListRatings.supportsRating({ itemType: "series", imdbId: "tt1" }), true);
  assert.equal(
    MdbListRatings.supportsRating({ itemType: "series", imdbId: "tt1", season: 1, episode: 0 }),
    false
  );
});
