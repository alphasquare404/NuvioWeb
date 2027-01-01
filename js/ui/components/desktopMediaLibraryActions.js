import {
  libraryRepository,
  LibrarySourceMode
} from "../../data/repository/libraryRepository.js";
import { TraktSettingsStore } from "../../data/local/traktSettingsStore.js";
import { NuvioDialog } from "./nuvioDialog.js";

function membershipKeyForSource(sourceMode) {
  if (sourceMode === LibrarySourceMode.SIMKL) return "simkl:status:plantowatch";
  if ([LibrarySourceMode.TRAKT, LibrarySourceMode.MDBLIST].includes(sourceMode)) return "watchlist";
  return "local";
}

function librarySnapshotHasMembership(listMembership = {}, sourceMode) {
  if (sourceMode === LibrarySourceMode.SIMKL) {
    return Object.values(listMembership).some(Boolean);
  }
  return listMembership[membershipKeyForSource(sourceMode)] === true;
}

function isMembershipTabCompatible(tab, item) {
  const supported = Array.isArray(tab?.supportedContentTypes) ? tab.supportedContentTypes : [];
  if (!supported.length) return true;
  const rawType = String(item?.itemType || item?.type || "movie").toLowerCase();
  const type = ["series", "show", "tv"].includes(rawType) ? "series" : "movie";
  return supported.includes(type);
}

function toLibraryItem(item = {}) {
  return {
    itemId: item.id,
    itemType: item.type || item.apiType || "movie",
    title: item.name || item.title || item.id || "Untitled",
    poster: item.poster || null,
    background: item.background || item.backdrop || null,
    description: item.description || item.overview || "",
    releaseInfo: item.releaseInfo || item.year || "",
    imdbRating: item.imdbRating == null ? null : Number(item.imdbRating),
    genres: Array.isArray(item.genres) ? item.genres : []
  };
}

export async function getDesktopMediaLibraryMembership(item) {
  const sourceMode = await libraryRepository.getSourceMode().catch(() => LibrarySourceMode.LOCAL);
  const snapshot = await libraryRepository
    .getMembershipSnapshot(toLibraryItem(item), { sourceMode })
    .catch(() => ({ listMembership: {} }));
  return {
    sourceMode,
    isSaved: librarySnapshotHasMembership(snapshot?.listMembership, sourceMode)
  };
}

export async function toggleDesktopMediaLibraryMembership(item) {
  const libraryItem = toLibraryItem(item);
  const sourceMode = await libraryRepository.getSourceMode().catch(() => LibrarySourceMode.LOCAL);
  const snapshot = await libraryRepository
    .getMembershipSnapshot(libraryItem, { sourceMode })
    .catch(() => ({ listMembership: {} }));
  const wasSaved = librarySnapshotHasMembership(snapshot?.listMembership, sourceMode);
  if (sourceMode === LibrarySourceMode.LOCAL) {
    await libraryRepository.applyMembershipChanges(
      libraryItem,
      { desiredMembership: { local: !wasSaved } },
      { sourceMode }
    );
    return;
  }
  const tabs = await libraryRepository.getListTabs({ sourceMode }).catch(() => []);
  const destinationTabs = tabs.filter((tab) => tab.isMembershipDestination !== false);
  const defaultKey = membershipKeyForSource(sourceMode);
  if (!destinationTabs.some((tab) => tab.key === defaultKey)) return;
  const desiredMembership =
    sourceMode === LibrarySourceMode.SIMKL
      ? Object.fromEntries(
          destinationTabs.map((tab) => [tab.key, wasSaved ? false : tab.key === defaultKey])
        )
      : { [defaultKey]: !wasSaved };
  await libraryRepository.applyMembershipChanges(
    libraryItem,
    { desiredMembership },
    { sourceMode }
  );
}

export async function openDesktopMediaLibraryDestinationMenu(item, refresh, options = {}) {
  const libraryItem = toLibraryItem(item);
  const sourceModes = await libraryRepository
    .getAvailableSourceModes()
    .catch(() => [LibrarySourceMode.LOCAL]);
  const entries = await Promise.all(sourceModes.map(async (sourceMode) => {
    const tabs = sourceMode === LibrarySourceMode.LOCAL
      ? await libraryRepository.getLocalMembershipTabs(libraryItem).catch(() => [])
      : await libraryRepository.getListTabs({ sourceMode }).catch(() => []);
    const snapshot = await libraryRepository
      .getMembershipSnapshot(libraryItem, { sourceMode })
      .catch(() => ({ listMembership: {} }));
    return {
      sourceMode,
      tabs: tabs.filter(
        (tab) => tab.isMembershipDestination !== false && isMembershipTabCompatible(tab, libraryItem)
      ),
      membership: snapshot.listMembership || {}
    };
  }));
  const buttons = entries.flatMap((entry) => entry.tabs.map((tab, index) => ({
    key: `${entry.sourceMode}:${tab.key}`,
    label: tab.title || tab.key,
    selected: Boolean(entry.membership[tab.key]),
    className: `desktop-library-destination-button desktop-library-destination-source-${entry.sourceMode}${index === 0 ? " is-provider-start" : ""}`,
    onAction: async () => {
      const exclusive = [LibrarySourceMode.LOCAL, LibrarySourceMode.SIMKL].includes(entry.sourceMode);
      const desiredMembership = exclusive
        ? Object.fromEntries(entry.tabs.map((candidate) => [candidate.key, candidate.key === tab.key ? !entry.membership[tab.key] : false]))
        : { ...entry.membership, [tab.key]: !entry.membership[tab.key] };
      await libraryRepository.applyMembershipChanges(libraryItem, { desiredMembership }, { sourceMode: entry.sourceMode });
      dialog.destroy();
      await refresh?.();
    }
  })));
  if (options?.confirmSimklRemoval) {
    const simkl = entries.find((entry) => entry.sourceMode === LibrarySourceMode.SIMKL && entry.tabs.length);
    if (simkl) {
      buttons.push({
        key: "confirmSimklRemoval",
        label: "Remove status and clear Simkl history",
        className: "desktop-library-destination-confirm-button",
        onAction: async () => {
          const desiredMembership = Object.fromEntries(simkl.tabs.map((tab) => [tab.key, false]));
          await libraryRepository.applyMembershipChanges(
            libraryItem,
            { desiredMembership },
            { sourceMode: LibrarySourceMode.SIMKL, destructiveRemovalConfirmed: true }
          );
          dialog.destroy();
          await refresh?.();
        }
      });
    }
  }
  const dialog = new NuvioDialog({
    title: options?.confirmSimklRemoval ? libraryItem.title : "Add to Library",
    subtitle: options?.confirmSimklRemoval
      ? "Removing this Simkl status will also clear watched history or a rating. Confirm only if that is intended."
      : "Choose a destination for this item",
    widthVw: 32,
    panelClassName: "desktop-library-destination-dialog",
    actionsClassName: "desktop-library-destination-actions",
    buttons
  }).mount(document.body);
  return Boolean(dialog);
}

export function subscribeDesktopMediaLibrarySource(listener) {
  return TraktSettingsStore.subscribeLibrarySource(listener);
}
