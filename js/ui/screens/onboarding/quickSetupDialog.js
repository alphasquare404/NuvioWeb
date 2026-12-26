import { I18n } from "../../../i18n/index.js";
import { NuvioDialog } from "../../components/nuvioDialog.js";
import { renderBrowserStreamCard } from "../../components/browserStreamSourceCard.js";
import { DebridSettingsStore } from "../../../data/local/debridSettingsStore.js";
import { ExperienceModeStore } from "../../../data/local/experienceModeStore.js";
import { PlayerSettingsStore } from "../../../data/local/playerSettingsStore.js";
import { StreamBadgeSettingsStore } from "../../../data/local/streamBadgeSettingsStore.js";
import { ProfileManager } from "../../../core/profile/profileManager.js";
import { Platform } from "../../../platform/index.js";
import { resolveDeviceClass } from "../../navigation/deviceLayout.js";
import {
  filenameStreamFilterOptions,
  settingsStreamPreviewSources
} from "../settings/playbackSettingsPresentation.js";
import { filenameStreamFilter } from "../../../core/streams/filenameStreamPolicy.js";

const CORS_POST_URL =
  "https://www.reddit.com/user/alphasquare_/comments/1xnmw1k/nuvioweb_internal_player_downloads_cors/";
const SAMPLE_ADDON_LOGO = "assets/brand/app_logo_mark.png";
const STEP_COUNT = 5;
const STREAM_FILTER_ID = "quickSetupTourStreamFilter";
const TITLE_ID = "quickSetupTourTitle";
let activeTour = null;

function t(key, params = {}, fallback = key) {
  return I18n.t(key, params, { fallback });
}

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function filterKeyForMode(mode) {
  return mode === "decode" ? "decodeStreamFilter" : "filenameStreamFilter";
}

function readFilterSelections(settings = {}) {
  return {
    decode: [
      ...filenameStreamFilter({ ...settings, mediabunnyEnabled: true, mediabunnyMode: "decode" })
    ],
    process: [
      ...filenameStreamFilter({ ...settings, mediabunnyEnabled: true, mediabunnyMode: "process" })
    ]
  };
}

function cloneFilters(filters) {
  return { decode: [...filters.decode], process: [...filters.process] };
}

function sameFilter(left = [], right = []) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function renderFilterOption(id, label, selected) {
  return `<option value="${escapeHtml(id)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;
}

export const QuickSetupDialog = {
  open({ onClose = null } = {}) {
    if (activeTour) return activeTour.closedPromise;
    if (!Platform.isBrowser() || !document?.body) {
      return Promise.resolve(false);
    }
    const profileId = String(ProfileManager.getActiveProfileId() || "").trim();
    if (!profileId) return Promise.resolve(false);
    const tour = new QuickSetupTour({ profileId, onClose });
    activeTour = tour;
    try {
      tour.mount();
    } catch (error) {
      activeTour = null;
      console.warn("Quick setup failed to open", error);
      return Promise.resolve(false);
    }
    return tour.closedPromise;
  },

  openIfNeeded({ profileId = null } = {}) {
    if (activeTour || !Platform.isBrowser() || !document?.body) return false;
    const resolvedProfileId = String(profileId ?? ProfileManager.getActiveProfileId() ?? "").trim();
    if (!resolvedProfileId) return false;
    if (document.body.classList.contains("nuvio-modal-open")) return false;
    if (!ExperienceModeStore.needsQuickSetup(resolvedProfileId)) return false;
    this.open();
    return true;
  },

  isOpen() {
    return Boolean(activeTour);
  },

  close() {
    activeTour?.dismiss();
  }
};

class QuickSetupTour {
  constructor({ profileId, onClose = null }) {
    this.profileId = String(profileId);
    this.onClose = typeof onClose === "function" ? onClose : null;
    this.closed = false;
    this.resolveClosed = null;
    this.closedPromise = new Promise((resolve) => {
      this.resolveClosed = resolve;
    });
    this.dialog = null;
    this.root = document.createElement("div");
    this.root.className = "quick-setup-tour";
    this.root.dataset.quickSetupTour = "";
    this.appRoot = null;
    this.appRootWasInert = false;

    const playerSettings = PlayerSettingsStore.getForProfile(this.profileId);
    const badgeSettings = StreamBadgeSettingsStore.getForProfile(this.profileId);
    const filters = readFilterSelections(playerSettings);
    this.playerSettings = playerSettings;
    this.badgeSettings = badgeSettings;
    this.recommendedMode = resolveDeviceClass() === "desktop" ? "decode" : "process";
    this.state = {
      stepIndex: 0,
      playbackMode: playerSettings.mediabunnyMode === "decode" ? "decode" : "process",
      ass: playerSettings.assSubtitleRenderingEnabled !== false,
      labels: badgeSettings.showPlaybackLabels !== false,
      offline: playerSettings.syncOfflineProgress === true,
      filters
    };
    this.initial = {
      playbackMode: this.state.playbackMode,
      ass: this.state.ass,
      labels: this.state.labels,
      offline: this.state.offline,
      filters: cloneFilters(filters)
    };

    this.onClickBound = this.onClick.bind(this);
    this.onChangeBound = this.onChange.bind(this);
    this.onKeyDownBound = this.onKeyDown.bind(this);
  }

  mount() {
    this.root.addEventListener("click", this.onClickBound);
    this.root.addEventListener("change", this.onChangeBound);
    this.root.addEventListener("keydown", this.onKeyDownBound);
    this.render();

    this.dialog = new NuvioDialog({
      title: "",
      widthVw: 100,
      panelClassName: "quick-setup-tour-panel",
      content: this.root,
      nativeContentKeyboard: true,
      onDismiss: () => this.handleDismissed()
    });
    this.dialog.mount(document.body);
    this.dialog._backdrop?.classList.add("quick-setup-tour-backdrop");
    this.dialog._backdrop?.setAttribute("aria-labelledby", TITLE_ID);

    this.appRoot = document.getElementById("app");
    this.appRootWasInert = Boolean(this.appRoot?.hasAttribute("inert"));
    if (this.appRoot && !this.appRootWasInert) {
      this.appRoot.setAttribute("inert", "");
    }
    document.body.classList.add("quick-setup-tour-open");
    this.focusPrimaryAction();
  }

  render() {
    this.root.innerHTML = this.renderMarkup();
  }

  rerender({ focusSelector = "", resetScroll = false } = {}) {
    const body = this.root.querySelector(".quick-setup-tour-body");
    const scrollTop = body?.scrollTop || 0;
    this.render();
    const nextBody = this.root.querySelector(".quick-setup-tour-body");
    if (nextBody) {
      nextBody.scrollTop = resetScroll ? 0 : scrollTop;
    }
    if (focusSelector) {
      this.focusWithin(focusSelector);
    }
  }

  renderMarkup() {
    const step = this.state.stepIndex;
    return `
      <header class="quick-setup-tour-header">
        <img class="quick-setup-tour-logo" src="assets/brand/app_logo_wordmark.png" alt="Nuvio" />
        <div class="quick-setup-tour-progress">
          <span class="quick-setup-tour-step-label">${escapeHtml(
            t(
              "quick_setup_step_of",
              { current: step + 1, total: STEP_COUNT },
              "Step {{current}} of {{total}}"
            )
          )}</span>
          <span class="quick-setup-tour-progress-dots" aria-hidden="true">${this.renderProgressDots()}</span>
        </div>
      </header>
      <div class="quick-setup-tour-body">${this.renderStep(step)}</div>
      <footer class="quick-setup-tour-footer">
        <button type="button" class="quick-setup-tour-button is-quiet" data-quick-setup-action="skip">${escapeHtml(
          t("quick_setup_skip", {}, "Skip setup")
        )}</button>
        <div class="quick-setup-tour-footer-actions">
          ${
            step > 0
              ? `<button type="button" class="quick-setup-tour-button is-secondary" data-quick-setup-action="back">${escapeHtml(
                  t("quick_setup_back", {}, "Back")
                )}</button>`
              : ""
          }
          <button type="button" class="quick-setup-tour-button is-primary" data-quick-setup-action="next">${escapeHtml(
            this.nextButtonLabel()
          )}</button>
        </div>
      </footer>`;
  }

  renderProgressDots() {
    return Array.from({ length: STEP_COUNT }, (_, index) => {
      const classes = ["quick-setup-tour-progress-dot"];
      if (index < this.state.stepIndex) classes.push("is-done");
      if (index === this.state.stepIndex) classes.push("is-current");
      return `<span class="${classes.join(" ")}"></span>`;
    }).join("");
  }

  nextButtonLabel() {
    if (this.state.stepIndex === 0) {
      return t("quick_setup_tour_get_started", {}, "Get started");
    }
    if (this.state.stepIndex === STEP_COUNT - 1) {
      return t("quick_setup_finish", {}, "Done");
    }
    return t("quick_setup_tour_continue", {}, "Continue");
  }

  renderStep(step) {
    if (step === 0) return this.renderWelcomeStep();
    if (step === 1) return this.renderLimitationsStep();
    if (step === 2) return this.renderPlaybackStep();
    if (step === 3) return this.renderLabelsStep();
    return this.renderOfflineStep();
  }

  renderTitle(title) {
    return `<h1 id="${TITLE_ID}" class="quick-setup-tour-title">${escapeHtml(title)}</h1>`;
  }

  renderWelcomeStep() {
    return `
      <div class="quick-setup-tour-step is-centered">
        ${this.renderTitle(t("quick_setup_tour_welcome_title", {}, "Welcome to NuvioWeb"))}
        <p class="quick-setup-tour-lead">${escapeHtml(
          t(
            "quick_setup_tour_welcome_lead",
            {},
            "NuvioWeb plays your streams right here in the browser. A few quick choices will get playback ready for this device — most take one tap, and everything can be changed later in Settings."
          )
        )}</p>
        <ul class="quick-setup-tour-agenda">
          ${this.renderAgendaItem(
            "01",
            t("quick_setup_tour_agenda_playback_title", {}, "Playback & ASS subtitles"),
            t(
              "quick_setup_tour_agenda_playback_body",
              {},
              "Choose how streams are prepared and how advanced subtitles are drawn."
            )
          )}
          ${this.renderAgendaItem(
            "02",
            t("quick_setup_tour_agenda_labels_title", {}, "Labels & streams"),
            t(
              "quick_setup_tour_agenda_labels_body",
              {},
              "Decide what stream cards show and which streams are listed."
            )
          )}
          ${this.renderAgendaItem(
            "03",
            t("quick_setup_tour_agenda_offline_title", {}, "Offline sync"),
            t(
              "quick_setup_tour_agenda_offline_body",
              {},
              "Choose whether downloads keep track of your progress."
            )
          )}
        </ul>
      </div>`;
  }

  renderAgendaItem(number, title, body) {
    return `
      <li class="quick-setup-tour-agenda-item">
        <span class="quick-setup-tour-agenda-number" aria-hidden="true">${escapeHtml(number)}</span>
        <span class="quick-setup-tour-agenda-copy"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(
          body
        )}</span></span>
      </li>`;
  }

  renderLimitationsStep() {
    return `
      <div class="quick-setup-tour-step">
        ${this.renderTitle(t("quick_setup_tour_limits_title", {}, "Browser limitations"))}
        <p class="quick-setup-tour-lead">${escapeHtml(
          t(
            "quick_setup_tour_limits_lead",
            {},
            "Since NuvioWeb runs in a browser, there are two limitations."
          )
        )}</p>
        <div class="quick-setup-tour-limits">
          <div class="quick-setup-tour-limit">
            <span class="quick-setup-tour-limit-mark" aria-hidden="true">01</span>
            <span class="quick-setup-tour-limit-copy">
              <strong>${escapeHtml(t("quick_setup_tour_cors_title", {}, "CORS"))}</strong>
              <span>${escapeHtml(
                t(
                  "quick_setup_tour_cors_body",
                  {},
                  "Some debrid links play in other apps but not inside NuvioWeb. The host may block browser access (CORS), which also stops downloads and other browser-based features. On TorBox, try a CDN other than Cloudflare or Bunny."
                )
              )} <a class="quick-setup-tour-inline-link" href="${CORS_POST_URL}" target="_blank" rel="noopener noreferrer">${escapeHtml(
                t("quick_setup_tour_cors_read_more", {}, "Read more")
              )}</a></span>
            </span>
          </div>
          <div class="quick-setup-tour-limit">
            <span class="quick-setup-tour-limit-mark" aria-hidden="true">02</span>
            <span class="quick-setup-tour-limit-copy">
              <strong>${escapeHtml(
                t("quick_setup_tour_codec_title", {}, "Unsupported codec")
              )}</strong>
              <span>${escapeHtml(
                t(
                  "quick_setup_tour_codec_body",
                  {},
                  "Your browser can't decode every video or audio format. If a stream uses an unsupported codec, it may not play here. Repackaging / remuxing or conversion / transcoding can sometimes help, but conversion uses more processing, can lower quality, and sometimes fails."
                )
              )}</span>
            </span>
          </div>
        </div>
      </div>`;
  }

  renderPlaybackStep() {
    const modeHelp = t(
      "quick_setup_tour_playback_mode_help",
      {},
      "Decode Only is recommended on desktop. Remux & Transcode is recommended on phones and tablets."
    );
    const assTitle = t("sub_libass", {}, "Use libass for ASS/SSA subtitles");
    return `
      <div class="quick-setup-tour-step">
        ${this.renderTitle(
          t("quick_setup_tour_playback_title", {}, "Playback mode & ASS subtitles")
        )}
        <p class="quick-setup-tour-lead">${escapeHtml(
          t(
            "quick_setup_tour_playback_lead",
            {},
            "Choose how much work NuvioWeb should do to play a stream, and whether to use advanced subtitles."
          )
        )}</p>
        <div class="quick-setup-tour-section-label">${escapeHtml(
          t("quick_setup_tour_playback_mode_title", {}, "Playback mode")
        )}</div>
        <p class="quick-setup-tour-section-help">${escapeHtml(modeHelp)}</p>
        <div class="quick-setup-tour-options" role="group" aria-label="${escapeHtml(
          t("quick_setup_tour_playback_mode_title", {}, "Playback mode")
        )}">
          ${this.renderPlaybackOption("decode", {
            title: t("player_decode_only", {}, "Decode Only"),
            pill: t("settings_decode_only_subtitle", {}, "Lighter · Audio may drift"),
            copy: t(
              "quick_setup_tour_decode_copy",
              {},
              "Uses less processing. Plays streams the browser can already handle."
            )
          })}
          ${this.renderPlaybackOption("process", {
            title: t("player_remux_transcode", {}, "Remux & Transcode"),
            pill: t("settings_remux_transcode_subtitle", {}, "More processing · Better sync"),
            copy: t(
              "quick_setup_tour_process_copy",
              {},
              "Does extra work so more streams play, and keeps audio in sync."
            )
          })}
        </div>
        <div class="quick-setup-tour-section-label">${escapeHtml(
          t("quick_setup_tour_ass_section_title", {}, "ASS/SSA subtitles")
        )}</div>
        <div class="quick-setup-tour-setting-row">
          <span class="quick-setup-tour-setting-copy">
            <strong>${escapeHtml(assTitle)}</strong>
            <span>${escapeHtml(
              t(
                "quick_setup_tour_ass_copy",
                {},
                "Experimental: adds styling, positioning, and animations for ASS/SSA subtitles. Off by default; turn it on if a title needs it."
              )
            )}</span>
          </span>
          <button type="button" class="quick-setup-tour-switch" role="switch" aria-checked="${this.state.ass}" aria-label="${escapeHtml(
            assTitle
          )}" data-quick-setup-action="ass"></button>
        </div>
        <p class="quick-setup-tour-hint">${escapeHtml(
          t(
            "quick_setup_tour_next_hint",
            {},
            "Both choices take effect the next time you start a stream."
          )
        )}</p>
      </div>`;
  }

  renderPlaybackOption(mode, { title, pill, copy }) {
    const selected = this.state.playbackMode === mode;
    const recommended = this.recommendedMode === mode;
    return `
      <button type="button" class="quick-setup-tour-option${selected ? " is-selected" : ""}" data-quick-setup-action="playback" data-value="${mode}" aria-pressed="${selected}">
        <span class="quick-setup-tour-radio" aria-hidden="true"></span>
        <span class="quick-setup-tour-option-main">
          <span class="quick-setup-tour-option-head">
            <strong>${escapeHtml(title)}</strong>
            ${recommended ? `<span class="quick-setup-tour-pill is-accent">${escapeHtml(t("quick_setup_player_recommended", {}, "Recommended"))}</span>` : ""}
            <span class="quick-setup-tour-pill">${escapeHtml(pill)}</span>
          </span>
          <span class="quick-setup-tour-option-copy">${escapeHtml(copy)}</span>
        </span>
      </button>`;
  }

  renderLabelsStep() {
    const mode = this.state.playbackMode;
    const labelsHelp =
      mode === "decode"
        ? t(
            "quick_setup_tour_labels_decode_help",
            {},
            "Show Supported, Unsupported, or Unknown labels on stream cards."
          )
        : t(
            "quick_setup_tour_labels_process_help",
            {},
            "Show Direct, Repackage, Transcode, or Unknown labels on stream cards."
          );
    const labelsTitle = t("quick_setup_tour_show_labels_title", {}, "Show playback labels");
    return `
      <div class="quick-setup-tour-step">
        ${this.renderTitle(t("quick_setup_tour_labels_title", {}, "Labels & streams to show"))}
        <p class="quick-setup-tour-lead">${escapeHtml(
          t(
            "quick_setup_tour_labels_lead",
            {},
            "Choose what stream cards show and which streams appear."
          )
        )}</p>
        <div class="quick-setup-tour-section-label">${escapeHtml(
          t("quick_setup_tour_playback_labels_section", {}, "Playback labels")
        )}</div>
        <div class="quick-setup-tour-setting-row">
          <span class="quick-setup-tour-setting-copy">
            <strong>${escapeHtml(labelsTitle)}</strong>
            <span>${escapeHtml(labelsHelp)}</span>
          </span>
          <button type="button" class="quick-setup-tour-switch" role="switch" aria-checked="${this.state.labels}" aria-label="${escapeHtml(
            labelsTitle
          )}" data-quick-setup-action="labels"></button>
        </div>
        <div class="quick-setup-tour-section-label">${escapeHtml(
          t("settings_stream_display_mode", {}, "Streams to show")
        )}</div>
        <p class="quick-setup-tour-section-help">${escapeHtml(
          t(
            "quick_setup_tour_streams_help",
            {},
            "Pick one type, or keep All Streams. The options follow the playback mode chosen above."
          )
        )}</p>
        <div class="quick-setup-tour-select-wrap">
          <select class="quick-setup-tour-select" id="${STREAM_FILTER_ID}" aria-label="${escapeHtml(
            t("settings_stream_display_mode", {}, "Streams to show")
          )}">${this.renderFilterOptions(mode)}</select>
        </div>
        ${this.renderPreview()}
        <div class="quick-setup-tour-callout">
          <span class="quick-setup-tour-callout-icon" aria-hidden="true">i</span>
          <div><strong>${escapeHtml(
            t(
              "quick_setup_tour_callout_title",
              {},
              "These labels come from filenames, not from checking the file."
            )
          )}</strong> ${escapeHtml(
            t(
              "quick_setup_tour_callout_body",
              {},
              "Hiding a type can also hide a stream that would have played. The filter still applies when labels are off."
            )
          )}</div>
        </div>
      </div>`;
  }

  renderFilterOptions(mode) {
    const options = filenameStreamFilterOptions(t, {
      ...this.playerSettings,
      mediabunnyEnabled: true,
      mediabunnyMode: mode
    });
    const initialSelection = this.initial.filters[mode];
    const custom = !this.isFilterRepresentable(initialSelection, options);
    const currentSelection = this.state.filters[mode];
    const currentRepresentable = this.isFilterRepresentable(currentSelection, options);
    const currentValue =
      currentRepresentable && currentSelection.length === 1 ? currentSelection[0] : "custom";
    const customOption = custom
      ? {
          id: "custom",
          label: t(
            "quick_setup_tour_filter_current",
            { summary: this.filterSummary(initialSelection, options) },
            "Current filter ({{summary}})"
          )
        }
      : null;
    const allOptions = customOption ? [options[0], customOption, ...options.slice(1)] : options;
    return allOptions
      .map((option) => renderFilterOption(option.id, option.label, option.id === currentValue))
      .join("");
  }

  isFilterRepresentable(selection, options) {
    return (
      Array.isArray(selection) &&
      selection.length === 1 &&
      options.some((option) => option.id === selection[0])
    );
  }

  filterSummary(selection, options) {
    const labels = options
      .filter((option) => selection.includes(option.id))
      .map((option) => option.label);
    return labels.length ? labels.join(" + ") : selection.join(" + ");
  }

  renderPreview() {
    const settings = this.previewSettings();
    const sources = settingsStreamPreviewSources(settings);
    const previewBadgeSettings = {
      ...this.badgeSettings,
      showPlaybackLabels: this.state.labels
    };
    const cardBadgeSettings = { ...previewBadgeSettings, showPlaybackLabels: false };
    const streamBadgesEnabled = DebridSettingsStore.get().streamBadgesEnabled !== false;
    const caption = t("settings_preview_streams", {}, "Stream card preview");
    const cards = sources
      .map((source) =>
        renderBrowserStreamCard(
          {
            ...source,
            addonName: "Sample Addon",
            addonLogo: SAMPLE_ADDON_LOGO
          },
          {
            badgeSettings: cardBadgeSettings,
            streamBadgesEnabled,
            playbackMethod: source.previewMethod,
            methodBadgeSettings: previewBadgeSettings,
            afterContent:
              '<div class="stream-route-offline-actions"><span class="stream-route-offline-action download" aria-hidden="true">↓</span></div>'
          }
        )
      )
      .join("");
    return `<section class="settings-source-live-preview quick-setup-tour-preview" aria-label="${escapeHtml(
      caption
    )}"><div class="settings-live-preview-caption">${escapeHtml(
      caption
    )}</div><p class="settings-live-preview-note">${escapeHtml(
      t(
        "settings_preview_all_labels",
        {},
        "Example labels only; actual playback needs depend on the file and this device. No stream is fetched or checked."
      )
    )}</p>${
      cards ||
      `<p class="quick-setup-tour-preview-empty">${escapeHtml(
        t("settings_preview_no_matches", {}, "No examples match this device and filter.")
      )}</p>`
    }</section>`;
  }

  previewSettings() {
    return {
      ...this.playerSettings,
      mediabunnyEnabled: true,
      mediabunnyMode: this.state.playbackMode,
      [filterKeyForMode("decode")]: [...this.state.filters.decode],
      [filterKeyForMode("process")]: [...this.state.filters.process]
    };
  }

  renderOfflineStep() {
    return `
      <div class="quick-setup-tour-step">
        ${this.renderTitle(t("quick_setup_tour_offline_title", {}, "Offline sync"))}
        <p class="quick-setup-tour-lead">${escapeHtml(
          t(
            "quick_setup_tour_offline_lead",
            {},
            "A downloaded title plays without a network. NuvioWeb can keep track of where you are in it, or leave it alone completely."
          )
        )}</p>
        <div class="quick-setup-tour-options" role="group" aria-label="${escapeHtml(
          t("quick_setup_tour_offline_title", {}, "Offline sync")
        )}">
          ${this.renderOfflineOption("off", {
            title: t("quick_setup_tour_offline_off_title", {}, "Leave it alone"),
            pill: t("quick_setup_offline_sync_default", {}, "Default"),
            copy: t(
              "quick_setup_tour_offline_off_body",
              {},
              "Nothing is recorded while you watch a download: no position, no finished status, and nothing reaches your account or tracking service."
            )
          })}
          ${this.renderOfflineOption("on", {
            title: t("quick_setup_tour_offline_on_title", {}, "Keep track of it"),
            pill: t("quick_setup_offline_sync_experimental", {}, "Experimental"),
            copy: t(
              "quick_setup_tour_offline_on_body",
              {},
              "Downloads work like normal playback: your position and completion are saved and can reach your account or tracking service."
            ),
            caution: t(
              "quick_setup_tour_offline_on_caution",
              {},
              "Experimental. Progress can disagree between devices, and synced viewing may arrive later."
            )
          })}
        </div>
        <p class="quick-setup-tour-hint">${escapeHtml(
          t(
            "quick_setup_tour_offline_hint",
            {},
            "You can change this later in Settings → Downloads."
          )
        )}</p>
      </div>`;
  }

  renderOfflineOption(value, { title, pill, copy, caution = "" }) {
    const selected = value === "on" ? this.state.offline : !this.state.offline;
    return `
      <button type="button" class="quick-setup-tour-option${selected ? " is-selected" : ""}" data-quick-setup-action="offline" data-value="${value}" aria-pressed="${selected}">
        <span class="quick-setup-tour-radio" aria-hidden="true"></span>
        <span class="quick-setup-tour-option-main">
          <span class="quick-setup-tour-option-head">
            <strong>${escapeHtml(title)}</strong>
            <span class="quick-setup-tour-pill">${escapeHtml(pill)}</span>
          </span>
          <span class="quick-setup-tour-option-copy">${escapeHtml(copy)}</span>
          ${caution ? `<span class="quick-setup-tour-option-caution">${escapeHtml(caution)}</span>` : ""}
        </span>
      </button>`;
  }

  onClick(event) {
    const actionNode = event.target?.closest?.("[data-quick-setup-action]");
    if (!actionNode || !this.root.contains(actionNode)) return;
    const action = actionNode.dataset.quickSetupAction;
    if (!action) return;
    event.preventDefault?.();

    if (action === "skip") {
      this.dismiss();
      return;
    }
    if (action === "back") {
      if (this.state.stepIndex === 0) return;
      this.state.stepIndex -= 1;
      this.rerender({ focusSelector: '[data-quick-setup-action="next"]', resetScroll: true });
      return;
    }
    if (action === "next") {
      this.commitCurrentStep();
      if (this.state.stepIndex === STEP_COUNT - 1) {
        this.dismiss();
        return;
      }
      this.state.stepIndex += 1;
      this.rerender({ focusSelector: '[data-quick-setup-action="next"]', resetScroll: true });
      return;
    }
    if (action === "playback") {
      this.state.playbackMode = actionNode.dataset.value === "process" ? "process" : "decode";
      this.rerender({
        focusSelector: `[data-quick-setup-action="playback"][data-value="${this.state.playbackMode}"]`
      });
      return;
    }
    if (action === "ass") {
      this.state.ass = !this.state.ass;
      this.rerender({ focusSelector: '[data-quick-setup-action="ass"]' });
      return;
    }
    if (action === "labels") {
      this.state.labels = !this.state.labels;
      this.rerender({ focusSelector: '[data-quick-setup-action="labels"]' });
      return;
    }
    if (action === "offline") {
      this.state.offline = actionNode.dataset.value === "on";
      this.rerender({
        focusSelector: `[data-quick-setup-action="offline"][data-value="${actionNode.dataset.value}"]`
      });
    }
  }

  onChange(event) {
    if (event.target?.id !== STREAM_FILTER_ID) return;
    const value = event.target.value;
    const mode = this.state.playbackMode;
    const options = filenameStreamFilterOptions(t, {
      ...this.playerSettings,
      mediabunnyEnabled: true,
      mediabunnyMode: mode
    });
    if (value === "custom") {
      this.state.filters[mode] = [...this.initial.filters[mode]];
    } else if (options.some((option) => option.id === value)) {
      this.state.filters[mode] = [value];
    }
    this.rerender({ focusSelector: `#${STREAM_FILTER_ID}` });
  }

  commitCurrentStep() {
    if (this.state.stepIndex === 2) {
      const changes = {};
      if (this.state.playbackMode !== this.initial.playbackMode) {
        changes.mediabunnyMode = this.state.playbackMode;
      }
      if (this.state.ass !== this.initial.ass) {
        changes.assSubtitleRenderingEnabled = this.state.ass;
      }
      if (Object.keys(changes).length) {
        PlayerSettingsStore.setForProfile(this.profileId, changes);
      }
      this.initial.playbackMode = this.state.playbackMode;
      this.initial.ass = this.state.ass;
      return;
    }
    if (this.state.stepIndex === 3) {
      if (this.state.labels !== this.initial.labels) {
        StreamBadgeSettingsStore.setForProfile(this.profileId, {
          showPlaybackLabels: this.state.labels
        });
      }
      const filterChanges = {};
      if (!sameFilter(this.state.filters.decode, this.initial.filters.decode)) {
        filterChanges.decodeStreamFilter = [...this.state.filters.decode];
      }
      if (!sameFilter(this.state.filters.process, this.initial.filters.process)) {
        filterChanges.filenameStreamFilter = [...this.state.filters.process];
      }
      if (Object.keys(filterChanges).length) {
        PlayerSettingsStore.setForProfile(this.profileId, filterChanges);
      }
      this.initial.labels = this.state.labels;
      this.initial.filters = cloneFilters(this.state.filters);
      return;
    }
    if (this.state.stepIndex === 4) {
      if (this.state.offline !== this.initial.offline) {
        PlayerSettingsStore.setForProfile(this.profileId, {
          syncOfflineProgress: this.state.offline
        });
      }
      this.initial.offline = this.state.offline;
    }
  }

  focusWithin(selector) {
    const element = this.root.querySelector(selector);
    element?.focus?.({ preventScroll: true });
  }

  focusPrimaryAction() {
    this.focusWithin('[data-quick-setup-action="next"]');
  }

  onKeyDown(event) {
    if (event.key !== "Tab") return;
    const focusables = Array.from(
      this.root.querySelectorAll(
        'button:not([disabled]):not([hidden]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      )
    ).filter((element) => !element.hidden && element.getClientRects().length > 0);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey) {
      if (document.activeElement === first || !this.root.contains(document.activeElement)) {
        event.preventDefault();
        last.focus();
      }
      return;
    }
    if (document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  dismiss() {
    if (this.closed) return;
    NuvioDialog.dismissTop();
  }

  handleDismissed() {
    if (this.closed) return;
    this.closed = true;
    this.root.removeEventListener("click", this.onClickBound);
    this.root.removeEventListener("change", this.onChangeBound);
    this.root.removeEventListener("keydown", this.onKeyDownBound);
    this.unlockBackground();
    try {
      ExperienceModeStore.markQuickSetupSeen(this.profileId, { silentSync: true });
    } catch (error) {
      console.warn("Quick setup could not be marked as seen", error);
    }
    if (activeTour === this) {
      activeTour = null;
    }
    try {
      this.onClose?.();
    } finally {
      this.resolveClosed?.(true);
      this.resolveClosed = null;
    }
  }

  unlockBackground() {
    if (this.appRoot && !this.appRootWasInert) {
      this.appRoot.removeAttribute("inert");
    }
    document.body?.classList?.remove("quick-setup-tour-open");
  }
}
