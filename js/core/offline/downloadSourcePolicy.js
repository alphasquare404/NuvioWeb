import {
  AUTOPLAY_SOURCE_GROUPS,
  autoplaySourceIdentity,
  isAutoplaySourceEnabled,
  normalizeAutoplaySourcePolicy,
  normalizeAutoplaySourcePriority
} from "../streams/autoplaySourcePolicy.js";

const DEFAULT_GROUPS = [...AUTOPLAY_SOURCE_GROUPS];

const downloadDialogFields = {
  streamAutoPlaySourcePolicy: "downloadAutoSourcePolicy",
  streamAutoPlaySourcePriority: "downloadAutoSourcePriority",
  streamAutoPlaySelectedAddons: "downloadAutoSourceSelectedAddons",
  streamAutoPlaySelectedPlugins: "downloadAutoSourceSelectedPlugins",
  streamAutoPlaySelectedServers: "downloadAutoSourceSelectedServers",
  streamAutoPlayAddonsDisabled: "downloadAutoSourceAddonsDisabled",
  streamAutoPlayPluginsDisabled: "downloadAutoSourcePluginsDisabled"
};

function stringList(value) {
  return [
    ...new Set(
      (Array.isArray(value) ? value : []).map((entry) => String(entry || "").trim()).filter(Boolean)
    )
  ];
}

function nameSet(value) {
  if (value instanceof Set) return value;
  return new Set(Array.isArray(value) ? value : []);
}

function defaultDownloadSourcePolicy() {
  return {
    groups: [...DEFAULT_GROUPS],
    strategy: "PRIORITY",
    order: { addons: [], plugins: [], servers: [] }
  };
}

export function normalizeDownloadAutoSourcePolicy(value) {
  return normalizeAutoplaySourcePolicy(value);
}

export function getDownloadAutoSourcePolicy(settings = {}) {
  return (
    normalizeAutoplaySourcePolicy(settings.downloadAutoSourcePolicy) ||
    defaultDownloadSourcePolicy()
  );
}

export function normalizeDownloadAutoSourcePriority(value) {
  return normalizeAutoplaySourcePriority(value);
}

// The source-priority dialog is shared with Auto-play. This view exposes the
// download policy under the field names that dialog already understands, so the
// two features keep independent settings without duplicating the editor.
export function downloadSourceDialogSettings(settings = {}) {
  return {
    streamAutoPlaySourcePolicy: getDownloadAutoSourcePolicy(settings),
    streamAutoPlaySourcePriority: normalizeDownloadAutoSourcePriority(
      settings.downloadAutoSourcePriority
    ),
    streamAutoPlaySelectedAddons: stringList(settings.downloadAutoSourceSelectedAddons),
    streamAutoPlaySelectedPlugins: stringList(settings.downloadAutoSourceSelectedPlugins),
    streamAutoPlaySelectedServers: stringList(settings.downloadAutoSourceSelectedServers),
    streamAutoPlayAddonsDisabled: settings.downloadAutoSourceAddonsDisabled === true,
    streamAutoPlayPluginsDisabled: settings.downloadAutoSourcePluginsDisabled === true
  };
}

export function mapDownloadSourceDialogChanges(changes = {}) {
  const mapped = {};
  for (const [dialogField, downloadField] of Object.entries(downloadDialogFields)) {
    if (Object.prototype.hasOwnProperty.call(changes, dialogField)) {
      mapped[downloadField] = changes[dialogField];
    }
  }
  return mapped;
}

export function filterDownloadSourceStreams(
  streams = [],
  settings = {},
  installedAddonNames = new Set()
) {
  const policy = getDownloadAutoSourcePolicy(settings);
  const view = downloadSourceDialogSettings(settings);
  const names = nameSet(installedAddonNames);
  return (Array.isArray(streams) ? streams : []).filter((stream) => {
    if (!stream) return false;
    const { group, id } = autoplaySourceIdentity(stream, names);
    return policy.groups.includes(group) && isAutoplaySourceEnabled(view, group, id);
  });
}

export function orderDownloadSourceStreams(
  streams = [],
  settings = {},
  installedAddonNames = new Set()
) {
  const list = Array.isArray(streams) ? streams : [];
  const policy = getDownloadAutoSourcePolicy(settings);
  const configuredPriority = normalizeDownloadAutoSourcePriority(
    settings.downloadAutoSourcePriority
  );
  const groups = configuredPriority.length ? configuredPriority : DEFAULT_GROUPS;
  const names = nameSet(installedAddonNames);
  const groupRank = (group) => {
    const index = groups.indexOf(group);
    return index < 0 ? groups.length : index;
  };
  return list
    .map((stream, index) => ({
      stream,
      index,
      identity: autoplaySourceIdentity(stream, names)
    }))
    .sort((left, right) => {
      const groupDifference = groupRank(left.identity.group) - groupRank(right.identity.group);
      if (groupDifference) return groupDifference;
      const groupOrder = policy.order[left.identity.group] || [];
      const leftIndex = groupOrder.indexOf(left.identity.id);
      const rightIndex = groupOrder.indexOf(right.identity.id);
      const leftRank = leftIndex < 0 ? Number.MAX_SAFE_INTEGER : leftIndex;
      const rightRank = rightIndex < 0 ? Number.MAX_SAFE_INTEGER : rightIndex;
      return leftRank - rightRank || left.index - right.index;
    })
    .map(({ stream }) => stream);
}
