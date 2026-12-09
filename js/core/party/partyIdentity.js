import { getSyncClientId } from "../sync/syncClientIdentity.js";
import { ProfileManager } from "../profile/profileManager.js";
import { AvatarRepository } from "../../data/remote/supabase/avatarRepository.js";

const FALLBACK_NAME = "Nuvio";

function normalizedAvatarColor(value) {
  const color = String(value || "").trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color : null;
}

function isShareableAvatarUrl(value) {
  return /^https:\/\//i.test(String(value || "").trim());
}

/**
 * The party avatar other members can actually load. Web profiles often keep only
 * an `avatarId` from the avatar catalog (the picture is resolved locally at render
 * time), so sending `avatarUrl` alone left other clients without an avatar.
 */
export function shareableAvatarUrl(profile = {}) {
  const direct = String(profile?.avatarUrl || "").trim();
  if (isShareableAvatarUrl(direct)) return direct;
  const avatarId = String(profile?.avatarId || "").trim();
  if (!avatarId) return null;
  try {
    const catalogUrl = AvatarRepository.getAvatarImageUrl(avatarId);
    return isShareableAvatarUrl(catalogUrl) ? String(catalogUrl).trim() : null;
  } catch {
    return null;
  }
}

/**
 * The identity a party member is known by: the installation id (the backend keys
 * presence by device), plus the active NuvioWeb profile's name and avatar.
 */
export async function getPartyIdentity() {
  let profiles = [];
  try {
    profiles = await ProfileManager.getProfiles();
  } catch {
    profiles = [];
  }
  const activeId = String(ProfileManager.getActiveProfileId() || profiles[0]?.id || "1");
  const profile = profiles.find((entry) => String(entry?.id) === activeId) || profiles[0] || {};
  const displayName = String(profile?.name || "").trim() || FALLBACK_NAME;
  return {
    deviceId: getSyncClientId(),
    displayName,
    avatarUrl: shareableAvatarUrl(profile),
    avatarColor: normalizedAvatarColor(profile?.avatarColorHex),
    profileIndex: Number(profile?.profileIndex || profile?.id || 0) || null
  };
}
