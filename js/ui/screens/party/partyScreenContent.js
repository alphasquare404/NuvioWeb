// Markup for the watch party route. Kept free of Router/navigation imports so it
// can be unit tested (and reused) without booting the navigation stack.
import { I18n } from "../../../i18n/index.js";
import {
  PartyError,
  PartyMemberStatus,
  formatPartyCode,
  isPartyHost,
  partyMember
} from "../../../core/party/partyModels.js";

export function t(key, params = [], fallback = key) {
  return I18n.t(key, params, { fallback });
}

export function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function escapeAttribute(value = "") {
  return escapeHtml(value).replaceAll("'", "&#39;");
}

function statusLabel(status) {
  switch (status) {
    case PartyMemberStatus.Buffering:
      return t("party_status_buffering", [], "Buffering");
    case PartyMemberStatus.Loading:
      return t("party_status_loading", [], "Loading");
    case PartyMemberStatus.Behind:
      return t("party_status_elsewhere", [], "Watching something else");
    case PartyMemberStatus.Browsing:
      return t("party_status_choosing", [], "Choosing a source");
    default:
      return t("party_status_ready", [], "Watching");
  }
}

function mediaTitle(party) {
  return String(party?.media?.title || party?.media?.meta_id || "").trim();
}

function mediaSubtitle(party) {
  const media = party?.media || {};
  const parts = [];
  if (media.type === "series" && media.season != null && media.episode != null) {
    parts.push(
      t("party_episode_format", [Number(media.season), Number(media.episode)], "S%1$d E%2$d")
    );
  }
  if (media.episode_title) parts.push(String(media.episode_title));
  return parts.filter(Boolean).join(" · ");
}

function memberRow(party, member, host) {
  const presence = party.presence?.[member.id];
  const status = presence?.status || PartyMemberStatus.Browsing;
  const isYou = member.id === party.memberId;
  const isHost = member.id === party.hostMemberId;
  const name = String(member.display_name || "Nuvio");
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  const avatarUrl = /^https:\/\//i.test(String(member.avatar_url || ""))
    ? String(member.avatar_url)
    : "";
  const avatar = avatarUrl
    ? `<img class="player-party-avatar${isHost ? " is-host" : ""}" src="${escapeAttribute(avatarUrl)}" alt="" loading="lazy" />`
    : `<span class="player-party-avatar${isHost ? " is-host" : ""}" aria-hidden="true">${escapeHtml(initial)}</span>`;
  return `<div class="player-party-member${isHost ? " is-host" : ""}">
    ${avatar}
    <div class="player-party-member-who">
      ${isHost ? `<span class="player-party-member-tag">${escapeHtml(t("party_host", [], "Host"))}</span>` : ""}
      <span class="player-party-member-name">${escapeHtml(name)}${isYou ? ` <span class="player-party-member-you">(${escapeHtml(t("party_you", [], "You"))})</span>` : ""}</span>
      <span class="player-party-member-status">${escapeHtml(statusLabel(status))}</span>
    </div>
    ${
      host && !isYou
        ? `<button type="button" class="player-party-btn is-secondary" data-focus-key="party:remove:${escapeAttribute(member.id)}">${escapeHtml(t("party_remove", [], "Remove"))}</button>`
        : ""
    }
  </div>`;
}

function joinMarkup({ available, draftCode, message }) {
  const unavailable = available
    ? ""
    : `<p class="party-screen-alert">${escapeHtml(t("party_unavailable", [], "Watch parties aren't available right now."))}</p>`;
  const slots = Array.from({ length: 6 }, (_, index) => {
    const value = String(draftCode || "")[index] || "";
    return `<input class="party-code-slot" data-party-code-slot type="text" inputmode="text" autocomplete="off"
      autocapitalize="characters" spellcheck="false" maxlength="1"
      aria-label="${escapeAttribute(`${t("party_code_label", [], "Party code")} ${index + 1}`)}"
      value="${escapeAttribute(value)}" />`;
  }).join("");
  return `${unavailable}
    <section class="party-screen-card party-screen-join" aria-labelledby="party-join-heading" data-party-code>
      <h2 id="party-join-heading">${escapeHtml(t("party_join_title", [], "Join a watch party"))}</h2>
      <p class="party-screen-hint">${escapeHtml(t("party_join_description", [], "Enter the 6-character watch party code."))}</p>
      <div class="party-code-slots">${slots}</div>
      <button type="button" class="player-party-btn is-primary party-screen-join-button" data-focus-key="party:join">${escapeHtml(t("party_join_action", [], "Join"))}</button>
      ${message ? `<p class="party-screen-alert">${escapeHtml(message)}</p>` : ""}
      <p class="party-screen-hint">${escapeHtml(t("party_settings_host_hint", [], "To host, open a title in the player and choose More → Watch party."))}</p>
      <p class="party-screen-hint">${escapeHtml(t("party_experimental", [], "Watch parties are experimental and may not work as expected."))}</p>
    </section>`;
}

function partyMarkup({ party, shared, message, messages, chatDraft, activeTab = "party" }) {
  const host = isPartyHost(party);
  const hostName = partyMember(party, party.hostMemberId)?.display_name || "";
  const seats = t(
    "party_seats",
    [party.members.length, party.maxMembers || party.members.length],
    `${party.members.length} of ${party.maxMembers || party.members.length} seats`
  );
  const sharedForParty = Boolean(shared && shared.media_key === party.mediaKey);
  const poster = String(party.media?.poster || "").trim();
  const subtitle = mediaSubtitle(party);
  const members = party.members.map((member) => memberRow(party, member, host)).join("");
  const isPartyTab = activeTab !== "chat";
  const tabs = `<div class="party-screen-tabs" role="tablist" aria-label="${escapeAttribute(t("party_title", [], "Watch party"))}">
    <button type="button" class="party-screen-tab${isPartyTab ? " is-active" : ""}" role="tab" aria-selected="${isPartyTab}" data-focus-key="party:tabParty">${escapeHtml(t("party_tab_party", [], "Party"))}</button>
    <button type="button" class="party-screen-tab${isPartyTab ? "" : " is-active"}" role="tab" aria-selected="${!isPartyTab}" data-focus-key="party:tabChat">${escapeHtml(t("party_tab_chat", [], "Chat"))}</button>
  </div>`;
  const settingsRows = host
    ? `<div class="player-party-settings">
        <button type="button" class="player-party-setting" role="switch" aria-checked="${party.hostOnly}" data-focus-key="party:hostOnly">
          <span class="player-party-setting-label">${escapeHtml(t("party_host_only_title", [], "Only I can control playback"))}</span>
          <span class="settings-toggle-pill${party.hostOnly ? " is-checked" : ""}" aria-hidden="true"><span class="settings-toggle-thumb"></span></span>
        </button>
        <button type="button" class="player-party-setting" role="switch" aria-checked="${party.sharing}" data-focus-key="party:sharing">
          <span class="player-party-setting-label">${escapeHtml(t("party_share_title", [], "Share my stream"))}</span>
          <span class="settings-toggle-pill${party.sharing ? " is-checked" : ""}" aria-hidden="true"><span class="settings-toggle-thumb"></span></span>
        </button>
      </div>`
    : "";
  return `
    ${tabs}
    <div class="party-screen-tabpanel party-screen-party${isPartyTab ? "" : " is-hidden"}" data-party-tab="party">
      <div class="party-screen-grid">
        <section class="party-screen-card party-screen-media">
          ${poster ? `<img class="party-screen-poster" src="${escapeAttribute(poster)}" alt="" loading="lazy" />` : ""}
          <div class="party-screen-media-copy">
            <h2>${escapeHtml(mediaTitle(party))}</h2>
            ${subtitle ? `<p class="party-screen-sub">${escapeHtml(subtitle)}</p>` : ""}
            <p class="party-screen-sub">${escapeHtml(t("party_hosted_by", [hostName], "Hosted by %1$s"))} · ${escapeHtml(seats)}</p>
          </div>
        </section>
        <section class="party-screen-card party-screen-invite">
          <canvas class="party-screen-qr" data-party-qr aria-label="${escapeAttribute(t("party_invite_qr", [], "Watch party invite QR code"))}"></canvas>
          <div class="player-party-code-block">
            <span class="player-party-code-label">${escapeHtml(t("party_code_label", [], "Party code"))}</span>
            <span class="player-party-code">${escapeHtml(formatPartyCode(party.code))}</span>
          </div>
          <div class="party-screen-invite-actions">
            <button type="button" class="player-party-btn is-primary" data-focus-key="party:copyCode">${escapeHtml(t("party_copy_code", [], "Copy code"))}</button>
            <button type="button" class="player-party-btn is-secondary" data-focus-key="party:copyLink">${escapeHtml(t("party_copy_link", [], "Copy link"))}</button>
          </div>
          <p class="party-screen-hint">${escapeHtml(t("party_invite_scan", [], "Scan with the Nuvio app to join"))}</p>
          <p class="party-screen-hint">${escapeHtml(t("party_web_join_hint", [], "On NuvioWeb, enter the code above."))}</p>
        </section>
        <section class="party-screen-card party-screen-members-card">
          <h2>${escapeHtml(t("party_members_title", [], "Members"))}</h2>
          <div class="player-party-members">${members}</div>
          ${message ? `<p class="party-screen-alert">${escapeHtml(message)}</p>` : ""}
        </section>
        ${
          host
            ? `<section class="party-screen-card party-screen-settings-card">
                 <h2>${escapeHtml(t("party_host_settings", [], "Host settings"))}</h2>
                 ${settingsRows}
               </section>`
            : ""
        }
        ${
          sharedForParty
            ? `<section class="party-screen-card party-screen-shared">
                 <span class="player-party-shared-text">${escapeHtml(t("party_shared_by", [hostName], "Shared by %1$s"))}</span>
                 <button type="button" class="player-party-btn is-primary" data-focus-key="party:useStream">${escapeHtml(t("party_watch_with_party", [], "Watch with the party"))}</button>
               </section>`
            : ""
        }
        <section class="party-screen-card party-screen-actions-card">
          <div class="player-party-actions is-stacked">
            <button type="button" class="player-party-btn is-primary is-block" data-focus-key="party:openPlayer">${escapeHtml(t("party_watch_with_party", [], "Watch with the party"))}</button>
            <button type="button" class="player-party-btn is-secondary is-block" data-focus-key="party:leave">${escapeHtml(t("party_leave", [], "Leave party"))}</button>
            ${
              host
                ? `<button type="button" class="player-party-btn is-danger is-block" data-focus-key="party:end">${escapeHtml(t("party_end", [], "End for everyone"))}</button>`
                : ""
            }
          </div>
          <p class="party-screen-hint">${escapeHtml(t("party_experimental", [], ""))}</p>
        </section>
      </div>
    </div>
    <div class="party-screen-tabpanel party-screen-chat${isPartyTab ? " is-hidden" : ""}" data-party-tab="chat">
      <section class="party-screen-card party-screen-chat-card">
        <div class="party-chat-list" data-party-chat-list>${partyChatListMarkup(messages, "route")}</div>
        ${partyChatComposeMarkup({ draft: chatDraft, mode: "route" })}
      </section>
    </div>`;
}

export function partyScreenContent({
  party = null,
  available = true,
  shared = null,
  draftCode = "",
  message = "",
  messages = [],
  chatDraft = "",
  activeTab = "party"
} = {}) {
  return party
    ? partyMarkup({ party, shared, message, messages, chatDraft, activeTab })
    : joinMarkup({ available, draftCode, message });
}

export function partyErrorText(error) {
  switch (error) {
    case PartyError.NotFound:
      return t("party_error_not_found", [], "No watch party found with that code.");
    case PartyError.Full:
      return t("party_error_full", [], "This watch party is full.");
    case PartyError.Removed:
      return t("party_error_removed", [], "You can't join this watch party.");
    case PartyError.Ended:
      return t("party_error_ended", [], "This watch party has ended.");
    case PartyError.RateLimited:
      return t("party_error_rate_limited", [], "Too many attempts. Try again in a few minutes.");
    case PartyError.SignInRequired:
      return t("party_sign_in_required", [], "Sign in to your Nuvio account to use watch parties.");
    case PartyError.Unavailable:
      return t("party_unavailable", [], "Watch parties aren't available right now.");
    default:
      return t("party_error_network", [], "Couldn't reach the watch party. Check your connection.");
  }
}

export function partyChatRowMarkup(message = {}, mode = "route") {
  const mine = message.mine === true;
  const failed = message.failed === true;
  const pending = message.pending === true;
  const retryAction =
    mode === "route"
      ? `data-focus-key="party:chatRetry:${escapeAttribute(message.client_id)}"`
      : `data-party-action="chatRetry" data-client-id="${escapeAttribute(message.client_id)}"`;
  return `<div class="party-chat-row${mine ? " is-mine" : ""}${failed ? " is-failed" : ""}">
    ${!mine && message.name ? `<span class="party-chat-name">${escapeHtml(message.name)}</span>` : ""}
    <span class="party-chat-body">${escapeHtml(message.body)}</span>
    ${pending ? '<span class="party-chat-pending" aria-hidden="true">…</span>' : ""}
    ${failed ? `<span class="party-chat-failed">${escapeHtml(t("party_chat_failed", [], "Not sent. Tap to retry"))}</span><button type="button" class="party-chat-retry" ${retryAction}>${escapeHtml(t("party_chat_retry", [], "Retry"))}</button>` : ""}
  </div>`;
}

export function partyChatListMarkup(messages = [], mode = "route") {
  if (!messages.length) {
    return `<p class="party-chat-empty">${escapeHtml(t("party_chat_empty", [], "No messages yet"))}</p>`;
  }
  return messages.map((message) => partyChatRowMarkup(message, mode)).join("");
}

export function partyChatComposeMarkup({ draft = "", mode = "route" } = {}) {
  const sendAction =
    mode === "route" ? 'data-focus-key="party:chatSend"' : 'data-party-action="chatSend"';
  const sendLabel = escapeAttribute(t("party_chat_send", [], "Send"));
  const sendButton = `<button type="button" class="player-party-btn is-primary party-chat-send is-icon" ${sendAction} aria-label="${sendLabel}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true"><path d="M4 4l16 8-16 8 3.5-8L4 4z" fill="currentColor" /></svg></button>`;
  return `<div class="party-chat-compose">
    <input class="party-chat-input" data-party-chat-input type="text" maxlength="500" autocomplete="off"
      enterkeyhint="send"
      placeholder="${escapeAttribute(t("party_chat_placeholder", [], "Message the party"))}"
      aria-label="${escapeAttribute(t("party_chat_title", [], "Chat"))}"
      value="${escapeAttribute(draft)}" />
    ${sendButton}
  </div>`;
}
