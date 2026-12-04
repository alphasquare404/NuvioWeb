const STARTUP_AHEAD_SECONDS = 2;
const MAX_STARTUP_FILL_MS = 1500;

export function decodeStartupDecision({
  hasPicture,
  hasAudio,
  ahead,
  remaining,
  pictureBudgetReached,
  audioBudgetReached,
  waitedMs,
  rate
}) {
  if (!hasPicture || !hasAudio) return null;
  const target = Math.min(STARTUP_AHEAD_SECONDS * rate, remaining);
  if (ahead >= target - 0.02) return "target-buffered";
  if (pictureBudgetReached || audioBudgetReached) return "memory-budget";
  if (waitedMs >= MAX_STARTUP_FILL_MS) return "startup-fill-deadline";
  return null;
}
