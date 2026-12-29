import assert from "node:assert/strict";
import test from "node:test";

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { CollectionsStore } = await import("../local/collectionsStore.js");
const { CatalogApi } = await import("../remote/api/catalogApi.js");
const { catalogRepository } = await import("./catalogRepository.js");
const { findAddonForSource, findCatalogForSource, getCollectionGenreArgs } =
  await import("./collectionAddonCatalog.js");

test("collection catalogs resolve installation and type before forwarding a genre", () => {
  const addons = [
    { id: "shared", baseUrl: "https://one.example" },
    {
      id: "shared",
      baseUrl: "https://two.example",
      catalogs: [
        { id: "top", apiType: "movie", extra: [{ name: "genre" }] },
        { id: "top", apiType: "series", extra: [] }
      ]
    }
  ];
  const source = {
    addonId: "shared",
    addonBaseUrl: "https://two.example/",
    catalogId: "top",
    type: "movie",
    genre: "Egypt"
  };
  assert.equal(findAddonForSource(source, addons), addons[1]);
  assert.equal(findAddonForSource({ addonId: "https://two.example/" }, addons), addons[1]);
  assert.deepEqual(getCollectionGenreArgs(source, findCatalogForSource(source, addons[1])), {
    genre: "Egypt"
  });
  assert.deepEqual(
    getCollectionGenreArgs(source, findCatalogForSource({ ...source, type: "series" }, addons[1])),
    {}
  );
  assert.deepEqual(
    getCollectionGenreArgs({ ...source, genre: " None " }, addons[1].catalogs[0]),
    {}
  );
  assert.deepEqual(getCollectionGenreArgs(source, null), {});
  assert.deepEqual(getCollectionGenreArgs(source, { extra: [{ name: "Genre" }] }), {});
});

test("legacy 33-source collection loads 24 plain catalogs and sends selected genre only to supported catalogs", async () => {
  const named = [
    "now",
    "boxoffice",
    "movies-country",
    "movies-genre",
    "movies-year",
    "series-country",
    "series-genre",
    "series-year",
    "ramadan"
  ].map((id) => `elcinema-${id}`);
  const ids = [...Array.from({ length: 24 }, (_, index) => `plain-${index}`), ...named];
  const catalogs = ids.map((id) => ({
    id,
    apiType: "movie",
    extra: named.includes(id) ? [{ name: "genre", isRequired: false, options: ["Egypt"] }] : []
  }));
  const addon = { id: "addon", baseUrl: "https://addon.example", catalogs };
  const imported = CollectionsStore.importFromJson(
    JSON.stringify([
      {
        id: "c",
        title: "Arab",
        folders: [
          {
            id: "f",
            title: "Folder",
            catalogSources: ids.map((catalogId) => ({
              addonId: "addon",
              type: "movie",
              catalogId,
              genre: "none"
            }))
          }
        ]
      }
    ])
  );
  const urls = [];
  const original = CatalogApi.getCatalog;
  CatalogApi.getCatalog = async (url) => {
    urls.push(url);
    const id = url.split("/")[5]?.replace(".json", "");
    if (named.includes(id) && !url.includes("/genre=Egypt")) return { metas: [] };
    return { metas: [{ id: url, name: "Title" }] };
  };
  try {
    catalogRepository.catalogCache.clear();
    const sources = imported[0].folders[0].sources;
    const request = (source) =>
      catalogRepository.getCatalog({
        addonBaseUrl: addon.baseUrl,
        addonId: addon.id,
        type: source.type,
        catalogId: source.catalogId,
        extraArgs: getCollectionGenreArgs(source, findCatalogForSource(source, addon))
      });
    const results = await Promise.all(sources.map(request));
    assert.equal(results.slice(0, 24).filter((result) => result.data.items.length).length, 24);
    assert.ok(results.slice(24).every((result) => !result.data.items.length));
    assert.equal(urls.length, 33);
    assert.ok(urls.slice(0, 24).every((url) => !url.includes("/genre=")));
    assert.ok(urls.every((url) => !url.includes("genre=none")));
    const selected = await request({ ...sources[24], genre: "Egypt" });
    assert.equal(selected.data.items.length, 1);
    assert.match(urls.at(-1), /\/genre=Egypt\.json$/);
  } finally {
    CatalogApi.getCatalog = original;
    catalogRepository.catalogCache.clear();
  }
});
