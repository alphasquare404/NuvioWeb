(function installNuvioBootGuard(window, document) {
  "use strict";

  if (window.NuvioBootGuard) return;

  var OVERLAY_ID = "nuvio-boot-error";
  var active = true;
  var lastStage = "Loading startup files";

  // The application shell is empty while authentication and profile locks
  // load, so the splash exists before the app bundle gets a chance to paint.
  var splash = document.body && document.createElement("div");
  if (splash) {
    splash.id = "nuvio-startup-splash";
    splash.setAttribute("aria-hidden", "true");
    splash.innerHTML =
      '<img src="assets/brand/app_logo_wordmark.png" data-theme-brand-wordmark alt="">';
    document.body.appendChild(splash);
  }

  // The launch reveal is an SVG/Lottie animation rendered into the page. Unlike
  // an autoplaying video, it is ordinary DOM work, so Safari and an installed
  // PWA run it under the same rules as the rest of the interface.
  var LAUNCH_TIMEOUT_MS = 4200;
  // The upstream Android TV gate has a five-second ceiling for Home's first
  // cards. Letting a slow network hold the splash forever would strand it over
  // the skeleton Home the app already knows how to show.
  var HOME_WAIT_FALLBACK_MS = 5000;
  // This branch has no App Icon selector, so the original Nuvio artwork is the
  // only launch intro. The other upstream theme variants are not shipped here.
  var LAUNCH_SYMBOL = "assets/brand/launch_symbol.png";
  var LAUNCH_LOTTIE_RUNTIME = "assets/libs/lottie_light.min.js";
  var LAUNCH_ANIMATION_DATA = "assets/brand/splash.json";
  var launchIntro = null;
  var launchMode = "animate";
  var pendingSplashHide = false;
  var homeWaitTimer = null;
  var lottieRuntimePromise = null;

  function text(value) {
    return value === undefined || value === null || value === "" ? "Unavailable" : String(value);
  }

  function removeOverlay() {
    var overlay = document.getElementById(OVERLAY_ID);
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  function showError(message, details, code) {
    if (!active || !document.body) return;
    removeSplash();
    removeOverlay();

    var overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.setAttribute("role", "alert");
    overlay.style.cssText =
      "position:fixed;z-index:2147483647;inset:0;box-sizing:border-box;background:#0d0d0d;" +
      "color:#f5f5f5;font-family:Arial,sans-serif;display:flex;align-items:center;" +
      "justify-content:center;padding:32px;";

    var card = document.createElement("div");
    card.style.cssText = "width:100%;max-width:760px;text-align:center;";
    var title = document.createElement("div");
    title.style.cssText = "font-size:clamp(28px,5vw,44px);line-height:1.15;font-weight:700;margin-bottom:22px;";
    title.textContent = "Nuvio could not start";
    var description = document.createElement("div");
    description.style.cssText = "font-size:18px;line-height:1.45;color:#c9c9c9;margin:0 auto 24px;";
    description.textContent = text(message);
    var diagnostic = document.createElement("div");
    diagnostic.style.cssText =
      "box-sizing:border-box;text-align:left;white-space:pre-wrap;word-break:break-word;" +
      "font-family:monospace;font-size:14px;line-height:1.45;color:#ddd;background:#181818;" +
      "border:1px solid #343434;border-radius:14px;padding:18px;margin:0 auto 24px;";
    diagnostic.textContent = "Code: " + text(code || "BOOT-ERROR") + "\nStage: " + text(lastStage) + "\nDetails: " + text(details);
    var retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Retry";
    retry.style.cssText = "min-width:140px;padding:12px 24px;border:0;border-radius:10px;background:#fff;color:#111;font-size:16px;font-weight:700;";
    retry.onclick = function retryBoot() { window.location.reload(); };

    card.appendChild(title);
    card.appendChild(description);
    card.appendChild(diagnostic);
    card.appendChild(retry);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    try { retry.focus(); } catch {}
  }

  function formatRuntimeError(message, source, line, column, error) {
    var parts = [];
    var errorText = error && (error.stack || error.message);
    if (errorText) parts.push(String(errorText));
    else if (message) parts.push(String(message));
    if (source) parts.push(String(source) + ":" + Number(line || 0) + ":" + Number(column || 0));
    return parts.join("\n");
  }

  function prefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (_error) {
      return false;
    }
  }

  function readLaunchMode() {
    try {
      if (window.localStorage.getItem("startupSplashEnabled") === "false") {
        return "off";
      }
    } catch (_error) {
      // Storage may be unavailable before the first run; animate by default.
    }
    // The app is browser-only here; there is no Android launch frame to keep.
    if (prefersReducedMotion()) {
      return "plain";
    }
    return "animate";
  }

  function hideSplash() {
    if (!splash || splash.style.opacity === "0") {
      return;
    }
    if (homeWaitTimer) {
      window.clearTimeout(homeWaitTimer);
      homeWaitTimer = null;
    }
    splash.style.opacity = "0";
    window.setTimeout(removeSplash, 400);
  }

  function removeSplash() {
    clearLaunchIntro();
    if (homeWaitTimer) {
      window.clearTimeout(homeWaitTimer);
      homeWaitTimer = null;
    }
    if (splash && splash.parentNode) {
      splash.parentNode.removeChild(splash);
    }
    splash = null;
  }

  function blockKeysDuringLaunchIntro(event) {
    var key = event.keyCode;
    if (launchIntro && !launchIntro.done && key !== 8 && key !== 27 && key !== 461 && key !== 10009) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function clearLaunchIntro() {
    if (!launchIntro) {
      return;
    }
    var intro = launchIntro;
    launchIntro = null;
    window.clearTimeout(intro.timer);
    if (intro.controller && typeof intro.controller.abort === "function") {
      try {
        intro.controller.abort();
      } catch (_error) {
        // An already completed fetch ignores the abort.
      }
    }
    if (intro.lottie && typeof intro.lottie.destroy === "function") {
      try {
        intro.lottie.destroy();
      } catch (_error) {
        // The animation may already be gone with the splash.
      }
    }
    window.removeEventListener("keydown", blockKeysDuringLaunchIntro, true);
  }

  function finishLaunchIntro(intro, animated) {
    if (launchIntro !== intro || intro.done) {
      return;
    }
    intro.done = true;
    window.clearTimeout(intro.timer);
    if (intro.controller && typeof intro.controller.abort === "function") {
      try {
        intro.controller.abort();
      } catch (_error) {
        // An already completed fetch ignores the abort.
      }
    }
    if (!animated && intro.lottie && typeof intro.lottie.destroy === "function") {
      try {
        intro.lottie.destroy();
      } catch (_error) {
        // The animation may already be gone with the splash.
      }
      intro.lottie = null;
    }
    window.removeEventListener("keydown", blockKeysDuringLaunchIntro, true);
    splash.className = animated
      ? "is-launch-intro is-launch-intro-done"
      : "is-launch-intro is-launch-intro-static";
    if (pendingSplashHide) {
      pendingSplashHide = false;
      hideSplash();
    }
  }

  function armHomeWaitFallback() {
    if (homeWaitTimer || !splash) {
      return;
    }
    homeWaitTimer = window.setTimeout(function releaseSlowHome() {
      homeWaitTimer = null;
      if (!splash || splash.style.opacity === "0") {
        return;
      }
      if (launchIntro && !launchIntro.done) {
        pendingSplashHide = true;
      } else {
        hideSplash();
      }
    }, HOME_WAIT_FALLBACK_MS);
  }

  function loadLottieRuntime() {
    if (window.lottie && typeof window.lottie.loadAnimation === "function") {
      return Promise.resolve(window.lottie);
    }
    if (lottieRuntimePromise) {
      return lottieRuntimePromise;
    }
    lottieRuntimePromise = new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = LAUNCH_LOTTIE_RUNTIME;
      script.async = true;
      script.onload = function lottieRuntimeLoaded() {
        if (window.lottie && typeof window.lottie.loadAnimation === "function") {
          resolve(window.lottie);
        } else {
          reject(new Error("lottie-runtime-unavailable"));
        }
      };
      script.onerror = function lottieRuntimeFailed() {
        reject(new Error("lottie-runtime-failed"));
      };
      (document.head || document.body).appendChild(script);
    }).catch(function (error) {
      lottieRuntimePromise = null;
      throw error;
    });
    return lottieRuntimePromise;
  }

  function fetchLaunchAnimationData(intro) {
    if (typeof window.fetch !== "function") {
      return Promise.reject(new Error("splash-data-fetch-unavailable"));
    }
    var options = {};
    if (typeof window.AbortController === "function") {
      intro.controller = new window.AbortController();
      options.signal = intro.controller.signal;
    }
    return window.fetch(LAUNCH_ANIMATION_DATA, options).then(function (response) {
      if (!response || !response.ok) throw new Error("splash-data-unavailable");
      return response.json();
    });
  }

  function startLottieLaunchIntro(intro) {
    var container = document.createElement("div");
    container.className = "nuvio-launch-animation nuvio-launch-lottie";
    container.setAttribute("aria-hidden", "true");
    splash.appendChild(container);
    intro.timer = window.setTimeout(function timeoutLaunchIntro() {
      if (launchIntro === intro && !intro.done) {
        finishLaunchIntro(intro, false);
      }
    }, LAUNCH_TIMEOUT_MS);

    Promise.all([loadLottieRuntime(), fetchLaunchAnimationData(intro)])
      .then(function (results) {
        if (launchIntro !== intro || intro.done) {
          return;
        }
        var lottie = results[0];
        var animationData = results[1];
        if (!animationData || !Array.isArray(animationData.layers) || !animationData.layers.length) {
          throw new Error("splash-animation-empty");
        }
        var animation = lottie.loadAnimation({
          container: container,
          renderer: "svg",
          loop: false,
          autoplay: true,
          animationData: animationData
        });
        intro.lottie = animation;
        var reveal = function revealLottie() {
          if (launchIntro !== intro || intro.done) {
            return;
          }
          splash.className = "is-launch-intro is-launch-intro-playing";
        };
        animation.addEventListener("DOMLoaded", reveal);
        if (animation.isLoaded === true) {
          reveal();
        }
        animation.addEventListener("complete", function lottieComplete() {
          if (launchIntro !== intro || intro.done) {
            return;
          }
          finishLaunchIntro(intro, true);
        });
        animation.addEventListener("data_failed", function lottieDataFailed() {
          if (launchIntro !== intro || intro.done) {
            return;
          }
          finishLaunchIntro(intro, false);
        });
      })
      .catch(function lottieLaunchFailed() {
        if (launchIntro === intro && !intro.done) {
          finishLaunchIntro(intro, false);
        }
      });
  }

  function startLaunchIntro() {
    if (!splash || !splash.querySelector) {
      return;
    }
    launchMode = readLaunchMode();
    if (launchMode === "plain") {
      return;
    }
    splash.className = "is-launch-intro is-launch-intro-" + launchMode;
    splash.insertAdjacentHTML(
      "beforeend",
      '<img class="nuvio-launch-icon" src="' + LAUNCH_SYMBOL + '" alt="">'
    );
    if (launchMode !== "animate") {
      return;
    }
    var intro = { timer: null, lottie: null, controller: null, done: false };
    launchIntro = intro;
    window.addEventListener("keydown", blockKeysDuringLaunchIntro, true);
    startLottieLaunchIntro(intro);
  }

  function ready(waitForHome) {
    if (active) {
      active = false;
      removeOverlay();
    }
    if (!splash || splash.style.opacity === "0") {
      return;
    }
    // "off" is the runtime's disabled splash: reveal the first screen without
    // holding it for a Home gate that may still be fetching.
    if (waitForHome && launchMode !== "off") {
      armHomeWaitFallback();
      return;
    }
    if (launchIntro && !launchIntro.done) {
      pendingSplashHide = true;
    } else {
      hideSplash();
    }
  }

  window.NuvioBootGuard = {
    stage: function stage(name) { if (active && name) lastStage = String(name); },
    fail: function fail(message, details, code) { showError(message, details, code); },
    scriptFailed: function scriptFailed(source) { showError("A required startup file could not be loaded.", text(source), "BOOT-ASSET"); },
    ready: ready,
    isSplashVisible: function isSplashVisible() { return !!splash && splash.style.opacity !== "0"; },
    isStartupSplashEnabled: function isStartupSplashEnabled() { return launchMode !== "off"; },
    loadScript: function loadScript(source) {
      var script = document.createElement("script");
      script.async = false;
      script.defer = false;
      script.src = source;
      script.onerror = function handleStartupScriptError() { window.NuvioBootGuard.scriptFailed(source); };
      window.NuvioBootGuard.stage("Loading " + source);
      document.body.appendChild(script);
    },
    isActive: function isActive() { return active; }
  };

  var previousOnError = window.onerror;
  window.onerror = function onBootError(message, source, line, column, error) {
    if (active) showError("Something went wrong while the application was starting.", formatRuntimeError(message, source, line, column, error), "BOOT-RUNTIME");
    return typeof previousOnError === "function" ? previousOnError.apply(window, arguments) : false;
  };

  window.addEventListener?.("unhandledrejection", function onBootRejection(event) {
    var reason = event && event.reason;
    if (active) showError("Something went wrong while the application was starting.", reason && (reason.stack || reason.message) ? reason.stack || reason.message : reason, "BOOT-PROMISE");
  });

  startLaunchIntro();
})(window, document);
