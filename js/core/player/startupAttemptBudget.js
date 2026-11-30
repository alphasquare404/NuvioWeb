const STALL_MS = 15000;
const SOURCE_MS = 45000;
const MAX_WITH_FALLBACK_MS = 60000;

// One budget belongs to the selected file. Retries on the same file retain it.
export class StartupAttemptBudget {
  constructor(now) {
    this.restart(now);
  }

  restart(now) {
    this.started = now;
    this.progressAt = now;
    this.deadline = now + SOURCE_MS;
    this.hasExtended = false;
    this.pausedAt = null;
    this.milestones = new Map();
  }

  progress(key, value, now) {
    if (!Number.isFinite(value) || value <= (this.milestones.get(key) ?? 0)) return false;
    this.milestones.set(key, value);
    this.progressAt = now;
    return true;
  }

  startFallback(now) {
    this.progressAt = now;
    this.milestones.clear();
    if (!this.hasExtended && now + STALL_MS > this.deadline) {
      this.deadline = Math.min(this.started + MAX_WITH_FALLBACK_MS, now + STALL_MS);
      this.hasExtended = true;
    }
  }

  pause(now) {
    this.pausedAt ??= now;
  }

  resume(now) {
    if (this.pausedAt === null) return;
    const elapsed = now - this.pausedAt;
    this.started += elapsed;
    this.deadline += elapsed;
    this.progressAt += elapsed;
    this.pausedAt = null;
  }

  state(now) {
    if (this.pausedAt !== null) return "waiting-for-user";
    if (now >= this.deadline) return "expired";
    return now - this.progressAt >= STALL_MS ? "stalled" : "loading";
  }

  canStartFallback(now) {
    // Allow the scheduler tick that detects the initial 45 s deadline.
    return this.hasExtended ? now < this.deadline : now < this.started + MAX_WITH_FALLBACK_MS;
  }
}
