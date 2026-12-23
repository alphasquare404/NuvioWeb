import { LocalStore } from "../storage/localStore.js";

const REMEMBER_ME_KEY = "authRememberMe";
export const REMEMBER_ME_OFF_SESSION_MS = 12 * 60 * 60 * 1000;

export function isRememberMeEnabled() {
  return LocalStore.get(REMEMBER_ME_KEY, true) !== false;
}

export function setRememberMeEnabled(enabled) {
  LocalStore.set(REMEMBER_ME_KEY, enabled !== false);
}
