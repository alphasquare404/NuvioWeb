import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

async function loadProfileSelectionScreen() {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("./profileSelectionScreen.js", import.meta.url))],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    plugins: [
      {
        name: "profile-selection-browser-mocks",
        setup(buildApi) {
          buildApi.onResolve({ filter: /profileManager\.js$/ }, () => ({
            path: "profile-manager",
            namespace: "test"
          }));
          buildApi.onResolve({ filter: /router\.js$/ }, () => ({
            path: "router",
            namespace: "test"
          }));
          buildApi.onResolve({ filter: /browserProfileAvatarCache\.js$/ }, () => ({
            path: "avatar-cache",
            namespace: "test"
          }));
          buildApi.onResolve({ filter: /profileSyncService\.js$/ }, () => ({
            path: "profile-sync-service",
            namespace: "test"
          }));
          buildApi.onLoad({ filter: /.*/, namespace: "test" }, (args) => {
            if (args.path === "profile-manager") {
              return {
                contents: `export const MAX_PROFILES = 5; export const ProfileManager = { getProfiles: async () => [{ id: "1", name: "Primary" }], getActiveProfileId: () => "1" };`
              };
            }
            if (args.path === "router") {
              return {
                contents: `export const Router = { getCurrentScreen: () => globalThis.__profileRouterCurrentScreen ?? null, navigate: async () => {}, back: () => {} };`
              };
            }
            if (args.path === "profile-sync-service") {
              return {
                contents: `export const ProfileSyncService = new Proxy({}, { get: (_, key) => globalThis.__profileSyncService?.[key] });`
              };
            }
            return {
              contents: `export const removeBrowserProfileAvatar = async () => {}; export const resolveBrowserProfileAvatar = async () => "";`
            };
          });
        }
      }
    ]
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString("base64")}`
  );
}

test("ProfileSelectionScreen mounts in the browser without a Platform global", async () => {
  const { ProfileSelectionScreen } = await loadProfileSelectionScreen();
  const originalDocument = globalThis.document;
  const originalRender = ProfileSelectionScreen.render;
  const originalHydrateAvatars = ProfileSelectionScreen.hydrateBrowserAvatarUrls;
  const originalLoadAvatarCatalog = ProfileSelectionScreen.loadAvatarCatalog;
  const container = { style: { display: "none" } };
  const renders = [];

  globalThis.document = {
    getElementById(id) {
      return id === "profileSelection" ? container : null;
    }
  };
  delete globalThis.Platform;
  ProfileSelectionScreen.hydrateBrowserAvatarUrls = async () => {};
  ProfileSelectionScreen.loadAvatarCatalog = async () => {};
  ProfileSelectionScreen.render = () => {
    renders.push({
      phase: ProfileSelectionScreen.pinOverlayPhase,
      profileId: ProfileSelectionScreen.pinOverlayState?.profileId
    });
  };

  try {
    await ProfileSelectionScreen.mount({
      skipInitialProfileSync: true,
      profilePinEnabled: {}
    });
    assert.equal(container.style.display, "block");
    assert.deepEqual(renders, [{ phase: "closed", profileId: undefined }]);

    renders.length = 0;
    await ProfileSelectionScreen.mount({
      skipInitialProfileSync: true,
      profilePinEnabled: { 1: true },
      startupPinProfileId: "1"
    });
    assert.deepEqual(renders, [{ phase: "open", profileId: "1" }]);
    assert.match(ProfileSelectionScreen.renderPinOverlay(), /data-action="choose-profile"/);
  } finally {
    ProfileSelectionScreen.render = originalRender;
    ProfileSelectionScreen.hydrateBrowserAvatarUrls = originalHydrateAvatars;
    ProfileSelectionScreen.loadAvatarCatalog = originalLoadAvatarCatalog;
    if (originalDocument) {
      globalThis.document = originalDocument;
    } else {
      delete globalThis.document;
    }
  }
});

function preparePinEntry(screen, type = "unlock") {
  screen.profiles = [{ id: "4", name: "Test", avatarColorHex: "#fff" }];
  screen.pinOverlayState = { type, profileId: "4", currentPin: null };
  screen.pinOverlayRenderState = screen.pinOverlayState;
  screen.pinOverlayPhase = "open";
  screen.pinValue = "";
  screen.pinDraftValue = "";
  screen.pinOverlayError = "";
  screen.isPinOperationInProgress = false;
  screen.render = () => {};
}

test("Profile PIN digit controller preserves leading zeroes and submits the shared string buffer", async () => {
  globalThis.__profileSyncService = {};
  const { ProfileSelectionScreen } = await loadProfileSelectionScreen();
  const originalSubmit = ProfileSelectionScreen.submitCompletedPin;
  const submitted = [];
  preparePinEntry(ProfileSelectionScreen);
  ProfileSelectionScreen.submitCompletedPin = async (pin) => submitted.push(pin);

  try {
    for (const digit of ["0", "1", "2", "3"]) {
      await ProfileSelectionScreen.activatePinKey(digit);
    }
    assert.equal(ProfileSelectionScreen.pinValue, "0123");
    assert.deepEqual(submitted, ["0123"]);
  } finally {
    ProfileSelectionScreen.submitCompletedPin = originalSubmit;
  }
});

test("Profile PIN physical keyboard uses the same string buffer and backspace path as the keypad", async () => {
  globalThis.__profileSyncService = {};
  const { ProfileSelectionScreen } = await loadProfileSelectionScreen();
  const originalSubmit = ProfileSelectionScreen.submitCompletedPin;
  const submitted = [];
  preparePinEntry(ProfileSelectionScreen);
  ProfileSelectionScreen.submitCompletedPin = async (pin) => submitted.push(pin);

  try {
    for (const key of ["0", "1", "2", "3"]) {
      await ProfileSelectionScreen.handlePinOverlayKeyDown({ key, preventDefault() {} });
    }
    assert.equal(ProfileSelectionScreen.pinValue, "0123");
    assert.deepEqual(submitted, ["0123"]);

    ProfileSelectionScreen.pinValue = "012";
    await ProfileSelectionScreen.handlePinOverlayKeyDown({ key: "Backspace", preventDefault() {} });
    assert.equal(ProfileSelectionScreen.pinValue, "01");
  } finally {
    ProfileSelectionScreen.submitCompletedPin = originalSubmit;
  }
});

test("Profile PIN native numeric input feeds the shared string buffer", async () => {
  globalThis.__profileSyncService = {};
  const { ProfileSelectionScreen } = await loadProfileSelectionScreen();
  const originalSubmit = ProfileSelectionScreen.submitCompletedPin;
  const submitted = [];
  preparePinEntry(ProfileSelectionScreen);
  ProfileSelectionScreen.submitCompletedPin = async (pin) => submitted.push(pin);

  try {
    await ProfileSelectionScreen.handleNativePinInput("0123");
    assert.equal(ProfileSelectionScreen.pinValue, "0123");
    assert.deepEqual(submitted, ["0123"]);
  } finally {
    ProfileSelectionScreen.submitCompletedPin = originalSubmit;
  }
});

test("Profile PIN verify and set flows pass the unchanged string PIN to ProfileSyncService", async () => {
  const calls = [];
  globalThis.__profileSyncService = {
    verifyProfilePin: async (...args) => {
      calls.push(["verify", ...args]);
      return { unlocked: true, retryAfterSeconds: 0 };
    },
    setProfilePin: async (...args) => {
      calls.push(["set", ...args]);
      return true;
    }
  };
  const { ProfileSelectionScreen } = await loadProfileSelectionScreen();
  const originalActivateProfile = ProfileSelectionScreen.activateProfile;
  const originalToast = ProfileSelectionScreen.setPinActionMessage;
  const originalClose = ProfileSelectionScreen.closePinOverlay;
  preparePinEntry(ProfileSelectionScreen);
  ProfileSelectionScreen.activateProfile = async () => {};
  ProfileSelectionScreen.setPinActionMessage = () => {};
  ProfileSelectionScreen.closePinOverlay = () => {};

  try {
    await ProfileSelectionScreen.submitCompletedPin("0123");
    assert.deepEqual(calls, [["verify", "4", "0123"]]);

    calls.length = 0;
    preparePinEntry(ProfileSelectionScreen, "set");
    ProfileSelectionScreen.setPinActionMessage = () => {};
    ProfileSelectionScreen.closePinOverlay = () => {};
    await ProfileSelectionScreen.submitCompletedPin("0123");
    assert.deepEqual(calls, [["set", "4", "0123", null]]);
  } finally {
    ProfileSelectionScreen.activateProfile = originalActivateProfile;
    ProfileSelectionScreen.setPinActionMessage = originalToast;
    ProfileSelectionScreen.closePinOverlay = originalClose;
  }
});

test("cancelling the startup PIN prevents a pending verification from activating the profile", async () => {
  let finishVerification;
  globalThis.__profileSyncService = {
    verifyProfilePin: () =>
      new Promise((resolve) => {
        finishVerification = resolve;
      })
  };
  const { ProfileSelectionScreen } = await loadProfileSelectionScreen();
  preparePinEntry(ProfileSelectionScreen);
  ProfileSelectionScreen.pinOverlayState.startup = true;
  const activateProfile = ProfileSelectionScreen.activateProfile;
  ProfileSelectionScreen.activateProfile = async () => assert.fail("Activated after cancellation");

  try {
    const pending = ProfileSelectionScreen.submitCompletedPin("0123");
    assert.equal(ProfileSelectionScreen.consumeBackRequest(), true);
    finishVerification({ unlocked: true });
    await pending;
    assert.equal(ProfileSelectionScreen.pinOverlayState, null);
    assert.equal(ProfileSelectionScreen.isPinOperationInProgress, false);
  } finally {
    clearTimeout(ProfileSelectionScreen.pinTransitionTimer);
    ProfileSelectionScreen.activateProfile = activateProfile;
  }
});

test("Profile PIN overlay omits the virtual keypad and uses one native numeric input", async () => {
  globalThis.__profileSyncService = {};
  const { ProfileSelectionScreen } = await loadProfileSelectionScreen();
  preparePinEntry(ProfileSelectionScreen);

  const markup = ProfileSelectionScreen.renderPinOverlay();
  assert.doesNotMatch(markup, /profile-pin-keypad/);
  assert.match(markup, /data-role="native-pin-input"/);
});

// What a locked profile says when there is no connection to check the PIN
// against.
//
// The PIN is verified on the server, so offline there is nothing to verify it
// with and the attempt fails the same way a server error does. Both produced
// "Could not verify PIN. Try again." -- advice that cannot be followed, since
// trying again cannot work until the connection returns.
async function pinErrorAfterFailedVerify(onLine) {
  globalThis.__profileSyncService = {
    verifyProfilePin: async () => null
  };
  const { ProfileSelectionScreen } = await loadProfileSelectionScreen();
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const originalShake = ProfileSelectionScreen.triggerPinShake;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine } });
  preparePinEntry(ProfileSelectionScreen);
  ProfileSelectionScreen.triggerPinShake = () => {};
  try {
    await ProfileSelectionScreen.submitCompletedPin("0123");
    return ProfileSelectionScreen.pinOverlayError;
  } finally {
    ProfileSelectionScreen.triggerPinShake = originalShake;
    if (originalNavigator) {
      Object.defineProperty(globalThis, "navigator", originalNavigator);
    } else {
      delete globalThis.navigator;
    }
  }
}

test("a locked profile offline says it needs a connection, not to try again", async () => {
  const message = await pinErrorAfterFailedVerify(false);
  assert.match(message, /connection/i);
  assert.doesNotMatch(message, /Try again\.$/);
});

// A failure with a connection is a different fault, and trying again is the
// right advice for it.
test("a verify failure with a connection still says to try again", async () => {
  const message = await pinErrorAfterFailedVerify(true);
  assert.match(message, /Try again/);
  assert.doesNotMatch(message, /connection/i);
});

test("Profile selection reveals its contents from below when the picker opens", async () => {
  const [source, css] = await Promise.all([
    readFile(new URL("./profileSelectionScreen.js", import.meta.url), "utf8"),
    readFile(new URL("../../../css/components.css", import.meta.url), "utf8")
  ]);

  assert.match(
    source,
    /this\.clearProfileEntryState\(\);\s*this\.profileRouteEnterPending = true;/
  );
  assert.match(
    source,
    /profileEntryPending =\s*this\.profileRouteEnterPending && !isPinActive && canAnimateProfileEntry\(\)/
  );
  assert.match(
    source,
    /profileEntryHeldForSplash = profileEntryPending && isStartupSplashVisible\(\)/
  );
  assert.match(source, /this\.startProfileEntryAfterStartupSplash\(\)/);
  assert.match(source, /screen\.classList\.add\("profile-route-enter"\)/);
  assert.match(source, /--profile-card-enter-delay:/);
  assert.equal((source.match(/this\.renderAfterProfileEntry\(\)/g) || []).length, 2);
  assert.match(css, /@keyframes profileRouteReveal/);
  assert.match(css, /@keyframes profileRouteCardReveal/);
  assert.match(
    css,
    /\.profile-screen\.profile-route-enter \.profile-card\s*\{[^}]*profileRouteCardReveal/
  );
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.profile-screen\.profile-route-enter \.profile-card/
  );
});

test("Background avatar renders wait for the profile reveal to finish", async () => {
  const { ProfileSelectionScreen } = await loadProfileSelectionScreen();
  const originalRender = ProfileSelectionScreen.render;
  const originalHold = ProfileSelectionScreen.profileEntryRenderHold;
  const originalQueued = ProfileSelectionScreen.profileEntryQueuedRender;
  let renders = 0;
  ProfileSelectionScreen.render = () => {
    renders += 1;
  };
  ProfileSelectionScreen.profileEntryRenderHold = true;
  ProfileSelectionScreen.profileEntryQueuedRender = false;
  try {
    ProfileSelectionScreen.renderAfterProfileEntry();
    assert.equal(renders, 0);
    assert.equal(ProfileSelectionScreen.profileEntryQueuedRender, true);

    ProfileSelectionScreen.profileEntryRenderHold = false;
    ProfileSelectionScreen.renderAfterProfileEntry();
    assert.equal(renders, 1);
  } finally {
    ProfileSelectionScreen.render = originalRender;
    ProfileSelectionScreen.profileEntryRenderHold = originalHold;
    ProfileSelectionScreen.profileEntryQueuedRender = originalQueued;
  }
});

test("The first profile reveal waits for the startup splash to start fading", async () => {
  const { ProfileSelectionScreen } = await loadProfileSelectionScreen();
  const originalRouterScreen = globalThis.__profileRouterCurrentScreen;
  const originalBootGuard = globalThis.NuvioBootGuard;
  const originalContainer = ProfileSelectionScreen.container;
  const originalGetRenderedPin = ProfileSelectionScreen.getRenderedPinOverlayState;
  const originalHold = ProfileSelectionScreen.holdProfileEntryRenders;
  const addedClasses = [];
  let holdCalls = 0;
  let splashVisible = true;

  globalThis.__profileRouterCurrentScreen = ProfileSelectionScreen;
  globalThis.NuvioBootGuard = { isSplashVisible: () => splashVisible };
  ProfileSelectionScreen.container = {
    querySelector: () => ({
      classList: {
        contains: () => false,
        add: (name) => addedClasses.push(name)
      }
    })
  };
  ProfileSelectionScreen.getRenderedPinOverlayState = () => null;
  ProfileSelectionScreen.holdProfileEntryRenders = () => {
    holdCalls += 1;
  };

  try {
    ProfileSelectionScreen.startProfileEntryAfterStartupSplash();
    await new Promise((resolve) => setTimeout(resolve, 160));
    assert.deepEqual(addedClasses, []);
    assert.equal(holdCalls, 0);

    splashVisible = false;
    await new Promise((resolve) => setTimeout(resolve, 160));
    assert.deepEqual(addedClasses, ["profile-route-enter"]);
    assert.equal(holdCalls, 1);
  } finally {
    ProfileSelectionScreen.clearProfileEntryState();
    ProfileSelectionScreen.container = originalContainer;
    ProfileSelectionScreen.getRenderedPinOverlayState = originalGetRenderedPin;
    ProfileSelectionScreen.holdProfileEntryRenders = originalHold;
    if (originalRouterScreen === undefined) {
      delete globalThis.__profileRouterCurrentScreen;
    } else {
      globalThis.__profileRouterCurrentScreen = originalRouterScreen;
    }
    if (originalBootGuard === undefined) {
      delete globalThis.NuvioBootGuard;
    } else {
      globalThis.NuvioBootGuard = originalBootGuard;
    }
  }
});
