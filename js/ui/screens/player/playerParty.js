// Watch party in the player: RPC/store wiring, playback sync, and the party panel.
// Mirrors NuvioTVSmart playerParty/PartyPanel but uses NuvioWeb's player and modal UI.
import { QrCodeGenerator } from "../../../core/qr/qrCodeGenerator.js";
import {
  PartyError,
  PartyEventType,
  PartyMemberStatus,
  canControlParty,
  formatPartyCode,
  isPartyHost,
  isShareableStreamUrl,
  isValidPartyCode,
  mediaKeyOf,
  normalizePartyCode,
  partyMember,
  partyStreamToEntry
} from "../../../core/party/partyModels.js";
import { PartyRepository } from "../../../core/party/partyRepository.js";
import { OwnSeekType, PartyCorrectionType, PartySync } from "../../../core/party/partySync.js";
import { openPartyConfirm } from "../../components/partyConfirm.js";
import { openPartyMedia } from "../party/partyNavigation.js";
import { partyWebJoinLink } from "../party/partyLinks.js";
import { partyNoticeMessage, partyPillMarkup, partyPillMessage } from "../party/partyPill.js";
import { partyChatComposeMarkup, partyChatListMarkup } from "../party/partyScreenContent.js";

const PARTY_TOAST_MS = 2600;
const APPLY_GRACE_MS = 900;

function partyClockNow(repository) {
  return Number(repository.nowMs?.() || Date.now());
}

function memberName(member) {
  return String(member?.display_name || member?.displayName || "").trim() || "Nuvio";
}

export function createPlayerPartyMethods(deps = {}) {
  const t = typeof deps.t === "function" ? deps.t : (key, _params, fallback) => fallback ?? key;
  const escapeHtml =
    typeof deps.escapeHtml === "function" ? deps.escapeHtml : (value) => String(value ?? "");
  const escapeAttribute =
    typeof deps.escapeAttribute === "function" ? deps.escapeAttribute : escapeHtml;
  const PlayerController = deps.PlayerController;

  function partyStatusLabel(status) {
    switch (status) {
      case PartyMemberStatus.Buffering:
        return t("party_status_buffering", {}, "Buffering");
      case PartyMemberStatus.Loading:
        return t("party_status_loading", {}, "Loading");
      case PartyMemberStatus.Behind:
        return t("party_status_elsewhere", {}, "Watching something else");
      case PartyMemberStatus.Browsing:
        return t("party_status_choosing", {}, "Choosing a source");
      default:
        return t("party_status_ready", {}, "Watching");
    }
  }

  function partyErrorLabel(error) {
    switch (error) {
      case PartyError.NotFound:
        return t("party_error_not_found", {}, "No watch party found with that code.");
      case PartyError.Full:
        return t("party_error_full", {}, "This watch party is full.");
      case PartyError.Removed:
        return t("party_error_removed", {}, "You can't join this watch party.");
      case PartyError.Ended:
        return t("party_error_ended", {}, "This watch party has ended.");
      case PartyError.RateLimited:
        return t("party_error_rate_limited", {}, "Too many attempts. Try again in a few minutes.");
      case PartyError.SignInRequired:
        return t(
          "party_sign_in_required",
          {},
          "Sign in to your Nuvio account to use watch parties."
        );
      case PartyError.Unavailable:
        return t("party_unavailable", {}, "Watch parties aren't available right now.");
      default:
        return t(
          "party_error_network",
          {},
          "Couldn't reach the watch party. Check your connection."
        );
    }
  }

  return {
    initPartyController() {
      this.partyDialogVisible = false;
      this.partyDialogMessage = "";
      this.partyAvailability = PartyRepository.isAvailable();
      this.partySession = PartyRepository.getState();
      this.partySharedStream = PartyRepository.getSharedStream();
      this.partyApplyingRemote = false;
      this.partyApplyTimer = null;
      this.partyLastSeekAt = 0;
      this.partyApplyTickQueued = false;
      this.partyAutoplayBlocked = false;
      this.partyAutoplayBlockedAt = 0;
      this.partyLastResumeAttemptAt = 0;
      this.partyNudgeRate = null;
      this.partyBehind = false;
      this.partySuppressPublishUntil = 0;
      this.partyPanelVisible = false;
      this.partySubscriptions?.forEach?.((unsubscribe) => unsubscribe?.());
      this.partySubscriptions = [
        PartyRepository.subscribeState((state) => {
          const previousMediaKey = this.partySession?.party?.mediaKey || "";
          const previousPartyId = this.partySession?.party?.id || "";
          this.partySession = state;
          if ((state.party?.id || "") !== previousPartyId) {
            this.partyBehind = false;
            this.partySync = this.createPartySyncState();
          }
          const mediaKey = state.party?.mediaKey || "";
          if (mediaKey && previousMediaKey && mediaKey !== previousMediaKey) {
            this.onPartyMediaChanged(state.party.media);
          }
          if (this.partyDialogVisible) this.renderPartyDialog();
          this.renderPartyPill?.();
          this.renderControlButtons?.();
        }),
        PartyRepository.subscribePlayback((playback) => {
          this.partyRemotePlayback = playback;
          if (this.partyDialogVisible) this.renderPartyDialog();
          this.renderPartyPill?.();
          // Apply the new party state in the same task as its toast. Waiting for the
          // 250 ms UI tick made a remote pause/seek land after the toast that announced it.
          this.schedulePartyApply?.();
        }),
        PartyRepository.subscribeEvents((event) => this.onPartyEvent(event)),
        PartyRepository.subscribeMessages(() => this.refreshPartyChatList?.()),
        PartyRepository.subscribeNotices((notice) => {
          // One-off party actions are toasts at the top of the player, matching the
          // subtitle/audio toasts; the pill only carries persistent state.
          this.partyToast(partyNoticeMessage(notice));
        }),
        PartyRepository.subscribeSharedStream((stream) => {
          this.partySharedStream = stream;
          if (this.partyDialogVisible) this.renderPartyDialog();
          this.maybeFollowPartyMedia();
          this.renderPartyPill?.();
        }),
        PartyRepository.subscribeAvailable((available) => {
          this.partyAvailability = available;
          if (this.partyDialogVisible) this.renderPartyDialog();
          this.renderPartyPill?.();
        })
      ];
      void PartyRepository.refreshAvailability().then(() => {
        this.partyAvailability = PartyRepository.isAvailable();
      });
      // Re-entering the player with an existing party: seed its position so a
      // guest joining later starts where the host actually is.
      this.partySync = this.createPartySyncState();
      const boundParty = this.partyState()?.party;
      if (boundParty && !this.params?.resumePositionMs) {
        const boundPlayback = PartyRepository.getPlayback();
        if (
          boundPlayback &&
          (boundPlayback.media_key == null || boundPlayback.media_key === boundParty.mediaKey)
        ) {
          const resume = PartySync.expectedPositionMs(
            boundPlayback,
            partyClockNow(PartyRepository),
            this.partyDurationMs()
          );
          if (resume > 0) {
            this.pendingPlaybackRestore = {
              timeSeconds: resume / 1000,
              paused: false,
              attempts: 0,
              lastAttemptAt: 0
            };
          }
        }
      }
      // Startup/restore seeks are not user commands: never publish them.
      this.partySuppressPublishUntil = Date.now() + 4000;
      const existing = this.partyState();
      if (existing && !isPartyHost(existing)) void PartyRepository.refresh?.();
    },

    disposePartyController() {
      this.partySubscriptions?.forEach?.((unsubscribe) => unsubscribe?.());
      this.partySubscriptions = [];
      const pill = this.uiRefs?.partyPill;
      if (pill) {
        pill.classList.add("hidden");
        pill.dataset.signature = "";
        pill.innerHTML = "";
      }
      if (this.partyApplyTimer) clearTimeout(this.partyApplyTimer);
      this.partyApplyTimer = null;
    },

    partyState() {
      return this.partySession?.party || null;
    },

    partyMedia() {
      const identity = this.buildPlaybackIdentityContext?.() || {};
      const params = this.params || {};
      const rawType = String(params.itemType || identity.itemType || "").toLowerCase();
      const type = rawType === "movie" ? "movie" : "series";
      // Nuvio sends params.itemId as the media id; using the identity fallback here
      // can produce a different meta_id than the native app for the same title.
      const metaId = String(
        params.itemId || identity.imdbId || identity.tmdbId || params.videoId || ""
      ).trim();
      if (!metaId) return null;
      const candidate = this.getCurrentStreamCandidate?.() || null;
      const raw = candidate?.raw || {};
      const hints = { ...(raw.behaviorHints || {}), ...(candidate?.behaviorHints || {}) };
      const resolve = candidate?.clientResolve || raw.clientResolve || {};
      const infoHash =
        String(candidate?.infoHash || raw.infoHash || resolve.infoHash || "").trim() || null;
      const rawFileIdx = [candidate?.fileIdx, raw.fileIdx, resolve.fileIdx].find(
        (value) => Number.isInteger(Number(value)) && value !== null && value !== ""
      );
      const videoSize = Number(hints.videoSize);
      return {
        type,
        meta_id: metaId,
        meta_type: type,
        video_id: params.videoId || null,
        season: type === "series" ? Number(identity.season ?? params.season) || null : null,
        episode: type === "series" ? Number(identity.episode ?? params.episode) || null : null,
        title: String(params.itemTitle || params.playerTitle || "").trim() || null,
        episode_title:
          String(
            params.playerEpisodeTitle || params.episodeTitle || params.playerSubtitle || ""
          ).trim() || null,
        poster: params.poster || params.itemPoster || null,
        background: params.playerBackdropUrl || params.backdrop || params.itemBackground || null,
        logo: params.playerLogoUrl || params.logo || null,
        source: {
          info_hash: infoHash,
          file_idx: rawFileIdx == null ? null : Number(rawFileIdx),
          filename: hints.filename || resolve.filename || null,
          video_size: Number.isFinite(videoSize) && videoSize > 0 ? videoSize : null,
          binge_group: hints.bingeGroup || null,
          name: this.getCurrentStreamDisplayName?.() || candidate?.name || candidate?.title || null
        }
      };
    },

    partyCurrentStream() {
      const candidate = this.getCurrentStreamCandidate?.() || null;
      if (!candidate) return null;
      const raw = candidate.raw || {};
      // Local torrent engines and server playback are device-local, not shareable.
      const torrent = Boolean(
        candidate.engineFs || raw.engineFs || candidate.tizenP2p || raw.tizenP2p
      );
      const server = Boolean(
        candidate.serverPlayback ||
        raw.serverPlayback ||
        candidate.clientResolve?.mediaServer ||
        raw.clientResolve?.mediaServer
      );
      if (torrent || server) return null;
      // A relay/transcode URL belongs to this device: the guest cannot play it, and
      // an HLS relay with a separate audio rendition would arrive without audio
      // (the official client refuses its own relay/server targets for this reason).
      if (this.relayTrackContext) return null;
      const url = String(
        this.activePlaybackUrl || candidate.url || PlayerController.currentPlaybackUrl || ""
      ).trim();
      if (!isShareableStreamUrl(url)) return null;
      const hints = { ...(raw.behaviorHints || {}), ...(candidate.behaviorHints || {}) };
      const playbackHeaders = PlayerController.currentPlaybackHeaders || {};
      const headers = Object.keys(playbackHeaders).length
        ? playbackHeaders
        : hints.proxyHeaders?.request || {};
      const videoSize = Number(hints.videoSize);
      return {
        media_key: mediaKeyOf(this.partyMedia()),
        url,
        headers: { ...headers },
        response_headers: { ...(hints.proxyHeaders?.response || {}) },
        name:
          String(
            this.getCurrentStreamDisplayName?.() || candidate.name || candidate.title || ""
          ).trim() || null,
        description: String(candidate.description || raw.description || "").trim() || null,
        addon_name: String(candidate.addonName || "").trim(),
        addon_id: String(candidate.addonId || "").trim(),
        addon_logo: candidate.addonLogo || null,
        filename: String(hints.filename || raw.filename || "").trim() || null,
        video_size: Number.isFinite(videoSize) && videoSize > 0 ? videoSize : null,
        binge_group: String(hints.bingeGroup || "").trim() || null,
        stream_type: null,
        badges: []
      };
    },

    partyUsesPanel() {
      return Boolean(this.uiRefs?.mobileMorePanel && this.renderCompactBrowserMorePanel);
    },

    partyUiElement() {
      return this.partyUsesPanel() ? this.uiRefs?.mobileMorePanel : this.uiRefs?.partyDialog;
    },

    partyChatInputFocused() {
      const active = globalThis.document?.activeElement;
      if (!active || typeof active.matches !== "function") return false;
      if (!active.matches("[data-party-chat-input]")) return false;
      return Boolean(this.partyUiElement?.()?.contains?.(active));
    },

    bindPartyChatEnter() {
      const element = this.partyUiElement?.();
      if (!element || element.dataset.partyChatEnterBound === "1") return;
      element.dataset.partyChatEnterBound = "1";
      element.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
        if (!event.target?.matches?.("[data-party-chat-input]")) return;
        event.preventDefault();
        event.stopPropagation();
        void this.sendPartyChat();
      });
    },

    async sendPartyChat() {
      const input = this.partyUiElement?.()?.querySelector?.("[data-party-chat-input]");
      const text = String(input?.value ?? this.partyChatDraft ?? "");
      if (!text.trim()) return;
      this.partyChatDraft = "";
      if (input) input.value = "";
      const error = await PartyRepository.sendMessage(text);
      if (error) this.partyToast(partyErrorLabel(error));
      this.refreshPartyChatList?.();
    },

    async retryPartyChat(clientId) {
      if (!clientId) return;
      const error = await PartyRepository.retryMessage(clientId);
      if (error) this.partyToast(partyErrorLabel(error));
      this.refreshPartyChatList?.();
    },

    refreshPartyChatList() {
      const list = this.partyUiElement?.()?.querySelector?.("[data-party-chat-list]");
      if (!list) return;
      list.innerHTML = partyChatListMarkup(PartyRepository.getMessages(), "panel");
    },

    openPartyDialog() {
      if (!this.partyState() && !this.partyAvailability) {
        this.partyDialogMessage = t(
          "party_unavailable",
          {},
          "Watch parties aren't available right now."
        );
      }
      this.partyDialogVisible = true;
      this.setControlsVisible?.(true, { focus: false });
      this.bindPartyChatEnter();
      if (this.partyUsesPanel()) {
        // The party lives inside the More panel; Back returns to its other rows.
        this.partyPanelVisible = true;
        this.moreActionsVisible = true;
        this.moreChaptersVisible = false;
        this.playbackInfoVisible = false;
        this.renderCompactBrowserMorePanel();
        this.updateModalBackdrop?.();
        return;
      }
      this.renderPartyDialog();
      this.updateModalBackdrop?.();
    },

    closePartyDialog() {
      this.partyDialogVisible = false;
      if (this.partyUsesPanel()) {
        this.partyPanelVisible = false;
        this.renderCompactBrowserMorePanel();
        this.updateModalBackdrop?.();
        this.resetControlsAutoHide?.();
        return;
      }
      const dialog = this.uiRefs?.partyDialog;
      if (dialog) {
        dialog.classList.add("hidden");
        dialog.innerHTML = "";
      }
      this.updateModalBackdrop?.();
      this.resetControlsAutoHide?.();
    },

    async handlePartyAction(action, target) {
      if (!action) return;
      if (action === "close") {
        this.closePartyDialog();
        return;
      }
      if (action === "create") {
        const media = this.partyMedia();
        if (!media) {
          this.partyDialogMessage = t(
            "party_error_network",
            {},
            "Couldn't reach the watch party. Check your connection."
          );
          this.renderPartyDialog();
          return;
        }
        this.partyDialogMessage = "";
        this.renderPartyDialog();
        const error = await PartyRepository.create(media);
        if (error) this.partyDialogMessage = partyErrorLabel(error);
        else {
          const party = this.partyState();
          this.partyToast(t("party_joined_title", {}, "You're in"));
          if (party?.sharing) this.partyShareCurrentStream();
        }
        this.renderPartyDialog();
        return;
      }
      if (action === "join") {
        const input = this.partyUiElement()?.querySelector("[data-party-code-input]");
        const code = normalizePartyCode(input?.value || "");
        if (!isValidPartyCode(code)) {
          this.partyDialogMessage = t(
            "party_error_not_found",
            {},
            "No watch party found with that code."
          );
          this.renderPartyDialog();
          return;
        }
        this.partyDialogMessage = "";
        this.renderPartyDialog();
        const error = await PartyRepository.join(code);
        if (error) this.partyDialogMessage = partyErrorLabel(error);
        else {
          this.partyToast(t("party_joined_title", {}, "You're in"));
          // The party state arrives through the repository subscription; treat the
          // join as a fresh bind so the next tick adopts the host position once the
          // first frame renders (upstream: startPartySync + partyResumePositionMs).
          this.partySync = this.createPartySyncState();
          this.partyTick();
        }
        this.renderPartyDialog();
        return;
      }
      if (action === "leave") {
        await PartyRepository.leave();
        this.closePartyDialog();
        return;
      }
      if (action === "end") {
        // Upstream asks before disconnecting everyone (party_end_title/message).
        const accepted = await openPartyConfirm({
          title: t("party_end_title", {}, "End the watch party?"),
          message: t("party_end_message", {}, "Everyone will be disconnected from the party."),
          confirmLabel: t("party_end", {}, "End for everyone"),
          danger: true
        });
        if (!accepted) return;
        await PartyRepository.end();
        this.closePartyDialog();
        return;
      }
      if (action === "hostOnly") {
        const party = this.partyState();
        await PartyRepository.setHostOnly(!party?.hostOnly);
        this.renderPartyDialog();
        return;
      }
      if (action === "sharing") {
        const party = this.partyState();
        PartyRepository.setSharing(!party?.sharing);
        if (!party?.sharing) this.partyShareCurrentStream();
        this.renderPartyDialog();
        return;
      }
      if (action === "partyTab") {
        this.partyPanelTab = target?.dataset?.partyTab === "chat" ? "chat" : "party";
        this.renderPartyDialog();
        return;
      }
      if (action === "chatSend") {
        await this.sendPartyChat();
        return;
      }
      if (action === "chatRetry") {
        await this.retryPartyChat(target?.dataset?.clientId);
        return;
      }
      if (action === "useStream") {
        this.playPartySharedStream();
        return;
      }
      if (action === "shareNow") {
        this.partyShareCurrentStream();
        return;
      }
      if (action === "copyCode") {
        const party = this.partyState();
        if (!party) return;
        try {
          await navigator.clipboard?.writeText(formatPartyCode(party.code));
          this.partyToast(
            t("party_code_label", {}, "Party code") + " " + formatPartyCode(party.code)
          );
        } catch {
          this.partyToast(formatPartyCode(party.code));
        }
        return;
      }
      if (action === "copyLink") {
        const party = this.partyState();
        if (!party) return;
        const link = partyWebJoinLink(party.code);
        try {
          await navigator.clipboard?.writeText(link);
          this.partyToast(t("party_link_copied", {}, "Invite link copied"));
        } catch {
          this.partyToast(link);
        }
        return;
      }
      if (action === "catchUp") {
        this.catchUpParty();
        return;
      }
      if (action === "removeMember") {
        const memberId = String(target?.dataset?.memberId || "");
        if (!memberId) return;
        const member = partyMember(this.partyState(), memberId);
        const accepted = await openPartyConfirm({
          title: t("party_remove_title", [member?.display_name || "Nuvio"], "Remove %1$s?"),
          message: t("party_remove_message", {}, "They won't be able to join this party again."),
          confirmLabel: t("party_remove", {}, "Remove"),
          danger: true
        });
        if (!accepted) return;
        await PartyRepository.removeMember(memberId);
        this.renderPartyDialog();
      }
    },

    partyShareCurrentStream() {
      const party = this.partyState();
      if (!party || !isPartyHost(party)) return;
      const stream = this.partyCurrentStream();
      if (!stream) {
        this.partyToast(t("party_share_unavailable", {}, "This stream can't be shared."));
        return;
      }
      PartyRepository.shareStream(stream);
    },

    partyOnBuffering() {
      this.partySetStatus?.(PartyMemberStatus.Buffering);
    },

    partyOnReady() {
      this.partySetStatus?.(PartyMemberStatus.Ready);
    },

    partyOnLoading() {
      this.partySetStatus?.(PartyMemberStatus.Loading);
    },

    partySetStatus(status) {
      const party = this.partyState();
      if (!party) return;
      PartyRepository.setLocalStatus(status, party.mediaKey);
    },
    partyToast(message) {
      if (!message) return;
      this.showAspectToast?.(message, { durationMs: PARTY_TOAST_MS });
    },

    /** Status pill over the player (Android PartyStatusPill). */
    renderPartyPill() {
      const pill = this.uiRefs?.partyPill;
      if (!pill) return;
      const party = this.partyState();
      if (!party) {
        pill.classList.add("hidden");
        pill.dataset.signature = "";
        return;
      }
      const playback = PartyRepository.getPlayback();
      const waitingNames =
        playback?.paused && playback?.waiting
          ? PartySync.waitingMemberIds(party, new Set())
              .filter((id) => id !== party.memberId)
              .map((id) => partyMember(party, id)?.display_name)
              .filter(Boolean)
          : [];
      const pausedBehind = Boolean(this.partyBehind) && Boolean(this.paused);
      let behindMs = null;
      if (this.partyBehind && playback) {
        const expected = PartySync.expectedPositionMs(
          playback,
          partyClockNow(PartyRepository),
          this.partyDurationMs()
        );
        const local = this.partyPositionMs();
        if (local != null) behindMs = Math.max(0, expected - local);
      }
      const message = partyPillMessage({
        connected: party.connected !== false,
        waitingNames,
        waiting: Boolean(playback?.waiting) && !waitingNames.length,
        pausedBehind,
        behindMs: pausedBehind ? null : behindMs
      });
      const urgent = !party.connected || waitingNames.length > 0 || pausedBehind;
      const visible =
        Boolean(message) &&
        (Boolean(this.controlsVisible) || urgent) &&
        !this.partyPanelVisible &&
        !this.partyDialogVisible &&
        !this.isStartupErrorVisible?.();
      const signature = JSON.stringify([visible, message, Boolean(behindMs != null)]);
      if (pill.dataset.signature === signature) return;
      pill.dataset.signature = signature;
      pill.classList.toggle("hidden", !visible);
      pill.innerHTML = visible
        ? partyPillMarkup({ message, catchUp: behindMs != null && this.partyBehind })
        : "";
    },

    catchUpParty() {
      this.partyBehind = false;
      const sync = this.partySync || (this.partySync = this.createPartySyncState());
      // Force the next tick to re-apply the party position even when the identity
      // has not changed (the member re-joined without publishing anything).
      sync.lastSeq = null;
      this.partyToast(t("party_caught_up", {}, "Back in sync with the party"));
      this.partyTick();
    },

    onPartyEvent(event) {
      const type = event?.type;
      if (!type) return;
      if (type === PartyEventType.MemberJoined) {
        this.partyToast(
          t(
            "party_member_joined",
            [event.name || partyMember(this.partyState(), event.memberId)?.display_name || ""],
            "Someone joined the watch party"
          )
        );
      } else if (type === PartyEventType.MemberLeft) {
        this.partyToast(t("party_member_left", [event.name || ""], "Someone left the watch party"));
      } else if (type === PartyEventType.ControlChanged) {
        this.partyToast(
          event.hostOnly
            ? t("party_control_host_only", {}, "Only the host can control playback now")
            : t("party_control_everyone", {}, "Everyone can control playback now")
        );
      } else if (type === PartyEventType.MediaChanged) {
        this.partyToast(
          t("party_media_changed", [event.media?.title || ""], "The party changed media")
        );
        this.onPartyMediaChanged(event.media);
      } else if (type === PartyEventType.Ended) {
        this.partyToast(t("party_ended", {}, "The watch party has ended"));
        this.closePartyDialog();
      } else if (type === PartyEventType.Removed) {
        this.partyToast(t("party_removed", {}, "You were removed from the watch party"));
        this.closePartyDialog();
      }
      if (this.partyDialogVisible) this.renderPartyDialog();
    },

    maybeFollowPartyMedia() {
      const party = this.partyState();
      if (!party || isPartyHost(party) || this.partyFollowNavigating) return false;
      const localKey = mediaKeyOf(this.partyMedia());
      if (localKey === party.mediaKey) return false;
      const shared = this.partySharedStream;
      if (shared && shared.media_key === party.mediaKey) {
        this.partyFollowNavigating = true;
        const playback = PartyRepository.getPlayback();
        const resumePositionMs = playback
          ? PartySync.expectedPositionMs(playback, partyClockNow(PartyRepository), 0)
          : 0;
        void openPartyMedia(party.media, shared, resumePositionMs);
        return true;
      }
      return false;
    },

    playPartySharedStream() {
      const party = this.partyState();
      const shared = this.partySharedStream;
      if (!party || !shared || shared.media_key !== party.mediaKey) return false;
      const entry = partyStreamToEntry(shared);
      if (!this.streamCandidates?.some((candidate) => candidate.url === entry.url)) {
        this.streamCandidates?.push(entry);
      }
      this.closePartyDialog();
      this.partyBehind = false;
      this.partySuppressPublishUntil = Date.now() + 4000;
      // Treated as a fresh join: the next tick applies the party position once the
      // new source renders instead of keeping the local 0.
      this.partySync = this.createPartySyncState();
      const sharedPlayback = PartyRepository.getPlayback();
      if (sharedPlayback) {
        const resume = PartySync.expectedPositionMs(
          sharedPlayback,
          partyClockNow(PartyRepository),
          this.partyDurationMs()
        );
        if (resume > 0) {
          this.pendingPlaybackRestore = {
            timeSeconds: resume / 1000,
            paused: false,
            attempts: 0,
            lastAttemptAt: 0
          };
        }
      }
      void this.playStreamCandidate?.(entry);
      return true;
    },
    onPartyMediaChanged(media) {
      const party = this.partyState();
      if (!party || !media) return;
      const localKey = mediaKeyOf(this.partyMedia());
      if (localKey === party.mediaKey) return;
      if (isPartyHost(party)) return;
      if (this.maybeFollowPartyMedia()) return;
      this.partyToast(t("party_now_watching", [media.title || ""], "The party changed media"));
    },

    partyOnPlaybackRestored() {
      // Force the next tick to consume the party identity again so the restore seek
      // cannot leave the member on an older position than the party.
      const sync = this.partySync;
      if (sync) sync.lastSeq = null;
    },

    /**
     * The browser refused play() in the middle of playback (party resume, tab
     * restored). Keep the intent honest, show the play affordance, and suppress
     * publishing: a blocked engine must not drag the party into a pause.
     */
    partyOnAutoplayBlocked() {
      const now = Date.now();
      if (this.partyAutoplayBlocked && now - this.partyAutoplayBlockedAt < 2000) return;
      this.partyAutoplayBlocked = true;
      this.partyAutoplayBlockedAt = now;
      this.paused = true;
      this.schedulePauseOverlay?.();
      this.partyToast?.(
        t("party_play_blocked", {}, "Your browser blocked playback. Tap play to join the party.")
      );
    },

    partyOnPlayStarted() {
      this.partyAutoplayBlocked = false;
      this.partyAutoplayBlockedAt = 0;
    },

    schedulePartyApply() {
      if (this.partyApplyTickQueued) return;
      this.partyApplyTickQueued = true;
      const run = () => {
        this.partyApplyTickQueued = false;
        this.partyTick?.();
      };
      if (typeof queueMicrotask === "function") queueMicrotask(run);
      else Promise.resolve().then(run);
    },

    /**
     * Seeks are published when the user asks for them (partyUserSeekTarget), not from
     * the DOM `seeked` event: the engine reports that event for party-applied seeks
     * too, and publishing it moved the host every time a slow seek settled.
     */
    partyPublishSeek(positionMs) {
      if (!this.partySync?.lastSeq) return false;
      const target = Math.max(0, Math.round(Number(positionMs) || 0));
      const playback = PartyRepository.getPlayback();
      const rate = Number(playback?.rate ?? this.getPlaybackSpeed?.() ?? 1);
      PartyRepository.publishPlayback(Boolean(this.paused), target, rate);
      return true;
    },

    partyOnLocalEvent(type) {
      const party = this.partyState();
      if (!party || this.partyApplyingRemote) return;
      if (type !== "ratechange") return;
      if (!canControlParty(party)) return;
      if (!this.partySync?.lastSeq) return;
      if (!this.partyIsSynced(party)) return;
      if (this.partyBlockedForSync()) return;
      if (Date.now() < Number(this.partySuppressPublishUntil || 0)) return;
      if (this.partyNudgeRate != null) return;
      const playback = PartyRepository.getPlayback();
      // Upstream publishes the party's base rate: the drift nudge is local and an
      // applied remote rate is not a command.
      const rate = Number(playback?.rate ?? this.getPlaybackSpeed?.() ?? 1);
      const videoRate = Number(PlayerController.video?.playbackRate ?? rate);
      if (!Number.isFinite(videoRate) || Math.abs(videoRate - rate) <= 0.01) return;
      const positionMs = this.partyPositionMs();
      if (positionMs == null) return;
      const now = Date.now();
      if (now - Number(this.partyLastLocalPublishAt || 0) < 500) return;
      this.partyLastLocalPublishAt = now;
      PartyRepository.publishPlayback(Boolean(this.paused), positionMs, videoRate);
    },

    partyIsSynced(party = this.partyState()) {
      return Boolean(party) && party.mediaKey === mediaKeyOf(this.partyMedia());
    },

    /** A hidden tab or a failed player must not steer the party (upstream parity). */
    partyBlockedForSync() {
      if (this.isStartupErrorVisible?.()) return true;
      return typeof document !== "undefined" && document.visibilityState === "hidden";
    },

    /** Upstream partyBlocksControl: explains why a locked member cannot seek. */
    partyBlocksControl() {
      const party = this.partyState();
      if (!party || canControlParty(party) || !this.partyIsSynced(party)) return false;
      this.partyToast(t("party_host_only_note", {}, "Only the host can control playback"));
      return true;
    },

    /**
     * Applies the party rules to a user seek and returns the target to use, or null
     * when the seek must not happen (Android ownSeekTarget). Members that cannot
     * control playback may rewind out of the party, but not drag everyone else.
     */
    partyUserSeekTarget(targetMs) {
      const target = Number(targetMs);
      const party = this.partyState();
      if (!party || !Number.isFinite(target) || !this.partyIsSynced(party)) return targetMs;
      if (canControlParty(party)) {
        this.partyBehind = false;
        this.partyPublishSeek(target);
        return targetMs;
      }
      const playback = PartyRepository.getPlayback();
      if (!playback) return targetMs;
      const partyPosition = PartySync.expectedPositionMs(
        playback,
        partyClockNow(PartyRepository),
        this.partyDurationMs()
      );
      const seek = PartySync.ownSeek(target, partyPosition, Boolean(this.partyBehind));
      if (seek.type === OwnSeekType.Behind) {
        this.partyBehind = true;
        return seek.positionMs;
      }
      if (seek.type === OwnSeekType.CatchUp) {
        this.partyBehind = false;
        return null;
      }
      this.partyBlocksControl();
      return null;
    },

    playerPauseForParty() {
      try {
        PlayerController.pause();
      } catch {
        /* Player already stopping. */
      }
    },

    playerPlayForParty() {
      try {
        if (typeof PlayerController.resume === "function") void PlayerController.resume();
        else void PlayerController.play?.();
      } catch {
        /* Player already stopping. */
      }
    },

    createPartySyncState() {
      return {
        mismatchSince: null,
        lastSeek: null,
        lastCorrection: null,
        lastSeq: null,
        publishedInitial: false,
        wasRendered: false
      };
    },

    partyVideoPaused() {
      const video = PlayerController.video;
      return video ? Boolean(video.paused) : Boolean(this.paused);
    },

    partyPositionMs() {
      const seconds = Number(this.getPlaybackCurrentSeconds?.() || 0);
      return Number.isFinite(seconds) ? Math.max(0, Math.round(seconds * 1000)) : null;
    },

    partyDurationMs() {
      const seconds = Number(this.getPlaybackDurationSeconds?.() || 0);
      return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
    },

    applyPartyPaused(paused) {
      // Startup owns the first play (a redundant resume during startup is what turns
      // into a stream error on some engines).
      if (this.loadingVisible) return;
      const video = PlayerController.video;
      const enginePaused = video ? Boolean(video.paused) : null;
      const intentMatches = Boolean(this.paused) === Boolean(paused);
      const engineMatches = enginePaused == null || (paused ? enginePaused : !enginePaused);
      // Intent alone is not enough: after an autoplay block the engine is paused while
      // the intent says playing, so every later resume was silently ignored.
      if (intentMatches && engineMatches) return;
      if (paused) {
        this.playerPauseForParty?.();
        this.paused = true;
        this.partyAutoplayBlocked = false;
        this.schedulePauseOverlay?.();
      } else {
        const now = Date.now();
        if (now - Number(this.partyLastResumeAttemptAt || 0) < 1200) return;
        this.partyLastResumeAttemptAt = now;
        this.playerPlayForParty?.();
        this.paused = false;
        this.dismissPauseOverlay?.();
      }
      this.updateMediaSessionPlaybackState?.();
      this.renderControlButtons?.();
    },

    applyPartyRate(rate) {
      const target = Number(rate);
      if (!Number.isFinite(target) || target <= 0) return;
      if (Math.abs(Number(this.getPlaybackSpeed?.() || 1) - target) <= 0.01) return;
      void this.applyPlaybackSpeed?.(target);
    },

    clearPartyNudge(playback = PartyRepository.getPlayback()) {
      if (this.partyNudgeRate == null) return;
      this.partyNudgeRate = null;
      this.applyPartyRate(Number(playback?.rate || 1));
    },

    partySeekTo(positionMs) {
      const target = Number(positionMs);
      if (!Number.isFinite(target)) return false;
      const duration = this.partyDurationMs();
      // Without a duration the seek target is unreliable; leave the player alone
      // instead of seeking a live/unknown stream to an arbitrary position.
      if (!(duration > 0)) return false;
      const clamped = Math.max(0, Math.min(target, Math.max(0, duration - 3000)));
      this.partyApplyingRemote = true;
      if (this.partyApplyTimer) clearTimeout(this.partyApplyTimer);
      this.partyApplyTimer = setTimeout(() => {
        this.partyApplyingRemote = false;
        this.partyApplyTimer = null;
      }, APPLY_GRACE_MS);
      this.partyLastSeekAt = Date.now();
      return Boolean(
        this.seekPlaybackSeconds?.(Math.max(0, clamped) / 1000, {
          preserveSkipIntroSuppression: true,
          ignorePartyLock: true
        })
      );
    },

    partyTick() {
      this.renderPartyPill?.();
      const party = this.partyState();
      if (!party) return;
      const key = mediaKeyOf(this.partyMedia());

      // Host-side party duties: media change and live stream sharing.
      if (isPartyHost(party)) {
        if (key && key !== party.mediaKey) {
          const now = Date.now();
          if (now - Number(this.partyMediaPublishAt || 0) > 2000) {
            this.partyMediaPublishAt = now;
            void PartyRepository.publishMedia(this.partyMedia(), 0);
          }
        }
        if (party.sharing) {
          const shared = this.partySharedStream;
          const stream = this.partyCurrentStream();
          const changed =
            stream &&
            (!shared || shared.url !== stream.url || shared.media_key !== stream.media_key);
          if (changed) {
            const now = Date.now();
            if (now - Number(this.partyShareAt || 0) > 2000) {
              this.partyShareAt = now;
              PartyRepository.shareStream(stream);
            }
          }
        }
      }

      const sync = this.partySync || (this.partySync = this.createPartySyncState());
      const rendered = Boolean(this.hasPresentedPlaybackFrame);
      if (rendered && !sync.wasRendered) sync.lastSeq = null;
      sync.wasRendered = rendered;
      if (!rendered) return;

      // A hidden tab (throttled timers) or a failed player must not steer the party:
      // report Browsing and stop correcting until the first frame is back.
      if (this.partyBlockedForSync()) {
        sync.wasBlocked = true;
        this.clearPartyNudge();
        this.partySetStatus?.(PartyMemberStatus.Browsing);
        return;
      }
      if (sync.wasBlocked) {
        sync.wasBlocked = false;
        sync.lastSeq = null;
      }
      const positionMs = this.partyPositionMs();
      if (party.mediaKey !== key || positionMs == null) {
        this.clearPartyNudge();
        return;
      }
      const durationMs = this.partyDurationMs();
      const playback = PartyRepository.getPlayback();
      if (!playback) {
        // Nuvio only publishes the initial state from the host, and only once the
        // first frame is actually on screen. Guests wait for it.
        if (isPartyHost(party) && !sync.publishedInitial) {
          sync.publishedInitial = true;
          PartyRepository.publishPlayback(
            Boolean(this.paused),
            positionMs,
            Number(this.getPlaybackSpeed?.() || 1)
          );
        }
        return;
      }
      sync.publishedInitial = true;

      // A member who rewound out of the party is not dragged back (Android/upstream
      // setPartyBehind): they rejoin once they are inside the rejoin gap.
      if (this.partyBehind) {
        this.clearPartyNudge(playback);
        sync.mismatchSince = null;
        const gap =
          PartySync.expectedPositionMs(playback, partyClockNow(PartyRepository), durationMs) -
          positionMs;
        if (PartySync.shouldRejoin(gap, !this.paused)) {
          this.partyBehind = false;
          sync.lastSeq = null;
        } else {
          return;
        }
      }

      const expected = PartySync.expectedPositionMs(
        playback,
        partyClockNow(PartyRepository),
        durationMs
      );
      const identity = `${playback.seq}|${playback.member_id ?? ""}`;
      if (identity !== sync.lastSeq) {
        const forced = sync.lastSeq == null;
        const own = playback.member_id === party.memberId && !forced;
        const needsSeek = (!own || playback.paused) && Math.abs(positionMs - expected) > 500;
        sync.lastSeq = identity;
        sync.mismatchSince = null;
        this.applyPartyPaused(playback.paused);
        if (needsSeek) this.partySeekTo(expected);
        sync.lastSeek = Date.now();
        this.applyPartyRate(playback.rate);
        return;
      }

      const loading = Boolean(this.bufferingActive || this.loadingVisible || this.seekLoading);
      if (loading) {
        sync.mismatchSince = null;
        return;
      }

      // Playback intent, not video.paused: buffering/autoplay transitions must not
      // look like a user pause and get published to the whole party.
      const playing = !this.paused;
      if (this.partyAutoplayBlocked) {
        // The browser paused us, not a member: never publish that as a party command.
        sync.mismatchSince = null;
        return;
      }
      if (playing === Boolean(playback.paused)) {
        // A play/pause that did not come from the party controls. Nuvio gives it a
        // short grace, then publishes it when this member may control playback.
        if (sync.mismatchSince == null) sync.mismatchSince = Date.now();
        if (Date.now() - sync.mismatchSince > 1200) {
          sync.mismatchSince = null;
          if (canControlParty(party)) {
            PartyRepository.publishPlayback(!playing, positionMs, playback.rate);
          } else if (playing) {
            this.applyPartyPaused(playback.paused);
          }
        }
        return;
      }
      sync.mismatchSince = null;

      const now = Date.now();
      if (sync.lastSeek && now - sync.lastSeek < 2500) return;
      if (sync.lastCorrection && now - sync.lastCorrection < 500) return;
      sync.lastCorrection = now;

      const correction = PartySync.correction(
        positionMs,
        expected,
        playback,
        this.partyNudgeRate != null
      );
      if (correction.type === PartyCorrectionType.Seek) {
        this.clearPartyNudge(playback);
        this.partySeekTo(correction.positionMs);
        sync.lastSeek = now;
      } else if (correction.type === PartyCorrectionType.Nudge) {
        this.partyNudgeRate = correction.rate;
        const video = PlayerController.video;
        if (video) video.playbackRate = correction.rate;
      } else {
        this.clearPartyNudge(playback);
      }
    },

    renderPartyDialog() {
      // Keep the chat input alive while the member types: playback updates re-render
      // the panel often, and a full rebuild would move the caret away.
      if (this.partyChatInputFocused()) {
        this.refreshPartyChatList();
        return;
      }
      const liveChatInput = this.partyUiElement?.()?.querySelector?.("[data-party-chat-input]");
      if (liveChatInput) this.partyChatDraft = String(liveChatInput.value || "");
      if (this.partyUsesPanel()) {
        this.renderCompactBrowserMorePanel();
        return;
      }
      const dialog = this.uiRefs?.partyDialog;
      if (!dialog) return;
      dialog.classList.toggle("hidden", !this.partyDialogVisible);
      if (!this.partyDialogVisible) {
        dialog.innerHTML = "";
        return;
      }
      dialog.innerHTML = this.partyDialogMarkup();
      this.renderPartyQr(dialog);
    },

    partyDialogMarkup() {
      const title = t("party_title", {}, "Watch party");
      const header = `<div class="player-dialog-title">${escapeHtml(title)}</div><button type="button" class="player-dialog-close player-control-btn" data-party-action="close" aria-label="${escapeAttribute(t("common_close", {}, "Close"))}">×</button>`;
      return header + this.partyPanelMarkup();
    },

    partyPanelMarkup() {
      const party = this.partyState();
      const message = this.partyDialogMessage
        ? `<div class="player-party-message">${escapeHtml(this.partyDialogMessage)}</div>`
        : "";
      if (!party) {
        const available = this.partyAvailability;
        const unavailable = available
          ? ""
          : `<div class="player-party-message">${escapeHtml(t("party_unavailable", {}, "Watch parties aren't available right now."))}</div>`;
        return `${unavailable}${message}<div class="player-party-body player-party-panel">
          <button type="button" class="player-party-btn is-primary is-block player-control-btn" data-party-action="create">${escapeHtml(t("party_start_action", {}, "Start watch party"))}</button>
          <div class="player-party-hint">${escapeHtml(t("party_start_description", {}, "Invite your friends. Everyone plays from their own sources and stays in sync."))}</div>
        </div>`;
      }
      const self = party.memberId;
      const host = isPartyHost(party);
      const hostName = partyMember(party, party.hostMemberId)?.display_name || "";
      const seats = t(
        "party_seats",
        [party.members.length, party.maxMembers || party.members.length],
        `${party.members.length} of ${party.maxMembers || party.members.length} seats`
      );
      const members = party.members
        .map((member) => {
          const presence = party.presence?.[member.id];
          const status = presence?.status || PartyMemberStatus.Browsing;
          const isYou = member.id === self;
          const isHost = member.id === party.hostMemberId;
          const name = memberName(member);
          const initial =
            String(name || "?")
              .trim()
              .charAt(0)
              .toUpperCase() || "?";
          const avatarUrl = /^https:\/\//i.test(String(member.avatar_url || ""))
            ? String(member.avatar_url)
            : "";
          const avatar = avatarUrl
            ? `<img class="player-party-avatar${isHost ? " is-host" : ""}" src="${escapeAttribute(avatarUrl)}" alt="" loading="lazy" />`
            : `<span class="player-party-avatar${isHost ? " is-host" : ""}" aria-hidden="true">${escapeHtml(initial)}</span>`;
          return `<div class="player-party-member${isHost ? " is-host" : ""}">
            ${avatar}
            <div class="player-party-member-who">
              ${isHost ? `<span class="player-party-member-tag">${escapeHtml(t("party_host", {}, "Host"))}</span>` : ""}
              <span class="player-party-member-name">${escapeHtml(name)}${isYou ? ` <span class="player-party-member-you">(${escapeHtml(t("party_you", {}, "You"))})</span>` : ""}</span>
              <span class="player-party-member-status">${escapeHtml(partyStatusLabel(status))}</span>
            </div>
            ${host && !isYou ? `<button type="button" class="player-party-remove player-control-btn" data-party-action="removeMember" data-member-id="${escapeAttribute(member.id)}">${escapeHtml(t("party_remove", {}, "Remove"))}</button>` : ""}
          </div>`;
        })
        .join("");
      const shared = this.partySharedStream;
      const sharedForParty = Boolean(shared && shared.media_key === party.mediaKey);
      const tab = this.partyPanelTab === "chat" ? "chat" : "party";
      const tabButton = (id, label) =>
        `<button type="button" class="player-party-tab${tab === id ? " is-active" : ""}" role="tab" aria-selected="${tab === id}" data-party-action="partyTab" data-party-tab="${id}">${escapeHtml(label)}</button>`;
      const settings = host
        ? `<div class="player-party-settings">
            <button type="button" class="player-party-setting player-control-btn" role="switch" aria-checked="${party.hostOnly}" data-party-action="hostOnly">
              <span class="player-party-setting-label">${escapeHtml(t("party_host_only_title", {}, "Only I can control playback"))}</span>
              <span class="settings-toggle-pill${party.hostOnly ? " is-checked" : ""}" aria-hidden="true"><span class="settings-toggle-thumb"></span></span>
            </button>
            <button type="button" class="player-party-setting player-control-btn" role="switch" aria-checked="${party.sharing}" data-party-action="sharing">
              <span class="player-party-setting-label">${escapeHtml(t("party_share_title", {}, "Share my stream"))}</span>
              <span class="settings-toggle-pill${party.sharing ? " is-checked" : ""}" aria-hidden="true"><span class="settings-toggle-thumb"></span></span>
            </button>
          </div>`
        : "";
      return `<div class="player-party-body player-party-panel is-tabbed">
        <div class="player-party-tabs" role="tablist" aria-label="${escapeAttribute(t("party_title", {}, "Watch party"))}">
          ${tabButton("party", t("party_tab_party", {}, "Party"))}
          ${tabButton("chat", t("party_tab_chat", {}, "Chat"))}
        </div>
        <div class="player-party-tabpanel is-party${tab === "party" ? "" : " is-hidden"}" data-party-tabpanel="party">
          <div class="player-party-invite-card">
            <canvas class="player-party-qr" data-party-qr aria-label="${escapeAttribute(t("party_invite_qr", {}, "Watch party invite QR code"))}"></canvas>
            <span class="player-party-hint">${escapeHtml(t("party_invite_scan", {}, "Scan with the Nuvio app to join"))}</span>
            <div class="player-party-code-block">
              <span class="player-party-code-label">${escapeHtml(t("party_code_label", {}, "Party code"))}</span>
              <span class="player-party-code">${escapeHtml(formatPartyCode(party.code))}</span>
            </div>
            <div class="player-party-invite-actions">
              <button type="button" class="player-party-btn is-primary player-control-btn" data-party-action="copyCode">${escapeHtml(t("party_copy_code", {}, "Copy code"))}</button>
              <button type="button" class="player-party-btn is-secondary player-control-btn" data-party-action="copyLink">${escapeHtml(t("party_copy_link", {}, "Copy link"))}</button>
            </div>
            <span class="player-party-hint player-party-hint-sub">${escapeHtml(t("party_web_join_hint", {}, "On NuvioWeb, enter the code above."))}</span>
          </div>
          ${message}
          <div class="player-party-seats">${escapeHtml(seats)}</div>
          <div class="player-party-members">${members}</div>
          ${settings}
          ${
            !host && sharedForParty
              ? `<div class="player-party-shared-card">
                  <span class="player-party-shared-text">${escapeHtml(t("party_shared_by", [hostName], "Shared by %1$s"))}</span>
                  <button type="button" class="player-party-btn is-primary player-control-btn" data-party-action="useStream">${escapeHtml(t("party_watch_with_party", {}, "Watch with the party"))}</button>
                </div>`
              : ""
          }
          <div class="player-party-actions is-stacked">
            <button type="button" class="player-party-btn is-secondary is-block player-control-btn" data-party-action="leave">${escapeHtml(t("party_leave", {}, "Leave party"))}</button>
            ${
              host
                ? `<button type="button" class="player-party-btn is-danger is-block player-control-btn" data-party-action="end">${escapeHtml(t("party_end", {}, "End for everyone"))}</button>`
                : ""
            }
          </div>
        </div>
        <div class="player-party-tabpanel is-chat${tab === "chat" ? "" : " is-hidden"}" data-party-tabpanel="chat">
          <div class="party-chat-list is-compact is-scrollable" data-party-chat-list>${partyChatListMarkup(PartyRepository.getMessages(), "panel")}</div>
          ${partyChatComposeMarkup({ draft: this.partyChatDraft || "", mode: "panel" })}
        </div>
      </div>`;
    },

    renderPartyQr(dialog) {
      const canvas = dialog.querySelector("[data-party-qr]");
      const party = this.partyState();
      if (!canvas || !party) return;
      const inviteLink = String(party.inviteLink || "").trim();
      if (!inviteLink) {
        canvas.hidden = true;
        return;
      }
      try {
        QrCodeGenerator.generate(canvas, inviteLink, 320);
        canvas.hidden = false;
      } catch {
        canvas.hidden = true;
      }
    }
  };
}
