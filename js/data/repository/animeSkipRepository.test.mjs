import assert from "node:assert/strict";
import test from "node:test";
import { clearAnimeSkipCache, getAnimeSkipIntervals } from "./animeSkipRepository.js";

const okJson = (body) => ({ ok: true, status: 200, json: async () => body });
const enabled = (clientId = "client-id") => ({ enabled: true, clientId });

function stubFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return handler(String(url), options);
  };
  return { calls, fetchImpl };
}

test("the integration is silent when the profile has it off", async () => {
  clearAnimeSkipCache();
  const { calls, fetchImpl } = stubFetch(async () => okJson({ data: {} }));
  const intervals = await getAnimeSkipIntervals(
    { anilistId: "16498", episode: 1 },
    { fetchImpl, settings: { enabled: false, clientId: "client-id" } }
  );
  assert.deepEqual(intervals, []);
  assert.equal(calls.length, 0);
});

test("show ids are looked up by AniList id and the best community entry is chosen", async () => {
  clearAnimeSkipCache();
  const { calls, fetchImpl } = stubFetch(async (_url, options) => {
    const query = JSON.parse(options.body).query;
    if (query.includes("findShowsByExternalId"))
      return okJson({ data: { findShowsByExternalId: [{ id: "show-1" }] } });
    return okJson({
      data: {
        findEpisodesByShowId: [
          {
            season: 1,
            number: 1,
            baseDuration: 1400,
            timestamps: [{ at: 1370, type: { name: "Credits" } }]
          },
          {
            season: 1,
            number: 1,
            baseDuration: 1400,
            timestamps: [
              { at: 30, type: { name: "Intro" } },
              { at: 1370, type: { name: "Credits" } }
            ]
          }
        ]
      }
    });
  });
  const intervals = await getAnimeSkipIntervals(
    { anilistId: "16498", episode: 1, season: 1, durationSeconds: 1400 },
    { fetchImpl, settings: enabled() }
  );
  assert.deepEqual(intervals, [
    { startTime: 30, endTime: 1370, type: "op", provider: "animeskip" },
    { startTime: 1370, endTime: 1400, type: "ed", provider: "animeskip" }
  ]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.headers["X-Client-ID"], "client-id");
  assert.equal(calls[1].options.headers["X-Client-ID"], "client-id");
});

test("an open ending is clamped to the duration the player knows", async () => {
  clearAnimeSkipCache();
  const { fetchImpl } = stubFetch(async (_url, options) => {
    const query = JSON.parse(options.body).query;
    if (query.includes("findShowsByExternalId"))
      return okJson({ data: { findShowsByExternalId: [{ id: "show-2" }] } });
    return okJson({
      data: {
        findEpisodesByShowId: [
          {
            season: 1,
            number: 2,
            baseDuration: null,
            timestamps: [{ at: 1300, type: { name: "Credits" } }]
          }
        ]
      }
    });
  });
  const intervals = await getAnimeSkipIntervals(
    { anilistId: "16499", episode: 2, durationSeconds: 1500 },
    { fetchImpl, settings: enabled() }
  );
  assert.deepEqual(intervals, [
    { startTime: 1300, endTime: 1500, type: "ed", provider: "animeskip" }
  ]);
});

test("a profile without a client id still works and sends no credential header", async () => {
  clearAnimeSkipCache();
  const { calls, fetchImpl } = stubFetch(async (_url, options) => {
    const query = JSON.parse(options.body).query;
    if (query.includes("findShowsByExternalId"))
      return okJson({ data: { findShowsByExternalId: [] } });
    return okJson({ data: { findEpisodesByShowId: [] } });
  });
  assert.deepEqual(
    await getAnimeSkipIntervals(
      { anilistId: "16500", episode: 1 },
      { fetchImpl, settings: { enabled: true, clientId: "" } }
    ),
    []
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.headers["X-Client-ID"], undefined);
});
