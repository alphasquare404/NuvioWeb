export const AUTOPLAY_SOURCE_GROUPS = ["addons", "plugins", "servers"];

const defaultGroups = {
  ALL_SOURCES: AUTOPLAY_SOURCE_GROUPS,
  INSTALLED_ADDONS_ONLY: ["addons"],
  ENABLED_PLUGINS_ONLY: ["plugins"]
};

export function normalizeAutoplaySourcePolicy(value) {
  if (!value || typeof value !== "object" || !Array.isArray(value.groups)) return null;
  const order = {};
  for (const group of AUTOPLAY_SOURCE_GROUPS) {
    order[group] = [
      ...new Set(
        (Array.isArray(value.order?.[group]) ? value.order[group] : []).filter(
          (id) => typeof id === "string" && id.trim()
        )
      )
    ];
  }
  return {
    groups: AUTOPLAY_SOURCE_GROUPS.filter((group) => value.groups.includes(group)),
    strategy: value.strategy === "FIRST_READY" ? "FIRST_READY" : "PRIORITY",
    order
  };
}

export function getAutoplaySourcePolicy(settings = {}) {
  return (
    normalizeAutoplaySourcePolicy(settings.streamAutoPlaySourcePolicy) || {
      groups: defaultGroups[settings.streamAutoPlaySource] || AUTOPLAY_SOURCE_GROUPS,
      strategy: "PRIORITY",
      order: { addons: [], plugins: [], servers: [] }
    }
  );
}

export function legacyAutoplayScope(policy) {
  const { groups } = policy;
  if (AUTOPLAY_SOURCE_GROUPS.every((group) => groups.includes(group))) return "ALL_SOURCES";
  if (groups.includes("addons") && !groups.includes("plugins")) return "INSTALLED_ADDONS_ONLY";
  if (groups.includes("plugins") && !groups.includes("addons")) return "ENABLED_PLUGINS_ONLY";
  return "INSTALLED_ADDONS_ONLY";
}

export function normalizeAutoplaySourcePriority(value) {
  if (typeof value === "string") value = value.split(",");
  if (!Array.isArray(value)) return [];
  const groups = [...new Set(value.filter((group) => AUTOPLAY_SOURCE_GROUPS.includes(group)))];
  return groups.length ? [...new Set([...groups, ...AUTOPLAY_SOURCE_GROUPS])] : [];
}

export function hasAutoplaySourcePriority(settings) {
  if (settings.streamAutoPlaySourcePolicy) {
    return getAutoplaySourcePolicy(settings).strategy === "PRIORITY";
  }
  return (
    settings.streamAutoPlaySource === "ALL_SOURCES" &&
    normalizeAutoplaySourcePriority(settings.streamAutoPlaySourcePriority).length > 0
  );
}

export function isHighestReadySource(
  stream,
  settings,
  installedAddonNames,
  completedGroups = new Set(),
  providers = new Map()
) {
  if (!stream || !hasAutoplaySourcePriority(settings)) return false;
  const { group, id } = autoplaySourceIdentity(stream, installedAddonNames);
  const policy = getAutoplaySourcePolicy(settings);
  const priority = normalizeAutoplaySourcePriority(settings.streamAutoPlaySourcePriority);
  for (const name of priority.length ? priority : AUTOPLAY_SOURCE_GROUPS) {
    if (!policy.groups.includes(name)) continue;
    const providerStates = providers.get(name);
    const ordered = orderedAutoplaySourceIds(policy, name, [...(providerStates?.keys() || [])]);
    const rank =
      providerStates && name !== "plugins"
        ? ordered.filter((source) => providerStates.has(source))
        : ordered;
    const pending = (source) =>
      !providerStates?.get(source) && isAutoplaySourceEnabled(settings, name, source);
    if (name === group) {
      if (completedGroups.has(name)) return true;
      const candidateRank = rank.indexOf(id);
      return !rank.slice(0, candidateRank < 0 ? rank.length : candidateRank).some(pending);
    }
    if (completedGroups.has(name)) continue;
    if (name === "servers" && !settings.streamAutoPlaySelectedServers?.length) continue;
    if (name === "addons" && settings.streamAutoPlayAddonsDisabled) continue;
    if (name === "plugins" && settings.streamAutoPlayPluginsDisabled) continue;
    if (providerStates && !rank.some(pending)) continue;
    return false;
  }
  return false;
}

export function recordAutoplaySourceState(providers, group, id, complete) {
  if (!providers.has(group)) providers.set(group, new Map());
  providers.get(group).set(id, complete);
}

export function orderedAutoplaySourceIds(policy, group, ids) {
  return [...new Set([...(policy.order[group] || []), ...ids])];
}

export function autoplaySourceOptions(settings = {}) {
  return {
    selectedAddons: settings.streamAutoPlaySelectedAddons,
    selectedPlugins: settings.streamAutoPlaySelectedPlugins,
    selectedServers: settings.streamAutoPlaySelectedServers,
    addonsDisabled: settings.streamAutoPlayAddonsDisabled === true,
    pluginsDisabled: settings.streamAutoPlayPluginsDisabled === true,
    sourcePolicy: settings.streamAutoPlaySourcePolicy,
    sourcePriority: settings.streamAutoPlaySourcePriority
  };
}

export function autoplaySourceIdentity(stream, installedAddonNames) {
  const server = stream?.clientResolve?.mediaServer || stream?.raw?.clientResolve?.mediaServer;
  if (server?.connectionId) return { group: "servers", id: String(server.connectionId) };
  const id = String(stream?.addonName || "");
  const kind = stream?.streamOrigin?.kind;
  return {
    group:
      kind === "addon" || (kind !== "plugin" && installedAddonNames.has(id)) ? "addons" : "plugins",
    id
  };
}

const settingsFields = {
  addons: ["streamAutoPlaySelectedAddons", "streamAutoPlayAddonsDisabled"],
  plugins: ["streamAutoPlaySelectedPlugins", "streamAutoPlayPluginsDisabled"],
  servers: ["streamAutoPlaySelectedServers"]
};

export function isAutoplaySourceEnabled(settings, group, id) {
  const [selectionKey, disabledKey] = settingsFields[group];
  const selection = settings[selectionKey] || [];
  return selection.length ? selection.includes(id) : group !== "servers" && !settings[disabledKey];
}

export function toggleAutoplaySource(settings, group, id, visibleIds) {
  const [selectionKey, disabledKey] = settingsFields[group];
  const current = settings[selectionKey] || [];
  // Keep saved names that are temporarily absent. An empty legacy list means all.
  const enabled = new Set([
    ...current,
    ...visibleIds.filter((name) => isAutoplaySourceEnabled(settings, group, name))
  ]);
  if (enabled.has(id)) enabled.delete(id);
  else enabled.add(id);
  return {
    [selectionKey]: [...enabled],
    ...(disabledKey ? { [disabledKey]: enabled.size === 0 } : {})
  };
}
