import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

async function loadService() {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("./tmdbService.js", import.meta.url))],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    plugins: [
      {
        name: "tmdb-service-search-mocks",
        setup(buildApi) {
          buildApi.onResolve({ filter: /data\/local\/tmdbSettingsStore\.js$/ }, () => ({
            path: "store",
            namespace: "test"
          }));
          buildApi.onLoad({ filter: /.*/, namespace: "test" }, () => ({
            contents: `
              export const TmdbSettingsStore = {
                get: () => ({
                  enabled: Boolean(globalThis.__tmdbSearchTestState?.enabled),
                  searchSuggestions:
                    globalThis.__tmdbSearchTestState?.searchSuggestions !== false,
                  language: String(globalThis.__tmdbSearchTestState?.language || "en")
                })
              };
              export const getEffectiveTmdbApiKey = () =>
                String(globalThis.__tmdbSearchTestState?.apiKey || "");
              export const normalizeTmdbLanguageCode = (value = "en") => {
                const normalized = String(value || "en").trim().replace(/_/g, "-");
                return normalized || "en";
              };
            `
          }));
        }
      }
    ]
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString("base64")}`
  );
}

test("TMDB title suggestions are filtered, capped, cached and respect the TMDB switch", async (t) => {
  const { TmdbService, isTmdbSearchAvailable } = await loadService();
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.__tmdbSearchTestState = {
    enabled: true,
    apiKey: "test-key",
    language: "en-US"
  };
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return {
      ok: true,
      json: async () => ({
        results: [
          {
            media_type: "movie",
            id: 603,
            title: "The Matrix",
            release_date: "1999-03-31",
            poster_path: "/matrix.jpg"
          },
          {
            media_type: "tv",
            id: 999,
            name: "Matrix: The Series",
            first_air_date: "2021-01-01",
            poster_path: null
          },
          { media_type: "person", id: 123, name: "Keanu Reeves" },
          { media_type: "movie", id: 604, title: "", release_date: "", poster_path: null }
        ]
      })
    };
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    delete globalThis.__tmdbSearchTestState;
  });

  assert.equal(isTmdbSearchAvailable(), true);
  assert.deepEqual(await TmdbService.searchTitles("m"), []);
  assert.equal(calls.length, 0);

  const controller = new AbortController();
  const first = await TmdbService.searchTitles(" Matrix ", {
    signal: controller.signal,
    limit: 1
  });
  assert.equal(calls.length, 1);
  const requestUrl = new URL(calls[0].url);
  assert.equal(
    requestUrl.origin + requestUrl.pathname,
    "https://api.themoviedb.org/3/search/multi"
  );
  assert.equal(requestUrl.searchParams.get("api_key"), "test-key");
  assert.equal(requestUrl.searchParams.get("query"), "Matrix");
  assert.equal(requestUrl.searchParams.get("language"), "en-US");
  assert.equal(requestUrl.searchParams.get("include_adult"), "false");
  assert.equal(calls[0].options?.signal, controller.signal);
  assert.deepEqual(first, [
    {
      id: "603",
      type: "movie",
      title: "The Matrix",
      year: "1999",
      poster: "https://image.tmdb.org/t/p/w185/matrix.jpg"
    }
  ]);

  const cached = await TmdbService.searchTitles("matrix", { limit: 5 });
  assert.equal(calls.length, 1);
  assert.deepEqual(cached, [
    {
      id: "603",
      type: "movie",
      title: "The Matrix",
      year: "1999",
      poster: "https://image.tmdb.org/t/p/w185/matrix.jpg"
    },
    {
      id: "999",
      type: "tv",
      title: "Matrix: The Series",
      year: "2021",
      poster: ""
    }
  ]);

  globalThis.__tmdbSearchTestState.enabled = false;
  assert.equal(isTmdbSearchAvailable(), false);
  assert.deepEqual(await TmdbService.searchTitles("matrix"), []);
  assert.equal(calls.length, 1);

  globalThis.__tmdbSearchTestState.enabled = true;
  globalThis.__tmdbSearchTestState.apiKey = "";
  assert.equal(isTmdbSearchAvailable(), false);
  assert.deepEqual(await TmdbService.searchTitles("matrix"), []);
  assert.equal(calls.length, 1);

  globalThis.__tmdbSearchTestState.apiKey = "test-key";
  globalThis.__tmdbSearchTestState.searchSuggestions = false;
  assert.equal(isTmdbSearchAvailable(), false);
  assert.deepEqual(await TmdbService.searchTitles("matrix"), []);
  assert.equal(calls.length, 1);
});
