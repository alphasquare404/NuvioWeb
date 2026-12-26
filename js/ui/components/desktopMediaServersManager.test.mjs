import assert from "node:assert/strict";
import test from "node:test";
import { __mediaServerTestHooks, renderMediaServersPage } from "./desktopMediaServersManager.js";

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value)
};

function interpolate(template, params = []) {
  const values = Array.isArray(params) ? params : Object.values(params || {});
  return String(template)
    .replace(/%(\d+)\$s/g, (_, index) => values[Number(index) - 1] ?? "")
    .replace(/\\'/g, "'");
}

const t = (key, params = {}, fallback) => interpolate(fallback ?? key, params);

function seedConnections(servers = [], seerr = null) {
  storage.clear();
  storage.set(
    "mediaConnections",
    JSON.stringify({
      __profileScoped: true,
      version: 1,
      profiles: { 1: { servers, seerr } }
    })
  );
}

test("Media servers lists connected servers and the providers the web can sign into", () => {
  seedConnections();
  const html = renderMediaServersPage(t);
  assert.match(html, />Servers</);
  assert.match(html, />Add server</);
  assert.match(html, />Request server</);
  assert.match(html, />No servers connected yet\.</);
  assert.equal((html.match(/data-media-server-add=/g) || []).length, 2);
  assert.match(
    html,
    /data-media-server-add="jellyfin"[\s\S]*?assets\/icons\/jellyfin_logo\.png[\s\S]*?Jellyfin/
  );
  assert.match(
    html,
    /data-media-server-add="emby"[\s\S]*?assets\/icons\/emby_logo\.svg[\s\S]*?Emby/
  );
  assert.match(html, /Sign in with your server address and Jellyfin user\./);
  assert.match(html, /Sign in with your server address and Emby user\./);
  assert.match(html, /data-media-seerr-open[\s\S]*?assets\/brand\/seerr\.svg[\s\S]*?Seerr/);
  assert.match(html, /Request movies and shows through Seerr\./);
});

test("A connected server shows its name and identity in place of the empty row", () => {
  seedConnections([
    {
      id: "media:jellyfin:http://jellyfin.test:user1",
      kind: "jellyfin",
      name: "Home Jellyfin",
      url: "http://jellyfin.test",
      userId: "user1",
      token: "token",
      userName: "Demo"
    }
  ]);
  const html = renderMediaServersPage(t);
  assert.doesNotMatch(html, />No servers connected yet\.</);
  assert.match(
    html,
    /data-media-server-open="media:jellyfin:http:\/\/jellyfin\.test:user1"[\s\S]*?Home Jellyfin[\s\S]*?Jellyfin · Demo/
  );
  assert.match(html, /data-media-server-add="jellyfin"/);
});

test("A connected Seerr shows its identity on the Request server card", () => {
  seedConnections([], {
    name: "My Seerr",
    url: "https://seerr.test",
    userId: "7",
    token: "secret"
  });
  const html = renderMediaServersPage(t);
  assert.match(html, /data-media-seerr-open[\s\S]*?Seerr[\s\S]*?Connected as My Seerr/);
});

test("Server sign-in failures become readable messages", () => {
  const { signInErrorMessage } = __mediaServerTestHooks;
  assert.equal(signInErrorMessage({ status: 401 }, t), "Incorrect username or password.");
  assert.equal(signInErrorMessage({ status: 403 }, t), "This user does not have access.");
  assert.equal(signInErrorMessage({ status: 404 }, t), "Enter a valid server address.");
  assert.equal(
    signInErrorMessage(new TypeError("Failed to fetch"), t),
    "Could not reach the server."
  );
  assert.equal(
    signInErrorMessage({ message: "Server returned HTTP 500.", status: 500 }, t),
    "Could not connect to the server."
  );
});

test("Seerr sign-in failures distinguish the local and Jellyfin methods", () => {
  const { seerrSignInErrorMessage } = __mediaServerTestHooks;
  assert.match(
    seerrSignInErrorMessage({ status: 403 }, t, "jellyfin"),
    /Seerr refused the Jellyfin sign-in/
  );
  assert.match(seerrSignInErrorMessage({ status: 403 }, t, "local"), /Seerr refused sign-in/);
  assert.equal(
    seerrSignInErrorMessage(new TypeError("Failed to fetch"), t, "local"),
    "Could not reach this server from the browser."
  );
  assert.equal(
    seerrSignInErrorMessage({ message: "Seerr exploded." }, t, "local"),
    "Seerr exploded."
  );
});
