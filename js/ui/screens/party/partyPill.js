// Watch party status pill shown over the player (Android PartyStatusPill).
// Pure message/markup builders so the states can be unit tested without a DOM.
import { I18n } from "../../../i18n/index.js";
import { PartyAction } from "../../../core/party/partyModels.js";

function t(key, params = [], fallback = key) {
  return I18n.t(key, params, { fallback });
}

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function formatBehindDuration(ms = 0) {
  const total = Math.max(0, Math.round(Number(ms) || 0) / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = Math.floor(total % 60);
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

/**
 * The pill message for persistent states: connection first, then who the party is
 * waiting for, then the member's own "paused for you"/"behind" state. One-off party
 * actions are shown as a top toast (partyNoticeMessage) instead, like the subtitle
 * and audio toasts.
 */
export function partyPillMessage({
  connected = true,
  waitingNames = [],
  waiting = false,
  pausedBehind = false,
  behindMs = null
} = {}) {
  if (!connected) return t("party_reconnecting", [], "Reconnecting");
  const names = (waitingNames || []).filter(Boolean);
  if (names.length) return t("party_waiting_for", [names.join(", ")], "Waiting for %1$s");
  if (waiting) return t("party_waiting", [], "Waiting for everyone");
  if (pausedBehind) return t("party_paused_for_you", [], "Paused for you");
  if (behindMs != null) return t("party_behind", [formatBehindDuration(behindMs)], "%1$s behind");
  return null;
}

/** A member's last party action, for the player's top toast. */
export function partyNoticeMessage(notice) {
  if (!notice) return "";
  switch (notice.action) {
    case PartyAction.Paused:
      return t("party_action_paused", [notice.name || ""], "%1$s paused");
    case PartyAction.Resumed:
      return t("party_action_resumed", [notice.name || ""], "%1$s resumed");
    case PartyAction.Seeked:
      return t(
        "party_action_seeked",
        [notice.name || "", partyToastTime(notice.positionMs)],
        "%1$s skipped to %2$s"
      );
    case PartyAction.Speed:
      return t(
        "party_action_speed",
        [notice.name || "", `${Number(notice.rate || 1)}x`],
        "%1$s changed the speed to %2$s"
      );
    default:
      return "";
  }
}

function partyToastTime(positionMs) {
  const seconds = Math.max(0, Math.round(Number(positionMs) || 0) / 1000);
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function partyPillMarkup({ message = "", catchUp = false } = {}) {
  const text = String(message || "").trim();
  if (!text) return "";
  return `<span class="player-party-pill-text">${escapeHtml(text)}</span>${
    catchUp
      ? `<button type="button" class="player-party-pill-action player-control-btn" data-party-action="catchUp">${escapeHtml(t("party_catch_up", [], "Catch up"))}</button>`
      : ""
  }`;
}

/** True when the pill should be visible even while the controls are hidden. */
export function partyPillIsUrgent({ message = "", connected = true, waitingNames = [] } = {}) {
  return Boolean(message) && (!connected || (waitingNames || []).length > 0);
}
