import assert from "node:assert/strict";
import test from "node:test";
import { AuthState } from "../auth/authState.js";
import { createPartyRepository } from "./partyRepository.js";

function media(overrides = {}) {
  return {
    type: "series",
    meta_id: "tt1",
    meta_type: "series",
    video_id: "tt1:1:1",
    season: 1,
    episode: 1,
    title: "Show",
    ...overrides
  };
}

function snapshot({ memberId = "m1", hostMemberId = "m1", code = "AB23CD" } = {}) {
  return {
    party: {
      id: "p1",
      code,
      host_member_id: hostMemberId,
      host_only: false,
      max_members: 8,
      media: media(),
      playback: null
    },
    members: [
      { id: "m1", display_name: "Host", avatar_url: null, avatar_color: null },
      { id: "m2", display_name: "Guest", avatar_url: null, avatar_color: null }
    ],
    member_id: memberId,
    server_time_ms: 1_000_000
  };
}

function fakeApi({ enabled = true, memberId = "m1", hostMemberId = "m1", calls } = {}) {
  const log = calls || [];
  const api = {
    calls: log,
    enabled: async () => enabled,
    clock: async () => 1_000_000,
    create: async () => {
      log.push("create");
      return snapshot({ memberId, hostMemberId });
    },
    join: async (code) => {
      log.push("join:" + code);
      return snapshot({ memberId, hostMemberId });
    },
    preview: async () => ({ media: media(), host: null, members: 1, max_members: 8 }),
    heartbeat: async () => snapshot({ memberId, hostMemberId }),
    update: async () => snapshot({ memberId, hostMemberId }),
    leave: async () => {
      log.push("leave");
      return { party: null, members: [], member_id: null, error: null };
    },
    end: async () => {
      log.push("end");
      return { party: null, members: [], member_id: null, error: null };
    },
    setHostOnly: async (partyId, deviceId, hostOnly) => {
      log.push("hostOnly:" + hostOnly);
      const result = snapshot({ memberId, hostMemberId });
      result.party.host_only = hostOnly;
      return result;
    },
    removeMember: async () => snapshot({ memberId, hostMemberId })
  };
  return api;
}

function fakeSocket() {
  const sent = [];
  const channels = [];
  const socket = {
    channel(topic, options) {
      const channel = {
        topic,
        options,
        sent,
        subscribe() {
          this.subscribed = true;
        },
        send(event, payload) {
          sent.push({ event, payload });
          return true;
        },
        track() {},
        onBroadcast(listener) {
          this.broadcast = listener;
          return () => {};
        },
        onPresence(listener) {
          this.presence = listener;
          return () => {};
        },
        onStatus(listener) {
          this.status = listener;
          return () => {};
        }
      };
      channels.push(channel);
      return channel;
    }
  };
  return { socket, sent, channels };
}

function fakeAuth(state = AuthState.AUTHENTICATED) {
  let current = state;
  const listeners = new Set();
  return {
    getAuthState: () => current,
    isAccessTokenExpired: () => false,
    refreshSessionIfNeeded: async () => true,
    subscribe(listener) {
      listeners.add(listener);
      listener(current);
      return () => listeners.delete(listener);
    },
    setState(next) {
      current = next;
      listeners.forEach((listener) => listener(next));
    }
  };
}

function makeRepo({
  api = fakeApi(),
  auth = fakeAuth(),
  identity = async () => ({
    deviceId: "dev-web",
    displayName: "Web",
    avatarUrl: null,
    avatarColor: null,
    profileIndex: 1
  })
} = {}) {
  const { socket, sent, channels } = fakeSocket();
  const repo = createPartyRepository({
    api,
    auth,
    identity,
    createSocket: () => socket,
    serverCapable: () => true,
    setTimer: () => 0,
    clearTimer: () => {}
  });
  return { repo, api, auth, socket, sent, channels };
}

test("availability is gated by the configured backend and the enabled RPC", async () => {
  const { repo } = makeRepo();
  await repo.refreshAvailability();
  assert.equal(repo.isAvailable(), true);
  assert.equal(repo.canUse(), true);

  const disabled = makeRepo({ api: fakeApi({ enabled: false }) });
  await disabled.repo.refreshAvailability();
  assert.equal(disabled.repo.isAvailable(), false);
});

test("creating a party keeps the server room size and host identity", async () => {
  const { repo, channels } = makeRepo();
  await repo.refreshAvailability();
  assert.equal(await repo.create(media()), null);
  const state = repo.getState();
  assert.equal(state.party.id, "p1");
  assert.equal(state.party.code, "AB23CD");
  assert.equal(state.party.memberId, "m1");
  assert.equal(state.party.hostMemberId, "m1");
  assert.equal(state.party.maxMembers, 8);
  assert.equal(state.party.members.length, 2);
  // The invite matches NuvioTVSmart: a link into the native app, not a web URL.
  assert.equal(state.party.inviteLink, "nuvio://party/AB23CD");
  assert.equal(channels.length, 1);
  assert.equal(channels[0].topic, "watch-party:p1");
});

test("signed-out members cannot create or join", async () => {
  const { repo, api } = makeRepo({ auth: fakeAuth(AuthState.SIGNED_OUT) });
  await repo.refreshAvailability();
  const result = await repo.create(media());
  assert.equal(result, "SignInRequired");
  assert.equal(api.calls.includes("create"), false);
});

test("host-only changes come from the host and are pushed to the backend", async () => {
  const host = makeRepo({ api: fakeApi({ memberId: "m1", hostMemberId: "m1" }) });
  await host.repo.refreshAvailability();
  await host.repo.create(media());
  await host.repo.setHostOnly(true);
  assert.equal(host.repo.getState().party.hostOnly, true);
  assert.ok(host.api.calls.includes("hostOnly:true"));

  const guest = makeRepo({ api: fakeApi({ memberId: "m2", hostMemberId: "m1" }) });
  await guest.repo.refreshAvailability();
  await guest.repo.join("AB23CD");
  const before = guest.api.calls.filter((entry) => entry.startsWith("hostOnly")).length;
  await guest.repo.setHostOnly(true);
  assert.equal(guest.api.calls.filter((entry) => entry.startsWith("hostOnly")).length, before);
});

test("the host broadcasts a shareable stream and guests receive it", async () => {
  const host = makeRepo({ api: fakeApi({ memberId: "m1", hostMemberId: "m1" }) });
  await host.repo.refreshAvailability();
  await host.repo.create(media());
  host.repo.setSharing(true);
  host.repo.shareStream({
    media_key: "series|tt1|1|1",
    url: "https://cdn.example/video.mkv",
    headers: {},
    response_headers: {},
    name: "1080p"
  });
  const streamEvent = host.sent.find((entry) => entry.event === "stream");
  assert.ok(streamEvent);
  assert.equal(streamEvent.payload.stream.url, "https://cdn.example/video.mkv");

  const guest = makeRepo({ api: fakeApi({ memberId: "m2", hostMemberId: "m1" }) });
  await guest.repo.refreshAvailability();
  await guest.repo.join("AB23CD");
  const channel = guest.channels[0];
  channel.broadcast("stream", {
    member_id: "m1",
    stream: {
      media_key: "series|tt1|1|1",
      url: "https://cdn.example/video.mkv",
      headers: {},
      response_headers: {},
      name: "1080p"
    }
  });
  assert.equal(guest.repo.getSharedStream().url, "https://cdn.example/video.mkv");
  assert.equal(guest.repo.getSharedStream().media_key, "series|tt1|1|1");
});

test("leaving and ending tear the local session down", async () => {
  const leave = makeRepo();
  await leave.repo.refreshAvailability();
  await leave.repo.create(media());
  await leave.repo.leave();
  assert.equal(leave.repo.getState().party, null);
  assert.ok(leave.api.calls.includes("leave"));

  const end = makeRepo();
  await end.repo.refreshAvailability();
  await end.repo.create(media());
  await end.repo.end();
  assert.equal(end.repo.getState().party, null);
  assert.ok(end.api.calls.includes("end"));
});

test("joining normalizes the code and keeps the guest identity", async () => {
  const { repo, api } = makeRepo({ api: fakeApi({ memberId: "m2", hostMemberId: "m1" }) });
  await repo.refreshAvailability();
  assert.equal(await repo.join("ab2-3 cd"), null);
  assert.ok(api.calls.includes("join:AB23CD"));
  assert.equal(repo.getState().party.memberId, "m2");
  assert.equal(repo.getState().party.hostMemberId, "m1");
});

// ---- Watch party chat ----
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function chatApi(overrides = {}) {
  const api = fakeApi();
  api.listMessages = async () => ({ messages: [], error: null });
  api.sendMessage = async () => null;
  return Object.assign(api, overrides);
}

test("a sent chat message is optimistic, then replaced by the server row", async () => {
  const pending = deferred();
  let sentClientId = null;
  let sentBody = null;
  const api = chatApi({
    sendMessage: async (partyId, deviceId, body, clientId) => {
      sentClientId = clientId;
      sentBody = body;
      return pending.promise;
    }
  });
  const { repo } = makeRepo({ api });
  await repo.refreshAvailability();
  await repo.create(media());

  const sending = repo.sendMessage("  hello  ");
  const optimistic = repo.getMessages();
  assert.equal(optimistic.length, 1);
  assert.equal(optimistic[0].body, "hello");
  assert.equal(optimistic[0].pending, true);
  assert.equal(optimistic[0].mine, true);
  assert.equal(sentBody, "hello");
  assert.equal(sentClientId.length, 20);

  pending.resolve({
    message: {
      id: 9,
      member_id: "m1",
      name: "Web",
      body: "hello",
      client_id: sentClientId,
      sent_at: 1000
    },
    error: null
  });
  assert.equal(await sending, null);
  const confirmed = repo.getMessages();
  assert.equal(confirmed.length, 1);
  assert.equal(confirmed[0].id, 9);
  assert.equal(confirmed[0].pending, false);
  assert.equal(confirmed[0].mine, true);
});

test("a failed chat message is marked failed and can be retried", async () => {
  let attempts = 0;
  const api = chatApi({
    sendMessage: async () => {
      attempts += 1;
      return attempts === 1
        ? null
        : { message: { id: 3, member_id: "m1", body: "hi", sent_at: 1000 }, error: null };
    }
  });
  const { repo } = makeRepo({ api });
  await repo.refreshAvailability();
  await repo.create(media());

  assert.equal(await repo.sendMessage("hi"), "Network");
  const failed = repo.getMessages()[0];
  assert.equal(failed.failed, true);
  assert.equal(failed.pending, false);

  assert.equal(await repo.retryMessage(failed.client_id), null);
  assert.equal(repo.getMessages()[0].id, 3);
  assert.equal(repo.getMessages()[0].failed, false);
});

test("chat broadcasts and history merge without duplicates; leaving clears it", async () => {
  const api = chatApi({
    listMessages: async () => ({
      messages: [
        { id: 4, member_id: "m2", name: "Guest", body: "yo", sent_at: 4000 },
        { id: 5, member_id: "m2", name: "Guest", body: "hi", sent_at: 5000 }
      ],
      error: null
    })
  });
  const { repo, channels } = makeRepo({ api });
  await repo.refreshAvailability();
  await repo.create(media());
  await new Promise((resolve) => setImmediate(resolve));

  // The broadcast of the same row must not duplicate the history entry.
  channels[0].broadcast("chat", {
    id: 5,
    member_id: "m2",
    name: "Guest",
    body: "hi",
    sent_at: 5000
  });
  channels[0].broadcast("chat", {
    id: 6,
    member_id: "m2",
    name: "Guest",
    body: "new",
    sent_at: 6000
  });
  const messages = repo.getMessages();
  assert.equal(messages.filter((message) => message.id === 5).length, 1);
  assert.equal(messages.find((message) => message.id === 6).body, "new");
  assert.equal(messages.find((message) => message.id === 5).mine, false);

  await repo.leave();
  assert.deepEqual(repo.getMessages(), []);
});

test("chat bodies are capped before they reach the API", async () => {
  let sentBody = null;
  const api = chatApi({
    sendMessage: async (partyId, deviceId, body) => {
      sentBody = body;
      return { message: null, error: "signed out" };
    }
  });
  const { repo } = makeRepo({ api });
  await repo.refreshAvailability();
  await repo.create(media());
  await repo.sendMessage("x".repeat(600));
  assert.equal(sentBody.length, 500);
});
