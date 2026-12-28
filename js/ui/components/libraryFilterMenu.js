// Saved filters are a panel rather than a row of pickers: one trigger opens
// every remaining filter, and choices apply as they are pressed. The panel
// grows out of its trigger, sizes itself to the viewport, and matches the
// compact dark language of the app's other context menus.

const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 6;
const MAX_MENU_HEIGHT = 720;
const MIN_MENU_HEIGHT = 120;

function createElement(tag, className = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function currentViewport() {
  return {
    width: Number(window.innerWidth) || 0,
    height: Number(window.innerHeight) || 0
  };
}

/**
 * Open the Saved filter panel.
 *
 * `getState` returns `{ sections, canClear }`, where each section is
 * `{ key, label, selected, options: [{ value, label }] }`. `onSelect` and
 * `onClear` may update the library state synchronously (or return a promise);
 * the panel then re-reads the state and keeps itself open for the next filter.
 */
export function openLibraryFilterMenu({
  getAnchor,
  getState,
  onSelect = () => {},
  onClear = () => {},
  onDismiss = () => {},
  title = "Filters",
  clearLabel = "Clear filters"
} = {}) {
  const initial = getState?.() || {};
  if (!Array.isArray(initial.sections) || !initial.sections.length) return null;

  let destroyed = false;
  let currentState = initial;

  const scrim = createElement("div", "library-filter-scrim");
  scrim.setAttribute("aria-hidden", "true");

  const panel = createElement("section", "library-filter-menu");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "library-filter-menu-title");

  const header = createElement("div", "library-filter-menu-header");
  const titleNode = createElement("h2", "library-filter-menu-title");
  titleNode.id = "library-filter-menu-title";
  titleNode.textContent = title;
  const clearButton = createElement("button", "library-filter-menu-clear");
  clearButton.type = "button";
  clearButton.textContent = clearLabel;
  header.append(titleNode, clearButton);

  const scroll = createElement("div", "library-filter-menu-scroll");
  scroll.tabIndex = -1;

  panel.append(header, scroll);

  function syncClearState() {
    clearButton.disabled = !currentState.canClear;
  }

  function renderSections({ focusSection = null, focusValue = null } = {}) {
    const previousScrollTop = scroll.scrollTop || 0;
    scroll.replaceChildren();
    currentState.sections.forEach((section) => {
      const sectionNode = createElement("section", "library-filter-section");
      sectionNode.dataset.filterSection = section.key;
      const label = createElement("div", "library-filter-section-label");
      label.id = `library-filter-section-${section.key}`;
      label.textContent = section.label;
      const options = createElement("div", "library-filter-options");
      options.setAttribute("role", "group");
      options.setAttribute("aria-labelledby", label.id);
      section.options.forEach((option) => {
        const button = createElement("button", "library-filter-option");
        button.type = "button";
        button.dataset.filterValue = option.value;
        button.classList.toggle("is-selected", option.value === section.selected);
        button.setAttribute("aria-pressed", String(option.value === section.selected));
        button.textContent = option.label;
        button.addEventListener("click", async () => {
          if (destroyed) return;
          await onSelect(section.key, option.value);
          if (destroyed) return;
          const refreshed = getState?.();
          if (refreshed) currentState = refreshed;
          syncClearState();
          renderSections({ focusSection: section.key, focusValue: option.value });
          updatePosition();
        });
        options.append(button);
      });
      sectionNode.append(label, options);
      scroll.append(sectionNode);
    });
    syncClearState();
    scroll.scrollTop = previousScrollTop;

    const focusedSection = focusSection
      ? Array.from(panel.querySelectorAll(".library-filter-section")).find(
          (node) => node.dataset.filterSection === focusSection
        )
      : null;
    const focusedOption = focusValue
      ? Array.from(focusedSection?.querySelectorAll(".library-filter-option") || []).find(
          (node) => node.dataset.filterValue === focusValue
        )
      : null;
    const target =
      focusedOption ||
      panel.querySelector(".library-filter-option.is-selected") ||
      panel.querySelector(".library-filter-option") ||
      clearButton;
    if (target && panel.contains(target)) {
      target.focus({ preventScroll: true });
    }
  }

  function focusableControls() {
    return Array.from(panel.querySelectorAll("button:not([disabled])")).filter((button) => {
      if (!button.isConnected) return false;
      const rect = button.getBoundingClientRect?.();
      return !rect || rect.width > 0 || rect.height > 0;
    });
  }

  function moveFocus(direction) {
    const controls = focusableControls();
    if (!controls.length) return;
    const active = document.activeElement;
    const index = controls.indexOf(active);
    const nextIndex =
      index < 0
        ? direction > 0
          ? 0
          : controls.length - 1
        : Math.max(0, Math.min(controls.length - 1, index + direction));
    controls[nextIndex].focus({ preventScroll: true });
  }

  function onViewportChange() {
    if (destroyed) return;
    updatePosition();
  }

  function updatePosition() {
    if (destroyed) return;
    const anchor = getAnchor?.();
    if (!anchor?.getBoundingClientRect) return;
    const anchorRect = anchor.getBoundingClientRect();
    const viewport = currentViewport();
    const roomBelow = viewport.height - anchorRect.bottom - ANCHOR_GAP - VIEWPORT_MARGIN;
    const roomAbove = anchorRect.top - ANCHOR_GAP - VIEWPORT_MARGIN;
    const opensBelow = roomBelow >= 220 || roomBelow >= roomAbove;
    const available = Math.max(MIN_MENU_HEIGHT, opensBelow ? roomBelow : roomAbove);
    panel.style.maxHeight = `${Math.round(Math.min(available, MAX_MENU_HEIGHT))}px`;

    // offsetWidth/offsetHeight are the layout box, unaffected by the opening
    // scale transform, so the panel lands on its final edges immediately.
    const measured = panel.getBoundingClientRect();
    const panelWidth = panel.offsetWidth || measured.width;
    const panelHeight = panel.offsetHeight || measured.height;
    const maxLeft = Math.max(VIEWPORT_MARGIN, viewport.width - panelWidth - VIEWPORT_MARGIN);
    let left = anchorRect.right - panelWidth;
    left = Math.min(Math.max(VIEWPORT_MARGIN, left), maxLeft);
    let top = opensBelow
      ? anchorRect.bottom + ANCHOR_GAP
      : anchorRect.top - ANCHOR_GAP - panelHeight;
    top = Math.max(VIEWPORT_MARGIN, Math.min(top, viewport.height - panelHeight - VIEWPORT_MARGIN));

    // Grow from the trigger's centre, not from an arbitrary corner. This is
    // the visual equivalent of the filter box expanding on click.
    const originX = Math.min(
      panelWidth,
      Math.max(0, anchorRect.left + anchorRect.width / 2 - left)
    );
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
    panel.style.transformOrigin = `${Math.round(originX)}px ${opensBelow ? 0 : Math.round(panelHeight)}px`;
  }

  function destroy({ restoreFocus = true } = {}) {
    if (destroyed) return;
    destroyed = true;
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("resize", onViewportChange, true);
    window.removeEventListener("wheel", onWheel, true);
    window.removeEventListener("touchmove", onTouchMove, true);
    scrim.removeEventListener("click", onScrimClick);
    clearButton.removeEventListener("click", onClearClick);
    panel.remove();
    scrim.remove();
    if (restoreFocus) {
      const anchor = getAnchor?.();
      if (anchor?.isConnected) anchor.focus({ preventScroll: true });
    }
  }

  function dismiss() {
    if (destroyed) return;
    destroy();
    onDismiss();
  }

  function onScrimClick(event) {
    event.preventDefault();
    dismiss();
  }

  async function onClearClick(event) {
    event.preventDefault();
    await onClear();
    if (destroyed) return;
    const refreshed = getState?.();
    if (refreshed) currentState = refreshed;
    syncClearState();
    renderSections();
    updatePosition();
  }

  function onWheel(event) {
    if (destroyed || !event?.target?.closest?.(".library-filter-menu")) {
      event.preventDefault();
    }
  }

  function onTouchMove(event) {
    if (destroyed || !event?.target?.closest?.(".library-filter-menu")) {
      event.preventDefault?.();
    }
  }

  function onKeyDown(event) {
    if (destroyed) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key;
    const isBackKey = key === "Escape" || key === "Backspace";
    if (isBackKey) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      dismiss();
      return;
    }
    if (
      key === "Tab" ||
      key === "ArrowDown" ||
      key === "ArrowRight" ||
      key === "ArrowUp" ||
      key === "ArrowLeft" ||
      key === "Home" ||
      key === "End"
    ) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      if (key === "Home") {
        focusableControls()[0]?.focus({ preventScroll: true });
      } else if (key === "End") {
        focusableControls().at(-1)?.focus({ preventScroll: true });
      } else if (key === "Tab") {
        moveFocus(event.shiftKey ? -1 : 1);
      } else {
        moveFocus(key === "ArrowDown" || key === "ArrowRight" ? 1 : -1);
      }
      return;
    }
    if (key === "Enter" || key === " ") {
      // Let the focused native button perform its own activation, but keep the
      // Library screen's key handler from acting on the card behind the panel.
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      return;
    }
    // This is a modal surface while it is open, so stray screen shortcuts must
    // not move a poster or the sidebar behind it.
    event.stopPropagation();
    event.stopImmediatePropagation?.();
  }

  function onKeyUp(event) {
    if (destroyed) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    event.stopPropagation();
    event.stopImmediatePropagation?.();
  }

  scrim.addEventListener("click", onScrimClick);
  clearButton.addEventListener("click", onClearClick);

  document.body.append(scrim, panel);
  renderSections();
  updatePosition();

  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("resize", onViewportChange, true);
  window.addEventListener("wheel", onWheel, { capture: true, passive: false });
  window.addEventListener("touchmove", onTouchMove, { capture: true, passive: false });

  const openPanel = () => {
    if (destroyed) return;
    panel.classList.add("is-open");
  };
  if (typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(openPanel);
  } else {
    setTimeout(openPanel, 0);
  }

  return { element: panel, destroy, dismiss };
}
