import assert from "node:assert/strict";
import test from "node:test";
import { createRangeFetcher, readRange, readRangePages } from "./range.mjs";
import { createSourceHttpMetrics } from "./sourceHttpMetrics.mjs";

const source = "https://aio.example/file";
const cdn = "https://cdn.example/file?token=fixture";
const refreshedCdn = "https://cdn.example/file?token=renewed";

test("a large streamed range delivers pages and retries only from the last complete page", async () => {
  const mib = 1024 ** 2;
  const end = 12 * mib + 1;
  const stats = {};
  const ranges = [];
  const delivered = [];
  await readRangePages(
    source,
    0,
    end,
    null,
    stats,
    (_url, { headers }) => {
      const start = +headers.Range.match(/^bytes=(\d+)-/)[1];
      ranges.push(headers.Range);
      const interrupted = ranges.length === 1;
      return new Response(
        new ReadableStream({
          start(body) {
            const stop = interrupted ? 2 * mib + mib / 2 : end;
            for (let offset = start; offset < stop; offset += mib / 2)
              body.enqueue(new Uint8Array(Math.min(mib / 2, stop - offset)).fill(offset / mib));
            body.close();
          }
        }),
        {
          status: 206,
          headers: { "content-range": `bytes ${start}-${end - 1}/${end + mib}` }
        }
      );
    },
    {
      pageBytes: mib,
      onPage(offset, page) {
        delivered.push([offset, page.length]);
        assert.equal(page[0], offset / mib);
      }
    }
  );
  assert.deepEqual(ranges, [`bytes=0-${end - 1}`, `bytes=${2 * mib}-${end - 1}`]);
  assert.deepEqual(delivered, [
    ...Array.from({ length: 12 }, (_, page) => [page * mib, mib]),
    [12 * mib, 1]
  ]);
  assert.equal(stats.maxNetworkRangeBytes, end);
  assert.equal(stats.maxRead, mib);
});

test("missing headers and an interrupted range body time out and retry", async () => {
  for (const phase of ["headers", "body"]) {
    const stats = {};
    let calls = 0;
    let abandoned;
    const result = await readRange(
      source,
      0,
      2,
      null,
      stats,
      (_, { signal }) => {
        const headers = { "content-range": "bytes 0-1/9" };
        if (++calls > 1) return new Response(Uint8Array.of(5, 7), { status: 206, headers });
        abandoned = signal;
        if (phase === "headers") return new Promise(() => {});
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(Uint8Array.of(5));
            }
          }),
          { status: 206, headers }
        );
      },
      { headersMs: 30, bodyIdleMs: 30 }
    );
    assert.deepEqual(result, Uint8Array.of(5, 7));
    assert.equal(abandoned.reason.message, `range-${phase}-timeout`);
    assert.equal(calls, 2);
    assert.equal(stats.rangeRequestsInFlight, 0);
  }
});

test("another range for the same source respects a recorded Retry-After", async () => {
  const stats = {};
  let calls = 0;
  const rateLimit = async () => {
    calls++;
    return new Response(null, { status: 429, headers: { "retry-after": "30" } });
  };
  await assert.rejects(readRange(source, 0, 2, null, stats, rateLimit), { httpStatus: 429 });
  await assert.rejects(readRange(source, 2, 4, null, stats, rateLimit), { httpStatus: 429 });
  assert.equal(calls, 1);
});

test("temporary HTTP failures retry a valid byte range", async () => {
  for (const status of [429, 503]) {
    let calls = 0;
    const bytes = await readRange(source, 0, 2, null, {}, async () => {
      if (++calls === 1) return new Response(null, { status });
      return new Response(new Uint8Array([5, 7]), {
        status: 206,
        headers: { "content-range": "bytes 0-1/9" }
      });
    });
    assert.equal(calls, 2);
    assert.deepEqual(bytes, new Uint8Array([5, 7]));
  }
});

function response(url, status, headers, body, redirected = false) {
  const result = new Response(body, { status, headers });
  Object.defineProperties(result, { url: { value: url }, redirected: { value: redirected } });
  return result;
}

test("a TorBox CDN read can recover on its third retry after playback has already read data", async () => {
  const target = "https://nexus-1.apac.tb-cdn.pw/dld/fixture";
  const calls = [];
  const stats = {};
  const fetcher = async (url, options) => {
    calls.push([url, options.headers.Range]);
    if (calls.length === 1)
      return response(target, 206, { "content-range": "bytes 0-1/9" }, Uint8Array.of(1, 2), true);
    if (calls.length <= 4) return response(target, 400, {}, null);
    return response(target, 206, { "content-range": "bytes 2-3/9" }, Uint8Array.of(3, 4));
  };
  assert.deepEqual(await readRange(source, 0, 2, null, stats, fetcher), Uint8Array.of(1, 2));
  const pages = [];
  await readRangePages(source, 2, 4, null, stats, fetcher, {
    pageBytes: 1,
    onPage: (offset, bytes) => pages.push([offset, bytes[0]])
  });
  assert.deepEqual(calls, [
    [source, "bytes=0-1"],
    ...Array.from({ length: 4 }, () => [target, "bytes=2-3"])
  ]);
  assert.deepEqual(pages, [
    [2, 3],
    [3, 4]
  ]);
  assert.equal(stats.rangeHttp400Retries, 3);
  assert.equal(stats.lastRangeStatus, 206);
});

test("persistent CDN 400s stop after three retries and unrelated 400s stop immediately", async () => {
  for (const [target, expectedCalls, headers] of [
    ["https://nexus.tb-cdn.pw/dld/fixture", 4, {}],
    ["https://nexus.tb-cdn.pw/dld/fixture", 1, { "retry-after": "30" }],
    ["https://tb-cdn.pw.other.test/dld/fixture", 1, {}]
  ]) {
    const stats = {};
    let calls = 0;
    const fail = async (url) => {
      calls++;
      return response(url, 400, headers, null);
    };
    await assert.rejects(readRange(target, 0, 2, null, stats, fail), { httpStatus: 400 });
    assert.equal(calls, expectedCalls);
    assert.equal(stats.rangeHttp400Retries || 0, expectedCalls - 1);
  }
});

test("media HTTP diagnostics count the redirect, HEAD and retry and retain a 429 after success", async () => {
  const target = "https://nexus-1.apac.tb-cdn.pw/dld/fixture?token=fixture";
  const warnings = [];
  const meter = createSourceHttpMetrics({ log: (...args) => warnings.push(args) });
  let rejectedOnce = false;
  const fetcher = createRangeFetcher(
    source,
    null,
    async (url, options) => {
      if (url === source)
        return response(target, 206, { "content-length": "1" }, Uint8Array.of(5), true);
      if (options.method === "HEAD") return response(target, 200, { "content-length": "9" }, null);
      if (!rejectedOnce) {
        rejectedOnce = true;
        return response(target, 429, { "retry-after": "0" }, null);
      }
      return response(target, 206, { "content-range": "bytes 1-1/9" }, Uint8Array.of(7));
    },
    undefined,
    meter.record
  );
  const stats = {};
  await readRange(source, 0, 1, undefined, stats, fetcher);
  await readRange(source, 1, 2, undefined, stats, fetcher);
  const metrics = meter.snapshot();
  assert.equal(stats.lastRangeStatus, 206);
  assert.equal(metrics.sourceFetchesLast60s, 4);
  assert.equal(metrics.sourceRangeFetchesLast60s, 3);
  assert.equal(metrics.sourceHeadFetchesLast60s, 1);
  assert.equal(metrics.torBoxCdnRequestsLast60s, 4);
  assert.equal(metrics.responses429Last60s, 1);
  assert.equal(metrics.torBoxCdn429Last60s, 1);
  assert.equal(metrics.last429RetryAfterMs, 0);
  assert.equal(warnings[0][0], "[Source HTTP] 429");
  assert.equal(JSON.stringify(warnings).includes("fixture"), false);
});

test("a redirected full response is canceled before retrying the same range, then reads stay on the validated CDN", async () => {
  const calls = [];
  const stats = {};
  let canceled = false;
  const fetcher = createRangeFetcher(
    source,
    {
      Authorization: "Bearer fixture",
      "X-Addon-Key": "fixture",
      range: "bytes=0-9"
    },
    async (url, options) => {
      const range = options.headers.get("range");
      calls.push([url, range, options.method]);
      if (url === source) {
        assert.equal(options.headers.get("authorization"), "Bearer fixture");
        return response(
          cdn,
          200,
          { "content-length": "626323902" },
          new ReadableStream({
            cancel() {
              canceled = true;
            }
          }),
          true
        );
      }
      assert.equal(canceled, true);
      assert.equal(options.headers.has("authorization"), false);
      assert.equal(options.headers.has("x-addon-key"), false);
      if (options.method === "HEAD") return response(cdn, 200, { "content-length": "10" }, null);
      return response(cdn, 206, { "content-length": "1" }, Uint8Array.of(42));
    }
  );
  assert.deepEqual(await readRange(source, 0, 1, undefined, stats, fetcher), Uint8Array.of(42));
  assert.equal(stats.rangeRedirectRetry, true);
  assert.equal(stats.lastRangeStatus, 206);
  assert.deepEqual(await readRange(source, 1, 2, undefined, stats, fetcher), Uint8Array.of(42));
  assert.equal(stats.rangeRedirectRetry, false);
  assert.deepEqual(calls, [
    [source, "bytes=0-0", undefined],
    [cdn, "bytes=0-0", undefined],
    [cdn, null, "HEAD"],
    [cdn, "bytes=1-1", undefined]
  ]);
});

test("two full responses are canceled, and the failed CDN is never reused", async () => {
  const calls = [];
  const stats = {};
  let canceled = 0;
  const fetcher = async (url) => {
    calls.push(url);
    return response(
      cdn,
      200,
      {},
      new ReadableStream({
        cancel() {
          canceled++;
        }
      }),
      url === source
    );
  };
  for (let count = 0; count < 2; count++) {
    await assert.rejects(
      readRange(source, 0, 1, undefined, stats, fetcher),
      /range-response-invalid/
    );
  }
  assert.deepEqual(calls, [source, cdn, source, cdn]);
  assert.equal(canceled, 4);
  assert.equal(stats.lastRangeStatus, 200);
  assert.equal(stats.lastRangeBodyBytes, 0);
});

test("an expired cached CDN URL can be refreshed through the original source", async () => {
  const calls = [];
  const stats = {};
  let current = cdn;
  const fetcher = async (url, options) => {
    calls.push(url);
    if (url === source) return response(current, 200, {}, null, true);
    if (url !== current) return response(url, 403, {}, null);
    const position = options.headers.Range === "bytes=0-0" ? 0 : 1;
    return response(
      url,
      206,
      {
        "content-range": "bytes " + position + "-" + position + "/10"
      },
      Uint8Array.of(42)
    );
  };
  await readRange(source, 0, 1, undefined, stats, fetcher);
  current = refreshedCdn;
  await readRange(source, 1, 2, undefined, stats, fetcher);
  assert.deepEqual(calls, [source, cdn, cdn, source, refreshedCdn]);
});

test("a direct full response and an HTTPS downgrade are rejected without retry", async () => {
  for (const [url, redirected] of [
    [source, false],
    ["http://cdn.example/file", true]
  ]) {
    let requests = 0;
    await assert.rejects(
      readRange(source, 0, 1, undefined, {}, async () => {
        requests++;
        return response(url, 200, {}, null, redirected);
      }),
      /range-response-invalid/
    );
    assert.equal(requests, 1);
  }
});

test("a source fetch TypeError requests a host URL and only reuses it after a valid 206", async () => {
  let resolveCalls = 0;
  const calls = [];
  const fetcher = createRangeFetcher(
    source,
    { Authorization: "Bearer fixture" },
    async (url, options) => {
      calls.push(url);
      if (url === source) throw new TypeError("Failed to fetch");
      assert.equal(options.headers.has("authorization"), false);
      const index = options.headers.get("range") === "bytes=0-0" ? 0 : 1;
      return response(
        cdn,
        206,
        { "content-range": "bytes " + index + "-" + index + "/10" },
        Uint8Array.of(42)
      );
    },
    async () => {
      resolveCalls++;
      return cdn;
    }
  );
  const stats = {};
  await readRange(source, 0, 1, undefined, stats, fetcher);
  await readRange(source, 1, 2, undefined, stats, fetcher);
  assert.equal(resolveCalls, 1);
  assert.deepEqual(calls, [source, cdn, cdn]);
});

test("a transient network failure retries the same bounded range before consuming data", async () => {
  const calls = [];
  const stats = {};
  const actual = await readRange(source, 32, 34, undefined, stats, async (url, options) => {
    calls.push([url, options.headers.Range]);
    if (calls.length === 1) throw new TypeError("Failed to fetch");
    return response(url, 206, { "Content-Range": "bytes 32-33/100" }, Uint8Array.of(4, 5));
  });
  assert.deepEqual(calls, [
    [source, "bytes=32-33"],
    [source, "bytes=32-33"]
  ]);
  assert.deepEqual(actual, Uint8Array.of(4, 5));
  assert.equal(stats.rangeNetworkRetries, 1);
  assert.equal(stats.rangeSuccesses, 1);
});

test("a cancelled range is never retried after a network failure", async () => {
  const controller = new AbortController();
  const stats = {};
  let calls = 0;
  await assert.rejects(
    readRange(source, 0, 1, controller.signal, stats, async () => {
      calls++;
      controller.abort();
      throw new TypeError("Failed to fetch");
    }),
    { name: "AbortError" }
  );
  assert.equal(calls, 1);
  assert.equal(stats.rangeNetworkRetries, undefined);
});

test("a failed response body is discarded before the range is fetched again", async () => {
  const stats = {};
  let calls = 0;
  const actual = await readRange(source, 0, 2, undefined, stats, async (url) => {
    calls++;
    const body =
      calls === 1
        ? new ReadableStream({
            start: (controller) => controller.error(new TypeError("Network error"))
          })
        : Uint8Array.of(7, 8);
    return response(url, 206, { "Content-Range": "bytes 0-1/100" }, body);
  });
  assert.deepEqual(actual, Uint8Array.of(7, 8));
  assert.equal(calls, 2);
  assert.equal(stats.rangeNetworkRetries, 1);
});
