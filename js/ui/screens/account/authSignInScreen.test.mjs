import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./authSignInScreen.js", import.meta.url), "utf8");
function method(name, scope) {
  const start = source.search(new RegExp(`^  (async )?${name}\\(`, "m"));
  assert.notEqual(start, -1);
  const end = source.indexOf("\n  },", start) + 5;
  return new Function(...Object.keys(scope), `return ({${source.slice(start, end)}})`)(
    ...Object.values(scope)
  )[name];
}

async function signInFailingWith(error) {
  const screen = { renderDesktopBrowser() {} };
  await method("submitDesktopBrowserSignIn", {
    AuthManager: {
      async signInWithEmail() {
        throw error;
      }
    },
    Router: { getCurrent: () => "authSignIn" },
    t: (key) => key,
    console: { error() {} }
  }).call(screen, {
    preventDefault() {},
    currentTarget: { elements: { email: { value: "a@b.c" }, password: { value: "x" } } }
  });
  return screen.desktopError;
}

test("only a rejected sign-in blames the email or password", async () => {
  for (const status of [400, 401, 403, 422]) {
    assert.equal(
      await signInFailingWith(Object.assign(new Error("Login failed"), { status })),
      "auth_signin_error_credentials"
    );
  }
  for (const error of [
    new TypeError("Failed to fetch"),
    Object.assign(new Error("Login failed"), { status: 503 }),
    Object.assign(new Error("Login failed"), { status: 429 })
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
