const $ = (id) => document.getElementById(id);
const video = $("video");
const status = $("status");
const log = $("log");
const version = document.body.dataset.runtimeVersion;
const assetBase = new URL("./runtime/" + version + "/", location.href);
const memoryStaging = !globalThis.isSecureContext;
let active;
let nextRun = 0;
let runtimeImport;
let closing = false;

function report(event, run, detail = {}) {
  const row = {
    at: new Date().toISOString(),
    event,
    run: run.number,
    trial: run.variant,
    ...detail
  };
  log.value += JSON.stringify(row) + "\n";
  log.scrollTop = log.scrollHeight;
  $("copy-log").disabled = false;
}

function syncControls() {
  $("test-options").disabled = Boolean(active) || closing;
  $("run-test").disabled = Boolean(active) || closing;
  $("stop-test").disabled = !active;
}

function updateMetrics(run, sample) {
  if (active !== run) return;
  const { download, player, processing, event, positionS } = sample;
  const requests = download.sourceFetchesLast60s;
  if (Number.isFinite(requests)) {
    run.peak = Math.max(run.peak, requests);
    $("requests").textContent = String(requests);
    $("peak").textContent = String(run.peak);
  }
  $("ahead").textContent = (player.bufferedAheadS ?? 0) + " dtk";
  $("received").textContent = (download.receivedMiB ?? 0) + " MiB";
  report(event, run, {
    positionS,
    bufferedAheadS: player.bufferedAheadS,
    requestsLast60s: requests,
    rangeRequestsLast60s: download.sourceRangeFetchesLast60s,
    torBoxRequestsLast60s: download.torBoxCdnRequestsLast60s,
    torBox429Last60s: download.torBoxCdn429Last60s,
    peakRequestsLast60s: run.peak,
    rangeAttempts: download.rangeAttempts,
    maxRangeMiB: download.maxRangeMiB,
    receivedMiB: download.receivedMiB,
    downloadMiBPerS: download.mibPerS,
    fileMiB: download.fileMiB,
    sourceCacheMiB: download.sourceDiskMiB,
    sourceRamMiB: download.sourceRamMiB,
    prefetchMiB: download.sourcePrefetchMiB,
    prefetchRequestMiB: download.sourcePrefetchRequestMiB,
    prefetchWaitingForCache: download.sourcePrefetchWaitingForCache,
    prefetchMiBPerS: download.sourcePrefetchMiBPerS,
    estimatedSourceMiBPerS: download.estimatedSourceMiBPerS,
    processedMiB: processing.muxedMiB,
    appendedMiB: player.appendedMiB,
    http: download.lastHttp,
    rangeStep: download.step,
    rangePending: download.pending,
    rangePendingMs: download.pendingRangeMs,
    rangeRetries: download.retries,
    rangeFailure: download.lastFailure,
    mediaSource: player.mediaSource
  });
}

async function endRun(run, event, message, details) {
  if (active !== run) return;
  const positionS = run.runtime?.snapshot().position ?? run.start;
  report(event, run, { positionS, peakRequestsLast60s: run.peak, ...details });
  active = null;
  closing = true;
  syncControls();
  status.textContent = message;
  try {
    await run.runtime?.dispose();
  } catch {
    report("cleanup-failed", run);
  } finally {
    closing = false;
    syncControls();
  }
}

function fail(run, reason) {
  const code = /^[a-z0-9-]{1,80}$/i.test(reason || "") ? reason : "playback-error";
  const message =
    {
      "range-headers-timeout": "Server tidak memberi respons sebelum batas waktu.",
      "range-body-timeout": "Server berhenti mengirim data sebelum potongan selesai.",
      "range-response-invalid":
        "Server mengirim respons yang tidak bisa dipakai untuk membaca potongan video.",
      "required-browser-api-unavailable": "Browser ini belum mendukung Remux untuk halaman uji."
    }[code] || "Pemutaran tidak bisa dilanjutkan.";
  void endRun(run, "failed", message + " Salin log untuk melihat rinciannya.", { reason: code });
}

async function startRun(event) {
  event.preventDefault();
  if (active || closing) return;
  let url;
  const start = $("start").valueAsNumber;
  try {
    url = new URL($("source").value.trim());
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw Error();
  } catch {
    status.textContent = "Masukkan URL file video yang diawali https:// atau http://.";
    $("source").focus();
    return;
  }
  if (!Number.isFinite(start) || start < 0) return;

  const variant = $("variant").value;
  const sourcePrefetchPages = { A: 1, B: 4, C: "adaptive" }[variant];
  const run = { number: ++nextRun, variant, start, peak: 0 };
  active = run;
  syncControls();
  for (const id of ["requests", "peak", "ahead", "received"]) $(id).textContent = "—";
  status.textContent = "Membuka percobaan " + variant + "…";
  report("start", run, {
    version,
    host: url.host,
    startS: start,
    storage: memoryStaging ? "memory" : "disk",
    prefetchMode: variant === "C" ? "adaptive" : "fixed",
    ...(variant === "C" ? {} : { prefetchLimitMiB: sourcePrefetchPages })
  });

  try {
    runtimeImport ??= import(new URL("client-runtime.js", assetBase).href).catch((error) => {
      runtimeImport = undefined;
      throw error;
    });
    const { createClientRemux } = await runtimeImport;
    if (active !== run) return;
    run.runtime = createClientRemux({
      video,
      assetBase,
      version,
      sourcePrefetchPages,
      preferClassicMediaSource: true,
      memoryStaging,
      onMetrics: (data) => updateMetrics(run, data),
      onStatus: (state) => {
        if (active === run && state.autoplayBlocked) status.textContent = "Tekan Play pada video.";
      },
      onError: (reason) => fail(run, reason)
    });
    await run.runtime.start({ url: url.href, start });
  } catch (error) {
    fail(run, error?.message);
  }
}

$("test-form").addEventListener("submit", startRun);
$("stop-test").addEventListener("click", () => {
  if (active) void endRun(active, "stopped", "Percobaan dihentikan. Log siap disalin.");
});
video.addEventListener("playing", () => {
  if (!active) return;
  status.textContent = "Percobaan " + active.variant + " sedang diputar.";
  report("playing", active, { positionS: video.currentTime });
});
video.addEventListener("waiting", () => {
  if (active && !video.paused) status.textContent = "Menunggu potongan video berikutnya…";
});
video.addEventListener("ended", () => {
  if (active) void endRun(active, "completed", "Video selesai. Log siap disalin.");
});
$("copy-log").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(log.value);
    $("copy-result").textContent = "Log disalin.";
  } catch {
    log.focus();
    log.select();
    $("copy-result").textContent = "Log dipilih. Gunakan menu Salin.";
  }
});
