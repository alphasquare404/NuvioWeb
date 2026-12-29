import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AuthManager } from "../../../core/auth/authManager.js";

const source = readFileSync(new URL("./authSignInScreen.js", import.meta.url), "utf8");
function method(name, scope) {
  const start = source.search(new RegExp(`^  (async )?${name}\\(`, "m"));
  assert.notEqual(start, -1);
  const end = source.indexOf("\n  },", start) + 5;
  return new Function(...Object.keys(scope), `return ({${source.slice(start, end)}})`)(
    ...Object.values(scope)
  )[name];
}

async function signInWith(authManager) {
  const screen = { renderDesktopBrowser() {} };
  await method("submitDesktopBrowserSignIn", {
    AuthManager: authManager,
    Router: { getCurrent: () => "authSignIn" },
    t: (key) => key,
    console: { error() {} }
  }).call(screen, {
    preventDefault() {},
    currentTarget: { elements: { email: { value: "a@b.c" }, password: { value: "x" } } }
  });
  return screen.desktopError;
}

function signInFailingWith(error) {
  return signInWith({
    async signInWithEmail() {
      throw error;
    }
  });
}

// Runs the real AuthManager against a fake account service.
async function signInAgainst(fetch) {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key)
  };
  globalThis.fetch = fetch;
  try {
    return await signInWith(AuthManager);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalLocalStorage;
  }
}

test("only a rejected sign-in blames the email or password", async () => {
  for (const status of [400, 401, 403, 422]) {
    assert.equal(
      await signInFailingWith(Object.assign(new Error("Login failed"), { authStatus: status })),
      "auth_signin_error_credentials"
    );
  }
  for (const error of [
    new TypeError("Failed to fetch"),
    Object.assign(new Error("Login failed"), { authStatus: 503 }),
    Object.assign(new Error("Login failed"), { authStatus: 429 })
  ]) {
    assert.equal(await signInFailingWith(error), "auth_signin_error_unavailable");
  }
});

test("the typed email survives a re-render of the sign-in form", () => {
  let html = "";
  const container = {
    set innerHTML(value) {
      html = value;
    },
    querySelector: (selector) => (selector === "#desktop-auth-email" ? { value: 'a"b@c.d' } : null)
  };
  method("renderDesktopBrowser", {
    escapeHtml: (value) => String(value).replace(/"/g, "&quot;"),
    t: (key) => key,
    I18n: { t: (key) => key },
    isRememberMeEnabled: () => true,
    renderInstallBanner: () => ""
  }).call({ container });
  assert.match(html, /name="email"\s+value="a&quot;b@c\.d"/);
});

test("an unconfirmed email asks for confirmation", async () => {
  const refusal = { code: 400, error_code: "email_not_confirmed", msg: "Email not confirmed" };
  assert.equal(
    await signInAgainst(async () => new Response(JSON.stringify(refusal), { status: 400 })),
    "auth_signin_error_unconfirmed"
  );
});

test("a session setup failure after accepted credentials is a service problem", async () => {
  const requests = [];
  const message = await signInAgainst(async (url) => {
    requests.push(String(url));
    if (String(url).includes("grant_type=password")) {
      return new Response(JSON.stringify({ access_token: "a.b.c", refresh_token: "refresh" }));
    }
    return new Response("forbidden", { status: 403 });
  });
  assert.ok(requests.some((url) => url.includes("get_sync_owner")));
  assert.equal(message, "auth_signin_error_unavailable");
});
