/**
 * NuvioDialog — reusable dialog component matching ATV NuvioDialog.kt
 *
 * ATV source: ui/components/NuvioDialog.kt
 *
 * Specs (all dp→vw at 320dpi, 1920px screen = 960dp wide):
 *   Default width:    520dp = 54.2vw  (520/960)
 *   Options width:    360dp = 37.5vw  (360/960)
 *   Delete width:     420dp = 43.75vw (420/960)
 *   Corner radius:    16dp  = 32px
 *   Padding:          24dp  = 48px
 *   Border:           1dp   = 2px, color #333333
 *   Background:       #1A1A1A (BackgroundElevated)
 *   Scrim:            rgba(0,0,0,0.72)
 *   Column gap:       16dp  = 32px
 *   Title:            titleLarge → 20sp=40px, Medium(500), TextPrimary=#FFFFFF
 *   Subtitle:         bodyMedium → 14sp=28px, Normal(400), TextSecondary=#B3B3B3
 *
 * Enter: fadeIn(200ms) + scale(0.92→1.0, 280ms, FastOutSlowIn)
 * Exit:  fadeOut(150ms) + scale(1.0→0.94, 150ms, ease-in)
 *
 * Button specs (ATV TV Material3 Button defaults):
 *   Shape:              pill (border-radius: 999px)
 *   Padding:            16dp v, 20dp h = 32px / 40px
 *   Unfocused bg:       #242424 (BackgroundCard), text #FFFFFF
 *   Focused bg:         #F5F5F5 (Secondary), text #111111
 *   Danger unfocused:   #4A2323, text #FFFFFF
 *   Danger focused:     #FF5252, text #FFFFFF
 *   Transition:         200ms cubic-bezier(0.22,1,0.36,1)
 *
 * Usage:
 *   const dialog = new NuvioDialog({
 *     title: 'Profile Options',
 *     widthVw: 37.5,       // vw, optional (default 54.2vw = 520dp)
 *     subtitle: '...',     // optional
 *     onDismiss: () => {}, // called on backdrop click or Escape
 *     buttons: [
 *       { label: 'Edit',    key: 'edit',   onAction: () => {} },
 *       { label: 'Delete',  key: 'delete', danger: true, onAction: () => {} },
 *     ]
 *   });
 *   dialog.mount(document.body);   // appends backdrop+dialog to element
 *   dialog.destroy();              // animated exit then removes from DOM
 */

export class NuvioDialog {
  static #mounted = [];

  static dismissTop() {
    const dialog = this.#mounted.at(-1);
    if (!dialog) return false;
    dialog._dismiss();
    return true;
  }

  constructor({
    title,
    subtitle = null,
    error = null,
    widthVw = 54.2,
    buttons = [],
    onDismiss = null,
    panelClassName = "",
    closeLabel = "",
    progressiveActions = false,
    actionsClassName = "",
    content = null,
    onVerticalNavigate = null,
    onKey = null,
    onKeyUp = null,
    initialFocusIndex = 0,
    suppressEnterUntilKeyUp = false,
    nativeContentKeyboard = false
  }) {
    this.title = title;
    this.subtitle = subtitle;
    this.error = error;
    this.widthVw = widthVw;
    this.buttons = buttons;
    this.onDismiss = onDismiss;
    this.panelClassName = panelClassName;
    this.closeLabel = closeLabel;
    this.progressiveActions = progressiveActions;
    this.actionsClassName = actionsClassName;
    this.content = content;
    this.onVerticalNavigate = onVerticalNavigate;
    this.onKey = onKey;
    this.onKeyUp = onKeyUp;
    this.initialFocusIndex = Math.max(0, Number(initialFocusIndex) || 0);
    this.suppressEnterUntilKeyUp = Boolean(suppressEnterUntilKeyUp);
    // Dialogs with native form controls (selects, switches, links) opt out of
    // the button-focus/activation walk for those controls. Otherwise Space and
    // Enter would activate a dialog button instead of the focused control.
    this.nativeContentKeyboard = Boolean(nativeContentKeyboard);

    this._focusedIndex = this.initialFocusIndex;
    this._destroyed = false;
    this._backdrop = null;
    this._panel = null;
    this._contentElement = null;
    this._buttonEls = [];
    this._enterSuppressed = this.suppressEnterUntilKeyUp;
    this._keyHandler = this._onKey.bind(this);
    this._keyUpHandler = this._onKeyUp.bind(this);
  }

  _scheduleFrame(callback) {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(callback);
      return;
    }
    setTimeout(callback, 0);
  }

  _eventKey(e) {
    const key = String(e?.key || "");
    const keyCode = Number(e?.keyCode || e?.which || 0);
    const normalized = key.toLowerCase();
    return {
      isBack:
        keyCode === 8 ||
        keyCode === 27 ||
        ["escape", "esc", "backspace", "goback"].includes(normalized),
      isDown: keyCode === 40 || normalized === "arrowdown",
      isRight: keyCode === 39 || normalized === "arrowright",
      isUp: keyCode === 38 || normalized === "arrowup",
      isLeft: keyCode === 37 || normalized === "arrowleft",
      isEnter: keyCode === 13 || normalized === "enter",
      isSpace: keyCode === 32 || normalized === " "
    };
  }

  mount(container = document.body) {
    // Backdrop
    const backdrop = document.createElement("div");
    backdrop.className = "nuvio-dialog-backdrop";
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("role", "dialog");

    // Panel
    const panel = document.createElement("div");
    panel.className = `nuvio-dialog-panel${this.panelClassName ? ` ${this.panelClassName}` : ""}`;
    panel.style.maxWidth = `${this.widthVw}vw`;

    // Title
    const titleEl = document.createElement("div");
    titleEl.className = "nuvio-dialog-title";
    titleEl.textContent = this.title;
    let closeButton = null;
    if (this.closeLabel) {
      const header = document.createElement("div");
      header.className = "nuvio-dialog-header";
      closeButton = document.createElement("button");
      closeButton.type = "button";
      closeButton.className = "nuvio-dialog-close";
      closeButton.setAttribute("aria-label", this.closeLabel);
      closeButton.title = this.closeLabel;
      closeButton.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
      closeButton.addEventListener("click", () => this._dismiss());
      header.appendChild(titleEl);
      header.appendChild(closeButton);
      panel.appendChild(header);
      this._closeButton = closeButton;
    } else {
      panel.appendChild(titleEl);
    }

    // Optional subtitle
    if (this.subtitle || this.progressiveActions) {
      const subtitleEl = document.createElement("div");
      subtitleEl.className = "nuvio-dialog-subtitle";
      subtitleEl.textContent = this.subtitle;
      this._subtitle = subtitleEl;
      if (this.progressiveActions) subtitleEl.setAttribute("role", "status");
      panel.appendChild(subtitleEl);
    }

    if (this.error) {
      const errorEl = document.createElement("div");
      errorEl.className = "nuvio-dialog-error";
      errorEl.textContent = this.error;
      panel.appendChild(errorEl);
    }

    if (this.content) {
      const content = typeof this.content === "function" ? this.content(panel) : this.content;
      if (content) {
        panel.appendChild(content);
        this._contentElement = content;
      }
    }

    // Buttons
    if (this.buttons.length > 0 || this.progressiveActions) {
      const actions = document.createElement("div");
      actions.className = `nuvio-dialog-actions${this.actionsClassName ? ` ${this.actionsClassName}` : ""}`;
      this._actions = actions;
      this._appendButtonElements(this.buttons);
      panel.appendChild(actions);
    }

    backdrop.appendChild(panel);
    this._returnFocus = document.activeElement;
    container.appendChild(backdrop);
    NuvioDialog.#mounted.push(this);
    document.body?.classList?.add("nuvio-modal-open");

    this._backdrop = backdrop;
    this._panel = panel;

    // Dismiss on backdrop click (outside panel)
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) this._dismiss("ambient");
    });

    window.addEventListener("keydown", this._keyHandler, { capture: true });
    window.addEventListener("keyup", this._keyUpHandler, { capture: true });
    this._scheduleFrame(() =>
      this._scheduleFrame(() => {
        if (this._destroyed) return;
        if (this._buttonEls.length) this._focusIndex(this.initialFocusIndex);
        else this._closeButton?.focus({ preventScroll: true });
      })
    );
    this._scheduleFrame(() => {
      backdrop.classList.add("nuvio-dialog-backdrop-enter");
      panel.classList.add("nuvio-dialog-panel-enter");
    });

    return this;
  }

  setSubtitle(text) {
    if (this._subtitle) this._subtitle.textContent = text;
  }

  appendButtons(buttons) {
    if (this._destroyed || !this._actions) return;
    this.buttons = [...this.buttons, ...buttons];
    this._appendButtonElements(buttons);
  }

  _appendButtonElements(buttons) {
    for (const btn of buttons) {
      const el = document.createElement("button");
      el.className =
        "nuvio-dialog-button" +
        (btn.danger ? " nuvio-dialog-button-danger" : "") +
        (btn.selected ? " selected" : "") +
        (btn.className ? ` ${btn.className}` : "");
      this._setButtonSelected(el, Boolean(btn.selected));
      if (typeof btn.content === "function") {
        const customContent = btn.content(el);
        if (customContent?.nodeType) el.appendChild(customContent);
      } else {
        const label = document.createElement("span");
        label.className = "nuvio-dialog-button-label";
        label.textContent = btn.label;
        el.appendChild(label);
      }
      el.dataset.key = btn.key || String(this._buttonEls.length);
      const accessibleLabel = btn.ariaLabel || btn.label;
      if (accessibleLabel) el.setAttribute("aria-label", accessibleLabel);
      if (btn.title || btn.label) el.title = btn.title || btn.label;
      el.addEventListener("focus", () => {
        this._focusedIndex = this._buttonEls.indexOf(el);
        this._buttonEls.forEach((button) => button.classList.toggle("focused", button === el));
      });
      el.addEventListener("click", () => {
        if (btn.onAction) btn.onAction();
      });
      this._actions.appendChild(el);
      this._buttonEls.push(el);
    }
  }

  setButtonSelected(key, selected) {
    const normalizedKey = String(key || "");
    const el = this._buttonEls.find((button) => button.dataset.key === normalizedKey);
    if (!el) return false;
    this._setButtonSelected(el, Boolean(selected));
    return true;
  }

  _createCheckElement() {
    const check = document.createElement("span");
    check.className = "nuvio-dialog-button-check";
    check.setAttribute("aria-hidden", "true");
    check.innerHTML =
      '<svg viewBox="0 0 24 24" focusable="false"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17Z" fill="currentColor"></path></svg>';
    return check;
  }

  _setButtonSelected(el, selected) {
    el.classList.toggle("selected", selected);
    let existing = null;
    for (let index = 0; index < el.children.length; index += 1) {
      const child = el.children[index];
      if (child && child.classList && child.classList.contains("nuvio-dialog-button-check")) {
        existing = child;
        break;
      }
    }
    if (selected && !existing) {
      const check = this._createCheckElement();
      if (el.firstChild) {
        el.insertBefore(check, el.firstChild);
      } else {
        el.appendChild(check);
      }
    } else if (!selected && existing) {
      if (existing.parentNode) {
        existing.parentNode.removeChild(existing);
      }
    }
  }

  _focusIndex(i) {
    if (this._buttonEls.length === 0) return;
    const clamped = Math.max(0, Math.min(i, this._buttonEls.length - 1));
    this._focusedIndex = clamped;
    this._buttonEls.forEach((el, idx) => {
      el.classList.toggle("focused", idx === clamped);
    });
    this._buttonEls[clamped]?.focus({ preventScroll: true });
  }

  _onKey(e) {
    const topDialog = NuvioDialog.#mounted.at(-1);
    if (this._destroyed || (topDialog && topDialog !== this)) return;
    const key = this._eventKey(e);

    // A dialog can opt an editable field into native deletion. This check must
    // run in the capture handler, before the dialog's Backspace-as-dismiss
    // shortcut consumes the field event.
    const target = e?.target;
    const preservesDeletion =
      (key.isBack || String(e?.key || "").toLowerCase() === "delete") &&
      typeof target?.closest === "function" &&
      target.closest("[data-nuvio-dialog-preserve-deletion]");
    if (preservesDeletion) return;

    if (key.isBack) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      this._dismiss();
      return;
    }

    // Rating dialog (and other custom-content dialogs) own their arrow/digit
    // handling. Let them consume the event before the button focus walk.
    if (typeof this.onKey === "function" && this.onKey(key, e) === true) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    // Native controls inside content own their own activation and cursor keys.
    // This leaves Tab focus movement and the browser's select/typing behavior
    // intact without disturbing dialogs that render only Nuvio buttons.
    if (this.nativeContentKeyboard && this._contentElement?.contains?.(target)) {
      return;
    }

    if (key.isDown || key.isRight) {
      if (
        key.isDown &&
        typeof this.onVerticalNavigate === "function" &&
        this.onVerticalNavigate(1) === true
      ) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      this._focusIndex(this._focusedIndex + 1);
      return;
    }

    if (key.isUp || key.isLeft) {
      if (
        key.isUp &&
        typeof this.onVerticalNavigate === "function" &&
        this.onVerticalNavigate(-1) === true
      ) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      this._focusIndex(this._focusedIndex - 1);
      return;
    }

    if (key.isEnter || key.isSpace) {
      e.preventDefault();
      e.stopPropagation();
      if (this._enterSuppressed) {
        return;
      }
      if (this._closeButton && target === this._closeButton) {
        this._dismiss();
        return;
      }
      const btn = this.buttons[this._focusedIndex];
      if (btn?.onAction) btn.onAction();
      return;
    }
  }

  _onKeyUp(e) {
    if (this._destroyed) return;
    const key = this._eventKey(e);
    if (typeof this.onKeyUp === "function" && this.onKeyUp(key, e) === true) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (key.isEnter || key.isSpace) {
      this._enterSuppressed = false;
      if (this.suppressEnterUntilKeyUp) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  }

  _dismiss(reason = "dismiss") {
    if (this._destroyed) return;
    if (this.onDismiss) this.onDismiss(reason);
    const activeElement = document.activeElement;
    const restoreFocus = activeElement === document.body || this._panel?.contains(activeElement);
    this.destroy();
    if (restoreFocus && this._returnFocus?.isConnected && !this._returnFocus.closest?.("[inert]")) {
      this._returnFocus.focus?.({ preventScroll: true });
    }
  }

  destroy({ afterExit = null } = {}) {
    if (this._destroyed) return;
    this._destroyed = true;
    const mountedIndex = NuvioDialog.#mounted.indexOf(this);
    if (mountedIndex >= 0) NuvioDialog.#mounted.splice(mountedIndex, 1);
    if (!NuvioDialog.#mounted.length) document.body?.classList?.remove("nuvio-modal-open");
    window.removeEventListener("keydown", this._keyHandler, { capture: true });
    window.removeEventListener("keyup", this._keyUpHandler, { capture: true });

    const backdrop = this._backdrop;
    const panel = this._panel;
    if (!backdrop) {
      if (typeof afterExit === "function") afterExit();
      return;
    }

    // Exit animation
    backdrop.inert = true;
    backdrop.classList.remove("nuvio-dialog-backdrop-enter");
    panel.classList.remove("nuvio-dialog-panel-enter");
    backdrop.classList.add("nuvio-dialog-backdrop-exit");
    panel.classList.add("nuvio-dialog-panel-exit");

    // Remove after animation completes (150ms exit)
    setTimeout(() => backdrop.remove(), 200);
    setTimeout(() => {
      if (typeof afterExit === "function") afterExit();
    }, 220);
  }
}
