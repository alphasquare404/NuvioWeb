import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../.cache/stream-test/", import.meta.url));
const port = Number(process.env.NUVIO_STREAM_TEST_PORT || 4181);
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm"
};

await stat(join(root, "index.html")).catch(() => {
  throw Error("Run npm run build:stream-test before starting the test server.");
});

const server = createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  const pathname = (request.url || "").split("?")[0];
  const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
  if (!/^[a-z0-9_-][a-z0-9_.-]*(?:\/[a-z0-9_-][a-z0-9_.-]*)*$/i.test(relativePath)) {
    response.writeHead(404).end();
    return;
  }
  const file = join(root, relativePath);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) {
    response.writeHead(404).end();
    return;
  }
  const ext = extname(file);
  response.writeHead(200, {
    "Content-Type": types[ext] || "application/octet-stream",
    "Content-Length": info.size,
    "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=604800, immutable",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex"
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  const body = createReadStream(file);
  body.on("error", () => response.destroy());
  response.on("close", () => body.destroy());
  body.pipe(response);
});

server.listen(port, "0.0.0.0", () => console.log("Stream test listening on 0.0.0.0:" + port));
