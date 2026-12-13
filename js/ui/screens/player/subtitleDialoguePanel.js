import { PlayerController } from "../../../core/player/playerController.js";
import {
  indexSubtitleDialogue,
  searchSubtitleDialogue
} from "../../../core/player/subtitleDialogueSearch.js";
import { formatSubtitleManualSyncTimestamp } from "../../../core/player/subtitleManualSync.js";
import { I18n } from "../../../i18n/index.js";
import { playerDesignIcon, playerPanelHead, playerText } from "./browserPlayerPresentation.js";

const t = (key, fallback) => I18n.t(key, {}, { fallback });
const title = () => t("player_dialogue_search", "Search Dialogue");

export function renderSubtitleDialogueEntry() {
  return `<button type="button" class="nv-sub-appearance" data-action="subtitleDialogueOpen"><span class="nv-sub-appearance-icon">${playerDesignIcon("search")}</span><span class="nv-copy"><strong>${playerText(title())}</strong></span></button>`;
}

export const SubtitleDialoguePanel = {
  readDialogueSubtitleSource() {
    const selection = this.getActiveSubtitleSelectionKey();
    const adaptive = Boolean(
      PlayerController.getHlsSubtitleTracks?.().length ||
      PlayerController.getDashTextTracks?.().length ||
      selection.startsWith("manifest:")
    );
    if (this.bitmapSubtitleTrackActive()) return { selection, status: "bitmap" };
    if (this.subtitleExplicitlyOff || selection === "off") return { selection, status: "off" };
    const tracks = this.getTextTracks();
    const track =
      this.externalTrackNodes?.at(-1)?.track ||
      tracks.find(
        (entry) =>
          entry.mode === "showing" && ["captions", "subtitles", "forced"].includes(entry.kind)
      ) ||
      tracks[this.selectedSubtitleTrackIndex];
    const overlay = this.usesPlaybackSubtitleOverlay() && this.htmlSubtitleCues?.length;
    const cues = overlay ? this.htmlSubtitleCues : track?.cues;
    const alignment = this.subtitleAutoSyncAlignment;
    const appliedAlignment = alignment?.track === (overlay ? null : track) ? alignment : null;
    return {
      selection,
      cues,
      overlay,
      scale: appliedAlignment?.scale ?? 1,
      offset: (appliedAlignment?.offsetSeconds ?? 0) + Number(this.subtitleDelayMs || 0) / 1000,
      status: adaptive || (!selection.startsWith("addon:") && overlay) ? "partial" : "ready"
    };
  },

  refreshSubtitleDialogueResults(dialog, force = false) {
    const source = this.readDialogueSubtitleSource();
    const cues = source.cues;
    const previous = this.subtitleDialogueIndex;
    const length = cues?.length || 0;
    const first = cues?.[0];
    const last = cues?.[length - 1];
    const changed =
      !previous ||
      previous.selection !== source.selection ||
      previous.cues !== cues ||
      previous.length !== length ||
      previous.first !== first ||
      previous.last !== last;
    if (changed) {
      this.subtitleDialogueIndex = {
        selection: source.selection,
        cues,
        length,
        first,
        last,
        index: indexSubtitleDialogue(
          source.overlay
            ? cues
            : Array.from(cues || [], (cue) => ({
                ...this.getSubtitleCueSnapshot(cue),
                text: cue.text
              }))
        )
      };
    }
    if (
      !force &&
      !changed &&
      previous.status === source.status &&
      previous.offset === source.offset &&
      previous.scale === source.scale
    )
      return;
    Object.assign(this.subtitleDialogueIndex, {
      status: source.status,
      offset: source.offset,
      scale: source.scale
    });

    const results = dialog.querySelector("[data-dialogue-results]");
    const status = dialog.querySelector("[data-dialogue-status]");
    const query = this.subtitleDialogueQuery || "";
    const index = this.subtitleDialogueIndex.index;
    this.subtitleDialogueMatches = searchSubtitleDialogue(index, query).map((match) => ({
      ...match,
      time: Math.max(0, match.start * source.scale + source.offset)
    }));
    let message = "";
    if (source.status === "off")
      message = t("player_dialogue_choose_subtitle", "Choose a subtitle track to search.");
    else if (source.status === "bitmap")
      message = t(
        "player_dialogue_bitmap",
        "This subtitle track contains images. Choose a text subtitle."
      );
    else if (!index.length)
      message = t("player_dialogue_waiting", "Subtitle text is not available yet.");
    else if (!query.trim())
      message = t("player_dialogue_prompt", "Type a line to find it in this subtitle.");
    else if (!this.subtitleDialogueMatches.length)
      message = t("player_dialogue_no_results", "No matching dialogue.");
    else
      message = I18n.t(
        "player_dialogue_result_count",
        { count: this.subtitleDialogueMatches.length },
        { fallback: "Results shown: {{count}}" }
      );
    const partial =
      source.status === "partial" && index.length
        ? t("player_dialogue_partial", "Searching subtitle text loaded so far.")
        : "";
    status.textContent = [message, partial].filter(Boolean).join(" ");
    const focused = results.contains(document.activeElement)
      ? document.activeElement.dataset.dialogueResult
      : null;
    results.innerHTML = this.subtitleDialogueMatches
      .map((match, index) => {
        const text =
          playerText(match.text.slice(0, match.matchStart)) +
          `<mark>${playerText(match.text.slice(match.matchStart, match.matchEnd))}</mark>` +
          playerText(match.text.slice(match.matchEnd));
        return `<button type="button" class="nv-choice nv-dialogue-result player-control-btn" data-action="subtitleDialogueSeek" data-dialogue-result="${index}"><span dir="ltr">${formatSubtitleManualSyncTimestamp(match.time * 1000)}</span><span dir="auto">${text}</span></button>`;
      })
      .join("");
    if (focused != null)
      results.querySelector(`[data-dialogue-result="${focused}"]`)?.focus({ preventScroll: true });
  },

  renderSubtitleDialogueSearch(dialog) {
    if (dialog.querySelector("[data-dialogue-input]")) return;
    dialog.innerHTML =
      playerPanelHead(title(), "subtitle", "subtitleDialogueBack") +
      `<div class="nv-dialogue-search"><input type="search" data-dialogue-input aria-label="${playerText(title())}" placeholder="${playerText(t("player_dialogue_placeholder", "Type a line of dialogue…"))}"></div><div class="nv-panel-body nv-dialogue-results"><p data-dialogue-status role="status"></p><div data-dialogue-results></div></div>`;
    const input = dialog.querySelector("[data-dialogue-input]");
    input.value = this.subtitleDialogueQuery || "";
    input.addEventListener("input", () => {
      this.subtitleDialogueQuery = input.value;
      this.refreshSubtitleDialogueResults(dialog, true);
      dialog.querySelector(".nv-panel-body").scrollTop = 0;
    });
    this.refreshSubtitleDialogueResults(dialog, true);
    // Adaptive subtitle tracks can append cues as additional segments arrive.
    const refresh = () => {
      if (!input.isConnected || !this.dialogueSearchOpen || !this.subtitleDialogVisible) return;
      this.refreshSubtitleDialogueResults(dialog);
      setTimeout(refresh, 400);
    };
    setTimeout(refresh, 400);
    input.focus({ preventScroll: true });
  },

  closeSubtitleDialogueSearch() {
    this.dialogueSearchOpen = false;
    this.renderSubtitleDialog();
    this.uiRefs?.subtitleDialog
      ?.querySelector('[data-action="subtitleDialogueOpen"]')
      ?.focus({ preventScroll: true });
  },

  handleSubtitleDialogueKey(event) {
    if (!this.dialogueSearchOpen || !this.subtitleDialogVisible || event.isComposing) return false;
    const dialog = this.uiRefs.subtitleDialog;
    const target = event.target;
    if (event.key === "Escape" && !this.isDesktopPlayerFullscreen()) {
      this.closeSubtitleDialogueSearch();
    } else if (target?.matches?.("[data-dialogue-input], [data-dialogue-result]")) {
      const current = Number(target.dataset.dialogueResult ?? -1);
      if (event.key === "Enter" && current < 0) {
        this.seekFromSubtitleDialogue(0);
      } else if (event.key === "ArrowDown" || (event.key === "ArrowUp" && current >= 0)) {
        const next = current + (event.key === "ArrowDown" ? 1 : -1);
        dialog
          .querySelector(next < 0 ? "[data-dialogue-input]" : `[data-dialogue-result="${next}"]`)
          ?.focus();
      } else return false;
    } else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  },

  seekFromSubtitleDialogue(index) {
    const match = this.subtitleDialogueMatches?.[index];
    if (!match) return;
    const timeline = this.getPlaybackTimeline();
    if (
      match.time < (timeline?.seekableStart ?? timeline?.start ?? 0) ||
      match.time > (timeline?.seekableEnd ?? (timeline?.end || Infinity))
    ) {
      this.showAspectToast(t("player_dialogue_seek_unavailable", "This point cannot be reached."));
      return;
    }
    const previous = this.getPlaybackCurrentSeconds();
    if (!this.seekPlaybackSeconds(Math.max(0, match.time - 2))) return;
    this.subtitleDialoguePreviousTime = previous;
    this.closeSubtitleDialog();
    this.showAspectToast(title(), {
      durationMs: 5000,
      action: "subtitleDialogueUndo",
      actionLabel: t("player_dialogue_undo", "Return to previous position")
    });
  }
};
