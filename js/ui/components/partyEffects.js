// App-wide watch party effects (Android PartyEffects / NuvioTVSmart partyEffects):
// toasts for party events that happen outside the player, and an availability
// refresh whenever the app becomes visible again. Inside the player the party
// panel owns its own toasts, so this stays quiet there.
import { PartyRepository } from "../../core/party/partyRepository.js";
import { PartyEventType } from "../../core/party/partyModels.js";
import { Router } from "../navigation/router.js";
import { I18n } from "../../i18n/index.js";

const TOAST_DURATION_MS = 2600;
let installed = false;
let toastTimer = null;

function t(key, params = [], fallback = key) {
  return I18n.t(key, params, { fallback });
}

export function partyEventMessage(event) {
  switch (event?.type) {
    case PartyEventType.MemberJoined:
      return t("party_member_joined", [event.name || ""], "%1$s joined the watch party");
    case PartyEventType.MemberLeft:
      return t("party_member_left", [event.name || ""], "%1$s left the watch party");
    case PartyEventType.Removed:
      return t("party_removed", [], "You were removed from the watch party");
    case PartyEventType.Ended:
      return t("party_ended", [], "The watch party has ended");
    case PartyEventType.MediaChanged:
      return t("party_media_changed", [event.media?.title || ""], "The party is now watching %1$s");
    case PartyEventType.ControlChanged:
      return event.hostOnly
        ? t("party_control_host_only", [], "Only the host can control playback now")
        : t("party_control_everyone", [], "Everyone can control playback now");
    default:
      return "";
  }
}

export function showPartyToast(message) {
  const text = String(message || "").trim();
  if (!text || typeof document === "undefined") return false;
  let toast = document.getElementById("partyToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "partyToast";
    toast.className = "party-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    document.body.appendChild(toast);
  }
  toast.textContent = text;
  toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove("is-visible");
    toastTimer = null;
  }, TOAST_DURATION_MS);
  return true;
}

export function installPartyEffects(repository = PartyRepository) {
  if (installed) return false;
  installed = true;
  repository.subscribeEvents((event) => {
    // The player's party panel already toasts every event it can see.
    if (Router.getCurrent?.() === "player") return;
    showPartyToast(partyEventMessage(event));
  });
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void repository.refreshAvailability?.();
    });
  }
  return true;
}

// Tests import this to prove install() is idempotent without leaking state.
export function resetPartyEffectsForTests() {
  installed = false;
  clearTimeout(toastTimer);
  toastTimer = null;
}
