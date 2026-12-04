import { StartupAttemptBudget } from "../../../core/player/startupAttemptBudget.js";
import { PlayerController } from "../../../core/player/playerController.js";
import { PlayerSettingsStore } from "../../../data/local/playerSettingsStore.js";
import { StartupLoadingOverlay } from "../../components/startupLoadingOverlay.js";
import { I18n } from "../../../i18n/index.js";
import { traceCandidate, tracePlayback } from "../../../core/util/playbackTrace.js";

const now = () => performance.now();

export const PlayerStartupWatchdog = {
  beginSourceWatch(candidate) {
    this.endSourceWatch();
    const watch = {
      candidate,
      trace: traceCandidate(candidate),
      startedAt: now(),
      budget: new StartupAttemptBudget(now()),
      mount: this.playerMountToken,
      fallbackChecked: false,
      stalled: false,
      mediaStarted: false
    };
    this._sourceWatch = watch;
    this.traceSourceStartup("selected");
    watch.timer = setInterval(() => this.checkSourceWatch(watch), 250);
  },

  traceSourceStartup(event, details = {}) {
    const watch = this._sourceWatch;
    if (!watch) return;
    tracePlayback(`startup-${event}`, {
      ...watch.trace,
      playback: watch.mount,
      attempt: this._playbackUrlGeneration || 0,
      selection: this.params?.automaticSourceSelection ? "autoplay" : "manual",
      elapsedMs: Math.round(now() - watch.startedAt),
      ...details
    });
  },

  endSourceWatch() {
    const watch = this._sourceWatch;
    if (!watch) return;
    this._sourceWatch = null;
    clearInterval(watch.timer);
    watch.releaseActions?.();
  },

  startWatchedFallback(mode) {
    const watch = this._sourceWatch;
    if (!watch) return;
    const startedAt = now();
    if (!watch.budget.canStartFallback(startedAt)) return false;
    watch.budget.startFallback(startedAt);
    this.traceSourceStartup("fallback", {
      from: PlayerController.playbackEngine,
      to: mode || "automatic"
    });
    watch.fallbackChecked = false;
    watch.mediaStarted = false;
    watch.releaseActions?.();
    watch.releaseActions = null;
    watch.stalled = false;
    return true;
  },

  recordSourceProgress(key, value = 1) {
    const watch = this._sourceWatch;
    if (!watch || !watch.budget.progress(key, value, now())) return;
    if (watch.stalled) {
      watch.releaseActions?.();
      watch.releaseActions = null;
      watch.stalled = false;
      watch.fallbackChecked = false;
    }
  },

  checkSourceWatch(watch) {
    if (this._sourceWatch !== watch) return;
    if (
      watch.mount !== this.playerMountToken ||
      this.playerBackNavigationInProgress ||
      this.hasPresentedPlaybackFrame ||
      this.isStartupErrorVisible()
    ) {
      this.endSourceWatch();
      return;
    }
    const at = now();
    if (this.startupReadiness?.autoplayBlocked || this.startupReadiness?.browserAutoplayRejected) {
      watch.budget.pause(at);
      return;
    }
    watch.budget.resume(at);
    const video = watch.mediaStarted ? PlayerController.video : null;
    if (video?.readyState >= 1) this.recordSourceProgress("metadata");
    if (video) {
      const buffer = PlayerController.getPlaybackBufferedRanges?.();
      if (buffer?.length) this.recordSourceProgress("buffer-end", buffer.at(-1)[1]);
      else if (!buffer && video.buffered?.length)
        this.recordSourceProgress("buffer-end", video.buffered.end(video.buffered.length - 1));
      const runtime = PlayerController.clientRemux?.snapshot?.();
      if (runtime?.targetSourceBytes > 0)
        this.recordSourceProgress("media-bytes", runtime.targetSourceBytes);
      if (runtime?.lastFragmentTimestamp > 0)
        this.recordSourceProgress("processed-through", runtime.lastFragmentTimestamp);
    }

    const state = watch.budget.state(at);
    if (state === "loading") return;
    const allowFallback = PlayerSettingsStore.get().playbackFallbackEnabled !== false;
    if (
      allowFallback &&
      watch.mediaStarted &&
      !watch.fallbackChecked &&
      watch.budget.canStartFallback(at) &&
      !this.params?.unverifiedPlayback?.busy
    ) {
      watch.fallbackChecked = true;
      if (PlayerController.playbackEngine === "mediabunny-decode" && !this._decodeFallbackActive) {
        void this.fallbackFromDecodePlayback(watch.candidate, watch.mount, { startupStall: true });
        return;
      }
      // A new route claims its budget synchronously, before its first await.
      if (this.params?.unverifiedPlayback) {
        void this.tryUnverifiedRemuxAfterFailure({ startupStall: true });
        return;
      }
      const next = PlayerController.getAlternativePlaybackEngine?.(this.activePlaybackUrl);
      if (next && !watch.enginesTried?.has(next)) {
        (watch.enginesTried ||= new Set()).add(next);
        this.startWatchedFallback(next);
        void this.playStreamByUrl(this.activePlaybackUrl, {
          forceEngine: next,
          sourceCandidate: watch.candidate,
          preservePendingRestore: true
        });
        return;
      }
    }

    const automatic = this.params?.automaticSourceSelection === true;
    if (state === "expired" || (automatic && this.hasEligibleStartupBackup?.(watch.candidate))) {
      this.traceSourceStartup("failed", {
        reason: "source-timeout",
        engine: PlayerController.playbackEngine
      });
      this.endSourceWatch();
      this._candidatePlaybackGeneration = (this._candidatePlaybackGeneration || 0) + 1;
      this._playbackUrlGeneration = (this._playbackUrlGeneration || 0) + 1;
      this._selectedSourceAbort?.abort();
      this._selectedSourceProber?.cancelAll();
      if (!automatic) {
        this.params.unverifiedPlayback = null;
        PlayerController.stop();
      }
      this.showStartupError(
        I18n.t(
          "startup_source_timeout",
          {},
          {
            fallback: "The stream did not start in time. Try again or choose another stream."
          }
        ),
        { reason: "source-timeout", streamCandidate: watch.candidate }
      );
      return;
    }
    if (watch.stalled) return;
    watch.stalled = true;
    watch.releaseActions = StartupLoadingOverlay.setStallActions(
      {
        automatic,
        onWait: () => {
          if (this._sourceWatch !== watch) return;
          watch.budget.restart(now());
          watch.stalled = false;
          watch.releaseActions?.();
          watch.releaseActions = null;
        },
        onChoose: () => this.navigateBackToStreamScreen({ chooseStream: true })
      },
      this.getLoadingOverlayMeta()
    );
    StartupLoadingOverlay.setBackHandler(() => this.navigateBackToStreamScreen());
  }
};
