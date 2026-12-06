import assert from "node:assert/strict";
import test from "node:test";
import { clearSkipIntroCache, resolveBaseUrl, skipIntroRepository } from "./skipIntroRepository.js";
import { clearAniSkipCache } from "./aniskipRepository.js";

function stubFetch(implementation) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return implementation(String(url), options);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    }
  };
}

const okJson = (body) => ({ ok: true, status: 200, json: async () => body });
const failed = (status) => ({ ok: false, status, json: async () => ({}) });

test("a real answer becomes intervals, and is remembered", async () => {
  const stub = stubFetch(async () =>
    okJson({
      intro: { start_sec: 343, end_sec: 438 },
      recap: { start_sec: 10, end_sec: 40 },
      outro: null
    })
  );
  try {
    const first = await skipIntroRepository.getSkipIntervals("tt9000001", 2, 2);
    assert.deepEqual(first, [
      { startTime: 10, endTime: 40, type: "recap", provider: "introdb" },
      { startTime: 343, endTime: 438, type: "intro", provider: "introdb" }
    ]);

    const second = await skipIntroRepository.getSkipIntervals("tt9000001", 2, 2);
    assert.deepEqual(second, first);
    assert.equal(stub.calls.length, 1, "an answered request is cached");
    assert.match(stub.calls[0].url, /segments\?imdb_id=tt9000001&season=2&episode=2$/);
  } finally {
    stub.restore();
  }
});

test("a refusal is not cached: the next attempt gets a fresh chance", async () => {
  let attempt = 0;
  const stub = stubFetch(async () => {
    attempt += 1;
    return attempt === 1 ? failed(503) : okJson({ intro: { start_sec: 5, end_sec: 15 } });
  });
  try {
    assert.deepEqual(await skipIntroRepository.getSkipIntervals("tt9000002", 1, 1), []);
    // Poisoning the cache here is what made a CORS refusal look like "no data"
    // for the rest of the session.
    const second = await skipIntroRepository.getSkipIntervals("tt9000002", 1, 1);
    assert.equal(second.length, 1);
    assert.equal(stub.calls.length, 2);
  } finally {
    stub.restore();
  }
});

test("an older official API setting fetches intro and outro through the page origin", async () => {
  const savedLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
  const stub = stubFetch(async (url) => {
    assert.equal(
      url,
      "https://app.example/api/introdb/segments?imdb_id=tt9000005&season=1&episode=2"
    );
    return okJson({
      intro: { start_sec: 10, end_sec: 40 },
      outro: { start_sec: 960, end_sec: 1000 }
    });
  });
  Object.defineProperty(globalThis, "location", {
    value: { origin: "https://app.example" },
    configurable: true
  });
  try {
    const intervals = await skipIntroRepository.getSkipIntervals("tt9000005", 1, 2);
    assert.deepEqual(
      intervals.map(({ type }) => type),
      ["intro", "outro"]
    );
    assert.equal(stub.calls.length, 1);
  } finally {
    if (savedLocation) Object.defineProperty(globalThis, "location", savedLocation);
    else delete globalThis.location;
    stub.restore();
  }
});

test("an unreachable endpoint is reported, not thrown", async () => {
  const stub = stubFetch(async () => {
    throw new TypeError("Load failed");
  });
  try {
    assert.deepEqual(await skipIntroRepository.getSkipIntervals("tt9000003", 1, 2), []);
    assert.deepEqual(await skipIntroRepository.getSkipIntervals("tt9000003", 1, 2), []);
    assert.equal(stub.calls.length, 2, "a failure must not be remembered as an answer");
  } finally {
    stub.restore();
  }
});

test("a film is never asked about, because there is no episode to ask for", async () => {
  const stub = stubFetch(async () => okJson({ intro: { start_sec: 5, end_sec: 15 } }));
  try {
    assert.deepEqual(await skipIntroRepository.getSkipIntervals("tt9000004", 0, 0), []);
    assert.deepEqual(await skipIntroRepository.getSkipIntervals("", 1, 1), []);
    assert.equal(stub.calls.length, 0);
  } finally {
    stub.restore();
  }
});

test("a relative base is resolved against the page origin, so a same-origin relay works", () => {
  // The upstream only allows its own origin, so the deployment relays it on its
  // own origin and configures a path. Without this, `new URL("segments", base)`
  // would throw and the feature would silently return nothing.
  assert.equal(
    resolveBaseUrl("/api/introdb/", "https://app.example").href,
    "https://app.example/api/introdb/"
  );
  // A missing trailing slash is added, because URL resolution needs it.
  assert.equal(
    resolveBaseUrl("/api/introdb", "https://app.example").href,
    "https://app.example/api/introdb/"
  );
  assert.equal(
    resolveBaseUrl("https://custom.example/timing", "https://app.example").href,
    "https://custom.example/timing/"
  );
  assert.equal(resolveBaseUrl("https://api.introdb.app/").href, "https://api.introdb.app/");
  // Nothing to resolve is not an error, it is "do not ask".
  assert.equal(resolveBaseUrl(""), null);
  assert.equal(resolveBaseUrl("/api/introdb/", ""), null);
});

test("chapters fill only the categories IntroDB did not answer", async () => {
  clearSkipIntroCache();
  const stub = stubFetch(async () => okJson({ intro: { start_sec: 343, end_sec: 438 } }));
  try {
    const intervals = await skipIntroRepository.getSkipIntervals("tt9100001", 1, 1, {
      chapterIntervals: [
        { startTime: 400, endTime: 438, type: "intro", provider: "chapter" },
        { startTime: 1300, endTime: 1400, type: "outro", provider: "chapter" }
      ],
      durationSeconds: 1400
    });
    assert.deepEqual(intervals, [
      { startTime: 343, endTime: 438, type: "intro", provider: "introdb" },
      { startTime: 1300, endTime: 1400, type: "outro", provider: "chapter" }
    ]);
    assert.equal(stub.calls.length, 1);
  } finally {
    stub.restore();
  }
});

test("a film gets credits and post-credits, with chapters filling only what is missing", async () => {
  clearSkipIntroCache();
  const stub = stubFetch(async (url) => {
    assert.match(String(url), /is_movie=true/);
    return okJson({
      outro: { start_sec: 5000, end_sec: 5400 },
      post_credits: { start_sec: 5400, end_sec: 5480 }
    });
  });
  try {
    const intervals = await skipIntroRepository.getMovieSkipIntervals({
      imdbId: "tt9100002",
      chapterIntervals: [
        { startTime: 5000, endTime: 5400, type: "movie-credits", provider: "chapter" },
        { startTime: 1300, endTime: 1400, type: "outro", provider: "chapter" }
      ],
      durationSeconds: 5600
    });
    assert.deepEqual(intervals, [
      { startTime: 5000, endTime: 5400, type: "movie-credits", provider: "introdb" },
      { startTime: 5400, endTime: 5480, type: "post-credits", provider: "introdb" }
    ]);
    assert.equal(stub.calls.length, 1);
  } finally {
    stub.restore();
  }
});

test("a film with only local chapters still gets them, without asking IntroDB", async () => {
  clearSkipIntroCache();
  const stub = stubFetch(async () => {
    throw new Error("must not ask without an IMDb id");
  });
  try {
    const intervals = await skipIntroRepository.getMovieSkipIntervals({
      chapterIntervals: [
        { startTime: 5000, endTime: 5400, type: "movie-credits", provider: "chapter" }
      ],
      durationSeconds: 5600
    });
    assert.deepEqual(intervals, [
      { startTime: 5000, endTime: 5400, type: "movie-credits", provider: "chapter" }
    ]);
    assert.equal(stub.calls.length, 0);
  } finally {
    stub.restore();
  }
});

test("a direct MAL id lets AniSkip contribute without Simkl", async () => {
  clearSkipIntroCache();
  clearAniSkipCache();
  const stub = stubFetch(async (url) => {
    assert.match(String(url), /aniskip/);
    return okJson({
      found: true,
      results: [{ skipType: "op", interval: { startTime: 10, endTime: 40 } }]
    });
  });
  try {
    const intervals = await skipIntroRepository.getSkipIntervals("", 1, 1, {
      contentId: "mal:21",
      durationSeconds: 1400
    });
    assert.deepEqual(intervals, [{ startTime: 10, endTime: 40, type: "op", provider: "aniskip" }]);
    assert.equal(stub.calls.length, 1);
  } finally {
    stub.restore();
    clearAniSkipCache();
  }
});
