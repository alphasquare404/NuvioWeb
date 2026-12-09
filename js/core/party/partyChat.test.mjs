// Party chat codecs/merge rules (official PartyModels.kt + PartyChat.kt limits).
import assert from "node:assert/strict";
import test from "node:test";
import {
  PARTY_CHAT_MAX_BODY,
  PARTY_CHAT_MEMORY_LIMIT,
  decodePartyChatMessage,
  mergePartyChatMessages,
  newPartyChatClientId,
  normalizePartyChatBody,
  partyChatKey
} from "./partyModels.js";

test("chat bodies are trimmed and capped like the native clients", () => {
  assert.equal(normalizePartyChatBody("  hello  "), "hello");
  assert.equal(normalizePartyChatBody("x".repeat(600)).length, PARTY_CHAT_MAX_BODY);
  assert.equal(normalizePartyChatBody(null), "");
});

test("client ids are 20 alphanumeric characters", () => {
  const id = newPartyChatClientId();
  assert.equal(id.length, 20);
  assert.match(id, /^[A-Za-z0-9]{20}$/);
  const deterministic = newPartyChatClientId({
    getRandomValues(bytes) {
      bytes.fill(0);
      return bytes;
    }
  });
  assert.equal(deterministic, "a".repeat(20));
});

test("a payload decodes with the official field names", () => {
  const message = decodePartyChatMessage({
    id: 7,
    member_id: "m1",
    name: "Ana",
    avatar_url: "https://cdn.example/a.png",
    avatar_color: "#1e88e5",
    body: "  hi there  ",
    client_id: "abc123",
    sent_at: 1000,
    mine: true
  });
  assert.equal(message.id, 7);
  assert.equal(message.member_id, "m1");
  assert.equal(message.body, "hi there");
  assert.equal(message.client_id, "abc123");
  assert.equal(message.sent_at, 1000);
  assert.equal(message.mine, true);
});

test("invalid payloads are dropped, not rendered", () => {
  assert.equal(decodePartyChatMessage(null), null);
  assert.equal(decodePartyChatMessage({ member_id: "m1", body: "   " }), null);
  assert.equal(decodePartyChatMessage({ body: "hello" }), null);
});

test("optimistic and server copies of one message merge by client id", () => {
  const optimistic = decodePartyChatMessage({
    member_id: "m1",
    body: "hello",
    client_id: "c1",
    sent_at: 1000,
    mine: true
  });
  optimistic.pending = true;
  const confirmed = decodePartyChatMessage({
    id: 12,
    member_id: "m1",
    body: "hello",
    client_id: "c1",
    sent_at: 1000
  });
  confirmed.mine = true;
  const merged = mergePartyChatMessages([optimistic], [confirmed]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 12);
  assert.equal(merged[0].pending, false);
  assert.equal(merged[0].mine, true);
});

test("history merges without duplicates and keeps the newest 200", () => {
  const current = [1, 2, 3].map((id) => ({ id, body: "m" + id, sent_at: id }));
  const incoming = [2, 3, 4, 5].map((id) => ({ id, body: "m" + id, sent_at: id }));
  const merged = mergePartyChatMessages(current, incoming);
  assert.deepEqual(
    merged.map((message) => message.id),
    [1, 2, 3, 4, 5]
  );
  const many = Array.from({ length: 250 }, (_, index) => ({
    id: index + 1,
    body: "x",
    sent_at: index
  }));
  const capped = mergePartyChatMessages([], many);
  assert.equal(capped.length, PARTY_CHAT_MEMORY_LIMIT);
  assert.equal(capped[0].id, 51);
  assert.equal(capped.at(-1).id, 250);
});

test("messages sort by server id with optimistic ones last", () => {
  const merged = mergePartyChatMessages(
    [{ id: 5, body: "b", sent_at: 5 }],
    [{ id: null, body: "pending", client_id: "c9", sent_at: 9 }]
  );
  assert.equal(partyChatKey(merged[0]), "i:5");
  assert.equal(partyChatKey(merged[1]), "c:c9");
  assert.equal(merged[1].body, "pending");
});
