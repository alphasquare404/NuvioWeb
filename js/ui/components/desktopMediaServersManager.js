import { ProfileManager } from "../../core/profile/profileManager.js";
import { MediaConnectionsStore, connectMediaServer } from "../../core/media/mediaConnections.js";
import { mediaCatalogLibraries } from "../../data/repository/mediaServerCatalogRepository.js";

// The native apps also connect Plex and Silo. The browser build only has the
// Jellyfin/Emby client, so those are the providers that can actually sign in.
const MEDIA_SERVER_PROVIDERS = [
  { id: "jellyfin", name: "Jellyfin", logo: "assets/icons/jellyfin_logo.png" },
  { id: "emby", name: "Emby", logo: "assets/icons/emby_logo.svg" }
];

const FLAG_KEYS = ["useCatalogMetadata", "importWatchState"];
const PROVIDER_NAMES = {
  jellyfin: "Jellyfin",
  emby: "Emby",
  plex: "Plex",
  silo: "Silo"
};

function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]
  );
}

function providerFor(id) {
  return MEDIA_SERVER_PROVIDERS.find((provider) => provider.id === id) || null;
}

function providerNameFor(server) {
  return (
    providerFor(server?.kind)?.name ||
    PROVIDER_NAMES[String(server?.kind || "").toLowerCase()] ||
    "Server"
  );
}

function mediaServerIdentity(server, t) {
  const providerName = providerNameFor(server);
  const userName = String(server?.userName || "").trim();
  return userName
    ? t("servers_signed_in_as", [providerName, userName], "%1$s · %2$s")
    : providerName;
}

function serverRowSubtitle(server, t) {
  const parts = [mediaServerIdentity(server, t)];
  if (server?.enabled === false) {
    parts.push(t("servers_status_disabled", {}, "Disabled"));
  }
  return parts.join(" · ");
}

function signInErrorMessage(error, t) {
  const status = Number(error?.status || 0);
  const message = String(error?.message || "");
  if (status === 401) return t("servers_error_auth", {}, "Incorrect username or password.");
  if (status === 403) return t("servers_error_forbidden", {}, "This user does not have access.");
  if (
    error?.name === "TimeoutError" ||
    error?.name === "AbortError" ||
    error instanceof TypeError
  ) {
    return t("servers_error_unreachable", {}, "Could not reach the server.");
  }
  if (message.includes("base URL") || status === 400 || status === 404) {
    return t("servers_error_address", {}, "Enter a valid server address.");
  }
  return t("servers_error_failed", {}, "Could not connect to the server.");
}

export function renderMediaServersPage(t) {
  const translate = typeof t === "function" ? t : (key, _params, fallback) => fallback ?? key;
  const { servers } = MediaConnectionsStore.get();
  const connectedRows = servers
    .map(
      (server) => `
      <button type="button"
              class="media-servers-row media-servers-server-row"
              data-media-server-open="${escapeHtml(server.id)}">
        <span class="media-servers-icon" aria-hidden="true"><span class="material-icons">dns</span></span>
        <span class="media-servers-row-copy">
          <span class="media-servers-row-title">${escapeHtml(server.name || providerNameFor(server))}</span>
          <span class="media-servers-row-subtitle">${escapeHtml(serverRowSubtitle(server, translate))}</span>
        </span>
      </button>
    `
    )
    .join("");
  const providerRows = MEDIA_SERVER_PROVIDERS.map(
    (provider) => `
      <button type="button"
              class="media-servers-row media-servers-add-row"
              data-media-server-add="${escapeHtml(provider.id)}">
        <span class="media-servers-logo-tile" aria-hidden="true"><img src="${escapeHtml(provider.logo)}" alt="" loading="lazy" decoding="async" /></span>
        <span class="media-servers-row-copy">
          <span class="media-servers-row-title">${escapeHtml(provider.name)}</span>
          <span class="media-servers-row-subtitle">${escapeHtml(
            translate(
              "servers_add_description",
              [provider.name],
              "Sign in with your server address and %1$s user."
            )
          )}</span>
        </span>
      </button>
    `
  ).join("");
  return `
    <div class="media-servers-page" data-media-servers-page>
      <section class="media-servers-section">
        <h2 class="media-servers-section-label">${escapeHtml(
          translate("servers_section_connected", {}, "Servers")
        )}</h2>
        <div class="media-servers-card">
          ${
            connectedRows ||
            `<div class="media-servers-empty">${escapeHtml(
              translate("servers_empty", {}, "No servers connected yet.")
            )}</div>`
          }
        </div>
      </section>
      <section class="media-servers-section">
        <h2 class="media-servers-section-label">${escapeHtml(
          translate("servers_section_add", {}, "Add server")
        )}</h2>
        <div class="media-servers-card">${providerRows}</div>
      </section>
    </div>
  `;
}

export function createDesktopMediaServersManager({ requestRender, t } = {}) {
  const translate = typeof t === "function" ? t : (key, _params, fallback) => fallback ?? key;
  let activeDialog = null;
  let activeDialogAbort = null;
  let activeDialogBusy = false;
  let activeTrigger = null;
  let activeTriggerFinder = null;
  let ownsModalClass = false;

  const renderer = () => requestRender?.();

  function restoreTriggerFocus() {
    const trigger =
      activeTrigger && activeTrigger.isConnected ? activeTrigger : activeTriggerFinder?.() || null;
    activeTrigger = null;
    activeTriggerFinder = null;
    trigger?.focus?.();
  }

  function closeDialog({ restoreFocus = true } = {}) {
    const dialog = activeDialog;
    if (!dialog) return;
    activeDialog = null;
    activeDialogBusy = false;
    activeDialogAbort?.abort();
    activeDialogAbort = null;
    try {
      if (dialog.open) dialog.close();
    } catch (_) {
      // The element can already be detached.
    }
    dialog.remove();
    if (ownsModalClass) {
      document.body?.classList?.remove("nuvio-modal-open");
      ownsModalClass = false;
    }
    if (restoreFocus) restoreTriggerFocus();
    else {
      activeTrigger = null;
      activeTriggerFinder = null;
    }
  }

  function openDialog({
    titleId,
    content,
    trigger = null,
    triggerFinder = null,
    onReady,
    initialFocusSelector = ""
  }) {
    closeDialog({ restoreFocus: false });
    activeTrigger = trigger;
    activeTriggerFinder = triggerFinder;
    activeDialogBusy = false;
    const dialog = document.createElement("dialog");
    dialog.className = "media-servers-dialog-backdrop";
    if (titleId) dialog.setAttribute("aria-labelledby", titleId);
    dialog.innerHTML = content;
    document.body.append(dialog);
    activeDialog = dialog;
    ownsModalClass = !document.body.classList.contains("nuvio-modal-open");
    document.body.classList.add("nuvio-modal-open");
    const controller = new AbortController();
    activeDialogAbort = controller;
    const { signal } = controller;
    dialog.addEventListener(
      "click",
      (event) => {
        if (event.target === dialog && !activeDialogBusy) closeDialog();
      },
      { signal }
    );
    dialog.addEventListener(
      "cancel",
      (event) => {
        event.preventDefault();
        if (!activeDialogBusy) closeDialog();
      },
      { signal }
    );
    dialog.addEventListener(
      "close",
      () => {
        if (activeDialog === dialog) closeDialog();
      },
      { signal }
    );
    dialog.showModal();
    const focusTarget = initialFocusSelector ? dialog.querySelector(initialFocusSelector) : null;
    focusTarget?.focus?.();
    onReady?.(dialog, signal);
  }

  function openSignIn(kind, trigger) {
    const provider = providerFor(kind);
    if (!provider) return;
    const addressLabel = translate("servers_address", {}, "Server address");
    const usernameLabel = translate("servers_username", {}, "Username");
    const passwordLabel = translate("servers_password", {}, "Password");
    const connectLabel = translate("servers_connect", {}, "Connect");
    const connectingLabel = translate("servers_connecting", {}, "Connecting…");
    const showPasswordLabel = translate("servers_show_password", {}, "Show password");
    const hidePasswordLabel = translate("servers_hide_password", {}, "Hide password");
    const title = translate("servers_sign_in_title", [provider.name], "Sign in to %1$s");
    const subtitle = translate(
      "servers_sign_in_subtitle",
      [provider.name],
      "Enter your server address and the %1$s user to sign in with. Your password is only used to sign in."
    );
    const scope = String(ProfileManager.getActiveProfileId() || "1");
    const content = `
      <div class="media-servers-sheet">
        <div class="media-servers-sheet-handle" aria-hidden="true"></div>
        <form class="media-servers-signin-form" data-media-server-signin novalidate>
          <header class="media-servers-sheet-header">
            <h2 class="media-servers-sheet-title" id="media-server-signin-title">${escapeHtml(title)}</h2>
            <p class="media-servers-sheet-subtitle">${escapeHtml(subtitle)}</p>
          </header>
          <div class="media-servers-fields">
            <input class="media-servers-field"
                   name="address"
                   type="url"
                   placeholder="${escapeHtml(addressLabel)}"
                   aria-label="${escapeHtml(addressLabel)}"
                   autocomplete="url"
                   autocapitalize="none"
                   spellcheck="false"
                   inputmode="url"
                   enterkeyhint="next" />
            <input class="media-servers-field"
                   name="username"
                   type="text"
                   placeholder="${escapeHtml(usernameLabel)}"
                   aria-label="${escapeHtml(usernameLabel)}"
                   autocomplete="username"
                   autocapitalize="none"
                   spellcheck="false"
                   enterkeyhint="next" />
            <div class="media-servers-password-field">
              <input class="media-servers-field"
                     name="password"
                     type="password"
                     placeholder="${escapeHtml(passwordLabel)}"
                     aria-label="${escapeHtml(passwordLabel)}"
                     autocomplete="current-password"
                     enterkeyhint="done" />
              <button type="button"
                      class="media-servers-password-toggle"
                      aria-label="${escapeHtml(showPasswordLabel)}"
                      aria-pressed="false">
                <span class="material-icons" aria-hidden="true">visibility</span>
              </button>
            </div>
          </div>
          <p class="media-servers-error" role="alert" hidden></p>
          <button type="submit" class="media-servers-connect" disabled>${escapeHtml(connectLabel)}</button>
        </form>
      </div>
    `;
    openDialog({
      titleId: "media-server-signin-title",
      content,
      trigger,
      triggerFinder: () =>
        Array.from(document.querySelectorAll("[data-media-server-add]")).find(
          (node) => node.dataset.mediaServerAdd === kind
        ) || null,
      initialFocusSelector: 'input[name="address"]',
      onReady: (dialog, signal) => {
        const form = dialog.querySelector("[data-media-server-signin]");
        const address = form.elements.address;
        const username = form.elements.username;
        const password = form.elements.password;
        const submit = form.querySelector(".media-servers-connect");
        const error = form.querySelector(".media-servers-error");
        const toggle = form.querySelector(".media-servers-password-toggle");
        let connecting = false;

        const updateConnect = () => {
          submit.disabled = connecting || !address.value.trim() || !username.value.trim();
        };
        const setBusy = (busy) => {
          activeDialogBusy = busy;
          for (const input of [address, username, password]) input.disabled = busy;
          toggle.disabled = busy;
          submit.textContent = busy ? connectingLabel : connectLabel;
          updateConnect();
        };
        const setError = (message) => {
          error.textContent = message;
          error.hidden = !message;
        };

        for (const input of [address, username, password]) {
          input.addEventListener(
            "input",
            () => {
              if (!connecting && !error.hidden) setError("");
              updateConnect();
            },
            { signal }
          );
        }
        toggle.addEventListener(
          "click",
          () => {
            if (connecting) return;
            const show = password.type === "password";
            password.type = show ? "text" : "password";
            toggle.setAttribute("aria-label", show ? hidePasswordLabel : showPasswordLabel);
            toggle.setAttribute("aria-pressed", String(show));
            toggle.querySelector(".material-icons").textContent = show
              ? "visibility_off"
              : "visibility";
          },
          { signal }
        );
        form.addEventListener(
          "submit",
          async (event) => {
            event.preventDefault();
            if (connecting) return;
            const payload = {
              kind: provider.id,
              name: "",
              url: address.value.trim(),
              username: username.value.trim(),
              password: password.value
            };
            if (!payload.url || !payload.username) {
              (payload.url ? username : address).focus();
              return;
            }
            connecting = true;
            setError("");
            setBusy(true);
            try {
              const server = await connectMediaServer(payload);
              if (!dialog.isConnected) return;
              const { servers } = MediaConnectionsStore.getForProfile(scope);
              const existing = servers.find(
                (item) =>
                  item.id === server.id ||
                  (item.kind === server.kind &&
                    item.userId === server.userId &&
                    (item.url === server.url ||
                      (server.remoteServerId && item.remoteServerId === server.remoteServerId)))
              );
              const saved = {
                ...existing,
                ...server,
                id: existing?.id || server.id,
                remoteServerId: server.remoteServerId || existing?.remoteServerId || ""
              };
              if (String(ProfileManager.getActiveProfileId() || "1") === scope) {
                MediaConnectionsStore.setForProfile(
                  scope,
                  {
                    servers: [...servers.filter((item) => item.id !== existing?.id), saved]
                  },
                  { silentSync: true }
                );
              }
              closeDialog({ restoreFocus: false });
              await renderer();
              const row = Array.from(document.querySelectorAll("[data-media-server-open]")).find(
                (node) => node.dataset.mediaServerOpen === saved.id
              );
              row?.focus?.();
            } catch (connectError) {
              if (activeDialog === dialog) {
                setError(signInErrorMessage(connectError, translate));
              }
            } finally {
              connecting = false;
              if (activeDialog === dialog) {
                setBusy(false);
                updateConnect();
              }
            }
          },
          { signal }
        );
        updateConnect();
      }
    });
  }

  function renderLibraryOptions(dialog, libraries) {
    const list = dialog.querySelector("[data-media-server-library-list]");
    if (!list) return;
    const serverId = list.dataset.mediaServerLibraries || "";
    const scope = String(ProfileManager.getActiveProfileId() || "1");
    const server = MediaConnectionsStore.getForProfile(scope).servers.find(
      (item) => item.id === serverId
    );
    if (!server) return;
    const selectedIds = Array.isArray(server.libraryIds)
      ? new Set(server.libraryIds.map(String))
      : null;
    list.innerHTML = libraries.length
      ? libraries
          .map((library) => {
            const checked = !selectedIds || selectedIds.has(String(library.id));
            return `
              <button type="button"
                      class="media-servers-library-row"
                      role="switch"
                      aria-checked="${checked ? "true" : "false"}"
                      data-media-server-library-id="${escapeHtml(library.id)}"
                      data-media-server-library-kind="${escapeHtml(library.kind || "")}">
                <span class="media-servers-library-name">${escapeHtml(library.name)}</span>
                <span class="media-servers-switch" aria-hidden="true"><span class="media-servers-switch-thumb"></span></span>
              </button>
            `;
          })
          .join("")
      : `<p class="media-servers-manage-note">${escapeHtml(
          translate(
            "servers_no_libraries",
            {},
            "No movie or series libraries are available to this user."
          )
        )}</p>`;
  }

  function openServer(serverId, trigger) {
    const scope = String(ProfileManager.getActiveProfileId() || "1");
    const server = MediaConnectionsStore.getForProfile(scope).servers.find(
      (item) => item.id === serverId
    );
    if (!server) return;
    const providerName = providerNameFor(server);
    const identity = mediaServerIdentity(server, translate);
    const content = `
      <div class="media-servers-sheet">
        <div class="media-servers-sheet-handle" aria-hidden="true"></div>
        <header class="media-servers-sheet-header">
          <h2 class="media-servers-sheet-title" id="media-server-manage-title">${escapeHtml(server.name || providerName)}</h2>
          <p class="media-servers-sheet-subtitle">${escapeHtml(identity)}</p>
        </header>
        <div class="media-servers-manage">
          <button type="button"
                  class="media-servers-option"
                  role="switch"
                  aria-checked="${server.useCatalogMetadata === true ? "true" : "false"}"
                  data-media-server-flag="useCatalogMetadata">
            <span>${escapeHtml(
              translate("media_connection_catalog_metadata", {}, "Use catalog metadata")
            )}</span>
            <span class="media-servers-switch" aria-hidden="true"><span class="media-servers-switch-thumb"></span></span>
          </button>
          <button type="button"
                  class="media-servers-option"
                  role="switch"
                  aria-checked="${server.importWatchState === true ? "true" : "false"}"
                  data-media-server-flag="importWatchState">
            <span>${escapeHtml(
              translate("media_connection_import_watch_state", {}, "Import watch state")
            )}</span>
            <span class="media-servers-switch" aria-hidden="true"><span class="media-servers-switch-thumb"></span></span>
          </button>
          <section class="media-servers-manage-libraries">
            <h3 class="media-servers-manage-heading">${escapeHtml(
              translate("servers_libraries", {}, "Libraries")
            )}</h3>
            <div class="media-servers-library-list"
                 data-media-server-library-list
                 data-media-server-libraries="${escapeHtml(server.id)}">
              <p class="media-servers-manage-note" role="status">${escapeHtml(
                translate("media_connection_library_loading", {}, "Loading libraries…")
              )}</p>
            </div>
          </section>
          <div class="media-servers-manage-actions">
            <button type="button" class="media-servers-remove" data-media-server-disconnect>${escapeHtml(
              translate("media_connection_disconnect", {}, "Disconnect")
            )}</button>
            <button type="button" class="media-servers-done" data-media-server-close>${escapeHtml(
              translate("action_close", {}, "Close")
            )}</button>
          </div>
        </div>
      </div>
    `;
    openDialog({
      titleId: "media-server-manage-title",
      content,
      trigger,
      triggerFinder: () =>
        Array.from(document.querySelectorAll("[data-media-server-open]")).find(
          (node) => node.dataset.mediaServerOpen === serverId
        ) || null,
      initialFocusSelector: "[data-media-server-flag]",
      onReady: (dialog, signal) => {
        const scopeAtOpen = scope;
        const currentServer = () =>
          MediaConnectionsStore.getForProfile(scopeAtOpen).servers.find(
            (item) => item.id === serverId
          );
        const saveServer = (next) => {
          if (String(ProfileManager.getActiveProfileId() || "1") !== scopeAtOpen) {
            return;
          }
          MediaConnectionsStore.setForProfile(
            scopeAtOpen,
            {
              servers: MediaConnectionsStore.getForProfile(scopeAtOpen).servers.map((item) =>
                item.id === serverId ? { ...item, ...next } : item
              )
            },
            { silentSync: true }
          );
        };
        for (const option of dialog.querySelectorAll("[data-media-server-flag]")) {
          option.addEventListener(
            "click",
            () => {
              const key = String(option.dataset.mediaServerFlag || "");
              if (!FLAG_KEYS.includes(key)) return;
              const checked = option.getAttribute("aria-checked") !== "true";
              option.setAttribute("aria-checked", String(checked));
              saveServer({ [key]: checked });
            },
            { signal }
          );
        }
        dialog.querySelector("[data-media-server-disconnect]")?.addEventListener(
          "click",
          () => {
            if (String(ProfileManager.getActiveProfileId() || "1") !== scopeAtOpen) {
              closeDialog();
              return;
            }
            const { servers } = MediaConnectionsStore.getForProfile(scopeAtOpen);
            MediaConnectionsStore.setForProfile(
              scopeAtOpen,
              { servers: servers.filter((item) => item.id !== serverId) },
              { silentSync: true }
            );
            closeDialog({ restoreFocus: false });
            void renderer();
          },
          { signal }
        );
        dialog
          .querySelector("[data-media-server-close]")
          ?.addEventListener("click", () => closeDialog(), { signal });
        const list = dialog.querySelector("[data-media-server-library-list]");
        list?.addEventListener(
          "click",
          (event) => {
            const option = event.target.closest?.("[data-media-server-library-id]");
            if (!option) return;
            const checked = option.getAttribute("aria-checked") !== "true";
            option.setAttribute("aria-checked", String(checked));
            const current = currentServer();
            if (!current) return;
            const options = Array.from(list.querySelectorAll("[data-media-server-library-id]"));
            const libraries = options.map((item) => ({
              id: item.dataset.mediaServerLibraryId,
              name: item.querySelector(".media-servers-library-name")?.textContent || "",
              kind: item.dataset.mediaServerLibraryKind || "",
              selected: item.getAttribute("aria-checked") === "true"
            }));
            const libraryIds = libraries
              .filter((library) => library.selected)
              .map((library) => library.id);
            saveServer({ libraries, libraryIds });
          },
          { signal }
        );
        void mediaCatalogLibraries(currentServer() || server, { refresh: true })
          .then((libraries) => {
            if (!dialog.isConnected) return;
            renderLibraryOptions(dialog, libraries);
          })
          .catch((error) => {
            if (!dialog.isConnected) return;
            const listNode = dialog.querySelector("[data-media-server-library-list]");
            if (!listNode) return;
            listNode.innerHTML = `<p class="media-servers-manage-note is-error">${escapeHtml(
              signInErrorMessage(error, translate)
            )}</p>`;
          });
      }
    });
  }

  return {
    render() {
      return renderMediaServersPage(translate);
    },

    bind(slot) {
      const root = slot?.querySelector?.("[data-media-servers-page]");
      if (!root || root.dataset.bound) return;
      root.dataset.bound = "1";
      root.addEventListener("click", (event) => {
        const add = event.target.closest?.("[data-media-server-add]");
        if (add) {
          openSignIn(add.dataset.mediaServerAdd, add);
          return;
        }
        const server = event.target.closest?.("[data-media-server-open]");
        if (server) openServer(server.dataset.mediaServerOpen, server);
      });
    },

    dispose() {
      closeDialog({ restoreFocus: false });
    }
  };
}

export const __mediaServerTestHooks = {
  signInErrorMessage
};
