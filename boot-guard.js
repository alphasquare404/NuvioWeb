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

  // Android holds the icon for 350ms, then plays the 60 fps launch reveal.
  // The WebP has no completion event, so the duration is a timer after load.
  var LAUNCH_HOLD_MS = 350;
  var LAUNCH_DURATION_MS = 1350;
  var LAUNCH_VIDEO_END_TIMEOUT_MS = 4000;
  var LAUNCH_LOAD_TIMEOUT_MS = 3000;
  var LAUNCH_FALLBACK_DURATION_MS = 2000;
  // The upstream Android TV gate has a five-second ceiling for Home's first
  // cards. Letting a slow network hold the splash forever would strand it over
  // the skeleton Home the app already knows how to show.
  var HOME_WAIT_FALLBACK_MS = 5000;
  // This branch has no App Icon selector, so the original Nuvio artwork is the
  // only launch intro. The other upstream theme variants are not shipped here.
  var LAUNCH_ICON = "assets/brand/ic_splash_logo.webp";
  var LAUNCH_ANIMATION = "assets/brand/splash.webp";
  var LAUNCH_VIDEO = "assets/brand/splash.mp4";
  var LAUNCH_FALLBACK_ANIMATION = "assets/brand/splash.gif";
  var launchIntro = null;
  var launchMode = "animate";
  var pendingSplashHide = false;
  var homeWaitTimer = null;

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

  // Apple WebKit decodes animated WebP through ImageIO, which rebuilds every
  // frame from frame 0; a 72-frame launch reveal falls behind its own 1.25s
  // clock, so the fixed image timer cuts it off. Use the equivalent H.264
  // reveal there, whose playback ends with an event we can wait for.
  function shouldUseVideoLaunch() {
    try {
      var navigator = window.navigator || {};
      var userAgent = String(navigator.userAgent || "");
      var platform = String(navigator.platform || "");
      var iOS = /iPad|iPhone|iPod/.test(platform) || /iPad|iPhone|iPod/.test(userAgent);
      if (iOS) {
        return true;
      }
      var mac = /Mac/.test(platform) || /Macintosh|Mac OS X/.test(userAgent);
      if (!mac) {
        return false;
      }
      if (Number(navigator.maxTouchPoints || 0) > 1) {
        return true;
      }
      return (
        /AppleWebKit/.test(userAgent) &&
        !/(Chrome|Chromium|CriOS|FxiOS|Edg|OPR)\//.test(userAgent)
      );
    } catch (_error) {
      return false;
    }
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
    if (launchIntro && key !== 8 && key !== 27 && key !== 461 && key !== 10009) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function clearLaunchIntro() {
    if (launchIntro) {
      window.clearTimeout(launchIntro.timer);
      if (launchIntro.media && typeof launchIntro.media.pause === "function") {
        try {
          launchIntro.media.pause();
        } catch (_error) {
          // A media element that has not loaded yet may reject pause().
        }
      }
      window.removeEventListener("keydown", blockKeysDuringLaunchIntro, true);
      launchIntro = null;
    }
  }

  function finishLaunchIntro(intro, animated) {
    if (launchIntro !== intro) {
      return;
    }
    clearLaunchIntro();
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
      if (launchIntro) {
        pendingSplashHide = true;
      } else {
        hideSplash();
      }
    }, HOME_WAIT_FALLBACK_MS);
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
      '<img class="nuvio-launch-icon" src="' + LAUNCH_ICON + '" alt="">'
    );
    if (launchMode !== "animate") {
      return;
    }
    var useVideo = shouldUseVideoLaunch();
    if (!useVideo && !window.Image) {
      return;
    }

    var intro = { timer: null, media: null };
    launchIntro = intro;
    if (useVideo) {
      var video = document.createElement("video");
      intro.media = video;
      video.className = "nuvio-launch-animation";
      video.autoplay = true;
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.setAttribute("autoplay", "");
      video.setAttribute("muted", "");
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.setAttribute("preload", "auto");
      video.setAttribute("poster", LAUNCH_ICON);
      video.setAttribute("aria-hidden", "true");
      var fallbackLaunchVideo = function fallbackLaunchVideo() {
        if (launchIntro !== intro || intro.media !== video) {
          return;
        }
        window.clearTimeout(intro.timer);
        try {
          video.pause();
        } catch (_error) {
          // A video that has not loaded yet may reject pause().
        }
        if (video.parentNode) {
          video.parentNode.removeChild(video);
        }
        if (!window.Image) {
          finishLaunchIntro(intro, false);
          return;
        }
        // Low Power Mode refuses play() even for a muted inline video. The GIF
        // reveal has no autoplay policy to fight, so it still plays there.
        var image = new window.Image();
        intro.media = image;
        image.className = "nuvio-launch-animation";
        image.alt = "";
        image.onerror = function failFallbackLaunch() {
          finishLaunchIntro(intro, false);
        };
        image.onload = function playFallbackLaunch() {
          if (launchIntro !== intro) {
            return;
          }
          window.clearTimeout(intro.timer);
          splash.className = "is-launch-intro is-launch-intro-playing";
          intro.timer = window.setTimeout(function completeFallbackLaunch() {
            finishLaunchIntro(intro, true);
          }, LAUNCH_FALLBACK_DURATION_MS);
        };
        splash.className = "is-launch-intro is-launch-intro-animate";
        intro.timer = window.setTimeout(function failFallbackLaunchLoad() {
          finishLaunchIntro(intro, false);
        }, LAUNCH_LOAD_TIMEOUT_MS);
        splash.appendChild(image);
        image.src = LAUNCH_FALLBACK_ANIMATION;
      };
      video.onplaying = function videoLaunchStarted() {
        if (launchIntro !== intro || intro.media !== video) {
          return;
        }
        splash.className = "is-launch-intro is-launch-intro-playing";
        window.clearTimeout(intro.timer);
        intro.timer = window.setTimeout(function fallbackStalledLaunchVideo() {
          fallbackLaunchVideo();
        }, LAUNCH_VIDEO_END_TIMEOUT_MS);
      };
      video.onended = function videoLaunchEnded() {
        if (intro.media !== video) {
          return;
        }
        finishLaunchIntro(intro, true);
      };
      video.onerror = function failLaunchVideo() {
        fallbackLaunchVideo();
      };
      intro.timer = window.setTimeout(function loadLaunchVideo() {
        intro.timer = window.setTimeout(function failLaunchVideoLoad() {
          fallbackLaunchVideo();
        }, LAUNCH_LOAD_TIMEOUT_MS);
        splash.appendChild(video);
        video.src = LAUNCH_VIDEO;
        // Keep the static launch frame over the video while it loads, then
        // hide it once playback really starts. The video must stay displayed
        // here; WebKit does not reliably autoplay a hidden media element.
        splash.className = "is-launch-intro is-launch-intro-video-loading";
        try {
          var playback = video.play();
          if (playback && typeof playback.catch === "function") {
            playback.catch(function playLaunchVideoFailed() {
              fallbackLaunchVideo();
            });
          }
        } catch (_error) {
          fallbackLaunchVideo();
        }
      }, LAUNCH_HOLD_MS);
      window.addEventListener("keydown", blockKeysDuringLaunchIntro, true);
      return;
    }

    var image = new window.Image();
    intro.media = image;
    image.className = "nuvio-launch-animation";
    image.alt = "";
    image.onerror = function failLaunchIntro() {
      finishLaunchIntro(intro, false);
    };
    image.onload = function playLaunchIntro() {
      if (launchIntro !== intro) {
        return;
      }
      window.clearTimeout(intro.timer);
      splash.className = "is-launch-intro is-launch-intro-playing";
      intro.timer = window.setTimeout(function completeLaunchIntro() {
        finishLaunchIntro(intro, true);
      }, LAUNCH_DURATION_MS);
    };

    // Match Android TV: play while the app loads so a ready Home is never
    // covered by a completed animation and the remote is blocked for it.
    intro.timer = window.setTimeout(function loadLaunchAnimation() {
      intro.timer = window.setTimeout(image.onerror, LAUNCH_LOAD_TIMEOUT_MS);
      splash.appendChild(image);
      image.src = LAUNCH_ANIMATION;
    }, LAUNCH_HOLD_MS);
    window.addEventListener("keydown", blockKeysDuringLaunchIntro, true);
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
    if (launchIntro) {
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
