import { renderFilterPicker } from "../../components/filterPicker.js";
import {
  isBrowserOfflineDownloadSupported,
  canQueueBrowserOfflineDownload
} from "../../../core/offline/browserOfflineDownloads.js";
import { I18n } from "../../../i18n/index.js";
import { formatSubtitleManualSyncTimestamp } from "../../../core/player/subtitleManualSync.js";
import { PlayerController } from "../../../core/player/playerController.js";
import { renderSubtitleDialogueEntry, SubtitleDialoguePanel } from "./subtitleDialoguePanel.js";
import {
  browserPlayerChrome,
  browserPlayerControls,
  browserPlayerLayout,
  playerDesignIcon,
  playerPanelHead,
  playerChoice,
  playerText
} from "./browserPlayerPresentation.js";

const t = (key, fallback) => I18n.t(key, {}, { fallback });
const seconds = (value) => Math.max(0, Math.floor(Number(value) || 0));
export function playbackFileName(...values) {
  for (const value of values) {
    if (typeof value !== "string") continue;
    const raw = value.trim();
    if (!raw || /^(?:[^/]+:)?\/\//.test(raw) || /^(?:blob|data|magnet):/i.test(raw)) continue;
    const leaf = raw.split(/[?#]/, 1)[0].split(/[\\/]/).at(-1);
    if (leaf && leaf.length <= 255 && Array.from(leaf).every((ch) => ch >= " " && ch !== "\x7f"))
      return leaf;
  }
  return "";
}
const time = (value) => {
  const n = seconds(value);
  return n >= 3600
    ? `${Math.floor(n / 3600)}:${String(Math.floor((n % 3600) / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`
    : `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
};

export const BrowserPlayerPresentationScreen = {
  ...SubtitleDialoguePanel,
  renderPanelDownloadButton(index, scope, stream) {
    const episode = scope === "episode" ? this.episodes?.[this.episodePanelIndex] : null;
    if (
      !isBrowserOfflineDownloadSupported() ||
      !canQueueBrowserOfflineDownload(this.getPanelDownloadContext(stream, episode))
    )
      return "";
    return `<div class="stream-route-offline-actions"><button type="button" class="stream-route-offline-action download" data-player-download-index="${index}" data-player-download-scope="${scope}" aria-label="${playerText(t("downloads_download", "Download"))}" title="${playerText(t("downloads_download", "Download"))}">↓</button></div>`;
  },
  getPanelDownloadContext(stream, episode = null) {
    const p = this.params || {};
    const series = p.itemType === "series" || p.itemType === "tv";
    return {
      contentType: series ? "episode" : "movie",
      itemType: series ? "series" : p.itemType || "movie",
      itemId: p.itemId,
      mediaId: p.itemId,
      tmdbId: p.tmdbId || p.tmdb_id,
      imdbId: p.imdbId,
      seriesId: series ? p.itemId : "",
      seriesTitle: series ? p.playerTitle : "",
      season: episode?.season ?? p.season,
      episode: episode?.episode ?? p.episode,
      videoId: episode?.videoId || episode?.id || p.videoId,
      title: episode?.title || (series ? p.episodeTitle || p.playerSubtitle : p.playerTitle),
      year: p.playerReleaseYear || p.year,
      poster: p.playerPosterUrl || p.poster,
      backdrop: p.playerBackdropUrl || p.backdrop,
      description: episode?.overview || p.overview,
      runtimeMinutes: p.runtimeMinutes,
      episodeOverview: episode?.overview || "",
      sourceName: stream.addonName || "",
      filename: stream.behaviorHints?.filename || stream.raw?.behaviorHints?.filename || "",
      mimeType: stream.mimeType || null,
      stream
    };
  },
  getProposalLayout() {
    return browserPlayerLayout({
      touch: Boolean(this.browserOrientation?.mobile),
      width: window.innerWidth,
      height: window.innerHeight,
      preference: this.browserOrientation?.preference || "landscape"
    });
  },
  renderBrowserPlayerChrome(header, clock) {
    const subtitle = String(header.subtitle || "")
      .replace(/^S(\d+)E(\d+)/, "S$1 E$2")
      .replaceAll(" • ", " · ");
    return browserPlayerChrome({ title: header.title, subtitle, clock });
  },
  configureProposalPresentation() {
    const root = this.uiRefs?.root;
    if (!root?.classList.contains("player-presentation")) return;
    const layout = this.getProposalLayout();
    root.classList.add("nv-player");
    root.classList.toggle("nv-desktop", layout.desktop && !layout.portrait);
    root.classList.toggle("nv-mobile", !layout.desktop);
    root.classList.toggle("nv-portrait", layout.portrait);
    root.classList.toggle("nv-tablet-portrait", layout.desktop && layout.portrait);
    root.dataset.transport = layout.desktop ? "bottom" : "center";
    root.dataset.proposalLayout = layout.desktop ? "desktop" : "mobile";
    const back = root.querySelector("[data-player-desktop-back]");
    const slot = root.querySelector(".nv-back-slot");
    if (back && slot && back.parentNode !== slot) {
      back.innerHTML = playerDesignIcon("chevron-left");
      back.classList.add("nv-icon");
      slot.append(back);
    }
    for (const node of [
      this.uiRefs.subtitleDialog,
      this.uiRefs.audioDialog,
      this.uiRefs.speedDialog,
      this.uiRefs.mobileMorePanel,
      this.uiRefs.sourcesPanel
    ])
      node?.classList.add("nv-panel");
    this.uiRefs?.startupErrorOverlay?.classList.add("nv-error");
  },
  renderProposalControls(controls) {
    this.configureProposalPresentation();
    this.detectDesktopSoftwareVolume();
    const state = this.getDesktopVolumeState();
    const layout = this.getProposalLayout();
    const markup = browserPlayerControls({
      controls,
      paused: this.paused,
      offline: Boolean(this.offlineDownloadId),
      ...state,
      volumeSupported: this.desktopVolumeReadOnly === false,
      fullscreen: layout.desktop && Boolean(this.getDesktopFullscreenCapability()),
      fullscreenActive: this.isDesktopPlayerFullscreen(),
      labels: {
        play: t("detail_btn_play", "Play"),
        pause: t("player_pause", "Pause"),
        back10: t("player_seek_back_10", "Back 10 seconds"),
        forward10: t("player_seek_forward_10", "Forward 10 seconds"),
        next: t("next_episode_label", "Next episode"),
        subtitle: t("player_caption_subtitle", "Subtitle"),
        audio: t("audio_dialog_title", "Audio"),
        chapters: t("player_chapters", "Chapters"),
        episode: t("player_caption_episode", "Episode"),
        stream: t("player_caption_stream", "Stream"),
        file: t("player_local_file", "File"),
        more: t("player_more", "More"),
        mute: t("player_mute", "Mute"),
        unmute: t("player_unmute", "Unmute"),
        volume: t("player_volume", "Volume"),
        fullscreen: t("player_fullscreen", "Fullscreen")
      }
    });
    const root = this.uiRefs.root;
    this.uiRefs.controlButtons.innerHTML = markup.toolbar;
    root.querySelector(".nv-center").innerHTML = markup.center;
    root.querySelector(".nv-next-slot").innerHTML = layout.desktop ? "" : markup.next;
    this.renderedControlSignature = this.getControlRenderSignature(controls);
    this.renderCompactBrowserMorePanel();
    this.renderNextEpisodeCard();
    this.syncPlayerOverlayLayoutState();
  },
  syncProposalTime(current, duration) {
    const root = this.uiRefs?.root;
    if (!root?.classList.contains("nv-player")) return;
    const values = [
      ["[data-player-elapsed]", time(current)],
      ["[data-player-duration]", "/ " + time(duration)],
      ["[data-player-remaining]", "−" + time(Math.max(0, duration - current))]
    ];
    for (const [selector, value] of values) {
      const node = root.querySelector(selector);
      if (node && node.textContent !== value) node.textContent = value;
    }
    // The chapter being played sits to the right of "elapsed / duration", so the
    // time row answers both "how far in" and "which chapter" without hovering.
    const chapterNode = root.querySelector("[data-player-chapter]");
    if (chapterNode) {
      const found = this.getChapterAtSeconds?.(current);
      const label = found
        ? found.chapter.title || `${t("player_chapters", "Chapters")} ${found.index + 1}`
        : "";
      if (chapterNode.textContent !== label) chapterNode.textContent = label;
      chapterNode.hidden = !label;
    }
    const shell = this.uiRefs.progressShell;
    shell?.setAttribute("aria-valuemin", "0");
    shell?.setAttribute("aria-valuemax", String(seconds(duration)));
    shell?.setAttribute("aria-valuenow", String(seconds(current)));
    shell?.setAttribute("aria-valuetext", `${time(current)} / ${time(duration)}`);
  },
  isPlayerAirPlaySupported() {
    const video = this.getDesktopPlaybackVideo();
    // Safari can use the original network source alongside local MSE output.
    // The receiver handles compatibility; local downloads still stay local.
    const source =
      video?.querySelector?.("source[data-nuvio-airplay-source]")?.src ||
      video?.currentSrc ||
      video?.src ||
      "";
    return Boolean(
      !this.offlineDownloadId &&
      typeof video?.webkitShowPlaybackTargetPicker === "function" &&
      /^https?:\/\//i.test(String(source))
    );
  },
  openPlayerAirPlayPicker() {
    if (!this.isPlayerAirPlaySupported()) return false;
    const video = this.getDesktopPlaybackVideo();
    try {
      // A previous client-remux source may have disabled remote playback on
      // this same element. Only opt back in for the current network source.
      video.disableRemotePlayback = false;
      video.setAttribute("x-webkit-airplay", "allow");
      // Keep this synchronous inside the click's user activation.
      video.webkitShowPlaybackTargetPicker();
      this.moreActionsVisible = false;
      this.renderCompactBrowserMorePanel();
      this.updateModalBackdrop();
      return true;
    } catch {
      this.showAspectToast(
        t("player_airplay_unavailable", "AirPlay is unavailable for this stream.")
      );
      return false;
    }
  },
  getProposalPlaybackInfoRows() {
    const video = this.getDesktopPlaybackVideo();
    const source = this.getCurrentStreamCandidate();
    const engine = PlayerController.playbackEngine;
    const client = PlayerController.clientRemux?.snapshot();
    const attempt = this.params?.unverifiedPlayback;
    const server = attempt?.mediaUrl === this.activePlaybackUrl ? attempt?.output : null;
    const output = client || server;
    const processing = output?.processing;
    const videoEncoded = output?.videoEncoded ?? processing === "transcode";
    const audioEncoded =
      output?.audioEncoded ?? (processing === "transcode" || processing === "audio-transcode");
    const offline = this.offlineDownloadId
      ? this.offlinePlayerDownloads?.find((item) => item.downloadId === this.offlineDownloadId)
      : null;
    const probe = this.offlineDownloadId
      ? null
      : this.directTrackProbe ||
        this.relayTrackProbe ||
        (source && this.getPlayerStreamProbe(source));
    const method = {
      remux: "Remux",
      "audio-transcode": t("settings_filter_audio_transcode", "Audio Transcode"),
      transcode: audioEncoded
        ? t("settings_filter_full_transcode", "Full Transcode")
        : t("player_video_transcode", "Video Transcode")
    }[processing];
    const engineMode = {
      "native-file": t("player_info_direct", "Direct"),
      "mediabunny-decode": t("player_info_decode_only", "Decode Only"),
      "native-hls": "HLS",
      "hls.js": "HLS · hls.js",
      "native-dash": "DASH",
      "dash.js": "DASH · dash.js"
    }[engine];
    const location = client
      ? t("player_processing_client", "Client")
      : t("player_processing_server", "Server");

    const known = (value) =>
      typeof value === "string" && !/^(?:unknown|unspecified|n\/a)$/i.test(value.trim())
        ? value.trim()
        : "";
    const mime = PlayerController.currentPlaybackMediaSourceType;
    const adaptiveContainer = /hls/i.test(engine || "")
      ? "HLS"
      : /dash/i.test(engine || "")
        ? "DASH"
        : "";
    const container =
      {
        fmp4: t("player_fragmented_mp4", "Fragmented MP4 (fMP4)"),
        webm: "WebM",
        "hls-fmp4": "HLS · fMP4",
        mp4: "MP4"
      }[output?.outputContainer] ||
      (!method &&
        (adaptiveContainer ||
          known(client?.sourceContainer || probe?.container || offline?.container) ||
          {
            "video/mp4": "MP4",
            "video/webm": "WebM",
            "video/x-matroska": "Matroska",
            "video/quicktime": "QuickTime"
          }[mime]));
    const filename = playbackFileName(
      offline?.filename,
      source?.behaviorHints?.filename,
      source?.filename,
      source?.raw?.behaviorHints?.filename,
      source?.raw?.filename,
      source?.clientResolve?.filename
    );
    const size = [
      offline?.totalBytes,
      client?.sourceSizeBytes,
      probe?.sourceSizeBytes,
      source?.behaviorHints?.videoSize,
      source?.videoSize,
      source?.raw?.videoSize
    ]
      .map(Number)
      .find((bytes) => Number.isSafeInteger(bytes) && bytes > 0);
    const fileSize = size
      ? size >= 1024 ** 3
        ? (size / 1024 ** 3).toFixed(2) + " GiB"
        : (size / 1024 ** 2).toFixed(1) + " MiB"
      : "";

    const audio = this.getAudioEntries().find((entry) => entry.selected)?.track;
    const audioIndex =
      Number.isInteger(client?.audioIndex) && client.audioIndex >= 0
        ? client.audioIndex
        : audio?.index;
    const probeTracks = probe?.audioStreams || [];
    const audioProbe = Number.isInteger(audioIndex)
      ? probeTracks.find((track) => track.index === audioIndex)
      : probeTracks.length === 1
        ? probeTracks[0]
        : null;
    const activeHls = PlayerController.hlsInstance;
    const level = activeHls?.levels?.[activeHls.currentLevel];
    const hlsAudio = activeHls?.audioTracks?.[activeHls.audioTrack];
    const [videoParameter, audioParameter] = (
      /codecs="?([^";]+)/i.exec(output?.mime || "")?.[1] || ""
    )
      .split(",")
      .map((value) => value.trim());
    const width = video?.videoWidth || level?.width || (!videoEncoded && probe?.width);
    const height = video?.videoHeight || level?.height || (!videoEncoded && probe?.height);
    const number = (value) =>
      Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0;
    const fps = number(level?.attrs?.["FRAME-RATE"]) || (!videoEncoded && number(probe?.frameRate));
    const videoBitrate = !videoEncoded && number(probe?.videoBitrate);
    const audioChannels = number(
      output?.channels || (!audioEncoded && (audio?.channels || audioProbe?.channels))
    );
    const sampleRate = number(
      output?.sampleRate || (!audioEncoded && (audio?.sampleRate || audioProbe?.sampleRate))
    );
    const videoInfo = [
      known(output?.video || (!videoEncoded && probe?.videoCodec)).toUpperCase(),
      known(
        videoParameter ||
          output?.videoCodecString ||
          level?.videoCodec ||
          (!videoEncoded && probe?.codecString)
      ),
      width && height ? width + " × " + height : "",
      !videoEncoded && known(probe?.videoProfile),
      !videoEncoded && probe?.bitDepth > 0 ? probe.bitDepth + " bit" : "",
      !videoEncoded && known(probe?.pixelFormat),
      !videoEncoded && known(probe?.colorTransfer),
      !videoEncoded && known(probe?.colorPrimaries),
      fps ? Number(fps.toFixed(2)) + " fps" : "",
      videoBitrate ? (videoBitrate / 1000000).toFixed(2) + " Mbps" : ""
    ]
      .filter(Boolean)
      .join(" · ");
    const audioCodec = known(
      output?.audio ||
        (!audioEncoded &&
          (audio?.codec || audioProbe?.codec || (probeTracks.length === 0 && probe?.audioCodec)))
    ).toUpperCase();
    const audioBitrate = !audioEncoded && number(audio?.bitrate || audioProbe?.bitrate);
    const audioCodecParameter = known(audioParameter || hlsAudio?.audioCodec || level?.audioCodec);
    const audioInfo =
      output?.audio === null || (!output?.audio && probe?.hasAudio === false)
        ? ""
        : [
            audioCodec,
            audioCodecParameter.toUpperCase() !== audioCodec ? audioCodecParameter : "",
            !audioEncoded && known(audio?.profile || audioProbe?.profile),
            !audioEncoded && known(audio?.channelLayout || audioProbe?.channelLayout),
            audioChannels ? audioChannels + " ch" : "",
            sampleRate ? sampleRate / 1000 + " kHz" : "",
            audioBitrate ? Math.round(audioBitrate / 1000) + " kbps" : ""
          ]
            .filter(Boolean)
            .join(" · ");
    const codecInfo = [
      videoInfo && t("player_video", "Video") + " · " + videoInfo,
      audioInfo && t("audio_dialog_title", "Audio") + " · " + audioInfo
    ]
      .filter(Boolean)
      .join("\n");

    return [
      [t("player_info_addon", "Addon"), source?.addonName || ""],
      [t("player_source_file", "Source File"), filename],
      [t("player_info_size", "Size"), fileSize],
      [t("player_playback_container", "Playback Container"), container || ""],
      [t("player_info_codec", "Codec Information"), codecInfo],
      [
        t("player_info_mode", "Playback Mode"),
        method ? method + " · " + location : engineMode || ""
      ]
    ];
  },

  renderProposalMore() {
    const panel = this.uiRefs?.mobileMorePanel;
    if (!panel) return;
    panel.classList.add("nv-panel");
    panel.classList.toggle("hidden", !this.moreActionsVisible);
    if (!this.moreActionsVisible) {
      this.moreChaptersVisible = false;
      this.partyPanelVisible = false;
      this.partyDialogVisible = false;
      panel.innerHTML = "";
      return;
    }
    const row = (action, label, value = "", icon = "") =>
      `<button type="button" class="nv-choice player-control-btn" data-action="${action}">${icon ? playerDesignIcon(icon) : ""}<span class="nv-copy">${playerText(label)}</span>${value ? `<span class="nv-value">${playerText(value)}</span>` : ""}</button>`;
    if (this.partyPanelVisible) {
      panel.innerHTML =
        playerPanelHead(t("party_title", "Watch party"), "backFromMore") +
        `<div class="nv-panel-body player-party-panel">${this.partyPanelMarkup?.() || ""}</div>` +
        `<button type="button" class="nv-choice nv-subtle-action player-control-btn" data-action="partyPanelBack">${playerDesignIcon("chevron-left")} ${playerText(t("common.back", "Back"))}</button>`;
      this.renderPartyQr?.(panel);
      return;
    }
    if (this.moreChaptersVisible) {
      const chapters = this.getProbeChapters();
      const position = this.getPlaybackCurrentSeconds();
      const state = String(this.chaptersProbeState || "");
      const message =
        state === "probing"
          ? t("player_chapters_probing", "Reading chapters from the stream…")
          : state === "unavailable"
            ? t(
                "player_chapters_unavailable",
                "Chapter lookup needs stream probing, which is off here."
              )
            : state === "failed"
              ? t("player_chapters_failed", "The stream's chapters could not be read.")
              : t("player_chapters_empty", "This stream reports no chapters");
      const chapterRows = chapters.length
        ? chapters
            .map((chapter, index) => {
              const start = Number(chapter.startTime);
              const end = Number(chapter.endTime);
              const active = position >= start && position < end;
              return `<button type="button" class="nv-choice player-control-btn${active ? " is-selected" : ""}" data-action="chapterSeek" data-chapter-index="${index}"><span class="nv-copy">${playerText(chapter.title || `${t("player_chapters", "Chapters")} ${index + 1}`)}<small>${playerText(this.formatPlaybackTime(start))}</small></span>${active ? playerDesignIcon("check") : ""}</button>`;
            })
            .join("")
        : `<div class="nv-panel-body nv-muted">${playerText(message)}</div>`;
      panel.innerHTML =
        playerPanelHead(t("player_chapters", "Chapters"), "backFromMore") +
        `<div class="nv-panel-body nv-chapter-list">${chapterRows}</div>` +
        `<button type="button" class="nv-choice nv-subtle-action player-control-btn" data-action="moreChaptersBack">${playerDesignIcon("chevron-left")} ${playerText(t("common.back", "Back"))}</button>`;
      return;
    }
    if (this.playbackInfoVisible) {
      const rows = this.getProposalPlaybackInfoRows();
      panel.innerHTML =
        playerPanelHead(t("player_playback_information", "Playback information"), "backFromMore") +
        `<div class="nv-panel-body nv-playback-info">${rows.map(([label, value]) => `<div class="nv-mini-row"><span>${playerText(label)}</span><span class="nv-value">${playerText(value || "—")}</span></div>`).join("")}<button type="button" class="nv-choice nv-subtle-action player-control-btn" data-action="moreInfoBack">${playerDesignIcon("chevron-left")} ${playerText(t("common.back", "Back"))}</button></div>`;
      return;
    }
    const aspect =
      this.aspectModes?.[this.aspectModeIndex]?.label || t("player_auto_aspect", "Automatic");
    panel.innerHTML =
      playerPanelHead(t("player_more", "More"), "backFromMore") +
      `<div class="nv-panel-body"><section class="nv-sub-card"><h3 class="nv-sub-card-title">${playerText(t("player_more", "More"))}</h3>
      ${this.getProposalLayout().rotate ? row("rotate", t("player_rotate", "Rotate"), "", "rotate-cw") : ""}
      ${this.getPlaybackSpeedOptions().length > 1 ? row("speed", t("player_playback_speed", "Speed"), this.getPlaybackSpeed() + "×") : ""}
      ${row("watchParty", t("party_title", "Watch party"))}
      ${this.getProbeChapterCount?.() ? row("chapters", t("player_chapters", "Chapters"), String(this.getProbeChapterCount())) : row("chapters", t("player_chapters", "Chapters"))}
      ${row("aspect", t("player_more_aspect_ratio", "Aspect ratio"), aspect)}
      ${this.isDesktopPictureInPictureSupported() ? row("presentationPip", "Picture-in-Picture", "", "picture-in-picture-2") : ""}
      ${this.isPlayerAirPlaySupported?.() ? row("airplay", "AirPlay", this.getDesktopPlaybackVideo()?.webkitCurrentPlaybackTargetIsWireless ? t("player_airplay_connected", "Connected") : "", "airplay") : ""}
      <button type="button" class="nv-choice player-control-btn" data-action="playbackInfo"><span class="nv-copy">${playerText(t("player_playback_information", "Playback information"))}</span>${playerDesignIcon("chevron-right")}</button></section></div>`;
  },
  renderProposalAudio() {
    const dialog = this.uiRefs?.audioDialog;
    if (!dialog) return true;
    dialog.classList.add("nv-panel");
    dialog.classList.toggle("hidden", !this.audioDialogVisible);
    if (!this.audioDialogVisible) {
      dialog.innerHTML = "";
      return true;
    }
    const entries = this.getAudioEntries();
    const row = (entry, index) => {
      const disabled = entry.supported === false;
      return `<button type="button" class="nv-sub-row player-dialog-item${entry.selected ? " is-selected" : ""}${disabled ? " is-disabled" : ""}" data-audio-column="tracks" data-audio-index="${index}" aria-pressed="${entry.selected ? "true" : "false"}"${disabled ? " disabled" : ""}><span class="nv-sub-row-copy"><span class="nv-sub-row-title">${playerText(entry.label)}</span>${entry.secondary ? `<span class="nv-sub-row-meta">${playerText(entry.secondary)}</span>` : ""}${disabled ? `<span class="nv-sub-row-meta">${playerText(t("player.audio.unsupportedCodec", "Codec not supported by this device"))}</span>` : ""}</span><span class="nv-sub-row-state">${entry.selected ? playerDesignIcon("check") : ""}</span></button>`;
    };
    const boostValue = `${Math.round(Number(this.audioAmplificationDb || 0))} dB`;
    dialog.innerHTML =
      playerPanelHead(t("audio_dialog_title", "Audio"), "audioTrack") +
      `<div class="nv-panel-body nv-subtitle-options"><section class="nv-sub-card"><h3 class="nv-sub-card-title">${playerText(t("audio_dialog_title", "Audio"))}</h3>${entries.length ? entries.map(row).join("") : `<div class="nv-sub-status" role="status">${playerText(this.getUnavailableTrackMessage("audio"))}</div>`}</section><section class="nv-sub-card"><h3 class="nv-sub-card-title">Playback</h3><div class="nv-sub-row is-static"><span class="nv-sub-row-copy"><span class="nv-sub-row-title">${playerText(t("player_audio_boost", "Audio boost"))}</span></span><span class="nv-sub-row-state">${playerText(boostValue)}</span></div></section></div>`;
    return true;
  },
  renderProposalFile() {
    const panel = this.uiRefs?.sourcesPanel;
    if (!panel || !this.offlineDownloadId) return false;
    panel.classList.add("nv-panel");
    panel.dataset.rich = "false";
    panel.classList.toggle("hidden", !this.sourcesPanelVisible);
    if (!this.sourcesPanelVisible) {
      panel.innerHTML = "";
      return true;
    }
    const file = this.offlinePlayerDownloads?.find((d) => d.downloadId === this.offlineDownloadId),
      size = Number(file?.totalBytes || file?.downloadedBytes || 0);
    const bytes =
      size >= 1073741824
        ? (size / 1073741824).toFixed(2) + " GB"
        : size >= 1048576
          ? Math.round(size / 1048576) + " MB"
          : size
            ? size + " B"
            : "";
    const title =
      file?.filename || this.getCurrentStreamCandidate()?.title || this.params.playerTitle;
    panel.innerHTML =
      playerPanelHead(t("player_saved_file", "Saved file"), "source") +
      `<div class="nv-panel-body player-local-file"><div class="nv-group">${playerText(t("player_this_device", "This device"))}</div>${playerChoice({ label: title, secondary: [file?.mimeType, bytes].filter(Boolean).join(" · "), selected: true })}<div class="nv-mini-row"><span>${playerText(t("player_file_location", "Location"))}</span><span class="nv-value">${playerText(t("player_app_storage", "App storage"))}</span></div></div>`;
    return true;
  },
  renderProposalError() {
    const root = this.uiRefs?.root,
      overlay = this.uiRefs?.startupErrorOverlay;
    if (!root?.classList.contains("nv-player") || !overlay) return false;
    const visible = this.isStartupErrorVisible();
    root.dataset.error = String(visible);
    overlay.classList.add("nv-error");
    overlay.classList.toggle("hidden", !visible);
    overlay.setAttribute("aria-hidden", String(!visible));
    if (!visible) {
      overlay.innerHTML = "";
      return true;
    }
    this.dismissPauseOverlay?.();
    this.controlsVisible = true;
    root.classList.remove("pause-screen-visible");
    root.classList.add("controls-visible");
    this.syncPlayerOverlayLayoutState?.();
    this.uiRefs.controlsOverlay?.classList.remove("hidden");
    const offline = Boolean(this.offlineDownloadId),
      details = [this.startupErrorMessage, ...(this.startupErrorDetails || [])].filter(Boolean);
    const title = this.playbackInterrupted
      ? t("player_playback_interrupted", "Playback interrupted")
      : offline
        ? t("player_file_cannot_play", "File cannot be played yet")
        : t("player_video_cannot_play", "Video cannot be played yet");
    const help = this.playbackInterrupted
      ? t("player_playback_interrupted_help", "Try again to resume from your last position.")
      : offline
        ? t("player_file_error_help", "This downloaded file is unavailable or incomplete.")
        : t(
            "player_stream_error_help",
            "The stream did not respond. Try again or choose another stream."
          );
    overlay.innerHTML = `<div class="nv-error-copy">${playerDesignIcon("circle-alert")}<h3>${playerText(title)}</h3><p>${playerText(help)}</p><div class="nv-error-actions"><button type="button" class="nv-retry" data-player-error-action="retry-current">${playerText(t("action_retry", "Try again"))}</button><button type="button" data-player-error-action="choose-source">${playerText(offline ? t("player_saved_episodes", "Saved episodes") : t("player_choose_stream", "Choose stream"))}</button></div><details class="player-startup-error-diagnostics"><summary>${playerText(t("player_problem_details", "Problem details"))}</summary><div class="player-startup-error-details">${details.map((line) => `<div>${playerText(line)}</div>`).join("")}</div><button type="button" class="nv-icon" data-player-error-action="copy-details">${playerText(t("player_copy_log", "Copy log"))}</button></details></div>`;
    this.uiRefs.startupErrorButton = overlay.querySelector(
      '[data-player-error-action="retry-current"]'
    );
    return true;
  },
  renderProposalWarning() {
    const overlay = this.uiRefs?.parentalGuide;
    if (!this.uiRefs?.root?.classList.contains("nv-player") || !overlay) return false;
    overlay.classList.add("nv-warning");
    const visible =
      (this.parentalGuideVisible || this.parentalGuideExiting) && this.parentalWarnings?.length;
    overlay.classList.toggle("hidden", !visible);
    overlay.classList.toggle("is-exiting", Boolean(this.parentalGuideExiting));
    const signature = visible ? JSON.stringify(this.parentalWarnings) : "";
    // Control visibility changes must not restart the staggered entrance.
    if (overlay.nvWarningSignature !== signature) {
      overlay.nvWarningSignature = signature;
      overlay.innerHTML = visible
        ? `<div class="nv-warning-content" style="--nv-warning-count:${this.parentalWarnings.length}"><span class="nv-warning-line" aria-hidden="true"></span><strong>${playerText(t("player_content_guidance", "Content guidance"))}</strong><small>${this.parentalWarnings.map((w, index) => `<span class="nv-warning-item" style="--nv-warning-index:${index}">${playerText(w.label)}${w.severity ? `: <span class="nv-warning-severity">${playerText(w.severity)}</span>` : ""}</span>`).join("")}</small></div>`
        : "";
    }
    return true;
  },
  renderProposalSubtitle() {
    const dialog = this.uiRefs?.subtitleDialog;
    if (!dialog) return true;
    dialog.classList.add("nv-panel");
    dialog.classList.toggle("hidden", !this.subtitleDialogVisible);
    if (!this.subtitleDialogVisible) {
      dialog.innerHTML = "";
      return true;
    }
    if (this.dialogueSearchOpen) {
      this.renderSubtitleDialogueSearch(dialog);
      return true;
    }
    if (this.subtitleManualSync) {
      const state = this.subtitleManualSync;
      const capturedLabel = I18n.t(
        "subtitle_manual_sync_captured",
        { time: formatSubtitleManualSyncTimestamp(state.capturedMs) },
        { fallback: "Captured at {{time}}" }
      );
      dialog.innerHTML =
        playerPanelHead(
          I18n.t("subtitle_manual_sync_title", {}, { fallback: "Sync subtitle to a line" }),
          "subtitleDialog"
        ) +
        `<div class="nv-panel-body nv-subtitle-sync"><div class="nv-group">${playerText(capturedLabel)} · ${playerText(t("subtitle_manual_sync_hint", "Pick the line you just heard."))}</div>${state.cues
          .map((cue, index) =>
            playerChoice({
              label: cue.text,
              secondary: formatSubtitleManualSyncTimestamp(cue.startMs),
              attributes: `data-action="manualSyncCue" data-manual-sync-cue="${index}"`,
              classes: "player-dialog-item player-control-btn"
            })
          )
          .join(
            ""
          )}<button type="button" class="nv-choice nv-subtle-action player-control-btn" data-action="manualSyncCancel">${playerDesignIcon("chevron-left")} ${playerText(t("player_subtitle_back", "Back to subtitles"))}</button></div>`;
      return true;
    }
    const body = dialog.querySelector(".nv-panel-body"),
      scroll = Number(body?.scrollTop || 0);
    if (this.proposalSubtitleStyleVisible) {
      dialog.classList.add("nv-subtitle-panel");
      const controls = this.getSubtitleStyleControls();
      const entries = new Map(controls.map((item, index) => [item.id, { item, index }]));
      const attrs = (id) => {
        const entry = entries.get(id);
        return entry
          ? `data-subtitle-rail="style" data-subtitle-index="${entry.index}" data-style-id="${playerText(id)}"`
          : "";
      };
      const label = (id) => {
        const entry = entries.get(id);
        return entry ? playerText(entry.item.label) : "";
      };
      const value = (id) => {
        const entry = entries.get(id);
        return entry ? playerText(entry.item.value) : "";
      };
      const enabled = {
        bold: this.subtitleStyleSettings?.bold === true,
        outlineEnabled: this.subtitleStyleSettings?.outlineEnabled === true,
        shadowEnabled: this.subtitleStyleSettings?.shadowEnabled === true,
        sdhFilter: this.subtitleStyleSettings?.sdhFilterEnabled === true,
        hdrStyle: this.subtitleStyleSettings?.hdrStyleEnabled === true
      };
      const row = (id, control) =>
        !entries.has(id)
          ? ""
          : `<div class="nv-style-row"><span class="nv-style-label">${label(id)}</span><span class="nv-style-control">${control}</span></div>`;
      const step = (id) =>
        `<div class="nv-step"><button type="button" class="nv-step-button" data-subtitle-style-action="step-down" ${attrs(id)} aria-label="${label(id)} -">−</button><span>${value(id)}</span><button type="button" class="nv-step-button" data-subtitle-style-action="step-up" ${attrs(id)} aria-label="${label(id)} +">+</button></div>`;
      const toggle = (id) =>
        `<button type="button" class="nv-switch${enabled[id] ? " is-on" : ""}" role="switch" aria-checked="${enabled[id] ? "true" : "false"}" aria-label="${label(id)}" data-subtitle-style-action="toggle" ${attrs(id)}></button>`;
      const seg = (id, options) =>
        `<div class="nv-seg">${options
          .map(
            (option) =>
              `<button type="button" class="nv-seg-item" aria-pressed="${option.selected ? "true" : "false"}" data-subtitle-style-action="set" data-style-value="${playerText(option.id)}" ${attrs(id)}>${playerText(option.label)}</button>`
          )
          .join("")}</div>`;
      const swatches = (id) => {
        const colors = this.getSubtitleStyleSwatchColors(id);
        const current = String(
          this.subtitleStyleSettings?.[
            id === "textColor"
              ? "textColor"
              : id === "outlineColor"
                ? "outlineColor"
                : "backgroundColor"
          ] || ""
        ).toUpperCase();
        return `<div class="nv-swatches">${colors
          .map((color) => {
            const upper = color.toUpperCase();
            const transparent = upper.length === 9 && upper.endsWith("00");
            return `<button type="button" class="nv-swatch${current === upper ? " is-selected" : ""}${transparent ? " is-transparent" : ""}" style="--swatch:${playerText(color)}" aria-label="${playerText(color)}" data-subtitle-style-action="set" data-style-value="${playerText(color)}" ${attrs(id)}></button>`;
          })
          .join("")}</div>`;
      };
      const inlineAction = (id) =>
        `<button type="button" class="nv-inline-action" data-subtitle-style-action="reset" ${attrs(id)}>${t("subtitle_style_reset", "Reset")}</button>`;
      const fontOptions = this.getSubtitleStyleFontOptions().map((option) => ({
        ...option,
        selected:
          this.subtitleStyleSettings?.fontId === option.id ||
          (!this.subtitleStyleSettings?.fontId && option.id === "default")
      }));
      const card = (title, rows) =>
        rows
          ? `<section class="nv-style-card"><h3 class="nv-style-card-title">${playerText(title)}</h3>${rows}</section>`
          : "";
      const cards = [
        card(
          t("subtitle_style_group_timing", "Timing"),
          row("delay", step("delay")) +
            row("resetDelay", inlineAction("resetDelay")) +
            (entries.has("manualSync")
              ? `<div class="nv-style-action-slot"><button type="button" class="nv-style-action player-control-btn" data-action="manualSyncStart">${playerText(label("manualSync"))}</button></div>`
              : "")
        ),
        card(
          t("subtitle_style_group_text", "Text"),
          row("font", seg("font", fontOptions)) +
            row("fontSize", step("fontSize")) +
            row("bold", toggle("bold")) +
            row("textColor", swatches("textColor")) +
            row("verticalOffset", step("verticalOffset"))
        ),
        card(
          t("subtitle_style_group_background", "Background"),
          row("backgroundColor", swatches("backgroundColor")) +
            row("backgroundRadius", step("backgroundRadius"))
        ),
        card(
          t("subtitle_style_group_outline", "Outline & shadow"),
          row("outlineEnabled", toggle("outlineEnabled")) +
            (enabled.outlineEnabled
              ? row("outlineThickness", step("outlineThickness")) +
                row("outlineColor", swatches("outlineColor"))
              : "") +
            row("shadowEnabled", toggle("shadowEnabled")) +
            row("shadowSize", step("shadowSize"))
        ),
        card(
          t("subtitle_style_group_accessibility", "Accessibility & HDR"),
          row("sdhFilter", toggle("sdhFilter")) +
            row("hdrStyle", toggle("hdrStyle")) +
            row("hdrBrightness", step("hdrBrightness"))
        )
      ].join("");
      dialog.innerHTML =
        playerPanelHead(
          t("player_subtitle_style_title", "Subtitle appearance"),
          "subtitleDialog",
          "proposalSubtitleBack"
        ) +
        `<div class="nv-panel-body nv-subtitle-style">${cards}<div class="nv-style-footer"><button type="button" class="nv-choice nv-subtle-action nv-style-footer-button" data-action="proposalSubtitleReset">${playerDesignIcon("rotate-ccw")} ${playerText(t("subtitle_style_reset_action", "Reset appearance"))}</button></div></div>`;
      const nextBody = dialog.querySelector(".nv-panel-body");
      if (nextBody && scroll) {
        nextBody.scrollTop = scroll;
      }
      return true;
    }
    dialog.classList.remove("nv-subtitle-panel");
    const languages = this.getSubtitleLanguageRailItems();
    const filter = languages.some(
      (language) => language.key === this.proposalSubtitleLanguageFilter
    )
      ? this.proposalSubtitleLanguageFilter
      : "all";
    const options = languages
      .filter((language) => filter === "all" || language.key === filter)
      .flatMap((language) =>
        this.getSubtitleOptionsForLanguage(language.key).map((option, index) => ({
          ...option,
          index,
          languageKey: language.key,
          languageLabel: language.label
        }))
      );
    const languageChoices = [
      { key: "all", label: t("player_all_languages", "All languages") },
      ...languages.filter((language) => language.key !== "__off__")
    ];
    const selectedLanguageLabel =
      languageChoices.find((language) => language.key === filter)?.label ||
      t("player_all_languages", "All languages");
    const languageOptions = languageChoices
      .map(
        (language) =>
          `<button type="button" class="nv-sub-select-option${language.key === filter ? " is-selected" : ""}" data-action="proposalSubtitleLanguageFilter" data-proposal-subtitle-filter="${playerText(language.key)}" aria-pressed="${language.key === filter ? "true" : "false"}">${playerText(language.label)}</button>`
      )
      .join("");
    const metaFor = (option) =>
      [
        option.title && option.title !== option.languageLabel ? option.title : "",
        option.meta || option.secondary
      ]
        .filter(Boolean)
        .join(" \u00b7 ");
    const row = (option) => {
      const disabled = Boolean(option.entry?.disabled);
      const meta = metaFor(option);
      return `<button type="button" class="nv-sub-row${option.selected ? " is-selected" : ""}${disabled ? " is-disabled" : ""}" data-proposal-subtitle-language="${playerText(option.languageKey)}" data-proposal-subtitle-index="${option.index}" aria-pressed="${option.selected ? "true" : "false"}"${disabled ? " disabled" : ""}><span class="nv-sub-row-copy"><span class="nv-sub-row-title">${playerText(option.languageLabel || option.title || option.languageKey)}</span>${meta ? `<span class="nv-sub-row-meta">${playerText(meta)}</span>` : ""}</span><span class="nv-sub-row-state">${disabled ? `<small title="${playerText(t("player_track_unsupported", "Unsupported in this playback mode"))}">${playerText(t("player_track_unsupported_short", "Unsupported"))}</small>` : option.selected ? playerDesignIcon("check") : ""}</span></button>`;
    };
    const embedded = this.getEmbeddedSubtitleStatus?.();
    const internal = options.filter((option) => option.sourceType === "internal");
    const addons = options.filter((option) => option.sourceType === "addon");
    const group = (label, items) =>
      items.length
        ? `<div class="nv-sub-group">${playerText(label)}</div>${items.map(row).join("")}`
        : "";
    const embeddedMessage =
      !internal.length && embedded?.state === "error"
        ? t("subtitle_builtin_read_failed", "Could not read built-in subtitles.")
        : embedded?.state === "opening"
          ? t("subtitle_loading_builtin", "Loading subtitle tracks...")
          : "";
    const embeddedStatus = embeddedMessage
      ? `<div class="nv-sub-status" role="status">${playerText(embeddedMessage)}</div>`
      : "";
    const loading = this.subtitleLoading || this.manifestLoading || this.trackDiscoveryInProgress;
    const loadingStatus = loading
      ? `<div class="nv-sub-status" role="status">${playerText(t("subtitle_loading_builtin", "Loading subtitle tracks..."))}</div>`
      : "";
    const emptyStatus =
      !loading && !internal.length && !addons.length && !embeddedMessage
        ? `<div class="nv-sub-status">${playerText(t("subtitle_no_tracks", "No subtitles for this title."))}</div>`
        : "";
    const offSelected = this.getSelectedSubtitleLanguageKey() === "__off__";
    dialog.innerHTML =
      playerPanelHead(t("player_caption_subtitle", "Subtitle"), "subtitleDialog") +
      `<div class="nv-panel-body nv-subtitle-options">${renderSubtitleDialogueEntry()}<button type="button" class="nv-sub-appearance" data-action="proposalSubtitleStyle"><span class="nv-sub-appearance-icon">${playerDesignIcon("captions")}</span><span class="nv-copy"><strong>${playerText(t("player_subtitle_appearance_sync", "Appearance & synchronization"))}</strong><small>${playerText(t("player_subtitle_appearance_sync_hint", "Font, outline, delay and line sync"))}</small></span></button><section class="nv-sub-card"><h3 class="nv-sub-card-title">${playerText(t("subtitle_tab_language", "Language"))}</h3><div class="nv-sub-select-wrap"><button type="button" class="nv-sub-select" data-action="proposalSubtitleLanguageToggle" aria-expanded="${this.proposalSubtitleLanguagePickerOpen ? "true" : "false"}"><span class="nv-sub-select-value">${playerText(selectedLanguageLabel)}</span>${playerDesignIcon(this.proposalSubtitleLanguagePickerOpen ? "chevron-up" : "chevron-down")}</button>${this.proposalSubtitleLanguagePickerOpen ? `<div class="nv-sub-select-menu" role="listbox" aria-label="${playerText(t("subtitle_tab_language", "Language"))}">${languageOptions}</div>` : ""}</div></section><section class="nv-sub-card"><h3 class="nv-sub-card-title">${playerText(t("player_caption_subtitle", "Subtitle"))}</h3><button type="button" class="nv-sub-row nv-sub-off${offSelected ? " is-selected" : ""}" data-action="proposalSubtitleOff" aria-pressed="${offSelected ? "true" : "false"}"><span class="nv-sub-row-copy"><span class="nv-sub-row-title">${playerText(t("subtitle_none", "Off"))}</span></span><span class="nv-sub-row-state">${offSelected ? playerDesignIcon("check") : ""}</span></button>${group(t("player_subtitles_inside", "Built-in"), internal)}${embeddedStatus}${group(this.offlineDownloadId ? t("player_subtitles_saved", "Saved on device") : t("player_subtitles_addon", "Add-ons"), addons)}${loadingStatus}${emptyStatus}</section></div>`;
    dialog.querySelector(".nv-panel-body").scrollTop = scroll;
    return true;
  },

  renderProposalDrawerHeader(panel, { sources = false, streams = false } = {}) {
    if (!this.uiRefs?.root?.classList.contains("nv-player")) return false;
    panel.classList.add("nv-panel");
    panel.dataset.rich = "true";
    panel.classList.remove("is-entering", "is-exiting");
    const list = panel.querySelector(
      sources
        ? ".player-sources-list"
        : streams
          ? ".player-episode-stream-list"
          : ".player-episode-list"
    );
    const nested = streams && !sources;
    const title = t(
      streams || sources ? "player_caption_stream" : "player_caption_episode",
      streams || sources ? "Stream" : "Episode"
    );
    const closeAttributes = sources
      ? 'data-top-action="close" data-sources-zone="top" data-sources-index="1"'
      : 'data-episode-action="close"';
    let heading = `<header class="nv-panel-head${sources || streams ? " nv-stream-head" : ""}">${sources || streams ? `<button type="button" class="nv-stream-title" ${nested ? 'data-episode-stream-action="back"' : closeAttributes}>${playerDesignIcon("chevron-left")}<strong>${playerText(title)}</strong></button>` : `<strong>${playerText(title)}</strong>`}${sources || streams ? '<div class="nv-stream-toolbar-slot"></div>' : ""}<button type="button" class="nv-icon" ${closeAttributes} aria-label="${playerText(t("sources_close", "Close"))}">${playerDesignIcon("x")}</button></header>`;
    let content = "";
    if (sources || streams) {
      const filters = sources ? this.getSourceFilters() : this.getEpisodePanelStreamFilters(),
        selected = sources ? this.sourceFilter : this.episodePanelStreamFilter;
      const toolbar = `<div class="nv-source-toolbar">${renderFilterPicker({
        picker: sources ? "player-source" : "player-episode-source",
        title: t("stream_filter_source", "Source"),
        value: selected === "all" ? t("subtitle_all", "All") : selected,
        options: filters.map((name) => ({
          value: name,
          label: name === "all" ? t("subtitle_all", "All") : name
        })),
        selectedIndex: Math.max(0, filters.indexOf(selected)),
        focusIndex: Math.max(0, filters.indexOf(selected)),
        open: this.panelAddonPickerOpen === (sources ? "player-source" : "player-episode-source"),
        classPrefix: "nv-addon-picker",
        widthClass: "nv-source-picker",
        anchorExtraClass: "player-control-btn",
        optionExtraClass: "player-control-btn",
        anchorAction: "togglePanelAddonPicker",
        optionAction: "selectPanelAddonOption"
      })}<button type="button" class="nv-icon" ${sources ? 'data-top-action="reload" data-sources-zone="top" data-sources-index="0"' : 'data-episode-stream-action="reload"'} aria-label="${playerText(t("stream_refresh_sources", "Refresh sources"))}">${playerDesignIcon("rotate-cw")}</button></div>`;
      heading = heading.replace('<div class="nv-stream-toolbar-slot"></div>', toolbar);
    } else {
      const seasons = this.getEpisodePanelSeasons();
      const selectedIndex = Math.max(0, seasons.indexOf(Number(this.episodePanelSeason)));
      content = `<div class="nv-season-picker">${renderFilterPicker({
        picker: "player-episode-season",
        title: t("player_season", "Season"),
        value: seasons.length ? this.getEpisodePanelSeasonLabel(seasons[selectedIndex]) : "",
        options: seasons.map((season) => ({ label: this.getEpisodePanelSeasonLabel(season) })),
        classPrefix: "nv-addon-picker",
        anchorExtraClass: "player-control-btn",
        optionExtraClass: "player-control-btn",
        selectedIndex,
        focusIndex: selectedIndex,
        open: Boolean(this.episodeSeasonPickerOpen),
        anchorAction: "toggleEpisodeSeasonPicker",
        optionAction: "selectEpisodeSeasonOption"
      })}</div>`;
    }
    panel.innerHTML = heading + `<div class="nv-panel-body">${content}</div>`;
    const body = panel.querySelector(".nv-panel-body");
    if (list) body.append(list);
    return true;
  },
  renderProposalEpisodeCard(episode, index, { thumbnail, date, current, duration }) {
    return `<button type="button" class="nv-episode-card player-episode-item${current ? " selected" : ""}" data-episode-index="${index}" aria-pressed="${current}" aria-current="${current ? "true" : "false"}"><span class="player-episode-thumb-wrap">${current ? `<span class="nv-episode-current">${playerDesignIcon("play")}</span>` : ""}${thumbnail ? `<img class="player-episode-thumb" src="${playerText(thumbnail)}" alt="" loading="lazy" decoding="async" />` : '<span class="player-episode-thumb-fallback"></span>'}</span><span class="nv-episode-copy">${current ? `<span class="nv-episode-current-label">${playerText(t("sources_playing", "Playing"))}</span>` : ""}<strong>${playerText([episode.episode, episode.title || t("episodes_episode", "Episode")].filter((v) => v !== null && v !== undefined && v !== "").join(". "))}</strong><small>${playerText([date, duration].filter(Boolean).join(" · "))}</small><p>${playerText(episode.overview || episode.description || "")}</p></span></button>`;
  },
  handleProposalAction(action) {
    if (!this.uiRefs?.root?.classList.contains("nv-player")) return false;
    if (action === "subtitleDialogueOpen" || action === "subtitleDialogueBack") {
      if (action === "subtitleDialogueBack") this.closeSubtitleDialogueSearch();
      else {
        this.dialogueSearchOpen = true;
        this.renderSubtitleDialog();
      }
      return true;
    }
    if (action === "subtitleDialogueUndo") {
      if (this.seekPlaybackSeconds(this.subtitleDialoguePreviousTime)) {
        this.uiRefs.aspectToast?.classList.add("hidden");
        this.subtitleDialoguePreviousTime = undefined;
      }
      return true;
    }
    if (action === "airplay") {
      this.openPlayerAirPlayPicker();
      return true;
    }
    if (action === "manualSyncStart") {
      this.startSubtitleManualSync();
      return true;
    }
    if (action === "manualSyncCancel") {
      this.cancelSubtitleManualSync();
      return true;
    }
    if (action === "proposalSubtitleReset") {
      this.adjustSubtitleStyleControl("reset", 0);
      return true;
    }
    if (action === "proposalSubtitleStyle" || action === "proposalSubtitleBack") {
      this.proposalSubtitleStyleVisible = action === "proposalSubtitleStyle";
      this.renderSubtitleDialog();
      return true;
    }
    if (action === "proposalSubtitleOff") {
      this.applySubtitleEntry(
        this.getSubtitleEntries("builtIn").find((e) => e.id === "subtitle-off") || {
          trackIndex: -1
        }
      );
      return true;
    }
    if (action === "proposalDelayMinus" || action === "proposalDelayPlus") {
      this.subtitleDelayMs = Math.max(
        -10000,
        Math.min(
          10000,
          Number(this.subtitleDelayMs || 0) + (action === "proposalDelayMinus" ? -500 : 500)
        )
      );
      this.schedulePersistPlayerPresentationSettings();
      this.applySubtitlePresentationSettings();
      this.renderSubtitleDialog();
      return true;
    }
    if (action === "speed") {
      const options = this.getPlaybackSpeedOptions().filter((v) => [1, 1.25, 1.5].includes(v));
      const next = options[(options.indexOf(this.getPlaybackSpeed()) + 1) % options.length] || 1;
      void this.applyPlaybackSpeed(next).then(() => this.renderCompactBrowserMorePanel());
      return true;
    }
    if (action === "aspect") {
      this.aspectModeIndex = (this.aspectModeIndex + 1) % this.aspectModes.length;
      this.applyAspectMode({ showToast: false });
      this.renderCompactBrowserMorePanel();
      return true;
    }
    return false;
  }
};
