const WINDOW_MS = 60_000;

export function isTorBoxCdnHost(hostname) {
  return hostname === "tb-cdn.pw" || hostname.endsWith(".tb-cdn.pw");
}

export function retryAfterMs(headers, now = Date.now()) {
  const value = headers.get("retry-after")?.trim();
  if (!value) return null;
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(delay) ? Math.max(0, delay) : null;
}

export function createSourceHttpMetrics({ log = console.warn } = {}) {
  const recent = [];
  let last429;
  let lastWarning = -Infinity;
  const prune = (now) => {
    while (recent.length && recent[0].at <= now - WINDOW_MS) recent.shift();
  };

  function snapshot(now = Date.now()) {
    prune(now);
    let fetches = 0;
    let heads = 0;
    let torBox = 0;
    let responses429 = 0;
    let torBox429 = 0;
    for (const event of recent) {
      if (event.type === "request") {
        fetches++;
        if (event.head) heads++;
        if (event.torBoxCdn) torBox++;
      } else {
        if (event.redirectedToTorBoxCdn) torBox++;
        if (event.rateLimited) {
          responses429++;
          if (event.torBoxCdn) torBox429++;
        }
      }
    }
    return {
      sourceFetchesLast60s: fetches,
      sourceRangeFetchesLast60s: fetches - heads,
      sourceHeadFetchesLast60s: heads,
      torBoxCdnRequestsLast60s: torBox,
      responses429Last60s: responses429,
      torBoxCdn429Last60s: torBox429,
      last429AgoMs: last429 ? Math.max(0, now - last429.at) : null,
      last429RetryAfterMs: last429?.retryAfterMs ?? null
    };
  }

  return {
    record(event) {
      prune(event.at);
      recent.push(event);
      if (event.rateLimited) {
        last429 = event;
        if (event.at - lastWarning >= 5000) {
          lastWarning = event.at;
          log("[Source HTTP] 429", {
            source: event.torBoxCdn ? "torbox-cdn" : "media-source",
            ...snapshot(event.at)
          });
        }
      }
    },
    snapshot
  };
}
