// Watch party route (Android PartyScreen / NuvioTVSmart partyScreen): join with a
// code, the overview, member list, host settings and party actions. The player
// panel stays the in-player entry point; this route is what Settings, the
// integration hub and the invite link open, and it works while nothing plays.
import { ScreenUtils } from "../../navigation/screen.js";
import { Router } from "../../navigation/router.js";
import { PartyRepository } from "../../../core/party/partyRepository.js";
import { PartySync } from "../../../core/party/partySync.js";
import {
  formatPartyCode,
  isPartyHost,
  isValidPartyCode,
  normalizePartyCode
} from "../../../core/party/partyModels.js";
import { openPartyConfirm } from "../../components/partyConfirm.js";
import { QrCodeGenerator } from "../../../core/qr/qrCodeGenerator.js";
import { openPartyMedia } from "./partyNavigation.js";
import { partyWebJoinLink } from "./partyLinks.js";
import {
  escapeAttribute,
  escapeHtml,
  partyChatListMarkup,
  partyErrorText,
  partyScreenContent,
  t
} from "./partyScreenContent.js";

function copyText(value) {
  return navigator.clipboard.writeText(value);
}

export const PartyScreen = {
  async mount(params = {}) {
    this.container = document.getElementById("watchParty");
    if (!this.container) return;
    // A remount of the same route must not stack subscriptions or listeners.
    this.unsubscribers?.forEach((unsubscribe) => unsubscribe?.());
    this.unsubscribers = [];
    ScreenUtils.show(this.container);
    this.draftCode = normalizePartyCode(String(params?.code || ""));
    this.message = "";
    this.chatDraft = "";
    this.activeTab = "party";
    this.actionMap = new Map();
    if (!this.handleClickBound) {
      this.handleClickBound = (event) => this.handleClick(event);
      this.container.addEventListener("click", this.handleClickBound);
    }
    if (!this.handleInputBound) {
      this.handleInputBound = (event) => {
        const slot = event.target?.closest?.("[data-party-code-slot]");
        if (slot) {
          const clean = String(slot.value || "")
            .replace(/[^a-zA-Z0-9]/g, "")
            .toUpperCase()
            .slice(0, 1);
          slot.value = clean;
          const slots = Array.from(
            this.container?.querySelectorAll("[data-party-code-slot]") || []
          );
          const index = slots.indexOf(slot);
          if (clean && index >= 0 && index < slots.length - 1) slots[index + 1].focus();
          this.draftCode = slots.map((node) => node.value || "").join("");
        }
        const chatInput = event.target?.closest?.("[data-party-chat-input]");
        if (chatInput) this.chatDraft = String(chatInput.value || "");
      };
      this.container.addEventListener("input", this.handleInputBound);
    }
    if (!this.handleKeydownBound) {
      this.handleKeydownBound = (event) => this.handlePartyKeydown(event);
      this.container.addEventListener("keydown", this.handleKeydownBound);
    }
    if (!this.handlePasteBound) {
      this.handlePasteBound = (event) => this.handlePartyPaste(event);
      this.container.addEventListener("paste", this.handlePasteBound);
    }
    this.unsubscribers = [
      PartyRepository.subscribeState(() => this.render()),
      PartyRepository.subscribeAvailable(() => this.render()),
      PartyRepository.subscribeSharedStream(() => this.render()),
      PartyRepository.subscribeMessages(() => this.refreshChat())
    ];
    await PartyRepository.refreshAvailability().catch(() => {});
    if (PartyRepository.getState().party) void PartyRepository.refresh().catch(() => {});
    if (PartyRepository.getState().party) void PartyRepository.loadMessages().catch(() => {});
    await this.render();
  },

  cleanup() {
    this.unsubscribers?.forEach((unsubscribe) => unsubscribe?.());
    this.unsubscribers = [];
    if (this.container && this.handleClickBound) {
      this.container.removeEventListener("click", this.handleClickBound);
    }
    if (this.container && this.handleInputBound) {
      this.container.removeEventListener("input", this.handleInputBound);
    }
    if (this.container && this.handleKeydownBound) {
      this.container.removeEventListener("keydown", this.handleKeydownBound);
    }
    if (this.container && this.handlePasteBound) {
      this.container.removeEventListener("paste", this.handlePasteBound);
    }
    this.handleClickBound = null;
    this.handleInputBound = null;
    this.handleKeydownBound = null;
    this.handlePasteBound = null;
    this.actionMap = new Map();
    ScreenUtils.hide(this.container);
  },

  getParty() {
    return PartyRepository.getState().party;
  },

  async render() {
    if (!this.container) return;
    const liveChatInput = this.container.querySelector("[data-party-chat-input]");
    if (liveChatInput) this.chatDraft = String(liveChatInput.value || "");
    const party = this.getParty();
    this.actionMap = new Map();
    this.actionMap.set("party:back", () => Router.back());
    if (party) {
      const host = isPartyHost(party);
      this.actionMap.set("party:tabParty", () => this.selectTab("party"));
      this.actionMap.set("party:tabChat", () => this.selectTab("chat"));
      this.actionMap.set("party:openPlayer", () => this.openPlayer());
      this.actionMap.set("party:useStream", () => this.openPlayer());
      this.actionMap.set("party:leave", () => this.leave());
      this.actionMap.set("party:copyCode", () =>
        this.copy(formatPartyCode(party.code), "party_code_copied")
      );
      this.actionMap.set("party:copyLink", () => this.copyLink(party));
      this.actionMap.set("party:chatSend", () => this.sendChat());
      for (const message of PartyRepository.getMessages()) {
        if (message.failed) {
          this.actionMap.set(`party:chatRetry:${message.client_id}`, () =>
            this.retryChat(message.client_id)
          );
        }
      }
      if (host) {
        this.actionMap.set("party:hostOnly", () => this.setHostOnly());
        this.actionMap.set("party:sharing", () => this.setSharing());
        this.actionMap.set("party:end", () => this.end());
      }
      for (const member of party.members) {
        if (member.id === party.memberId) continue;
        this.actionMap.set(`party:remove:${member.id}`, () => this.removeMember(member));
      }
    } else {
      this.actionMap.set("party:join", () => this.join());
    }
    const body = partyScreenContent({
      party,
      available: PartyRepository.isAvailable(),
      shared: PartyRepository.getSharedStream(),
      draftCode: this.draftCode,
      message: this.message,
      messages: PartyRepository.getMessages(),
      chatDraft: this.chatDraft,
      activeTab: this.activeTab
    });
    this.container.innerHTML = `
      <div class="party-screen">
        <header class="party-screen-header">
          <button type="button" class="party-screen-back" data-focus-key="party:back" aria-label="${escapeAttribute(t("common.back", [], "Back"))}">‹</button>
          <h1>${escapeHtml(t("party_title", [], "Watch party"))}</h1>
          <span class="party-screen-status${party ? " is-active" : ""}">${escapeHtml(party ? t("party_in_party", [], "In a party") : t("party_not_in_party", [], "Not in a party"))}</span>
        </header>
        <div class="party-screen-content">${body}</div>
      </div>`;
    this.renderPartyQr();
    ScreenUtils.indexFocusables(this.container);
  },

  handleClick(event) {
    const target = event?.target?.closest?.("[data-focus-key]");
    if (!target || !this.container?.contains?.(target)) return;
    const action = this.actionMap.get(target.dataset.focusKey);
    if (!action) return;
    event.preventDefault?.();
    void action();
  },

  async sendChat() {
    const party = this.getParty();
    if (!party) return;
    const input = this.container?.querySelector("[data-party-chat-input]");
    const text = String(input?.value ?? this.chatDraft ?? "");
    if (!text.trim()) return;
    this.chatDraft = "";
    if (input) input.value = "";
    const error = await PartyRepository.sendMessage(text);
    if (error) {
      this.message = partyErrorText(error);
      await this.render();
      return;
    }
    this.refreshChat();
  },

  async retryChat(clientId) {
    const error = await PartyRepository.retryMessage(clientId);
    if (error) this.message = partyErrorText(error);
    this.refreshChat();
  },

  refreshChat() {
    const list = this.container?.querySelector("[data-party-chat-list]");
    if (!list) return;
    list.innerHTML = partyChatListMarkup(PartyRepository.getMessages(), "route");
    ScreenUtils.indexFocusables?.(this.container);
  },

  async selectTab(tab) {
    this.activeTab = tab === "chat" ? "chat" : "party";
    await this.render();
  },

  handlePartyKeydown(event) {
    const slot = event.target?.closest?.("[data-party-code-slot]");
    if (slot) {
      const slots = Array.from(this.container?.querySelectorAll("[data-party-code-slot]") || []);
      const index = slots.indexOf(slot);
      if (event.key === "Backspace" && !slot.value && index > 0) {
        event.preventDefault();
        slots[index - 1].focus();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        void this.join();
      }
      return;
    }
    if (event.key === "Enter" && event.target?.matches?.("[data-party-chat-input]")) {
      event.preventDefault();
      void this.sendChat();
    }
  },

  handlePartyPaste(event) {
    const slot = event.target?.closest?.("[data-party-code-slot]");
    if (!slot) return;
    const text = String(event.clipboardData?.getData("text") || "")
      .replace(/[^a-zA-Z0-9]/g, "")
      .toUpperCase()
      .slice(0, 6);
    if (!text) return;
    event.preventDefault();
    const slots = Array.from(this.container?.querySelectorAll("[data-party-code-slot]") || []);
    text.split("").forEach((char, index) => {
      if (slots[index]) slots[index].value = char;
    });
    this.draftCode = slots.map((node) => node.value || "").join("");
    slots[Math.min(text.length, slots.length - 1)]?.focus();
  },

  renderPartyQr() {
    const canvas = this.container?.querySelector("[data-party-qr]");
    const party = this.getParty();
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
  },

  async join() {
    const slots = Array.from(this.container?.querySelectorAll("[data-party-code-slot]") || []);
    const raw = slots.length
      ? slots.map((node) => node.value || "").join("")
      : this.container?.querySelector("[data-party-code]")?.value || this.draftCode;
    const code = normalizePartyCode(raw);
    this.draftCode = code;
    if (!isValidPartyCode(code)) {
      this.message = t("party_code_required", [], "Enter the 6-character party code.");
      await this.render();
      return;
    }
    this.message = "";
    const error = await PartyRepository.join(code);
    if (error) this.message = partyErrorText(error);
    await this.render();
  },

  async leave() {
    await PartyRepository.leave();
    this.draftCode = "";
    await this.render();
  },

  async end() {
    const party = this.getParty();
    if (!party) return;
    const accepted = await openPartyConfirm({
      title: t("party_end_title", [], "End the watch party?"),
      message: t("party_end_message", [], "Everyone will be disconnected from the party."),
      confirmLabel: t("party_end", [], "End for everyone"),
      danger: true
    });
    if (!accepted) return;
    await PartyRepository.end();
    await this.render();
  },

  async removeMember(member) {
    const name = String(member?.display_name || "Nuvio");
    const accepted = await openPartyConfirm({
      title: t("party_remove_title", [name], "Remove %1$s?"),
      message: t("party_remove_message", [], "They won't be able to join this party again."),
      confirmLabel: t("party_remove", [], "Remove"),
      danger: true
    });
    if (!accepted) return;
    await PartyRepository.removeMember(member.id);
    await this.render();
  },

  async setHostOnly() {
    const party = this.getParty();
    if (!party) return;
    await PartyRepository.setHostOnly(!party.hostOnly);
    await this.render();
  },

  async setSharing() {
    const party = this.getParty();
    if (!party) return;
    // Without a player there is no stream URL yet: the flag is local state until
    // the player publishes, exactly like the in-player host switch.
    PartyRepository.setSharing(!party.sharing);
    await this.render();
  },

  openPlayer() {
    const party = this.getParty();
    if (!party) return;
    const playback = PartyRepository.getPlayback();
    const resumePositionMs = playback
      ? PartySync.expectedPositionMs(playback, Number(PartyRepository.nowMs?.() || Date.now()), 0)
      : 0;
    void openPartyMedia(party.media, PartyRepository.getSharedStream(), resumePositionMs);
  },

  async copy(value, messageKey) {
    try {
      await copyText(String(value || ""));
      this.message = String(t(messageKey, [], ""));
    } catch {
      this.message = String(value || "");
    }
    await this.render();
  },

  async copyLink(party) {
    const link = partyWebJoinLink(party.code);
    if (!link) {
      this.message = String(formatPartyCode(party.code));
      await this.render();
      return;
    }
    try {
      await copyText(link);
      this.message = String(t("party_link_copied", [], "Invite link copied"));
    } catch {
      this.message = link;
    }
    await this.render();
  }
};
