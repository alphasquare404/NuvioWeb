// Party identity: who a member appears as to the other devices.
import assert from "node:assert/strict";
import test from "node:test";
import { ProfileManager } from "../profile/profileManager.js";
import { AvatarRepository } from "../../data/remote/supabase/avatarRepository.js";
import { getPartyIdentity, shareableAvatarUrl } from "./partyIdentity.js";

const originals = {
  getProfiles: ProfileManager.getProfiles,
  getActiveProfileId: ProfileManager.getActiveProfileId,
  getAvatarImageUrl: AvatarRepository.getAvatarImageUrl
};

function patch(profile, { catalogUrl = null } = {}) {
  ProfileManager.getProfiles = async () => [profile];
  ProfileManager.getActiveProfileId = () => String(profile.id || "1");
  AvatarRepository.getAvatarImageUrl = (avatarId) =>
    catalogUrl && avatarId === profile.avatarId ? catalogUrl : null;
}

test.after(() => {
  ProfileManager.getProfiles = originals.getProfiles;
  ProfileManager.getActiveProfileId = originals.getActiveProfileId;
  AvatarRepository.getAvatarImageUrl = originals.getAvatarImageUrl;
});

test("an https profile avatar is shared as-is", () => {
  assert.equal(
    shareableAvatarUrl({ avatarUrl: "https://cdn.example/avatar.png" }),
    "https://cdn.example/avatar.png"
  );
});

test("avatarId-only profiles fall back to the avatar catalog URL", () => {
  patch({ id: "1", avatarId: "cat1" }, { catalogUrl: "https://cdn.example/cat1.png" });
  assert.equal(shareableAvatarUrl({ avatarId: "cat1" }), "https://cdn.example/cat1.png");
});

test("local or blob avatar values are not shared", () => {
  assert.equal(shareableAvatarUrl({ avatarUrl: "blob:http://127.0.0.1:4173/abc" }), null);
  assert.equal(shareableAvatarUrl({ avatarUrl: "/res/avatars/a.png" }), null);
  assert.equal(shareableAvatarUrl({}), null);
});

test("the identity carries the resolved avatar and colour", async () => {
  patch(
    { id: "1", name: "Ana", avatarId: "cat1", avatarColorHex: "#1e88e5" },
    { catalogUrl: "https://cdn.example/cat1.png" }
  );
  const identity = await getPartyIdentity();
  assert.equal(identity.displayName, "Ana");
  assert.equal(identity.avatarUrl, "https://cdn.example/cat1.png");
  assert.equal(identity.avatarColor, "#1e88e5");
});

test("an invalid avatar colour is dropped instead of sent", async () => {
  patch({ id: "1", name: "Ana", avatarColorHex: "red" }, {});
  const identity = await getPartyIdentity();
  assert.equal(identity.avatarUrl, null);
  assert.equal(identity.avatarColor, null);
});
