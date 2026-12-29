// A TV remote has its own volume keys and no Tab, so the arrows must reach the buttons.
export function isTvBrowser(userAgent = globalThis.navigator?.userAgent || "") {
  return /smart-?tv|tizen|web0s|android ?tv|google ?tv|bravia|hbbtv|\bAFT[A-Z]{1,4}\b/i.test(
    userAgent
  );
}

export function resolveBrowserPlayerShortcutRoute({
  keyCode = 0,
  code = "",
  isBackKey = false,
  fullscreen = false,
  editable = false,
  pauseOverlayVisible = false,
  dialogOpen = false,
  tv = false,
  toolbarFocused = false
} = {}) {
  if (isBackKey && fullscreen) {
    return "allow-fullscreen-exit";
  }
  if (isBackKey) {
    return "back";
  }
  if (editable) {
    return "native-input";
  }
  if (pauseOverlayVisible) {
    return "pause-overlay";
  }
  if (dialogOpen) {
    return "dialog";
  }
  if (keyCode === 70 || code === "KeyF") {
    return "fullscreen";
  }
  if (keyCode === 77 || code === "KeyM") {
    return "mute";
  }
  if (keyCode === 32 || code === "Space" || keyCode === 13 || keyCode === 23) {
    return "play-pause";
  }
  if (tv && (keyCode === 38 || keyCode === 40)) {
    return "toolbar";
  }
  if (toolbarFocused && (keyCode === 37 || keyCode === 39)) {
    return "toolbar";
  }
  if (keyCode === 37 || keyCode === 39) {
    return "seek";
  }
  if (keyCode === 38 || keyCode === 40) {
    return "volume";
  }
  return "other";
}

export function shouldBlurBrowserPlayerToolbarAfterPointer(event = {}) {
  return Number(event?.detail || 0) > 0 || Boolean(event?.pointerType);
}

// Drawing the toolbar again replaces its buttons: find the new copy of the previous one.
// "Pause" also exists in the hidden center controls, which cannot take the focus.
export function findSameToolbarButton(previous, buttons) {
  const { action, playerDesktopAction } = previous?.dataset || {};
  if (!action && !playerDesktopAction) return null;
  return (
    Array.from(buttons || []).find(
      (button) =>
        button.dataset.action === action &&
        button.dataset.playerDesktopAction === playerDesktopAction &&
        button.getClientRects().length
    ) || null
  );
}

// The track and "More" panels are plain HTML buttons: the remote moves the native focus.
export function handleTvPanelKey(panel, keyCode, lastIndex = 0) {
  const select = keyCode === 13 || keyCode === 23;
  const step = keyCode === 38 || keyCode === 37 ? -1 : keyCode === 40 || keyCode === 39 ? 1 : 0;
  if (!panel || (!select && !step)) return null;
  const items = Array.from(
    panel.querySelectorAll("button, summary, select, input, a[href]")
  ).filter((item) => !item.disabled && item.getClientRects().length);
  if (!items.length) return null;
  const current = items.indexOf(panel.ownerDocument?.activeElement);
  const clampIndex = (index) => Math.max(0, Math.min(items.length - 1, index));
  const index = current < 0 ? clampIndex(lastIndex) : clampIndex(current + step);
  items[index].focus();
  items[index].scrollIntoView?.({ block: "nearest" });
  return { index, pressed: select && current >= 0 ? items[index] : null };
}
