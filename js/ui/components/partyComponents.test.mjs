// Confirmation markup and app-wide party event messaging.
import assert from "node:assert/strict";
import test from "node:test";
import { PartyEventType } from "../../core/party/partyModels.js";
import { openPartyConfirm, partyConfirmMarkup } from "./partyConfirm.js";
import {
  installPartyEffects,
  partyEventMessage,
  resetPartyEffectsForTests
} from "./partyEffects.js";

test("the confirmation markup carries both actions and the danger style", () => {
  const html = partyConfirmMarkup({
    title: "End the watch party?",
    message: "Everyone will be disconnected.",
    confirmLabel: "End",
    cancelLabel: "Keep watching",
    danger: true
  });
  assert.match(html, /End the watch party\?/);
  assert.match(html, /Everyone will be disconnected\./);
  assert.match(html, /data-party-confirm="accept"/);
  assert.match(html, /data-party-confirm="cancel"/);
  assert.match(html, /party-join-button is-danger/);
  assert.match(html, />End</);
  assert.match(html, />Keep watching</);
});

test("without a document the confirmation resolves false instead of acting", async () => {
  assert.equal(typeof globalThis.document, "undefined");
  assert.equal(await openPartyConfirm({ title: "Remove?" }), false);
});

test("party events map to user-facing messages", () => {
  assert.match(partyEventMessage({ type: PartyEventType.MemberJoined, name: "Ana" }), /Ana joined/);
  assert.match(partyEventMessage({ type: PartyEventType.MemberLeft, name: "Ana" }), /Ana left/);
  assert.match(partyEventMessage({ type: PartyEventType.Removed }), /removed/);
  assert.match(partyEventMessage({ type: PartyEventType.Ended }), /ended/);
  assert.match(
    partyEventMessage({ type: PartyEventType.MediaChanged, media: { title: "The Show" } }),
    /The Show/
  );
  assert.match(
    partyEventMessage({ type: PartyEventType.ControlChanged, hostOnly: true }),
    /Only the host/
  );
  assert.match(
    partyEventMessage({ type: PartyEventType.ControlChanged, hostOnly: false }),
    /Everyone/
  );
  assert.equal(partyEventMessage({ type: "unknown" }), "");
});

test("effects install once", () => {
  resetPartyEffectsForTests();
  const listeners = [];
  const repository = {
    subscribeEvents: (listener) => {
      listeners.push(listener);
      return () => {};
    },
    refreshAvailability: async () => true
  };
  assert.equal(installPartyEffects(repository), true);
  assert.equal(installPartyEffects(repository), false, "second install is a no-op");
  assert.equal(listeners.length, 1);
  resetPartyEffectsForTests();
});
