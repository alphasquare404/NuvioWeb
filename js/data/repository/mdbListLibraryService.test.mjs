import assert from "node:assert/strict";
import test from "node:test";

const memory = new Map();
globalThis.localStorage = {
  getItem(key) {
    return memory.has(key) ? memory.get(key) : null;
  },
  setItem(key, value) {
    memory.set(key, String(value));
  },
  removeItem(key) {
    memory.delete(key);
  },
  clear() {
    memory.clear();
  }
};

const { parseMdbListUserLists, parseMdbListWatchlist } = await import("./mdbListLibraryService.js");

test("MDBList watchlist maps movie and show rows into Library entries", () => {
  const entries = parseMdbListWatchlist([
    {
      id: 101,
      imdb_id: "tt101",
      title: "Movie",
      release_year: 2024,
      mediatype: "movie",
      poster: "/poster.jpg",
      backdrop: "https://example.com/backdrop.jpg",
      description: "Synopsis",
      genres: ["Action", { name: "Drama" }],
      added_at: "2026-09-01T12:00:00Z"
    },
    {
      id: 202,
      title: "Series",
      release_year: 2023,
      mediatype: "show",
      ids: { imdb: "tt202", tmdb: 202 }
    }
  ]);
  assert.equal(entries.length, 2);
  assert.deepEqual(
    {
      id: entries[0].id,
      type: entries[0].type,
      name: entries[0].name,
      poster: entries[0].poster,
      genres: entries[0].genres,
      listKeys: entries[0].listKeys,
      imdbId: entries[0].imdbId
    },
    {
      id: "tt101",
      type: "movie",
      name: "Movie",
      poster: "https://image.tmdb.org/t/p/w500/poster.jpg",
      genres: ["Action", "Drama"],
      listKeys: ["watchlist"],
      imdbId: "tt101"
    }
  );
  assert.equal(entries[0].listMeta.watchlist.traktRank, null);
  assert.equal(entries[1].id, "tt202");
  assert.equal(entries[1].type, "series");
  assert.equal(entries[1].tmdbId, 202);
});

test("MDBList user lists keep static personal lists and their tab keys", () => {
  const lists = parseMdbListUserLists({
    lists: [
      {
        id: 9,
        name: "Best of 2026",
        type: "static",
        private: true,
        description: "Kept",
        updated_at: "2026-09-01T12:00:00Z"
      },
      { id: 10, name: "Dynamic", type: "dynamic" },
      { id: 11, name: "No name" }
    ]
  });
  assert.equal(lists.length, 2);
  assert.equal(lists[0].key, "list:9");
  assert.equal(lists[0].title, "Best of 2026");
  assert.equal(lists[0].type, "personal");
  assert.equal(lists[0].privacy, "private");
  assert.equal(lists[1].key, "list:11");
});

test("MDBList watchlist accepts object pages and drops rows without external ids", () => {
  const entries = parseMdbListWatchlist({
    movies: [{ id: 303, title: "Only TMDB", mediatype: "movie" }],
    shows: [{ id: 404, title: "Broken", mediatype: "show" }, { title: "No ids" }]
  });
  assert.equal(entries.length, 2);
  assert.equal(entries[0].id, "tmdb:303");
  assert.equal(entries[1].id, "tmdb:404");
});

test("MDBList loads paged read-only lists and restricts writes to owned static lists", async () => {
  const { MdbListLibraryService: service } = await import("./mdbListLibraryService.js");
  const { MdbListAuthService: auth } = await import("./mdbListAuthService.js");
  const { ProfileManager } = await import("../../core/profile/profileManager.js");
  const original = {
    auth: auth.isAuthenticated,
    state: auth.getCurrentAuthState,
    api: auth.apiRequest,
    profile: ProfileManager.getActiveProfileId
  };
  const calls = [];
  auth.isAuthenticated = () => true;
  auth.getCurrentAuthState = () => ({ userId: 7 });
  ProfileManager.getActiveProfileId = () => "test";
  auth.apiRequest = async (path, options = {}) => {
    calls.push({ path, ...options });
    let payload = [];
    let headers = new Headers();
    if (path === "/lists/user")
      payload = {
        lists: [
          { id: 1, name: "Mine", type: "static", user_id: 7, private: true },
          { id: 2, name: "Dynamic", type: "dynamic", user_id: 7 },
          { id: 9, name: "Other", type: "static", user_id: 8 }
        ]
      };
    if (path === "/external/lists/user") payload = [{ id: 3, name: "External" }];
    if (path === "/lists/liked") {
      payload = { lists: [{ id: options.query.cursor ? 5 : 4, name: "Liked" }] };
      if (!options.query.cursor) headers = new Headers({ "X-Next-Cursor": "next" });
    }
    if (path.endsWith("/items"))
      payload = { movies: [{ id: 10, title: "Movie" }], shows: [{ id: 11, title: "Show" }] };
    if (path === "/lists/user/add") payload = { id: 6 };
    if (options.method === "PUT" || options.method === "DELETE") payload = { success: true, id: 1 };
    return { response: { ok: true, status: 200, headers }, payload };
  };
  try {
    service.clearCache();
    const [items, tabs] = await Promise.all([service.getItems(), service.getListTabs()]);
    assert.equal(calls.filter((c) => c.path === "/lists/user").length, 1);
    assert.deepEqual(
      tabs.map((t) => t.key),
      [
        "watchlist",
        "list:1",
        "mdblist:dynamic:2",
        "mdblist:external:3",
        "mdblist:liked:4",
        "mdblist:liked:5"
      ]
    );
    assert.equal(items.find((i) => i.type === "series").listKeys.length, 6);
    const membership = await service.getMembershipSnapshot({ id: "tmdb:10" });
    assert.equal(membership.listMembership["list:1"], true);
    assert.equal(membership.listMembership["mdblist:dynamic:2"], false);
    await assert.rejects(service.updateList("mdblist:dynamic:2", "Bad", "", "private"));
    await assert.rejects(service.deleteList("list:9"));
    await assert.rejects(service.createList("Bad", "description", "private"));
    assert.equal(await service.createList(" New ", "", "public"), "list:6");
    await service.updateList("list:1", "Updated", "", "private");
    await service.deleteList("list:1");
    assert.ok(
      calls.some(
        (c) =>
          c.path === "/lists/user/add" &&
          c.method === "POST" &&
          c.body.name === "New" &&
          c.body.private === false
      )
    );
    assert.ok(calls.some((c) => c.path === "/lists/1" && c.method === "PUT"));
    assert.ok(calls.some((c) => c.path === "/lists/1" && c.method === "DELETE"));
    assert.ok(calls.some((c) => c.path === "/external/lists/3/items"));
  } finally {
    auth.isAuthenticated = original.auth;
    auth.getCurrentAuthState = original.state;
    auth.apiRequest = original.api;
    ProfileManager.getActiveProfileId = original.profile;
    service.clearCache();
  }
});

test("MDBList rejects stale profile reads and explicit rate-limited refresh", async () => {
  const { MdbListLibraryService: service } = await import("./mdbListLibraryService.js");
  const { MdbListAuthService: auth } = await import("./mdbListAuthService.js");
  const { ProfileManager } = await import("../../core/profile/profileManager.js");
  const original = {
    auth: auth.isAuthenticated,
    state: auth.getCurrentAuthState,
    api: auth.apiRequest,
    profile: ProfileManager.getActiveProfileId
  };
  let profile = "A",
    release;
  auth.isAuthenticated = () => true;
  auth.getCurrentAuthState = () => ({ userId: 7 });
  ProfileManager.getActiveProfileId = () => profile;
  auth.apiRequest = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  try {
    service.clearCache();
    const pending = service.getItems();
    profile = "B";
    release({ response: { ok: true }, payload: [] });
    await assert.rejects(pending, { code: "mdblist_scope_changed" });
    let requests = 0;
    auth.apiRequest = async () => {
      requests++;
      return {
        response: { ok: false, status: 429, headers: new Headers({ "Retry-After": "120" }) },
        payload: {}
      };
    };
    await assert.rejects(service.refresh(), { status: 429 });
    await assert.rejects(service.getItems(), { status: 429 });
    assert.equal(requests, 1);
  } finally {
    auth.isAuthenticated = original.auth;
    auth.getCurrentAuthState = original.state;
    auth.apiRequest = original.api;
    ProfileManager.getActiveProfileId = original.profile;
    service.clearCache();
  }
});

test("reused per-list rows do not retain removed memberships", async () => {
  const { MdbListLibraryService: service } = await import("./mdbListLibraryService.js");
  const { MdbListAuthService: auth } = await import("./mdbListAuthService.js");
  const original = {
    auth: auth.isAuthenticated,
    state: auth.getCurrentAuthState,
    api: auth.apiRequest
  };
  let updated = false;
  auth.isAuthenticated = () => true;
  auth.getCurrentAuthState = () => ({ userId: 7 });
  auth.apiRequest = async (path) => {
    let payload = [];
    if (path === "/lists/user")
      payload = {
        lists: [
          { id: 1, name: "First", type: "static", updated_at: "2026-01-01" },
          {
            id: 2,
            name: "Second",
            type: "static",
            updated_at: updated ? "2026-02-01" : "2026-01-01"
          }
        ]
      };
    if (path === "/lists/1/items" || (path === "/lists/2/items" && !updated)) {
      payload = [{ id: 10, mediatype: "movie", title: "Movie" }];
    }
    return { response: { ok: true }, payload };
  };
  try {
    service.clearCache();
    assert.deepEqual((await service.getItems())[0].listKeys, ["list:1", "list:2"]);
    updated = true;
    assert.deepEqual((await service.getItems({ maxAgeMs: 0 }))[0].listKeys, ["list:1"]);
  } finally {
    auth.isAuthenticated = original.auth;
    auth.getCurrentAuthState = original.state;
    auth.apiRequest = original.api;
    service.clearCache();
  }
});

test("MDBList auth never retries a request with a replacement account", async () => {
  const { MdbListAuthService: auth } = await import("./mdbListAuthService.js");
  const { MdbListAuthStore: store } = await import("../local/mdbListAuthStore.js");
  const { ProfileManager } = await import("../../core/profile/profileManager.js");
  const previous = {
    get: store.get,
    profile: ProfileManager.getActiveProfileId,
    fetch: globalThis.fetch,
    window: globalThis.window
  };
  let token = "old",
    release;
  let requests = 0;
  store.get = () => ({ accessToken: token, refreshToken: token, expiresAt: null });
  ProfileManager.getActiveProfileId = () => "A";
  globalThis.window = { location: { origin: "https://test.invalid" } };
  globalThis.fetch = () => {
    requests++;
    return new Promise((resolve) => {
      release = resolve;
    });
  };
  try {
    const pending = auth.apiRequest("/lists/user");
    await new Promise((resolve) => setImmediate(resolve));
    token = "new";
    release(new Response("", { status: 401 }));
    await assert.rejects(pending, /account changed/);
    assert.equal(requests, 1);
  } finally {
    store.get = previous.get;
    ProfileManager.getActiveProfileId = previous.profile;
    globalThis.fetch = previous.fetch;
    if (previous.window === undefined) delete globalThis.window;
    else globalThis.window = previous.window;
  }
});

test("MDBList auth does not save a refreshed token into a different profile", async () => {
  const { MdbListAuthService: auth } = await import("./mdbListAuthService.js");
  const { MdbListAuthStore: store } = await import("../local/mdbListAuthStore.js");
  const { ProfileManager } = await import("../../core/profile/profileManager.js");
  const previous = {
    get: store.get,
    save: store.saveToken,
    profile: ProfileManager.getActiveProfileId,
    fetch: globalThis.fetch
  };
  let profile = "A",
    release,
    saved = false;
  store.get = () => ({ accessToken: "old", refreshToken: "refresh" });
  store.saveToken = () => {
    saved = true;
  };
  ProfileManager.getActiveProfileId = () => profile;
  globalThis.fetch = (url) =>
    String(url).endsWith("/health")
      ? Promise.resolve(Response.json({ configured: true }))
      : new Promise((resolve) => {
          release = resolve;
        });
  try {
    const pending = auth.refreshTokenIfNeeded(true);
    while (!release) await new Promise((resolve) => setImmediate(resolve));
    profile = "B";
    release(Response.json({ access_token: "new" }));
    await assert.rejects(pending, { code: "mdblist_scope_changed" });
    assert.equal(saved, false);
  } finally {
    store.get = previous.get;
    store.saveToken = previous.save;
    ProfileManager.getActiveProfileId = previous.profile;
    globalThis.fetch = previous.fetch;
  }
});
