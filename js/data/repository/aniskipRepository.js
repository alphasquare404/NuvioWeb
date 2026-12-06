import { ANISKIP_API_URL } from "../../config.js";
import { mapAniSkipPayload } from "../../core/player/skipIntervals.js";

// AniSkip answers with explicit ends, so it needs no closing heuristic. It is keyed
// by MyAnimeList id and its own episode number; the caller resolves both.
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_EMPTY_TTL_MS = 2 * 60 * 1000;
const CACHE_LIMIT = 200;
const REQUEST_TIMEOUT_MS = 3500;
const SKIP_TYPES = ["op", "ed", "recap", "mixed-op", "mixed-ed"];

const cache = new Map();

function normalizeBaseUrl(value = "") {
  const normalized = String(value || "").trim();
  if (!normalized) return "";
  return normalized.endsWith("/") ? normalized : `${normalized}/`;
}

function readCache(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.intervals;
}

function writeCache(key, intervals) {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  // A failed or empty lookup is retried soon instead of hiding skip data for a day.
  cache.set(key, {
    intervals,
    expiresAt: Date.now() + (intervals.length ? CACHE_TTL_MS : CACHE_EMPTY_TTL_MS)
  });
}

function clampIntervals(intervals, durationSeconds) {
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration <= 0) return intervals;
  return intervals
    .map((interval) => ({
      ...interval,
      endTime: Math.min(interval.endTime, duration)
    }))
    .filter((interval) => interval.startTime < duration && interval.endTime > interval.startTime);
}

async function requestJson(url, fetchImpl) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      mode: "cors",
      cache: "no-store",
      ...(controller?.signal ? { signal: controller.signal } : {})
    });
    if (!response.ok) return { ok: false };
    return { ok: true, data: await response.json() };
  } catch {
    // A refusal is not "no timestamps exist"; the next attempt must ask again.
    return { ok: false };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function getAniSkipIntervals(
  { malId = "", episode = 0, durationSeconds = 0 } = {},
  { fetchImpl = fetch, baseUrl = ANISKIP_API_URL } = {}
) {
  const normalizedMal = String(malId || "").trim();
  const episodeNumber = Number(episode);
  if (!/^[1-9]\d*$/.test(normalizedMal) || !Number.isFinite(episodeNumber) || episodeNumber <= 0)
    return [];
  const base = normalizeBaseUrl(baseUrl);
  if (!base) return [];
  const key = `${normalizedMal}:${episodeNumber}`;
  const cached = readCache(key);
  if (cached) return cached;

  const url = new URL(`skip-times/${encodeURIComponent(normalizedMal)}/${episodeNumber}`, base);
  for (const type of SKIP_TYPES) url.searchParams.append("types[]", type);
  const duration = Number(durationSeconds);
  url.searchParams.set(
    "episodeLength",
    Number.isFinite(duration) && duration > 0 ? String(Math.round(duration)) : "0"
  );
  const payload = await requestJson(url.toString(), fetchImpl);
  // Only an answered request is an answer: a refusal is retried on the next attempt
  // instead of hiding skip times behind an empty cache entry.
  if (!payload.ok) return [];
  const intervals = clampIntervals(mapAniSkipPayload(payload.data || {}), durationSeconds);
  writeCache(key, intervals);
  return intervals;
}

export function clearAniSkipCache() {
  cache.clear();
}
