import assert from "node:assert/strict";
import { once } from "node:events";
import { PassThrough, Readable } from "node:stream";
import test from "node:test";
import { createDebridApiBridgeServer } from "./bridge.mjs";

const media = "https://cdn.example/film.mkv?signature=fixture";
const publicAddress = { address: "1.1.1.1", family: 4 };

function upstreamResponse(statusCode, headers = {}, chunks = []) {
  return Object.assign(Readable.from(chunks), { statusCode, headers });
}

async function fixture(t, options = {}) {
  const outbound = [];
  const { openResponse = () => upstreamResponse(200, {}, [Buffer.from("film")]), ...rest } =
    options;
  const server = createDebridApiBridgeServer({
    downloadRelay: {
      enabled: true,
      supabaseUrl: "https://auth.example",
      anonKey: "fixture-anon-key",
      authFetch: async (_url, request) =>
        request.headers.Authorization === "Bearer fixture.session.token"
          ? Response.json({ id: "fixture-user", is_anonymous: false })
          : new Response(null, { status: 401 }),
      lookup: async () => [publicAddress],
      openResponse: async (url, addresses, signal, request) => {
        outbound.push({ url: url.href, addresses, signal, ...request });
        return openResponse(url, signal);
      },
      ...rest
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  return {
    outbound,
    request: (body, { headers, ...init } = {}) =>
      fetch(origin + "/api/debrid/media/download", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer fixture.session.token",
          Origin: origin,
          ...headers
        },
        body: JSON.stringify(body),
        ...init
      })
  };
}

test("a signed-in page receives the media bytes from its own origin", async (t) => {
  const { request, outbound } = await fixture(t, {
    openResponse: () =>
      upstreamResponse(200, { "content-type": "video/x-matroska", "content-length": "8" }, [
        Buffer.from("film"),
        Buffer.from("data")
      ])
  });
  const response = await request({ url: media }, { headers: { "User-Agent": "FixtureBrowser" } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-nuvio-relay"), "upstream");
  assert.equal(response.headers.get("content-length"), "8");
  assert.equal(response.headers.get("content-type"), "application/octet-stream");
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.equal(await response.text(), "filmdata");
  assert.equal(outbound.length, 1);
  assert.equal(outbound[0].url, media);
  assert.deepEqual(outbound[0].addresses, [publicAddress]);
  assert.deepEqual(outbound[0].headers, {
    accept: "*/*",
    "accept-encoding": "identity",
    "user-agent": "FixtureBrowser"
  });
});

test("a resumed download asks the media host for the remaining bytes only", async (t) => {
  const { request, outbound } = await fixture(t, {
    openResponse: () =>
      upstreamResponse(206, { "content-range": "bytes 4-7/8", "content-length": "4" }, [
        Buffer.from("data")
      ])
  });
  const response = await request({ url: media, offset: 4 });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-range"), "bytes 4-7/8");
  assert.equal(await response.text(), "data");
  assert.equal(outbound[0].headers.range, "bytes=4-");
});

test("the relay is off unless the deployment enables it", async (t) => {
  const { request, outbound } = await fixture(t, { enabled: false });
  const response = await request({ url: media });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("x-nuvio-relay"), null);
  assert.deepEqual(outbound, []);
});

test("other sites, missing sessions and bad input never contact the media host", async (t) => {
  const { request, outbound } = await fixture(t);
  const status = async (...args) => (await request(...args)).status;
  assert.equal(await status({ url: media }, { headers: { Origin: "https://other.example" } }), 403);
  assert.equal(await status({ url: media }, { headers: { "Sec-Fetch-Site": "cross-site" } }), 403);
  assert.equal(await status({ url: media }, { headers: { Authorization: "" } }), 401);
  assert.equal(await status({ url: media }, { headers: { Authorization: "Bearer bad" } }), 401);
  assert.equal(await status({ url: media, offset: -1 }), 400);
  assert.equal(await status({ url: media, offset: "4" }), 400);
  assert.equal(await status({ url: "http://cdn.example/film.mkv" }), 403);
  assert.equal(await status({ url: "https://192.168.1.5/film.mkv" }), 403);
  assert.equal(await status({}), 403);
  assert.deepEqual(outbound, []);
});

test("redirects are followed, but never to a private address", async (t) => {
  const { request, outbound } = await fixture(t, {
    lookup: async (host) => [
      host === "private.example" ? { address: "10.0.0.5", family: 4 } : publicAddress
    ],
    openResponse: (url) => {
      if (url.pathname === "/film.mkv") return upstreamResponse(200, {}, [Buffer.from("film")]);
      const target = url.pathname === "/public" ? "cdn.example" : "private.example";
      return upstreamResponse(302, { location: `https://${target}/film.mkv` });
    }
  });
  const followed = await request({ url: "https://addon.example/public" });
  assert.equal(followed.status, 200);
  assert.equal(await followed.text(), "film");
  assert.equal((await request({ url: "https://addon.example/private" })).status, 403);
  assert.deepEqual(
    outbound.map(({ url }) => url),
    [
      "https://addon.example/public",
      "https://cdn.example/film.mkv",
      "https://addon.example/private"
    ]
  );
});

test("an expired link is reported as the media host's answer, not the relay's", async (t) => {
  const { request } = await fixture(t, { openResponse: () => upstreamResponse(403) });
  const response = await request({ url: media });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("x-nuvio-relay"), "upstream");
});

test("web pages and compressed answers are refused instead of saved as a film", async (t) => {
  for (const headers of [
    { "content-type": "text/html; charset=utf-8" },
    { "content-type": "application/json" },
    { "content-encoding": "gzip" }
  ]) {
    const { request } = await fixture(t, { openResponse: () => upstreamResponse(200, headers) });
    const response = await request({ url: media });
    assert.equal(response.status, 502);
    assert.equal(response.headers.get("x-nuvio-relay"), null);
  }
});

test("pausing a download stops the transfer from the media host", async (t) => {
  const upstream = Object.assign(new PassThrough(), { statusCode: 200, headers: {} });
  const { request, outbound } = await fixture(t, { openResponse: () => upstream });
  const controller = new AbortController();
  const pending = request({ url: media }, { signal: controller.signal });
  upstream.write("film");
  const reader = (await pending).body.getReader();
  assert.equal(Buffer.from((await reader.read()).value).toString(), "film");
  const closed = new Promise((resolve) => upstream.once("close", resolve));
  controller.abort();
  await closed;
  assert.equal(upstream.destroyed, true);
  assert.equal(outbound[0].signal.aborted, true);
});

test("a transfer cut short fails instead of looking complete", async (t) => {
  const upstream = Object.assign(new PassThrough(), { statusCode: 200, headers: {} });
  const { request } = await fixture(t, { openResponse: () => upstream });
  const pending = request({ url: media });
  upstream.write("film");
  const response = await pending;
  upstream.destroy(new Error("connection reset"));
  await assert.rejects(response.text());
});

test("one person cannot occupy every transfer, and a finished one frees its place", async (t) => {
  const open = [];
  const { request } = await fixture(t, {
    openResponse: () => {
      const upstream = Object.assign(new PassThrough(), { statusCode: 200, headers: {} });
      upstream.write("film");
      open.push(upstream);
      return upstream;
    }
  });
  const running = await Promise.all([1, 2, 3].map(() => request({ url: media })));
  assert.deepEqual(
    running.map(({ status }) => status),
    [200, 200, 200]
  );
  assert.equal((await request({ url: media })).status, 429);
  open.forEach((upstream) => upstream.end());
  await Promise.all(running.map((response) => response.text()));
  const next = await request({ url: media });
  assert.equal(next.status, 200);
  open.at(-1).end();
  await next.text();
});

test("a media host that stops sending does not hold the transfer open", async (t) => {
  const upstream = Object.assign(new PassThrough(), { statusCode: 200, headers: {} });
  const closed = new Promise((resolve) => upstream.once("close", resolve));
  const { request } = await fixture(t, { openResponse: () => upstream, idleTimeoutMs: 250 });
  const pending = request({ url: media });
  upstream.write("film");
  await assert.rejects((await pending).text());
  // The page sees its socket close before the bridge has released the media host.
  await closed;
  assert.equal(upstream.destroyed, true);
});
