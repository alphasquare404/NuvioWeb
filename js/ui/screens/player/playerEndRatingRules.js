export function isConfirmedSeriesFinale(meta, season, episode) {
  if (
    !meta ||
    !/^(ended|canceled|cancelled|finished|completed)$/i.test(String(meta.status || "").trim())
  )
    return false;
  const matches = (entry) =>
    Number(entry?.season ?? entry?.season_number) === Number(season) &&
    Number(entry?.episode ?? entry?.episode_number ?? entry?.number) === Number(episode) &&
    Number(season) > 0 &&
    Number(episode) > 0;
  const explicit = meta.last_episode_to_air || meta.lastEpisodeToAir;
  if (explicit) return matches(explicit);
  if (!Array.isArray(meta.videos) || !meta.videos.length) return false;
  const regular = meta.videos.filter(
    (entry) => Number(entry?.season) > 0 && Number(entry?.episode ?? entry?.number) > 0
  );
  regular.sort(
    (a, b) =>
      Number(b.season) - Number(a.season) ||
      Number(b.episode ?? b.number) - Number(a.episode ?? a.number)
  );
  return Boolean(regular.length && matches(regular[0]));
}

export function shouldOfferEndRating({ position, duration, intervals = [] }) {
  if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0 || position < 0)
    return false;
  const valid = intervals.filter(
    (entry) =>
      Number.isFinite(Number(entry?.startTime)) &&
      Number.isFinite(Number(entry?.endTime)) &&
      Number(entry.endTime) > Number(entry.startTime) &&
      Number(entry.startTime) >= 0 &&
      Number(entry.startTime) < duration
  );
  const credits = valid.filter(
    (entry) =>
      Number(entry.startTime) >= duration / 2 &&
      !/\bscene\b/i.test(String(entry.title || "")) &&
      /^(outro|ed|mixed-ed|credits|movie-credits)$/i.test(String(entry.type || ""))
  );
  const post = valid.filter(
    (entry) =>
      Number(entry.startTime) >= duration / 2 &&
      /^(post-credits|postcredits|post_credits)$/i.test(String(entry.type || ""))
  );
  if (!credits.length && !post.length) return position / duration >= 0.99;
  const start = credits.length ? Math.min(...credits.map((entry) => Number(entry.startTime))) : 0;
  const postEnd = Math.min(duration, Math.max(0, ...post.map((entry) => Number(entry.endTime))));
  return position >= Math.max(start, postEnd);
}

// Pausing preserves elapsed time; cancellation wakes all waiters.
export class PausableCountdown {
  constructor(ms, now = () => performance.now()) {
    this.remaining = ms;
    this.now = now;
    this.started = now();
    this.paused = false;
    this.cancelled = false;
    this.waiters = new Set();
  }
  remainingMs() {
    return Math.max(0, this.remaining - (this.paused ? 0 : this.now() - this.started));
  }
  wake() {
    for (const wake of [...this.waiters]) wake();
  }
  pause() {
    if (this.paused || this.cancelled) return;
    this.remaining = this.remainingMs();
    this.paused = true;
    this.wake();
  }
  resume() {
    if (!this.paused || this.cancelled) return;
    this.started = this.now();
    this.paused = false;
    this.wake();
  }
  cancel() {
    this.cancelled = true;
    this.wake();
  }
  async wait(onTick = () => {}) {
    while (!this.cancelled) {
      const remaining = this.remainingMs();
      onTick(Math.ceil(remaining / 1000));
      if (this.cancelled) return false;
      if (!remaining && !this.paused) return true;
      await new Promise((resolve) => {
        let timer;
        const wake = () => {
          clearTimeout(timer);
          this.waiters.delete(wake);
          resolve();
        };
        this.waiters.add(wake);
        if (!this.paused) timer = setTimeout(wake, Math.min(1000, remaining));
      });
    }
    return false;
  }
}
