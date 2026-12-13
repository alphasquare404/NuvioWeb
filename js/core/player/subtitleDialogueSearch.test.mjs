import assert from "node:assert/strict";
import test from "node:test";
import { indexSubtitleDialogue, searchSubtitleDialogue } from "./subtitleDialogueSearch.js";

test("search updates from the first letter and highlights formatted dialogue", () => {
  const index = indexSubtitleDialogue([
    { startTime: 9, endTime: 10, text: "Pulang." },
    { start: 2, end: 4, text: "<i>Aku mau</i>\npulang!" },
    { start: 4, end: 5, text: "Besok." }
  ]);
  assert.deepEqual(
    searchSubtitleDialogue(index, "P").map(({ start }) => start),
    [2, 9]
  );
  assert.deepEqual(searchSubtitleDialogue(index, "pulang besok"), [
    { start: 2, text: "Aku mau pulang! Besok.", matchStart: 8, matchEnd: 21 }
  ]);
  assert.deepEqual(searchSubtitleDialogue(index, "!!"), []);
});

test("sliding into a different scene does not match a continuous phrase", () => {
  const index = indexSubtitleDialogue([
    { start: 1, end: 2, text: "Wait for" },
    { start: 6, end: 7, text: "me." }
  ]);
  assert.deepEqual(searchSubtitleDialogue(index, "wait for me"), []);
});
