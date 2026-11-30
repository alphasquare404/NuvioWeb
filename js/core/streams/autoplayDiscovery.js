import { flattenStreams, mergeStreamItems } from "./streamList.js";

// Route history carries only the id. The request and its provider credentials stay in memory.
let active = null;
let sequence = 0;

export function autoplayDiscovery(id) {
  return id && active?.id === id ? active : null;
}

export function startAutoplayDiscovery(deadlineAt, signal) {
  active?.cancel();
  const controller = new AbortController();
  const listeners = new Set();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  let timer;
  const search = {
    id: ++sequence,
    streams: [],
    complete: false,
    completedGroups: new Set(),
    providers: new Map(),
    signal: controller.signal,
    update(result) {
      if (this.complete) return;
      this.streams = mergeStreamItems(this.streams, flattenStreams(result));
      notify();
    },
    finish() {
      this.complete = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      notify();
    },
    cancel() {
      this.finish();
      controller.abort();
    },
    waitFor(select, stopSignal) {
      return new Promise((resolve) => {
        const check = () => {
          const next = stopSignal?.aborted ? null : select(this.streams);
          if (!next && !this.complete && !stopSignal?.aborted) return;
          listeners.delete(check);
          stopSignal?.removeEventListener("abort", check);
          resolve(next);
        };
        listeners.add(check);
        stopSignal?.addEventListener("abort", check, { once: true });
        check();
      });
    }
  };
  const cancel = () => search.cancel();
  active = search;
  if (signal?.aborted) cancel();
  else {
    signal?.addEventListener("abort", cancel, { once: true });
    if (Number.isFinite(deadlineAt)) {
      timer = setTimeout(cancel, Math.max(0, deadlineAt - Date.now()));
      timer.unref?.();
    }
  }
  return search;
}
