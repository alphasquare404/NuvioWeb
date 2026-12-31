import { I18n } from "../../i18n/index.js";
import { createRatingStars } from "./ratingStars.js";

function t(key, fallback) {
  return I18n.t(key, {}, { fallback });
}

function element(tag, className, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function createPlaybackRatingCard({
  onSelect = () => {},
  onChooseTarget = () => {},
  onSave = () => {},
  onDismiss = () => {}
} = {}) {
  const root = element("section", "player-rating-card");
  root.hidden = true;
  root.setAttribute("aria-label", t("rating_your_rating", "Your rating"));
  root.setAttribute("data-player-rating-card", "");
  const heading = element("div", "player-rating-card-heading");
  const title = element("div", "player-rating-card-title");
  const detail = element("div", "player-rating-card-detail");
  heading.append(title, detail);
  const dismiss = element("button", "player-rating-card-dismiss", "✕");
  dismiss.type = "button";
  dismiss.setAttribute("aria-label", t("action_close", "Close"));
  dismiss.addEventListener("click", () => onDismiss());
  const header = element("div", "player-rating-card-header");
  header.append(heading, dismiss);
  const targets = element("div", "player-rating-card-targets");
  targets.setAttribute("role", "group");
  targets.setAttribute("aria-label", t("rating_your_rating", "Your rating"));
  const stars = createRatingStars({
    showHeading: false,
    toggleSelection: false,
    onSelect: (value) => onSelect(value)
  });
  const save = element("button", "player-rating-card-save", t("action_save", "Save"));
  save.type = "button";
  save.addEventListener("click", () => onSave());
  const actions = element("div", "player-rating-card-actions");
  actions.append(stars.element, save);
  const status = element("div", "player-rating-card-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  root.append(header, targets, actions, status);
  // Player shortcuts should never intercept interaction with the rating controls.
  for (const eventName of ["keydown", "keyup", "click", "pointerdown"]) {
    root.addEventListener(eventName, (event) => event.stopPropagation());
  }
  let targetSignature = "";
  let targetButtons = [];
  let stateSignature = "";

  function update(state) {
    const available = Array.isArray(state?.targets) ? state.targets : [];
    const message = String(state?.message || "");
    const signature = JSON.stringify([
      available.map(({ kind, label, detail }) => [kind, label, detail]),
      state?.selectedKind,
      state?.value,
      Boolean(state?.busy),
      message,
      Boolean(state?.error)
    ]);
    if (signature === stateSignature) return;
    stateSignature = signature;
    root.hidden = !available.length && !message;
    if (root.hidden) return;
    const selected = available.find((target) => target.kind === state.selectedKind) || available[0];
    const hasTargets = Boolean(selected);
    header.hidden = !hasTargets;
    actions.hidden = !hasTargets;
    targets.hidden = available.length < 2;
    title.textContent = selected?.label || "";
    detail.textContent = selected?.detail || "";
    detail.hidden = !detail.textContent;
    const nextTargetSignature = JSON.stringify(available.map(({ kind, label }) => [kind, label]));
    if (nextTargetSignature !== targetSignature) {
      targetSignature = nextTargetSignature;
      targets.replaceChildren();
      targetButtons = available.map((target) => {
        const button = element("button", "player-rating-card-target", target.label);
        button.type = "button";
        button.addEventListener("click", () => onChooseTarget(target.kind));
        targets.appendChild(button);
        return { kind: target.kind, button };
      });
    }
    targetButtons.forEach(({ kind, button }) => {
      button.setAttribute("aria-pressed", String(kind === selected?.kind));
      button.disabled = Boolean(state.busy);
    });
    stars.setValue(state.value || 0);
    stars.setBusy(Boolean(state.busy));
    save.disabled = Boolean(state.busy) || !(Number(state.value) >= 1);
    dismiss.disabled = Boolean(state.busy);
    status.textContent = message;
    status.hidden = !message;
    status.classList.toggle("is-error", Boolean(state.error));
  }

  return { element: root, update };
}
