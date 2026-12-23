const MEDIA_SERVER_KINDS = new Set(["mediaserver", "media-server", "media_server"]);

function normalizedKind(rawKind) {
  const kind = String(rawKind || "").toLowerCase();
  if (!kind) return "";
  return MEDIA_SERVER_KINDS.has(kind) ? "mediaServer" : kind;
}

export function resolveStreamSourceGroup(stream = {}) {
  const origin = stream?.streamOrigin || {};
  const sourceProviderId = String(origin.sourceProviderId || stream?.sourceProviderId || "").trim();
  const addonId = String(origin.addonId || stream?.addonId || "").trim();
  const addonName = String(origin.addonName || stream?.addonName || "").trim();
  let kind = normalizedKind(origin.kind);
  if (!kind) {
    if (stream?.clientResolve?.mediaServer) {
      kind = "mediaServer";
    } else if (sourceProviderId) {
      kind = "plugin";
    } else {
      kind = "addon";
    }
  }
  const identity =
    kind === "plugin"
      ? sourceProviderId || addonName || addonId
      : kind === "mediaServer"
        ? addonName || addonId || sourceProviderId
        : addonName || addonId || sourceProviderId;
  return {
    kind,
    name: addonName || sourceProviderId || addonId || "",
    key: `${kind}:${identity || addonName || "unknown"}`
  };
}

export function groupStreamsBySource(streams = []) {
  const groups = [];
  const byKey = new Map();
  for (const stream of streams || []) {
    const info = resolveStreamSourceGroup(stream);
    let group = byKey.get(info.key);
    if (!group) {
      group = { ...info, streams: [] };
      byKey.set(info.key, group);
      groups.push(group);
    }
    group.streams.push(stream);
  }
  return groups;
}
