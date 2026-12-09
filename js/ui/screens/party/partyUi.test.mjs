// Watch party UI pieces that are pure enough to test without a browser:
// the status pill messages, the route screen markup and the web invite link.
import assert from "node:assert/strict";
import test from "node:test";
import { partyWebJoinLink } from "./partyLinks.js";
import {
  formatBehindDuration,
  partyNoticeMessage,
  partyPillMarkup,
  partyPillMessage
} from "./partyPill.js";
import {
  partyChatComposeMarkup,
  partyChatListMarkup,
  partyChatRowMarkup,
  partyScreenContent
} from "./partyScreenContent.js";

const KEY = "movie|tt1||";

function party(overrides = {}) {
  return {
    id: "p1",
    code: "AB23CD",
    memberId: "m2",
    hostMemberId: "m1",
    maxMembers: 8,
    hostOnly: false,
    sharing: false,
    connected: true,
    mediaKey: KEY,
    media: {
      type: "series",
      meta_type: "series",
      meta_id: "tt1",
      video_id: "tt1",
      title: "The Show",
      season: 2,
      episode: 5,
      episode_title: "Chapter Five",
      poster: "https://img.example/p.jpg"
    },
    members: [
      { id: "m1", display_name: "Host" },
      { id: "m2", display_name: "Guest" }
    ],
    presence: {
      m1: { member_id: "m1", status: "ready", media_key: KEY },
      m2: { member_id: "m2", status: "buffering", media_key: KEY }
    },
    ...overrides
  };
}

test("the pill follows upstream priority", () => {
  assert.equal(partyPillMessage({ connected: false }), "Reconnecting");
  assert.equal(
    partyPillMessage({ connected: false, waitingNames: ["Ana"] }),
    "Reconnecting",
    "connection state wins"
  );
  assert.equal(partyPillMessage({ waitingNames: ["Ana", "Ben"] }), "Waiting for Ana, Ben");
  assert.equal(partyPillMessage({ waiting: true }), "Waiting for everyone");
  assert.equal(partyPillMessage({ pausedBehind: true }), "Paused for you");
  assert.equal(partyPillMessage({ behindMs: 9000 }), "9s behind");
  assert.equal(partyPillMessage({}), null, "quiet party shows no pill");
  assert.equal(formatBehindDuration(125000), "2m 5s");
});

test("party actions become top toasts, not pill text", () => {
  assert.equal(partyNoticeMessage({ action: "Paused", name: "Ana" }), "Ana paused");
  assert.equal(partyNoticeMessage({ action: "Resumed", name: "Ana" }), "Ana resumed");
  assert.equal(
    partyNoticeMessage({ action: "Seeked", name: "Ana", positionMs: 125000 }),
    "Ana skipped to 2:05"
  );
  assert.equal(
    partyNoticeMessage({ action: "Speed", name: "Ana", rate: 1.5 }),
    "Ana changed the speed to 1.5x"
  );
  assert.equal(partyNoticeMessage(null), "");
  assert.equal(partyNoticeMessage({ action: "unknown" }), "");
});

test("the pill only offers catch up while the member is behind", () => {
  assert.equal(partyPillMarkup({ message: "" }), "");
  const plain = partyPillMarkup({ message: "Host paused" });
  assert.match(plain, /Host paused/);
  assert.doesNotMatch(plain, /data-party-action="catchUp"/);
  const behind = partyPillMarkup({ message: "9s behind", catchUp: true });
  assert.match(behind, /data-party-action="catchUp"/);
});

test("the join screen shows the code field and no party actions", () => {
  const html = partyScreenContent({ party: null, available: true, draftCode: "AB2" });
  assert.match(html, /data-party-code/);
  assert.match(html, /data-focus-key="party:join"/);
  assert.equal((html.match(/data-party-code-slot/g) || []).length, 6, "six code slots");
  assert.match(html, /value="A"/, "the draft code is kept in the slots");
  assert.match(html, /value="B"/);
  assert.match(html, /value="2"/);
  assert.doesNotMatch(html, /party-screen-tabs/, "no tabs before joining");
  assert.doesNotMatch(html, /party:leave/);
  assert.doesNotMatch(html, /party:end/);
});

test("an unavailable backend is explained instead of offering a join", () => {
  const html = partyScreenContent({ party: null, available: false });
  assert.match(html, /available right now/);
  assert.match(html, /data-focus-key="party:join"/);
});

test("the overview renders the party, members and the host's controls", () => {
  const html = partyScreenContent({
    party: party({ memberId: "m1" }),
    available: true,
    shared: null,
    message: ""
  });
  assert.match(html, /The Show/);
  assert.match(html, /S2 E5/);
  assert.match(html, /Hosted by Host/);
  assert.match(html, /AB2 3CD/);
  assert.match(html, /2 of 8 seats/);
  assert.match(html, /data-focus-key="party:copyCode"/);
  assert.match(html, /data-focus-key="party:copyLink"/);
  assert.match(html, /data-focus-key="party:openPlayer"/);
  assert.match(html, /data-focus-key="party:leave"/);
  assert.match(html, /data-focus-key="party:end"/, "the host can end the party");
  assert.match(html, /data-focus-key="party:remove:m2"/, "the host can remove a member");
  assert.match(html, /data-focus-key="party:hostOnly"/);
  assert.match(html, /data-focus-key="party:sharing"/);
  assert.match(html, /Buffering/, "member status is shown");
});

test("a guest overview has no host controls", () => {
  const html = partyScreenContent({
    party: party({ memberId: "m1", hostMemberId: "m2" }),
    available: true
  });
  assert.doesNotMatch(html, /party:end/);
  assert.doesNotMatch(html, /party:remove:/);
  assert.doesNotMatch(html, /party:hostOnly/);
  assert.doesNotMatch(html, /party:sharing/);
  assert.match(html, /data-focus-key="party:leave"/);
});

test("the shared source card only appears for the party's own media", () => {
  const matching = partyScreenContent({
    party: party(),
    available: true,
    shared: { media_key: KEY, url: "https://cdn.example/x.m3u8" }
  });
  assert.match(matching, /Shared by Host/);
  assert.match(matching, /data-focus-key="party:useStream"/);

  const other = partyScreenContent({
    party: party(),
    available: true,
    shared: { media_key: "movie|tt2||", url: "https://cdn.example/y.m3u8" }
  });
  assert.doesNotMatch(other, /party:useStream/);
});

test("the web invite link is browser-openable and rejects bad codes", () => {
  const location = { origin: "https://web.example" };
  assert.equal(partyWebJoinLink("ab2-3cd", location), "https://web.example/?party=AB23CD");
  assert.equal(partyWebJoinLink("ABC", location), "");
  assert.equal(partyWebJoinLink("AB23CD", { origin: "" }), "");
});

test("the route overview shows the chat card with its compose row", () => {
  const html = partyScreenContent({
    party: party({ memberId: "m1" }),
    available: true,
    messages: [
      { id: 2, member_id: "m2", name: "Guest", body: "hello", sent_at: 2000, mine: false }
    ],
    chatDraft: "typing"
  });
  assert.match(html, /data-party-chat-list/);
  assert.match(html, /data-party-chat-input/);
  assert.match(html, /data-focus-key="party:chatSend"/);
  assert.match(html, /hello/);
  assert.match(html, /value="typing"/);
});

test("chat rows escape text and expose retry only for failed sends", () => {
  const mine = partyChatRowMarkup(
    { body: "hi <script>", client_id: "c1", mine: true, pending: true },
    "route"
  );
  assert.match(mine, /is-mine/);
  assert.match(mine, /hi &lt;script&gt;/);
  assert.match(mine, /party-chat-pending/);
  assert.doesNotMatch(
    mine,
    /data-focus-key="party:chatRetry:/,
    "a pending send has nothing to retry"
  );

  const failed = partyChatRowMarkup(
    { body: "oops", client_id: "c2", mine: true, failed: true },
    "route"
  );
  assert.match(failed, /is-failed/);
  assert.match(failed, /data-focus-key="party:chatRetry:c2"/);
  assert.match(failed, /Not sent\. Tap to retry/);
  assert.match(failed, />Retry</);

  const panelFailed = partyChatRowMarkup({ body: "x", client_id: "c3", failed: true }, "panel");
  assert.match(panelFailed, /data-party-action="chatRetry"/);
  assert.match(panelFailed, /data-client-id="c3"/);
});

test("the empty chat and the compose row switch between route and panel actions", () => {
  assert.match(partyChatListMarkup([], "route"), /No messages yet/);
  assert.match(partyChatComposeMarkup({ mode: "route" }), /data-focus-key="party:chatSend"/);
  assert.match(partyChatComposeMarkup({ mode: "panel" }), /data-party-action="chatSend"/);
  assert.match(partyChatComposeMarkup({ draft: 'a"b', mode: "panel" }), /value="a&quot;b"/);
});
