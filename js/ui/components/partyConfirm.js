// Promise-based confirmation overlay for watch party actions (end, leave,
// remove member, switch control). Styled with the party join overlay so it reads
// as part of the party UI instead of a new dialog system.
import { I18n } from "../../i18n/index.js";

function t(key, params = {}, fallback = key) {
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

export function partyConfirmMarkup({
  title = "",
  message = "",
  confirmLabel = "",
  cancelLabel = "",
  danger = false
} = {}) {
  const confirm = String(confirmLabel || t("party_switch_confirm", {}, "Confirm"));
  const cancel = String(cancelLabel || t("action_cancel", {}, "Cancel"));
  return `<div class="party-join-overlay" data-party-confirm-overlay>
    <div class="party-join-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <h2>${escapeHtml(title)}</h2>
      <p class="party-join-description">${escapeHtml(message)}</p>
      <div class="party-join-actions">
        <button type="button" class="party-join-button${danger ? " is-danger" : ""}" data-party-confirm="accept">${escapeHtml(confirm)}</button>
        <button type="button" class="party-join-button is-secondary" data-party-confirm="cancel">${escapeHtml(cancel)}</button>
      </div>
    </div>
  </div>`;
}

/**
 * Opens the confirmation overlay and resolves true when the user accepts.
 * Outside click and Escape cancel. Without a document (tests/SSR) it resolves
 * false so callers never act on a confirmation the user never saw.
 */
export function openPartyConfirm(options = {}) {
  return new Promise((resolve) => {
    if (typeof document === "undefined" || typeof document.createElement !== "function") {
      resolve(false);
      return;
    }
    document.getElementById("partyConfirm")?.remove();
    const overlay = document.createElement("div");
    overlay.id = "partyConfirm";
    overlay.innerHTML = partyConfirmMarkup(options);
    document.body.appendChild(overlay);

    let settled = false;
    const finish = (accepted) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKeyDown);
      overlay.remove();
      resolve(Boolean(accepted));
    };
    const onKeyDown = (event) => {
      if (event?.key !== "Escape") return;
      event.preventDefault?.();
      finish(false);
    };

    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) {
        finish(false);
        return;
      }
      const button = event.target?.closest?.("[data-party-confirm]");
      if (!button) return;
      finish(button.dataset.partyConfirm === "accept");
    });
    document.addEventListener("keydown", onKeyDown);
    try {
      overlay.querySelector('[data-party-confirm="accept"]')?.focus?.();
    } catch (_) {
      /* Focus is a convenience, not a requirement. */
    }
  });
}
