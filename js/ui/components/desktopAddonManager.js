import { AuthManager } from "../../core/auth/authManager.js";
import { StartupSyncService } from "../../core/profile/startupSyncService.js";
import { bindListReorderDrag, deferWhileReordering } from "./listReorderDrag.js";
import { addonRepository } from "../../data/repository/addonRepository.js";

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatAddonHost(url) {
  try {
    return new URL(String(url || "")).host || String(url || "");
  } catch {
    return String(url || "");
  }
}

function capitalizeLabel(value) {
  const text = String(value || "").trim();
  return text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : "";
}

function addonTypeLabel(type) {
  const text = String(type || "").trim();
  if (!text) return "";
  if (text.toLowerCase() === "movie") return "Movie";
  if (text.toLowerCase() === "series") return "Series";
  if (text.toLowerCase() === "tv") return "TV";
  return capitalizeLabel(text);
}

function addonTypeLabels(addon) {
  const types = Array.isArray(addon?.types)
    ? addon.types
    : Array.isArray(addon?.rawTypes)
      ? addon.rawTypes
      : [];
  return [...new Set(types.map(addonTypeLabel).filter(Boolean))];
}

function addonResourceNames(addon) {
  const names = [];
  for (const resource of Array.isArray(addon?.resources) ? addon.resources : []) {
    const name = String(typeof resource === "string" ? resource : resource?.name || "").trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

function addonIdRuleCount(addon) {
  const rules = new Set();
  const addRules = (prefixes) => {
    if (!Array.isArray(prefixes)) return;
    for (const prefix of prefixes) {
      const value = String(prefix ?? "").trim();
      if (value) rules.add(value);
    }
  };
  addRules(addon?.idPrefixes);
  for (const resource of Array.isArray(addon?.resources) ? addon.resources : []) {
    addRules(resource?.idPrefixes);
  }
  return rules.size;
}

function countLabel(count, singular) {
  const value = Math.max(0, Math.trunc(Number(count) || 0));
  return `${value} ${singular}${value === 1 ? "" : "s"}`;
}

function addonLogoMarkup(addon) {
  const logo = String(addon?.logo || "").trim();
  if (!logo) {
    return `<span class="desktop-addon-logo is-placeholder" aria-hidden="true"><span class="material-icons">extension</span></span>`;
  }
  return `<span class="desktop-addon-logo"><img src="${escapeHtml(logo)}" alt="" loading="lazy" decoding="async" onerror="this.hidden=true;this.nextElementSibling.hidden=false;" /><span class="material-icons" aria-hidden="true" hidden>extension</span></span>`;
}

export function createDesktopAddonManager({ requestRender, isActive } = {}) {
  const state = {
    formOpen: false,
    isLoading: false,
    isAdding: false,
    addonUrl: "",
    addError: "",
    addons: [],
    refreshingUrl: "",
    removeTarget: null,
    statusMessage: "",
    statusTone: ""
  };

  const rerender = async () => {
    // A redraw during a drag would destroy the card under the finger.
    if (deferWhileReordering(() => void rerender())) return;
    await requestRender?.();
  };

  let unsubscribeAddonChanges = null;

  const setStatus = (message = "", tone = "") => {
    state.statusMessage = message;
    state.statusTone = tone;
  };

  const requestAutosync = async () => {
    if (!AuthManager.isAuthenticated) {
      setStatus("Saved locally", "warning");
      await rerender();
      return false;
    }

    setStatus("Syncing…");
    await rerender();
    const synced = await StartupSyncService.requestAddonSync();
    setStatus(
      synced ? "Synced" : "Sync failed — changes are still saved locally.",
      synced ? "success" : "error"
    );
    await rerender();
    return synced;
  };

  const loadAddons = async () => {
    state.isLoading = true;
    await rerender();
    try {
      await addonRepository.reloadConfiguredAddons({ force: true, includeDisabled: true });
      state.addons = addonRepository.getConfiguredAddons({ includeDisabled: true });
    } catch (error) {
      console.warn("Desktop addon list load failed", error);
      state.addons = [];
      setStatus("Couldn’t load installed addons. Please try again.", "error");
    } finally {
      state.isLoading = false;
      await rerender();
    }
  };

  const bindAddonStoreSubscription = () => {
    if (unsubscribeAddonChanges) return;
    unsubscribeAddonChanges = addonRepository.onInstalledAddonsChanged(() => {
      if (typeof isActive === "function" && !isActive()) {
        return;
      }
      void loadAddons();
    });
  };

  const addAddon = async () => {
    const url = String(state.addonUrl || "").trim();
    if (!url) {
      state.addError = "Enter an addon manifest URL first.";
      await rerender();
      return;
    }

    state.isAdding = true;
    state.addError = "";
    setStatus("Validating addon manifest…");
    await rerender();
    try {
      const result = await addonRepository.fetchAddon(url);
      if (result.status !== "success") {
        throw new Error(result.message || "The addon manifest could not be loaded.");
      }
      const added = await addonRepository.addAddon(result.data?.baseUrl || url);
      if (!added) {
        throw new Error("That addon is already installed.");
      }
      state.addonUrl = "";
      state.formOpen = false;
      state.addons = addonRepository.getConfiguredAddons({ includeDisabled: true });
      setStatus(`${result.data?.displayName || result.data?.name || "Addon"} added locally.`);
      await rerender();
      await requestAutosync();
    } catch (error) {
      console.warn("Desktop addon add failed", error);
      state.addError = String(error?.message || "Unable to add that addon.");
      setStatus("The addon was not added.", "error");
      await rerender();
    } finally {
      state.isAdding = false;
      await rerender();
    }
  };

  const toggleAddon = async (addon) => {
    const url = String(addon?.baseUrl || "");
    if (!url) return;
    const enabled = !addonRepository.isAddonEnabled(url);
    addonRepository.setAddonEnabledStates([{ url, enabled }], { replace: false });
    state.addons = addonRepository.getConfiguredAddons({ includeDisabled: true });
    setStatus(
      `${addon.displayName || addon.name || "Addon"} ${enabled ? "enabled" : "disabled"} locally.`
    );
    await rerender();
    await requestAutosync();
  };

  const refreshAddon = async (addon) => {
    const url = String(addon?.baseUrl || "");
    if (!url || state.refreshingUrl) return;
    state.refreshingUrl = url;
    setStatus(`Refreshing ${addon.displayName || addon.name || "addon"} manifest…`);
    await rerender();
    try {
      const result = await addonRepository.refreshAddon(url);
      if (result.status !== "success") {
        throw new Error(result.message || "The manifest could not be refreshed.");
      }
      state.addons = addonRepository.getConfiguredAddons({ includeDisabled: true });
      setStatus("Manifest refreshed.", "success");
    } catch (error) {
      console.warn("Desktop addon refresh failed", error);
      setStatus(String(error?.message || "Unable to refresh the addon manifest."), "error");
    } finally {
      state.refreshingUrl = "";
      await rerender();
    }
  };

  const confirmRemove = async () => {
    const addon = state.removeTarget;
    const url = String(addon?.baseUrl || "");
    if (!url) return;
    state.removeTarget = null;
    setStatus(`Removing ${addon.displayName || addon.name || "addon"}…`);
    await rerender();
    try {
      const removed = await addonRepository.removeAddon(url);
      if (!removed) {
        throw new Error("That addon could not be removed.");
      }
      state.addons = addonRepository.getConfiguredAddons({ includeDisabled: true });
      setStatus(`${addon.displayName || addon.name || "Addon"} removed locally.`);
      await rerender();
      await requestAutosync();
    } catch (error) {
      console.warn("Desktop addon remove failed", error);
      setStatus(String(error?.message || "That addon could not be removed."), "error");
      await rerender();
    }
  };

  const persistOrder = async () => {
    const urls = state.addons.map((addon) => addon.baseUrl).filter(Boolean);
    await addonRepository.setAddonOrder(urls);
    // No render for a message nobody sees: the sync below replaces it in the
    // same tick, and the cards are already in their new order on screen.
    await requestAutosync();
  };

  const renderCard = (addon, index) => {
    const name = addon?.displayName || addon?.name || "Unknown Addon";
    const url = String(addon?.baseUrl || "");
    const enabled = addonRepository.isAddonEnabled(url);
    const version = String(addon?.version || "").trim();
    const description = String(addon?.description || "").trim();
    const runtimeStatus = String(addon?.runtimeStatus || "available").trim();
    const isRefreshing = state.refreshingUrl === url;
    const hasManifestDetails =
      Array.isArray(addon?.resources) ||
      Array.isArray(addon?.catalogs) ||
      Array.isArray(addon?.types) ||
      Array.isArray(addon?.rawTypes);
    const typeLabels = addonTypeLabels(addon);
    const resourceNames = addonResourceNames(addon);
    const catalogCount = Array.isArray(addon?.catalogs) ? addon.catalogs.length : 0;
    const idRuleCount = addonIdRuleCount(addon);
    const runtimeLabel =
      runtimeStatus && runtimeStatus !== "available" ? capitalizeLabel(runtimeStatus) : "";
    const versionLabel = version ? `Version ${version}` : formatAddonHost(url);
    const subtitleLine = [versionLabel, runtimeLabel].filter(Boolean).join(" · ");
    const metaParts = [];
    if (hasManifestDetails) {
      if (typeLabels.length) metaParts.push(typeLabels.join(" / "));
      if (resourceNames.length) metaParts.push(resourceNames.join(", "));
      if (idRuleCount) metaParts.push(countLabel(idRuleCount, "id rule"));
    }
    const meta = metaParts.join(" • ");
    const badges = [
      `<span class="desktop-addon-badge ${enabled ? "is-active" : "is-muted"}">${enabled ? "Active" : "Disabled"}</span>`,
      ...(hasManifestDetails
        ? [
            `<span class="desktop-addon-badge">${escapeHtml(countLabel(resourceNames.length, "resource"))}</span>`,
            `<span class="desktop-addon-badge">${escapeHtml(countLabel(catalogCount, "catalog"))}</span>`
          ]
        : [])
    ].join("");
    return `
      <article class="desktop-addon-card${enabled ? "" : " is-disabled"}" data-addon-card data-addon-index="${index}">
        <button class="desktop-addon-drag-handle" type="button" data-addon-drag-handle="${index}" aria-label="Reorder ${escapeHtml(name)}" title="Drag to reorder">
          <span class="material-icons" aria-hidden="true">drag_indicator</span>
        </button>
        <div class="desktop-addon-card-body">
          <div class="desktop-addon-card-head">
            <div class="desktop-addon-card-brand">
              ${addonLogoMarkup(addon)}
              <div class="desktop-addon-card-copy" title="${escapeHtml(url)}">
                <h2>${escapeHtml(name)}</h2>
                ${subtitleLine ? `<div class="desktop-addon-version">${escapeHtml(subtitleLine)}</div>` : ""}
              </div>
            </div>
            <div class="desktop-addon-card-side">
              <label class="desktop-addon-toggle">
                <input type="checkbox" data-addon-toggle="${index}" aria-label="${enabled ? "Disable" : "Enable"} ${escapeHtml(name)}"${enabled ? " checked" : ""} />
                <span class="desktop-addon-toggle-track" aria-hidden="true"><span></span></span>
              </label>
              <div class="desktop-addon-card-tools" aria-label="${escapeHtml(name)} actions">
                <button class="desktop-addon-icon-button" type="button" data-addon-refresh="${index}" aria-label="${isRefreshing ? "Refreshing" : "Refresh"} ${escapeHtml(name)}" title="${isRefreshing ? "Refreshing…" : "Refresh"}"${isRefreshing ? " disabled" : ""}>
                  <span class="material-icons" aria-hidden="true">refresh</span>
                </button>
                <button class="desktop-addon-icon-button desktop-addon-icon-button-danger" type="button" data-addon-remove="${index}" aria-label="Remove ${escapeHtml(name)}" title="Remove">
                  <span class="material-icons" aria-hidden="true">delete_outline</span>
                </button>
              </div>
            </div>
          </div>
          <div class="desktop-addon-badges">${badges}</div>
          ${description ? `<p class="desktop-addon-description">${escapeHtml(description)}</p>` : ""}
          ${meta ? `<p class="desktop-addon-meta">${escapeHtml(meta)}</p>` : ""}
        </div>
      </article>
    `;
  };

  const renderConfirmation = () => {
    if (!state.removeTarget) return "";
    const name = state.removeTarget.displayName || state.removeTarget.name || "this addon";
    return `
      <div class="desktop-addon-dialog-backdrop" data-addon-dialog-backdrop>
        <section class="desktop-addon-dialog" role="dialog" aria-modal="true" aria-labelledby="desktop-addon-remove-title">
          <h2 id="desktop-addon-remove-title">Remove ${escapeHtml(name)}?</h2>
          <p>This removes the addon from this profile. You can add it again later with its manifest URL.</p>
          <div class="desktop-addon-dialog-actions">
            <button class="desktop-addon-action" type="button" data-addon-remove-cancel>Cancel</button>
            <button class="desktop-addon-action desktop-addon-action-danger" type="button" data-addon-remove-confirm>Remove</button>
          </div>
        </section>
      </div>
    `;
  };

  const bindDrag = (container) => {
    const moveItem = (fromIndex, toIndex) => {
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
      if (fromIndex >= state.addons.length || toIndex >= state.addons.length) return;
      const next = [...state.addons];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      state.addons = next;
    };
    bindListReorderDrag({
      container,
      handleSelector: "[data-addon-drag-handle]",
      itemSelector: "[data-addon-card]",
      dragOverClass: "is-drag-over",
      bodyClass: "desktop-addon-dragging",
      onMove: moveItem,
      // The cards already sit in their new order on screen, so a render here
      // would rebuild them to look the same. Writing the order and saying what
      // became of it is all that is left to do.
      onDrop: () => persistOrder()
    });
  };

  return {
    get count() {
      return addonRepository.getConfiguredAddons({ includeDisabled: true }).length;
    },

    async load({ refresh = true } = {}) {
      if (refresh) await loadAddons();
      else {
        state.addons = addonRepository.getConfiguredAddons({ includeDisabled: true });
        await rerender();
      }
    },

    render() {
      const cards = state.isLoading
        ? '<p class="desktop-addon-empty">Loading installed addons…</p>'
        : state.addons.length
          ? state.addons.map(renderCard).join("")
          : '<p class="desktop-addon-empty">No addons are installed for this profile yet.</p>';
      const statusClass = state.statusTone ? ` is-${state.statusTone}` : "";
      return `
        <div class="desktop-addon-manager desktop-addon-manager-inline">
          <section class="desktop-addon-section" aria-labelledby="desktop-addon-installed-title">
            <div class="desktop-addon-section-heading">
              <div>
                <h2 id="desktop-addon-installed-title">Installed Addons</h2>
                <p>Manage the addons available to this profile.</p>
              </div>
              <span class="desktop-addon-count">${state.addons.length} installed</span>
            </div>
            ${state.statusMessage ? `<p class="desktop-addon-inline-status${statusClass}" role="status">${escapeHtml(state.statusMessage)}</p>` : ""}
            <details class="settings-manager-add" data-addon-add-disclosure ${state.formOpen || state.addError || state.isAdding ? "open" : ""}>
            <summary class="settings-manager-add-trigger">+ Add Addon</summary>
            <form class="desktop-addon-form" data-addon-form>
              <label class="desktop-addon-input-label" for="desktop-addon-url">Manifest URL</label>
              <div class="desktop-addon-input-row">
                <input id="desktop-addon-url" class="desktop-addon-input" type="url" inputmode="url" autocomplete="url" placeholder="https://example.com/manifest.json" value="${escapeHtml(state.addonUrl)}" data-addon-url />
                <button class="desktop-addon-primary-action" type="submit" ${state.isAdding ? "disabled" : ""}>${state.isAdding ? "Adding…" : "Add Addon"}</button>
              </div>
              ${state.addError ? `<p class="desktop-addon-form-message is-error" role="alert">${escapeHtml(state.addError)}</p>` : ""}
            </form>
            </details>
            <div class="desktop-addon-list">${cards}</div>
          </section>
          ${renderConfirmation()}
        </div>
      `;
    },

    bind(container) {
      bindAddonStoreSubscription();
      container
        .querySelector("[data-addon-add-disclosure]")
        ?.addEventListener("toggle", (event) => {
          // Re-rendering a busy form also emits toggle; only retain the live,
          // user-controlled disclosure state, not an old or temporarily open node.
          if (event.currentTarget.isConnected === false || state.isAdding) return;
          state.formOpen = event.currentTarget.open;
        });
      container.querySelector("[data-addon-url]")?.addEventListener("input", (event) => {
        state.addonUrl = String(event.target?.value || "");
        state.addError = "";
      });
      container.querySelector("[data-addon-form]")?.addEventListener("submit", (event) => {
        event.preventDefault();
        void addAddon();
      });
      container.querySelectorAll("[data-addon-toggle]").forEach((node) => {
        node.addEventListener(
          "change",
          () => void toggleAddon(state.addons[Number(node.dataset.addonToggle || -1)])
        );
      });
      container.querySelectorAll("[data-addon-refresh]").forEach((node) => {
        node.addEventListener(
          "click",
          () => void refreshAddon(state.addons[Number(node.dataset.addonRefresh || -1)])
        );
      });
      container.querySelectorAll("[data-addon-remove]").forEach((node) => {
        node.addEventListener("click", () => {
          state.removeTarget = state.addons[Number(node.dataset.addonRemove || -1)] || null;
          void rerender();
        });
      });
      container.querySelector("[data-addon-remove-cancel]")?.addEventListener("click", () => {
        state.removeTarget = null;
        void rerender();
      });
      container
        .querySelector("[data-addon-remove-confirm]")
        ?.addEventListener("click", () => void confirmRemove());
      container
        .querySelector("[data-addon-dialog-backdrop]")
        ?.addEventListener("click", (event) => {
          if (event.target === event.currentTarget) {
            state.removeTarget = null;
            void rerender();
          }
        });
      bindDrag(container);
    },

    async handleKeyDown(event) {
      if (event?.key === "Escape" && state.removeTarget) {
        event.preventDefault();
        state.removeTarget = null;
        await rerender();
        return true;
      }
      return false;
    },

    dispose() {
      unsubscribeAddonChanges?.();
      unsubscribeAddonChanges = null;
    }
  };
}
