import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

async function loadFactory() {
  const source = (await readFile(new URL("./desktopPluginManager.js", import.meta.url), "utf8"))
    .replace(/^import[^;]+;\s*/gm, "")
    .replace("export function createDesktopPluginManager", "function createDesktopPluginManager");
  return new Function(
    "AuthManager",
    "PluginManager",
    "PluginSyncService",
    `${source}\nreturn createDesktopPluginManager;`
  );
}

function makeTestButton(scraper) {
  return {
    dataset: { pluginScraperTest: scraper.id },
    handlers: new Map(),
    addEventListener(type, handler) {
      this.handlers.set(type, handler);
    }
  };
}

function makeTestAllButton(repository) {
  return {
    dataset: { pluginScrapersTestAll: repository.id },
    handlers: new Map(),
    addEventListener(type, handler) {
      this.handlers.set(type, handler);
    }
  };
}

function makeContainer({ scraperNodes = [], testAllNodes = [] }) {
  const genericNodes = new Map();
  const genericNode = (selector) => {
    if (!genericNodes.has(selector)) {
      genericNodes.set(selector, {
        dataset: {},
        addEventListener() {}
      });
    }
    return genericNodes.get(selector);
  };
  return {
    querySelector: genericNode,
    querySelectorAll(selector) {
      if (selector === "[data-plugin-scraper-test]") return scraperNodes;
      if (selector === "[data-plugin-scrapers-test-all]") return testAllNodes;
      return [];
    }
  };
}

const settle = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

async function createHarness(testScraper) {
  const repository = {
    id: "repo-1",
    name: "Xperience",
    description: "Test repository",
    url: "https://example.test/repository.json",
    enabled: true,
    type: "NUVIO_JS"
  };
  const scrapers = [
    { id: "s1", repositoryId: "repo-1", name: "Alpha", supportedTypes: ["movie"], enabled: true },
    { id: "s2", repositoryId: "repo-1", name: "Beta", supportedTypes: ["series"], enabled: true },
    { id: "s3", repositoryId: "repo-1", name: "Gamma", supportedTypes: ["movie"], enabled: false }
  ];
  const repositories = {
    canEdit: () => true,
    groupStreamsByRepository: false,
    listRepositories: () => [repository],
    listScrapers: (repositoryId) =>
      repositoryId ? scrapers.filter((scraper) => scraper.repositoryId === repositoryId) : scrapers,
    testScraper,
    getScraperSettings: () => ({})
  };
  const create = await loadFactory();
  const manager = create(
    { isAuthenticated: false },
    {
      pluginsEnabled: true,
      repositories,
      listPluginSources: () => []
    },
    {
      snapshot: () => ({}),
      recordLocalMutation() {},
      push: async () => true,
      hasPendingLocalMutation: () => false
    }
  )({ requestRender: async () => {} });
  await manager.load();
  return { manager, repository, scrapers };
}

test("scraper tests change the Test control instead of showing the page status", async () => {
  const pending = new Map();
  const { manager, repository, scrapers } = await createHarness(
    (id) =>
      new Promise((resolve) => {
        pending.set(id, resolve);
      })
  );
  const testNodes = scrapers.map(makeTestButton);
  const allNode = makeTestAllButton(repository);
  manager.bind(makeContainer({ scraperNodes: testNodes, testAllNodes: [allNode] }));
  const before = manager.render();
  assert.match(before, /data-plugin-scraper-test="s1"/);
  assert.match(before, /data-plugin-scrapers-test-all="repo-1">Test all</);
  testNodes[0].handlers.get("click")();
  await settle();
  const during = manager.render();
  assert.match(during, /data-plugin-scraper-test="s1"[^>]*disabled[^>]*>Testing…</);
  assert.match(during, /data-plugin-scrapers-test-all="repo-1"[^>]*disabled[^>]*>Test all</);
  assert.match(during, /data-plugin-scraper-test="s2"[^>]*disabled[^>]*>Test</);
  assert.doesNotMatch(during, /Working…/);
  pending.get("s1")([{ title: "Alpha 1080p" }, { title: "Alpha 720p" }]);
  await settle();
  const after = manager.render();
  assert.match(after, /data-plugin-test-result="s1"/);
  assert.match(after, /The Matrix \(1999\) · TMDB 603/);
  assert.match(after, /2 streams found/);
  assert.match(after, /Sample results/);
  assert.match(after, /Alpha 1080p/);
  assert.match(after, /data-plugin-scraper-test="s1"[^>]*>Test</);
  assert.match(after, /data-plugin-scraper-test="s2">Test</);
  assert.doesNotMatch(after, /Working…/);
});

test("Test all runs enabled scrapers and renders success and failure results inline", async () => {
  const calls = [];
  const pending = new Map();
  const { manager, repository, scrapers } = await createHarness((id) => {
    calls.push(id);
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
    });
  });
  const testNodes = scrapers.map(makeTestButton);
  const allNode = makeTestAllButton(repository);
  manager.bind(makeContainer({ scraperNodes: testNodes, testAllNodes: [allNode] }));
  allNode.handlers.get("click")();
  await settle();
  const during = manager.render();
  assert.deepEqual(calls, ["s1"]);
  assert.match(during, /data-plugin-scrapers-test-all="repo-1"[^>]*disabled[^>]*>Testing…</);
  assert.match(during, /data-plugin-scraper-test="s1"[^>]*disabled[^>]*>Testing…</);
  assert.match(during, /data-plugin-scraper-test="s2"[^>]*disabled[^>]*>Test</);
  assert.doesNotMatch(during, /Working…/);
  pending.get("s1").resolve([{ title: "Alpha 1080p" }]);
  await settle();
  const middle = manager.render();
  assert.deepEqual(calls, ["s1", "s2"]);
  assert.match(middle, /data-plugin-test-result="s1"/);
  assert.match(middle, /1 stream found/);
  assert.match(middle, /data-plugin-scraper-test="s2"[^>]*disabled[^>]*>Testing…</);
  pending.get("s2").reject(new Error("Repository blocked the test"));
  await settle();
  const after = manager.render();
  assert.deepEqual(calls, ["s1", "s2"]);
  assert.match(after, /data-plugin-test-result="s2"/);
  assert.match(after, /Test failed/);
  assert.match(after, /Repository blocked the test/);
  assert.match(after, /data-plugin-scrapers-test-all="repo-1">Test all</);
  assert.doesNotMatch(after, /Testing…|Working…/);
});
