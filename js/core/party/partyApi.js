// Watch party RPCs, modelled on NuvioTVSmart core/party/PartyApi.kt.
//
// The backend is whatever the deployment configures: SUPABASE_URL is the primary,
// SUPABASE_FALLBACK_URL is tried when the primary is unreachable or simply does not
// publish the watch_party_* functions. No host is hardcoded here.
import { SUPABASE_ANON_KEY, SUPABASE_FALLBACK_URL, SUPABASE_URL } from "../../config.js";
import { AuthManager } from "../auth/authManager.js";
import { SessionStore } from "../storage/sessionStore.js";
import {
  compactJson,
  decodePartyChatMessage,
  decodePartyPreview,
  decodePartySnapshot
} from "./partyModels.js";

const REQUEST_TIMEOUT_MS = 15000;
const RETRYABLE_STATUSES = new Set([
  408, 425, 500, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530
]);

function normalizeBaseUrl(value = "") {
  return String(value || "")
    .trim()
    .replace(/\/+$/, "");
}

function candidateBaseUrls() {
  return [SUPABASE_URL, SUPABASE_FALLBACK_URL]
    .map(normalizeBaseUrl)
    .filter(Boolean)
    .filter((value, index, list) => list.indexOf(value) === index);
}

// The base that last answered successfully. Realtime uses it too, so the socket
// never connects to a different backend than the RPCs.
let activeBaseUrl = normalizeBaseUrl(SUPABASE_URL);

export function partyBackendUrl() {
  return activeBaseUrl;
}

export function partyApiKey() {
  return SUPABASE_ANON_KEY;
}

function isNetworkError(error) {
  const name = String(error?.name || "").toLowerCase();
  const message = String(error?.message || error || "").toLowerCase();
  return (
    name === "typeerror" ||
    name === "aborterror" ||
    message.includes("failed to fetch") ||
    message.includes("network") ||
    message.includes("load failed") ||
    message.includes("connection") ||
    message.includes("ssl")
  );
}

function isMissingFunction(status, code) {
  return Number(status) === 404 || code === "PGRST202" || code === "42883";
}

async function errorFor(response) {
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    /* The status is the only information available. */
  }
  const error = new Error(String(payload?.message || `HTTP ${response.status}`));
  error.status = Number(response.status) || 0;
  error.code = payload?.code || null;
  error.details = payload?.details ?? null;
  error.hint = payload?.hint ?? null;
  return error;
}

async function postRpc(baseUrl, functionName, params, token) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  try {
    const response = await fetch(`${baseUrl}/rest/v1/rpc/${functionName}`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(params || {}),
      ...(controller?.signal ? { signal: controller.signal } : {})
    });
    if (!response.ok) throw await errorFor(response);
    return await response.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function rpc(functionName, params = {}) {
  await AuthManager.refreshSessionIfNeeded?.();
  const token = SessionStore.accessToken;
  const bases = candidateBaseUrls();
  if (!bases.length) {
    const error = new Error("Watch party backend is not configured");
    error.code = "unavailable";
    throw error;
  }
  let lastError = null;
  for (const baseUrl of bases) {
    try {
      const value = await postRpc(baseUrl, functionName, params, token);
      activeBaseUrl = baseUrl;
      return value;
    } catch (error) {
      lastError = error;
      const status = Number(error?.status || 0);
      const retryable =
        isNetworkError(error) ||
        RETRYABLE_STATUSES.has(status) ||
        isMissingFunction(status, error.code);
      // Auth, permission and validation answers belong to this backend and must not
      // be retried against another one.
      if (!retryable) throw error;
    }
  }
  throw lastError;
}

function identityParams(identity) {
  return {
    p_device_id: identity.deviceId,
    p_display_name: identity.displayName,
    p_avatar_url: identity.avatarUrl ?? null,
    p_avatar_color: identity.avatarColor ?? null
  };
}

async function snapshot(functionName, params) {
  return decodePartySnapshot(await rpc(functionName, params));
}

async function snapshotWithProfile(functionName, identity, params) {
  if (identity.profileIndex == null) return snapshot(functionName, params);
  try {
    return await snapshot(functionName, { ...params, p_profile_index: identity.profileIndex });
  } catch (error) {
    if (error.code !== "PGRST202") throw error;
    return snapshot(functionName, params);
  }
}

export const PartyApi = {
  create(identity, media, playback) {
    return snapshotWithProfile("watch_party_create", identity, {
      ...identityParams(identity),
      p_media: compactJson(media),
      p_playback: playback ? compactJson(playback) : null
    });
  },

  join(code, identity) {
    return snapshotWithProfile("watch_party_join", identity, {
      p_code: code,
      ...identityParams(identity)
    });
  },

  async preview(code) {
    return decodePartyPreview(await rpc("watch_party_preview", { p_code: code }));
  },

  heartbeat(partyId, deviceId) {
    return snapshot("watch_party_heartbeat", { p_party_id: partyId, p_device_id: deviceId });
  },

  update(partyId, deviceId, media, playback) {
    const params = { p_party_id: partyId, p_device_id: deviceId };
    if (media) params.p_media = compactJson(media);
    if (playback) params.p_playback = compactJson(playback);
    return snapshot("watch_party_update", params);
  },

  leave(partyId, deviceId) {
    return snapshot("watch_party_leave", { p_party_id: partyId, p_device_id: deviceId });
  },

  end(partyId, deviceId) {
    return snapshot("watch_party_end", { p_party_id: partyId, p_device_id: deviceId });
  },

  setHostOnly(partyId, deviceId, hostOnly) {
    return snapshot("watch_party_set_host_only", {
      p_party_id: partyId,
      p_device_id: deviceId,
      p_host_only: hostOnly
    });
  },

  removeMember(partyId, deviceId, memberId) {
    return snapshot("watch_party_remove_member", {
      p_party_id: partyId,
      p_device_id: deviceId,
      p_member_id: memberId
    });
  },

  async sendMessage(partyId, deviceId, body, clientId) {
    const response = await rpc("watch_party_send_message", {
      p_party_id: partyId,
      p_device_id: deviceId,
      p_body: body,
      p_client_id: clientId
    });
    return {
      message: decodePartyChatMessage(response?.message),
      error: response?.error == null ? null : String(response.error)
    };
  },

  async listMessages(partyId, deviceId, after = null) {
    const params = { p_party_id: partyId, p_device_id: deviceId };
    if (after != null) params.p_after = after;
    const response = await rpc("watch_party_list_messages", params);
    const list = Array.isArray(response?.messages)
      ? response.messages
      : Array.isArray(response)
        ? response
        : [];
    return {
      messages: list.map(decodePartyChatMessage).filter(Boolean),
      error: response?.error == null ? null : String(response.error)
    };
  },

  async clock() {
    const value = Number(await rpc("watch_party_clock"));
    if (!Number.isFinite(value)) throw new Error("Invalid watch party clock");
    return Math.trunc(value);
  },

  /**
   * Availability is a property of the configured backend: a self-hosted backend
   * without the party functions answers 404/PGRST202 and this stays false instead of
   * surfacing errors to the player.
   */
  async enabled() {
    try {
      const value = await rpc("watch_party_enabled");
      return value === true;
    } catch (error) {
      if (isNetworkError(error) || isMissingFunction(error?.status, error?.code)) return false;
      if (Number(error?.status) === 401) return true;
      throw error;
    }
  }
};
