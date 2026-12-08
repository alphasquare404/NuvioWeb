// Invite links for NuvioWeb. The native invite stays in partyRepository
// (nuvio.tv / nuvio://); this one is the browser-openable form so a party started
// on the web can be joined from a browser without retyping the code.
import { isValidPartyCode, normalizePartyCode } from "../../../core/party/partyModels.js";

export function partyWebJoinLink(code, location = globalThis.location) {
  const value = normalizePartyCode(code);
  if (!isValidPartyCode(value)) return "";
  let origin = "";
  try {
    origin = String(location?.origin || "");
  } catch {
    origin = "";
  }
  if (!origin) return "";
  return `${origin.replace(/\/+$/, "")}/?party=${value}`;
}
