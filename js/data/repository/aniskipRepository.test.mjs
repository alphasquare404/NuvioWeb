import assert from "node:assert/strict";
import test from "node:test";
import { clearAniSkipCache, getAniSkipIntervals } from "./aniskipRepository.js";

const okJson = (body) => ({ ok: true, status: 200, json: async () => body });

function stubFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return handler(String(url), options);
  };
  return { calls, fetchImpl };
}

test("AniSkip is asked for every segment type and its explicit ends are kept", async () => {
  clearAniSkipCache();
  const { calls, fetchImpl } = stubFetch(async () =>
    okJson({
      found: true,
      results: [
        { skipType: "op", interval: { startTime: 28.783, endTime: 118.783 } },
        { skipType: "ed", interval: { startTime: 1387.996, endTime: 1500 } }
      ]
    })
  );
  const intervals = await getAniSkipIntervals(
    { malId: "21", episode: 1, durationSeconds: 1400 },
    { fetchImpl }
  );
  assert.deepEqual(intervals, [
    { startTime: 28.783, endTime: 118.783, type: "op", provider: "aniskip" },
    // The reported end is clamped to the media duration the player knows.
    { startTime: 1387.996, endTime: 1400, type: "ed", provider: "aniskip" }
  ]);
  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.match(url.pathname, /\/skip-times\/21\/1$/);
  assert.deepEqual(url.searchParams.getAll("types[]"), [
    "op",
    "ed",
    "recap",
    "mixed-op",
    "mixed-ed"
  ]);
  assert.equal(url.searchParams.get("episodeLength"), "1400");
});

test("an answered request is remembered, including an empty answer", async () => {
  clearAniSkipCache();
  const { calls, fetchImpl } = stubFetch(async () => okJson({ found: false, results: [] }));
  assert.deepEqual(await getAniSkipIntervals({ malId: "1", episode: 2 }, { fetchImpl }), []);
  assert.deepEqual(await getAniSkipIntervals({ malId: "1", episode: 2 }, { fetchImpl }), []);
  assert.equal(calls.length, 1);
});

test("an unusable id or episode is never turned into a request", async () => {
  clearAniSkipCache();
  const { calls, fetchImpl } = stubFetch(async () => okJson({ found: true, results: [] }));
  assert.deepEqual(await getAniSkipIntervals({ malId: "", episode: 1 }, { fetchImpl }), []);
  assert.deepEqual(await getAniSkipIntervals({ malId: "21", episode: 0 }, { fetchImpl }), []);
  assert.deepEqual(
    await getAniSkipIntervals({ malId: "not-a-number", episode: 1 }, { fetchImpl }),
    []
  );
  assert.equal(calls.length, 0);
});

test("a failed request is not remembered as an empty answer", async () => {
  clearAniSkipCache();
  let attempt = 0;
  const { calls, fetchImpl } = stubFetch(async () => {
    attempt += 1;
    return attempt === 1
      ? { ok: false, status: 503, json: async () => ({}) }
      : okJson({
          found: true,
          results: [{ skipType: "op", interval: { startTime: 10, endTime: 40 } }]
        });
  });
  assert.deepEqual(await getAniSkipIntervals({ malId: "22", episode: 3 }, { fetchImpl }), []);
  assert.equal((await getAniSkipIntervals({ malId: "22", episode: 3 }, { fetchImpl })).length, 1);
  assert.equal(calls.length, 2);
});
