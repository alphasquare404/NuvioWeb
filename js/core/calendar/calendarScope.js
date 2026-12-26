import { AuthManager } from "../auth/authManager.js";
import { ProfileManager } from "../profile/profileManager.js";
import { SessionStore } from "../storage/sessionStore.js";

function safeScopePart(value) {
  return String(value || "").replace(/[^A-Za-z0-9_-]/g, "_");
}

// The local AuthManager has no synchronous getUserId(). Read the JWT subject
// the same way upstream's AuthManager.getUserId() does, without a network call.
function authUserId() {
  try {
    const token = String(SessionStore.accessToken || "");
    if (token.split(".").length !== 3) {
      return "";
    }
    const payload = token.split(".")[1];
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    return String(JSON.parse(atob(padded))?.sub || "").trim();
  } catch (_) {
    return "";
  }
}

// Android CalendarStore: one snapshot file per auth user + profile, so a
// profile switch or a different account never reuses another calendar.
export function calendarScopeKey() {
  const profileId = safeScopePart(ProfileManager.getActiveProfileId() || "1");
  if (!AuthManager.isAuthenticated) {
    return `local_p${profileId}`;
  }
  return `${safeScopePart(authUserId() || "account")}_p${profileId}`;
}
