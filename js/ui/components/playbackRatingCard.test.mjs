import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("rating dismiss shares Next Up styling and Save remains white when disabled", async () => {
  const css = await readFile(new URL("../../../css/components.css", import.meta.url), "utf8");
  const card = await readFile(new URL("./playbackRatingCard.js", import.meta.url), "utf8");
  const player = await readFile(
    new URL("../screens/player/playerScreen.js", import.meta.url),
    "utf8"
  );
  assert.match(player, /data-player-pointer-action="dismissNextEpisode"[^>]*>&#10005;/);
  assert.match(card, /"player-rating-card-dismiss", "✕"/);
  assert.match(
    css,
    /\.player-next-episode-dismiss,\s*\.player-rating-card \.player-rating-card-dismiss\s*\{[^}]*width: 26px;[^}]*height: 26px;/
  );
  assert.match(css, /\.player-rating-card \.player-rating-card-save\s*\{[^}]*background: #fff;/);
  assert.match(
    css,
    /\.player-rating-card \.player-rating-card-save:disabled\s*\{[^}]*opacity: 1;[^}]*color: #666;/
  );
});

class TestElement {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.dataset = {};
    this.style = { setProperty() {} };
    this.classList = { toggle() {} };
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  append(...children) {
    children.forEach((child) => this.appendChild(child));
  }

  replaceChildren(...children) {
    this.children = children;
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  addEventListener(name, listener) {
    (this.listeners[name] ||= []).push(listener);
  }

  dispatch(name, event = {}) {
    this.listeners[name]?.forEach((listener) => listener(event));
  }

  getBoundingClientRect() {
    return { left: 0, width: 30 };
  }
}

globalThis.document = { createElement: (tag) => new TestElement(tag) };
const { createPlaybackRatingCard } = await import("./playbackRatingCard.js");

test("playback rating card preserves controls and separates targets, selection and saving", () => {
  const events = [];
  const card = createPlaybackRatingCard({
    onSelect: (value) => events.push(["select", value]),
    onChooseTarget: (kind) => events.push(["target", kind]),
    onSave: () => events.push(["save"]),
    onDismiss: () => events.push(["dismiss"])
  });
  const [header, targets, actions, status] = card.element.children;
  const [starsMenu, save] = actions.children;
  const stars = starsMenu.children[0];
  const choices = [
    { kind: "episode", label: "Rate episode", detail: "S1 E2" },
    { kind: "series", label: "Rate series" }
  ];
  assert.equal(card.element.hidden, true);
  card.update({ targets: choices, selectedKind: "episode", value: 0 });
  assert.equal(card.element.hidden, false);
  assert.equal(header.children[0].children[1].textContent, "S1 E2");
  assert.equal(save.disabled, true);
  assert.equal(targets.children[0].attributes["aria-pressed"], "true");
  const seriesButton = targets.children[1];
  seriesButton.dispatch("click");
  stars.children[3].dispatch("click", { clientX: 25 });
  assert.deepEqual(events, [
    ["target", "series"],
    ["select", 8]
  ]);
  card.update({ targets: choices, selectedKind: "episode", value: 8 });
  assert.equal(targets.children[1], seriesButton);
  assert.equal(save.disabled, false);
  stars.children[3].dispatch("click", { clientX: 25 });
  assert.deepEqual(events.at(-1), ["select", 8], "selecting the same value never removes it");
  save.dispatch("click");
  header.children[1].dispatch("click");
  assert.deepEqual(events.slice(-2), [["save"], ["dismiss"]]);
  card.update({ targets: [], message: "Rating saved" });
  assert.equal(header.hidden, true);
  assert.equal(actions.hidden, true);
  assert.equal(status.textContent, "Rating saved");
  card.update(null);
  assert.equal(card.element.hidden, true);
});
