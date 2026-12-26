import { initializeDeviceCapabilitySession } from "./core/player/deviceCapabilitySession.js";
import "./core/diagnostics/consoleDebugBuffer.js";
import { detailWatchedEnrichmentService } from "./data/repository/detailWatchedEnrichmentService.js";
import { CollectionsStore } from "./data/local/collectionsStore.js";
import { Router } from "./ui/navigation/router.js";
import { FocusEngine } from "./ui/navigation/focusEngine.js";
import { PlayerController } from "./core/player/playerController.js";
import { AuthManager } from "./core/auth/authManager.js";
import { AuthState } from "./core/auth/authState.js";
import { DeviceSessionRegistration } from "./core/auth/deviceSessionRegistration.js";
import { ProfileManager } from "./core/profile/profileManager.js";
import { ProfileSyncService } from "./core/profile/profileSyncService.js";
import { getProfileStartupAction } from "./core/profile/profileStartupSelectionPolicy.js";
import { StartupSyncService } from "./core/profile/startupSyncService.js";
import { ProviderCredentialSyncService } from "./core/profile/providerCredentialSyncService.js";
import { MediaServerSyncService } from "./core/profile/mediaServerSyncService.js";
import { ThemeManager } from "./ui/theme/themeManager.js";
import { renderAppShell } from "./bootstrap/renderAppShell.js";
import { renderAddonRemotePage } from "./bootstrap/renderAddonRemotePage.js";
import { preloadStreamBadgeImages } from "./ui/screens/stream/streamScreen.js";
import { warmStreamingLibs } from "./runtime/loadStreamingLibs.js";
import { watchServiceWorkerTakeover } from "./core/update/serviceWorkerReload.js";
import { announceBuildUpdate, markBuildUpdateApplied } from "./core/update/buildUpdateNotice.js";
import { Platform } from "./platform/index.js";
import { LocalStore } from "./core/storage/localStore.js";
import { I18n } from "./i18n/index.js";
import { maybeOpenPartyJoinPrompt } from "./ui/components/partyJoinPrompt.js";
import { installPartyEffects } from "./ui/components/partyEffects.js";
import { resolveExperienceRoute } from "./core/profile/experienceModeRouting.js";
import { runQuickSetupMigrations } from "./core/profile/quickSetupMigration.js";
import { initializeBrowserOfflineDownloadQueue } from "./core/offline/browserOfflineDownloadQueue.js";
import { installExternalPlaybackReturnCoordinator } from "./ui/components/browserExternalPlaybackHandoff.js";
import { markContinueWatchingStale } from "./ui/screens/home/continueWatchingStaleSignal.js";
import { watchBrowserInstallAvailability } from "./ui/components/browserInstallPrompt.js";
import { installBrowserFocusModality } from "./ui/navigation/browserFocusModality.js";
import { applyDeviceLayout, installDeviceLayoutWatcher } from "./ui/navigation/deviceLayout.js";
import { installWatchProgressReconnectSync } from "./core/profile/watchProgressReconnect.js";
import { dispatchOutplayerExplicitFinish } from "./ui/components/browserOutplayerFinishDispatch.js";
import { PlayerScreen } from "./ui/screens/player/playerScreen.js";

(function applyLegacyPatches() {
  const originalGetElementById = document.getElementById;
  document.getElementById = function (id) {
    if (id === undefined || id === null || id === "") return null;
    return originalGetElementById.call(document, id);
  };

  if (typeof Node === "undefined") {
    globalThis.Node = { ELEMENT_NODE: 1 };
  }
})();

const BUILD_STAMP = typeof __NUVIO_BUILD_STAMP__ === "string" ? __NUVIO_BUILD_STAMP__ : "";
globalThis.__NUVIO_BUILD_STAMP__ = BUILD_STAMP;

const GUEST_QR_BYPASS_KEY = "skipAuthQrGate";
const SIGNED_OUT_ALLOWED_ROUTES = new Set(["trakt"]);
let hasSelectedProfileThisSession = false;
let appShellRendered = false;
const STARTUP_PERF_DEBUG = Boolean(globalThis.__NUVIO_DEBUG_STARTUP_PERF__);
const hadServiceWorkerControllerAtBoot = Boolean(globalThis.navigator?.serviceWorker?.controller);

if (
  Platform.isBrowser() &&
  globalThis.navigator?.serviceWorker &&
  /^https?:$/.test(globalThis.location?.protocol || "") &&
  !["localhost", "127.0.0.1", "::1"].includes(globalThis.location?.hostname || "")
) {
  // Remembered before registering: a page that was already controlled is being
  // replaced by a newer worker, which is the only case worth reloading for.
  globalThis.navigator.serviceWorker.register("./sw.js").catch(() => {});
  watchServiceWorkerTakeover(globalThis.navigator.serviceWorker, {
    hadController: hadServiceWorkerControllerAtBoot,
    reload: () => {
      markBuildUpdateApplied();
      globalThis.location.reload();
    }
  });
}

// beforeinstallprompt fires once, early. Catching it here rather than in the
// sign-in screen is the difference between having an install button and not.
if (Platform.isBrowser()) {
  watchBrowserInstallAvailability();
  installBrowserFocusModality();
}

function markBootStage(stage) {
  const guard = globalThis.NuvioBootGuard;
  if (guard && typeof guard.stage === "function") {
    guard.stage(stage);
  }
}

function startupNow() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function logStartupTiming(stage, startedAt, extra = {}) {
  if (!STARTUP_PERF_DEBUG) return;
  console.info("[startup-perf]", stage, {
    ms: Number((startupNow() - startedAt).toFixed(2)),
    ...extra
  });
}

function isSignedOutRouteAllowed() {
  return SIGNED_OUT_ALLOWED_ROUTES.has(Router.getCurrent());
}

function formatErrorMessage(error) {
  if (!error) {
    return "Unknown error";
  }
  if (typeof error === "string") {
    return error;
  }
  return String(error?.stack || error?.message || error);
}

function renderFatalError(error) {
  const message = formatErrorMessage(error);
  const guard = globalThis.NuvioBootGuard;
  if (guard && typeof guard.fail === "function" && guard.isActive?.()) {
    guard.fail(
      "Something went wrong while the application was starting.",
      message,
      "BOOT-APPLICATION"
    );
    return;
  }
  document.body.innerHTML = `
    <div style="min-height:100vh;background:#0f1115;color:#f4f7fb;padding:48px;font-family:Arial,sans-serif;">
      <div style="max-width:960px;margin:0 auto;">
        <h1 style="margin:0 0 16px;font-size:42px;">Nuvio failed to start</h1>
        <p style="margin:0 0 20px;font-size:20px;color:#c7d0dd;">Startup hit an error before the app UI rendered.</p>
        <pre style="white-space:pre-wrap;word-break:break-word;background:#171b22;border:1px solid #2b3340;border-radius:12px;padding:20px;font-size:18px;line-height:1.5;">${message}</pre>
      </div>
    </div>
  `;
}

function isLowEndDevice() {
  const hardware = Number(globalThis.navigator?.hardwareConcurrency || 0);
  const memory = Number(globalThis.navigator?.deviceMemory || 0);
  const lowCpu = Number.isFinite(hardware) && hardware > 0 && hardware <= 4;
  const lowMem = Number.isFinite(memory) && memory > 0 && memory <= 2;
  return lowCpu || lowMem;
}

function applyPerformanceMode() {
  const constrained = isLowEndDevice();
  const rootClasses = document.documentElement.classList;
  const modernSidebarBlurCapable = !rootClasses.contains("no-backdrop-filter") && !constrained;
  document.documentElement.classList.toggle("performance-constrained", constrained);
  document.body.classList.toggle("performance-constrained", constrained);
  document.documentElement.classList.toggle(
    "modern-sidebar-blur-capable",
    modernSidebarBlurCapable
  );
  document.body.classList.toggle("modern-sidebar-blur-capable", modernSidebarBlurCapable);
  ["no-flex-gap", "no-aspect-ratio", "no-css-math", "no-backdrop-filter"].forEach((className) => {
    document.body.classList.toggle(className, rootClasses.contains(className));
  });
}

function isAddonRemoteMode() {
  try {
    return new URLSearchParams(window.location.search).get("addonsRemote") === "1";
  } catch {
    return false;
  }
}

async function resolveProfileStartup() {
  const startedAt = startupNow();
  const [, pinStates] = await Promise.all([
    ProfileSyncService.pull(),
    ProfileSyncService.pullProfileLockStates()
  ]);
  const profiles = await ProfileManager.getProfiles();
  const activeProfileId = ProfileManager.getActiveProfileId();
  const activeProfile = profiles.find((profile) => String(profile.id) === String(activeProfileId));
  const entryProfileId = activeProfile?.id ?? profiles[0]?.id;
  const activeProfileHasPin = Boolean(pinStates?.[entryProfileId]);

  const result = {
    action: getProfileStartupAction({
      profiles,
      activeProfileHasPin,
      hasSelectedProfileThisSession,
      rememberLastProfileEnabled:
        Boolean(activeProfile) && ProfileManager.isRememberLastProfileEnabled(),
      hasEverSelectedProfile: ProfileManager.hasEverSelectedProfile()
    }),
    activeProfileId: activeProfile?.id,
    pinStates
  };
  logStartupTiming("profile-selection-ready", startedAt, { profiles: profiles.length });
  return result;
}

async function enterWithLastProfile() {
  const startedAt = startupNow();
  logStartupTiming("enter-last-profile-activation-start", startedAt);
  hasSelectedProfileThisSession = true;
  const profiles = await ProfileManager.getProfiles();
  const activeProfileId = ProfileManager.getActiveProfileId();
  const activeProfile =
    profiles.find((profile) => String(profile.id) === String(activeProfileId)) ||
    profiles[0] ||
    null;
  // Critical hydration is kicked off but not awaited here, so the app shell
  // transitions to Home immediately instead of sitting on the boot screen
  // for it. Home's own mount awaits this same in-flight pull (deduped by
  // profileId, see StartupSyncService.hydrateCriticalHome) before it fetches
  // catalog rows, preserving the "no stale-catalog flash" guarantee.
  let criticalHydrationPromise = null;
  if (activeProfile) {
    await ProfileManager.setActiveProfile(activeProfile.id);
    StartupSyncService.enableProfileScopedSync();
    criticalHydrationPromise = StartupSyncService.hydrateCriticalHome(activeProfile.id);
    detailWatchedEnrichmentService.invalidateAllCache();
    void preloadStreamBadgeImages().catch((error) => {
      console.warn("Stream badge image prerender failed", error);
    });
  }
  const experienceRoute = activeProfile
    ? await resolveExperienceRoute(activeProfile.id, {
        pullRemoteSettings: !Platform.isBrowser()
      })
    : "home";
  if (experienceRoute !== "home") {
    await Router.navigate(experienceRoute, {}, { replaceHistory: true, skipStackPush: true });
  } else {
    await Router.navigate("home");
  }
  if (criticalHydrationPromise) {
    const criticalHydration = await criticalHydrationPromise;
    if (criticalHydration.current) {
      void StartupSyncService.requestSyncNow({ criticalHydration }).catch((error) => {
        console.warn("Profile background sync failed", error);
      });
    }
  }
  logStartupTiming("enter-last-profile-route-mounted", startedAt, { route: experienceRoute });
}

async function routeAfterAuthentication() {
  const startedAt = startupNow();
  const profileRoute = await resolveProfileStartup();
  if (profileRoute.action !== "enter") {
    await Router.navigate("profileSelection", {
      skipInitialProfileSync: true,
      profilePinEnabled: profileRoute.pinStates,
      startupPinProfileId: profileRoute.action === "unlock" ? profileRoute.activeProfileId : null
    });
    logStartupTiming("route-profile-selection-mounted", startedAt);
    return;
  }

  await enterWithLastProfile();
}

function setupProviderCredentialForegroundLifecycle() {
  globalThis.addEventListener("online", () => {
    void MediaServerSyncService.sync();
  });
  let wasBackgrounded = document.visibilityState === "hidden" || document.webkitHidden === true;
  const requestAfterBackground = () => {
    if (!wasBackgrounded) return;
    wasBackgrounded = false;
    ProviderCredentialSyncService.requestForegroundPull();
    void MediaServerSyncService.sync();
    // Watching on another device is the whole point of a tracking provider, so
    // coming back to the app has to re-check. Nothing did: the screen stayed
    // mounted the entire time it was backgrounded, so no mount and no layer
    // reveal ever ran, and Continue Watching kept whatever it had until the
    // page was reloaded.
    Router.notifyRouteRevealed({ reason: "foreground" });
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      wasBackgrounded = true;
    } else if (document.visibilityState === "visible") {
      requestAfterBackground();
    }
  });
  document.addEventListener("webkitvisibilitychange", () => {
    if (document.webkitHidden === true) {
      wasBackgrounded = true;
    } else {
      requestAfterBackground();
    }
  });
  window.addEventListener("pagehide", () => {
    wasBackgrounded = true;
  });
  window.addEventListener("pageshow", (event) => {
    if (event?.persisted) requestAfterBackground();
  });
  window.addEventListener("blur", () => {
    wasBackgrounded = true;
  });
  window.addEventListener("focus", requestAfterBackground);
}

async function bootstrapApp() {
  const bootstrapStartedAt = startupNow();
  markBootStage("Preparing quick setup");
  try {
    runQuickSetupMigrations();
  } catch (error) {
    console.warn("Quick setup migration failed", error);
  }
  markBootStage("Rendering application shell");
  renderAppShell();
  appShellRendered = true;
  markBootStage("Initializing platform");
  Platform.init();
  markBootStage("Checking playback capabilities");
  initializeDeviceCapabilitySession();
  const isDesktopBrowser = Platform.isBrowser();
  document.documentElement.classList.toggle("desktop-browser", isDesktopBrowser);
  document.body.classList.toggle("desktop-browser", isDesktopBrowser);
  // What kind of device this is, and which layout it should therefore get. The
  // viewport still decides by default; the device class only matters where the
  // navigation has been moved to the top.
  applyDeviceLayout();
  installDeviceLayoutWatcher();
  applyPerformanceMode();
  markBootStage("Loading language resources");
  await I18n.init();

  // Collections are read synchronously by Home and by the settings screens, and
  // a large pack does not fit Safari's localStorage. Settle the IndexedDB read
  // before any screen can ask for them.
  markBootStage("Loading collections");
  await CollectionsStore.hydrate();

  markBootStage("Initializing navigation");
  Router.init();
  PlayerController.init();
  // Party toasts outside the player and an availability refresh when the app
  // becomes visible again (Android PartyEffects).
  installPartyEffects();
  // A party invite link is a query parameter, so it is handled by the overlay and
  // not by a route: the prompt can appear before the shell decides where to go.
  setTimeout(() => {
    try {
      maybeOpenPartyJoinPrompt();
    } catch (error) {
      console.warn("Watch party invite failed", error);
    }
  }, 0);
  if (isDesktopBrowser) {
    void initializeBrowserOfflineDownloadQueue().catch(() => {});
  }

  FocusEngine.init();
  setupProviderCredentialForegroundLifecycle();

  ThemeManager.apply();
  I18n.apply();
  warmStreamingLibs({ delayMs: 1400 });

  markBootStage("Restoring session");
  DeviceSessionRegistration.start();
  AuthManager.subscribe((state) => {
    if (state === AuthState.LOADING) {
      StartupSyncService.stop();
      ProviderCredentialSyncService.cancelForegroundPull();
      return;
    }

    if (state === AuthState.SIGNED_OUT) {
      StartupSyncService.stop();
      ProviderCredentialSyncService.cancelForegroundPull();
      hasSelectedProfileThisSession = false;
      const shouldBypassQr = Boolean(LocalStore.get(GUEST_QR_BYPASS_KEY, false));
      if (isSignedOutRouteAllowed()) {
        return;
      }
      if (shouldBypassQr) {
        // Honor "remember last profile" for guests too: skip the picker and go
        // straight in with the last profile (guests have no PIN).
        if (
          ProfileManager.isRememberLastProfileEnabled() &&
          ProfileManager.hasEverSelectedProfile()
        ) {
          enterWithLastProfile().catch((error) => {
            console.warn("Failed to enter with last profile", error);
            ProfileManager.clearActiveProfile();
            if (Router.getCurrent() !== "profileSelection") {
              Router.navigate(
                "profileSelection",
                {},
                { replaceHistory: true, skipStackPush: true }
              );
            }
          });
          return;
        }
        ProfileManager.clearActiveProfile();
        if (Router.getCurrent() !== "profileSelection") {
          Router.navigate(
            "profileSelection",
            {},
            {
              replaceHistory: true,
              skipStackPush: true
            }
          );
        }
        return;
      }
      // Browser sign-in uses the existing Supabase email/password screen.
      if (Platform.isBrowser()) {
        Router.navigate("authSignIn");
        return;
      }
      const hasSeenQr = LocalStore.get("hasSeenAuthQrOnFirstLaunch");
      Router.navigate("authQrSignIn", {
        onboardingMode: !hasSeenQr
      });
    }

    if (state === AuthState.AUTHENTICATED) {
      markBootStage("Loading profiles");
      LocalStore.remove(GUEST_QR_BYPASS_KEY);
      StartupSyncService.start({ runInitialPull: false });
      routeAfterAuthentication().catch((error) => {
        console.warn("Failed to resolve authenticated route", error);
        Router.navigate("profileSelection");
      });
    }
  });

  markBootStage("Checking authentication");
  await AuthManager.bootstrap();
  // Progress written while offline had nothing to carry it up: pushes ride on
  // playback events, so it could sit unsent until the next thing was played.
  installWatchProgressReconnectSync();
  installExternalPlaybackReturnCoordinator({
    getProfileId: () => ProfileManager.getActiveProfileId(),
    onAutomaticReport: async (report) => {
      const applied = await applyExternalPlaybackReportForProvider(report);
      if (applied) {
        // Tell Home the local write happened, and nothing else. Re-reading the
        // source here was worse than leaving it alone: a scrobble has not
        // reached Trakt or SIMKL yet, and a cloud pull races this device's own
        // push. What came back was the state from before the episode finished,
        // and it was written over a completion that was already right on
        // screen -- the card advanced, then went back to what had just been
        // watched. Whoever asks next gets the settled answer.
        markContinueWatchingStale();
      }
      if (!applied) {
        // A discarded callback is invisible otherwise: the user only sees the
        // manual prompt, and only for the one player that offers it. Recorded
        // as a warning so Settings > About > Debug Console can show what the
        // player actually returned.
        console.warn("[ExternalPlayback] report not applied", {
          provider: report?.handoff?.playerMode || "",
          outcome: report?.outcome ?? null,
          sourceOutcome: report?.sourceOutcome ?? null,
          positionSeconds: report?.positionSeconds ?? null,
          durationSeconds: report?.durationSeconds ?? null,
          progressFraction: report?.progressFraction ?? null,
          knownDurationMs: Number(report?.handoff?.knownDurationMs || 0),
          startingPositionMs: Number(report?.handoff?.startingPositionMs || 0),
          itemType: report?.handoff?.progressContext?.itemType || "",
          hasEpisode: report?.handoff?.progressContext?.episode != null,
          parameterNames: report?.parameterNames || []
        });
      }
      return applied;
    },
    onManualFallback: (handoff) => PlayerScreen.showExternalPlaybackManualFallback(handoff),
    onManualFallbackResolved: () => PlayerScreen.dismissExternalPlaybackManualFallback?.()
  });
  logStartupTiming("auth-bootstrap-complete", bootstrapStartedAt);
  if (Platform.isBrowser()) {
    // The build stamp is written before the update prompt reloads. Seeing a
    // different one here is the confirmation that the new bundle is running.
    announceBuildUpdate({
      existingInstall: hadServiceWorkerControllerAtBoot
    });
  }
}

// Infuse and Lenna report a position but never a duration, so they borrow the
// runtime NuvioWeb already knows. A film that is not in Continue Watching used
// to have none, which is why a brand-new film behaved differently from a resume.
function canBorrowKnownDuration(report, knownDurationSeconds) {
  return (
    report.sourceOutcome !== "error" &&
    Number.isFinite(report.positionSeconds) &&
    report.positionSeconds >= 0 &&
    knownDurationSeconds > 0
  );
}

async function applyExternalPlaybackReportForProvider(report) {
  const provider = report.handoff?.playerMode;
  const knownDurationSeconds = Number(report.handoff?.knownDurationMs || 0) / 1000;
  const outplayerFinish = await dispatchOutplayerExplicitFinish({
    report,
    controller: PlayerController
  });
  if (outplayerFinish.handled) return outplayerFinish.applied;

  if (provider === "infuse" && canBorrowKnownDuration(report, knownDurationSeconds)) {
    return PlayerController.applyExternalPlaybackReport({
      handoff: report.handoff,
      outcome: "stopped",
      // Infuse x-success is emitted for both close and playlist end;
      // canonical completion decides from its returned position.
      // TODO: Infuse can report a stale end position after replaying a
      // previously completed item; retain the official value until a
      // reproducible device signal can distinguish that edge case.
      positionSeconds: report.positionSeconds,
      durationSeconds: knownDurationSeconds
    });
  }
  if (provider === "lenna" && canBorrowKnownDuration(report, knownDurationSeconds)) {
    return PlayerController.applyExternalPlaybackReport({
      handoff: report.handoff,
      outcome: "stopped",
      positionSeconds: report.positionSeconds,
      durationSeconds: knownDurationSeconds
    });
  }
  if (provider === "vlc") return false;
  return PlayerController.applyExternalPlaybackReport(report);
}

async function bootstrapAddonRemoteMode() {
  await renderAddonRemotePage();
  appShellRendered = true;
}

if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    () => {
      const bootstrap = isAddonRemoteMode() ? bootstrapAddonRemoteMode : bootstrapApp;
      bootstrap().catch((error) => {
        console.error("App bootstrap failed", error);
        renderFatalError(error);
      });
    },
    { once: true }
  );
} else {
  const bootstrap = isAddonRemoteMode() ? bootstrapAddonRemoteMode : bootstrapApp;
  bootstrap().catch((error) => {
    console.error("App bootstrap failed", error);
    renderFatalError(error);
  });
}

// A phone that has crashed cannot open its own console, and the person holding it cannot
// read one. Errors are therefore also posted to the server that served the page, where they
// land in its log: enough to name the line, without asking anyone to plug in a cable.
function reportErrorToServer(kind, value) {
  try {
    const error = value && typeof value === "object" ? value : { message: String(value ?? "") };
    void fetch("/api/debug/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind,
        message: String(error.message || error.name || ""),
        stack: String(error.stack || "").slice(0, 4000),
        url: location.href,
        at: new Date().toISOString()
      })
    }).catch(() => {});
  } catch {
    // Nothing left to do: the console is the fallback.
  }
}

window.addEventListener("error", (event) => {
  reportErrorToServer("error", event?.error || event?.message);
});

window.addEventListener("unhandledrejection", (event) => {
  reportErrorToServer("rejection", event?.reason);
});
window.addEventListener("error", (event) => {
  if (!event?.error) {
    return;
  }
  if (!appShellRendered) {
    renderFatalError(event.error);
    return;
  }
  console.warn("Unhandled runtime error", event.error);
});

window.addEventListener("unhandledrejection", (event) => {
  if (!appShellRendered) {
    renderFatalError(event?.reason);
    return;
  }
  console.warn("Unhandled promise rejection", event?.reason);
});
