// Joining a watch party from an invite link (`?party=CODE` or `#/party/CODE`).
// The prompt is a standalone overlay so a scanned QR works before any route is
// mounted; after joining it opens the party media in the player.
import { I18n } from "../../i18n/index.js";
import { AuthManager } from "../../core/auth/authManager.js";
import {
  formatPartyCode,
  isValidPartyCode,
  normalizePartyCode
} from "../../core/party/partyModels.js";
import { PartyRepository } from "../../core/party/partyRepository.js";
import { openPartyMedia, partyMediaParams } from "../screens/party/partyNavigation.js";
import { PartySync } from "../../core/party/partySync.js";
import { Router } from "../navigation/router.js";

function t(key, params = {}, fallback = key) {
  return I18n.t(key, params, { fallback });
}

function escapeAttribute(value = "") {
  return escapeHtml(value).replaceAll("'", "&#39;");
}
function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function partyCodeFromLocation() {
  try {
    const url = new URL(window.location.href);
    const queryCode = normalizePartyCode(url.searchParams.get("party") || "");
    if (isValidPartyCode(queryCode)) return queryCode;
    const hash = String(url.hash || "").replace(/^#\/?/, "");
    const match = hash.match(/party\/([A-Za-z0-9]{6})/);
    const hashCode = normalizePartyCode(match?.[1] || "");
    return isValidPartyCode(hashCode) ? hashCode : "";
  } catch {
    return "";
  }
}

function partyPreviewLabel(media) {
  if (!media) return "";
  const title = String(media.title || "").trim();
  if (!title) return "";
  if (media.meta_type === "movie") return title;
  if (media.season != null && media.episode != null)
    return `${title} · S${media.season} E${media.episode}`;
  return title;
}

export function maybeOpenPartyJoinPrompt() {
  const code = partyCodeFromLocation();
  if (!code) return false;
  openPartyJoinPrompt(code);
  return true;
}

export function openPartyJoinPrompt(code = "") {
  const normalized = normalizePartyCode(code);
  const hasInitialCode = isValidPartyCode(normalized);
  document.getElementById("partyJoinPrompt")?.remove();

  const overlay = document.createElement("div");
  overlay.id = "partyJoinPrompt";
  overlay.className = "party-join-overlay";
  overlay.innerHTML = `
    <div class="party-join-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(t("party_join_title", {}, "Join a watch party"))}">
      <h2>${escapeHtml(t("party_join_title", {}, "Join a watch party"))}</h2>
      <p class="party-join-description">${escapeHtml(t("party_join_description", {}, "Enter the 6-character code your friend shared."))}</p>
      ${
        hasInitialCode
          ? `<div class="party-join-code">${escapeHtml(formatPartyCode(normalized))}</div>`
          : `<input class="party-join-input" data-party-code-input type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="7" placeholder="${escapeAttribute(t("party_code_label", {}, "Party code"))}" aria-label="${escapeAttribute(t("party_code_label", {}, "Party code"))}" />`
      }
      <p class="party-join-preview" data-party-join-preview></p>
      <p class="party-join-error" data-party-join-error hidden></p>
      <div class="party-join-actions">
        <button type="button" class="party-join-button" data-party-join="accept">${escapeHtml(t("party_join_action", {}, "Join"))}</button>
        <button type="button" class="party-join-button is-secondary" data-party-join="cancel">${escapeHtml(t("common.cancel", {}, "Cancel"))}</button>
      </div>
    </div>`;
  document.body.append(overlay);

  const errorNode = overlay.querySelector("[data-party-join-error]");
  const previewNode = overlay.querySelector("[data-party-join-preview]");
  const accept = overlay.querySelector('[data-party-join="accept"]');
  const codeInput = overlay.querySelector("[data-party-code-input]");
  let closed = false;
  let unsubscribers = [];
  let waitTimer = null;

  const close = () => {
    if (closed) return;
    closed = true;
    unsubscribers.forEach((unsubscribe) => unsubscribe?.());
    unsubscribers = [];
    if (waitTimer) clearTimeout(waitTimer);
    document.removeEventListener("keydown", onKey, true);
    overlay.remove();
  };
  const fail = (message) => {
    errorNode.hidden = false;
    errorNode.textContent = message;
  };

  unsubscribers.push(AuthManager.subscribe(() => {}));
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay || event.target.closest('[data-party-join="cancel"]')) close();
    if (event.target.closest('[data-party-join="accept"]')) void join();
  });
  document.addEventListener("keydown", onKey, true);
  function onKey(event) {
    if (event.key === "Escape") {
      document.removeEventListener("keydown", onKey, true);
      close();
    }
  }

  function previewFor(value) {
    const candidate = normalizePartyCode(value);
    if (!isValidPartyCode(candidate)) return;
    void PartyRepository.preview(candidate)
      .then((preview) => {
        if (closed) return;
        const label = partyPreviewLabel(preview?.media);
        if (label)
          previewNode.textContent = `${t("party_now_watching", [label], "The party is watching %1$s")}`;
      })
      .catch(() => {});
  }
  if (hasInitialCode) previewFor(normalized);
  codeInput?.addEventListener("input", () => previewFor(codeInput.value));
  codeInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void join();
    }
  });

  async function join() {
    if (closed) return;
    accept.disabled = true;
    errorNode.hidden = true;
    const joinedCode = hasInitialCode ? normalized : normalizePartyCode(codeInput?.value || "");
    if (!isValidPartyCode(joinedCode)) {
      fail(t("party_code_required", {}, "Enter the 6-character party code."));
      accept.disabled = false;
      return;
    }
    if (!AuthManager.isAuthenticated) {
      fail(t("party_sign_in_required", {}, "Sign in to your Nuvio account to use watch parties."));
      accept.disabled = false;
      return;
    }
    const error = await PartyRepository.join(joinedCode);
    if (closed) return;
    // Pull the fresh host position before opening the player so the first frame
    // starts at the party position rather than at zero.
    if (!error) await PartyRepository.refresh?.();
    if (error) {
      fail(
        error === "SignInRequired"
          ? t("party_sign_in_required", {}, "Sign in to your Nuvio account to use watch parties.")
          : t("party_error_network", {}, "Couldn't reach the watch party. Check your connection.")
      );
      accept.disabled = false;
      return;
    }
    const deadline = Date.now() + 8000;
    const tryOpen = () => {
      if (closed) return;
      const party = PartyRepository.getState().party;
      const stream = PartyRepository.getSharedStream();
      if (party && stream && stream.media_key === party.mediaKey) {
        const playback = PartyRepository.getPlayback();
        const resumePositionMs = playback
          ? PartySync.expectedPositionMs(
              playback,
              Number(PartyRepository.nowMs?.() || Date.now()),
              0
            )
          : 0;
        close();
        void openPartyMedia(party.media, stream, resumePositionMs);
        return;
      }
      if (Date.now() > deadline) {
        // No shared stream: let the guest pick a source for the same media. The
        // party session survives the route change, so playback joins the sync.
        const params = party ? partyMediaParams(party.media, null) : null;
        if (params) {
          close();
          void Router.navigate("stream", { ...params, manualSelection: true });
          return;
        }
        fail(
          t("party_share_unavailable", {}, "The host hasn't shared a stream for this episode yet.")
        );
        accept.disabled = false;
        return;
      }
      waitTimer = setTimeout(tryOpen, 250);
    };
    tryOpen();
  }

  overlay.querySelector('[data-party-join="accept"]')?.focus?.();
  return true;
}
