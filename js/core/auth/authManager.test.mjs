import assert from "node:assert/strict";
import test from "node:test";
import { AuthState } from "./authState.js";
import { AuthManager } from "./authManager.js";
import { SessionStore } from "../storage/sessionStore.js";
import { REMEMBER_ME_OFF_SESSION_MS } from "./rememberMePreference.js";

function storage(entries = {}) {
  const values = new Map(Object.entries(entries));
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    }
  };
}

function resetAuthManager() {
  AuthManager.state = AuthState.LOADING;
  AuthManager.cachedEffectiveUserId = null;
  AuthManager.cachedEffectiveUserSourceUserId = null;
  AuthManager.refreshPromise = null;
  AuthManager.lastRefreshFailureKind = null;
  AuthManager.sessionGeneration = 0;
  if (AuthManager.sessionExpiryTimer) {
    clearTimeout(AuthManager.sessionExpiryTimer);
    AuthManager.sessionExpiryTimer = null;
  }
}

async function withAuthGlobals({ localStorage, fetch, navigator }, callback) {
  const originalLocalStorage = globalThis.localStorage;
  const originalFetch = globalThis.fetch;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  globalThis.localStorage = localStorage;
  globalThis.fetch = fetch;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: navigator });
  resetAuthManager();
  try {
    await callback();
  } finally {
    globalThis.localStorage = originalLocalStorage;
    globalThis.fetch = originalFetch;
    if (originalNavigator) {
      Object.defineProperty(globalThis, "navigator", originalNavigator);
    } else {
      delete globalThis.navigator;
    }
    resetAuthManager();
  }
}

test("offline bootstrap reuses the existing owner marker only after a transient owner lookup failure", async () => {
  await withAuthGlobals(
    {
      localStorage: storage({
        access_token: "header.eyJzdWIiOiJ1c2VyIn0.signature",
        nuvioAccountOwnerMarker: "owner-a"
      }),
      fetch: async () => {
        throw new TypeError("Failed to fetch");
      },
      navigator: { onLine: false }
    },
    async () => {
      await AuthManager.bootstrap();
      assert.equal(AuthManager.getAuthState(), AuthState.AUTHENTICATED);
      assert.equal(await AuthManager.getEffectiveUserId(), "owner-a");
    }
  );
});

test("offline bootstrap never substitutes the cached owner for an authorization rejection", async () => {
  await withAuthGlobals(
    {
      localStorage: storage({
        access_token: "header.eyJzdWIiOiJ1c2VyIn0.signature",
        nuvioAccountOwnerMarker: "owner-a"
      }),
      fetch: async () => new Response("forbidden", { status: 403 }),
      navigator: { onLine: false }
    },
    async () => {
      await assert.rejects(() => AuthManager.bootstrap(), /forbidden/);
      assert.notEqual(AuthManager.getAuthState(), AuthState.AUTHENTICATED);
    }
  );
});

test("remember me off records a twelve-hour expiry that remember me on clears", async () => {
  await withAuthGlobals(
    {
      localStorage: storage(),
      fetch: async () => {
        throw new Error("unexpected fetch");
      },
      navigator: { onLine: true }
    },
    async () => {
      const startedAt = Date.now();
      AuthManager.applySessionLifetime(false);
      const expiresAt = SessionStore.sessionExpiresAt;
      assert.ok(expiresAt >= startedAt + REMEMBER_ME_OFF_SESSION_MS);
      assert.ok(expiresAt <= Date.now() + REMEMBER_ME_OFF_SESSION_MS);
      assert.equal(AuthManager.isSessionExpired(), false);
      AuthManager.applySessionLifetime(true);
      assert.equal(SessionStore.sessionExpiresAt, null);
      assert.equal(AuthManager.isSessionExpired(), false);
    }
  );
});

test("an expired remembered session signs out instead of refreshing", async () => {
  let fetchCount = 0;
  const data = storage({
    access_token: "header.eyJzdWIiOiJ1c2VyIn0.signature",
    refresh_token: "refresh-token",
    session_expires_at: String(Date.now() - 1000),
    nuvioAccountOwnerMarker: "owner-a"
  });
  await withAuthGlobals(
    {
      localStorage: data,
      fetch: async () => {
        fetchCount += 1;
        throw new Error("unexpected fetch");
      },
      navigator: { onLine: true }
    },
    async () => {
      await AuthManager.bootstrap();
      assert.equal(fetchCount, 0);
      assert.equal(AuthManager.getAuthState(), AuthState.SIGNED_OUT);
      assert.equal(data.getItem("access_token"), null);
      assert.equal(data.getItem("refresh_token"), null);
      assert.equal(data.getItem("session_expires_at"), null);
    }
  );
});

test("email sign-in applies the selected remember-me lifetime", async () => {
  const fetch = async (url) => {
    const target = String(url);
    if (target.includes("grant_type=password")) {
      return new Response(
        JSON.stringify({
          access_token: "header.eyJzdWIiOiJ1c2VyIn0.signature",
          refresh_token: "refresh-token"
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (target.includes("get_sync_owner")) {
      return new Response(JSON.stringify("owner-a"), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    throw new Error("unexpected fetch: " + target);
  };
  await withAuthGlobals(
    { localStorage: storage(), fetch, navigator: { onLine: true } },
    async () => {
      const startedAt = Date.now();
      await AuthManager.signInWithEmail("a@b.c", "secret", { rememberMe: false });
      assert.equal(AuthManager.getAuthState(), AuthState.AUTHENTICATED);
      const expiresAt = SessionStore.sessionExpiresAt;
      assert.ok(expiresAt >= startedAt + REMEMBER_ME_OFF_SESSION_MS);
      assert.ok(expiresAt <= Date.now() + REMEMBER_ME_OFF_SESSION_MS);
      await AuthManager.signInWithEmail("a@b.c", "secret", { rememberMe: true });
      assert.equal(SessionStore.sessionExpiresAt, null);
    }
  );
});
