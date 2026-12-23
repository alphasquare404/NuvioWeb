import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./settingsScreen.js", import.meta.url), "utf8");

function accountCard(state, name = "renderAccountNavCard") {
  const start = source.indexOf(`  ${name}(`);
  const end = source.indexOf("\n  },", start) + 5;
  const stubs = {
    LibrarySyncService: { getLastPullStatus: () => ({ state }) },
    t: (key, params, fallback) => fallback,
    escapeHtml: String,
    translateSectionCopy: (section) => section,
    iconSvg: () => "",
    SECTION_META: {},
    ROW_ICONS: {}
  };
  const screen = new Function(
    ...Object.keys(stubs),
    "return ({" + source.slice(start, end) + "})"
  )(...Object.values(stubs));
  screen.visibleSections = [{ id: "account", label: "Account" }];
  screen.model = { profiles: [], activeProfileId: "1" };
  return name === "renderAccountNavCard"
    ? screen[name](new Map([["account", 0]]))
    : screen[name]("user@example.invalid");
}

test("the account card says when synchronisation failed", () => {
  assert.match(accountCard("error"), /Sync paused/);
  assert.match(accountCard("ok"), /Online/);
  assert.match(accountCard("error", "renderAccountStatusCard"), /Sync paused/);
  assert.match(accountCard("ok", "renderAccountStatusCard"), /Signed in/);
});
