import { createProfileScopedStore } from "./profileScopedStore.js";

export const WatchProgressSource = {
  TRAKT: "trakt",
  SIMKL: "simkl",
  MDBLIST: "mdblist",
  NUVIO_SYNC: "nuvio_sync"
};

// The service whose personal ratings are read and shown. Saving/removing a
// rating still fans out to every connected tracker; this only picks the view.
export const RATING_SOURCES = ["trakt", "simkl", "mdblist"];

export function normalizeRatingSource(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  return RATING_SOURCES.includes(normalized) ? normalized : null;
}

export const TraktLibrarySourceMode = {
  TRAKT: "trakt",
  SIMKL: "simkl",
  MDBLIST: "mdblist",
  LOCAL: "local"
};

export const SimklAnimeIdPreference = {
  IMDB: "imdb",
  MAL: "mal",
  KITSU: "kitsu"
};

export const MoreLikeThisSourcePreference = {
  TRAKT: "trakt",
  TMDB: "tmdb"
};

export const TRAKT_CONTINUE_WATCHING_DAYS_CAP_ALL = 0;
export const TRAKT_DEFAULT_CONTINUE_WATCHING_DAYS_CAP = 60;

const STORE_KEY = "traktSettings";
const librarySourceListeners = new Set();

// Library Source is read by five screens -- Library, Detail, the desktop hover
// preview, Search and Catalog -- and each one re-reads only when told to. The
// call existed without the function behind it, so changing the source persisted
// the value and then threw, which skipped the rest of every caller: no
// confirmation message, and five screens still showing the old source.
//
// Each listener is called inside its own guard. One screen failing must not
// swallow the change for the other four.
function notifyLibrarySourceChange() {
  librarySourceListeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.warn("Library source change listener failed", error);
    }
  });
}

function normalizeWatchProgressSource(value) {
  const normalized = String(value || WatchProgressSource.TRAKT).toLowerCase();
  if (normalized === WatchProgressSource.NUVIO_SYNC) return WatchProgressSource.NUVIO_SYNC;
  if (normalized === WatchProgressSource.SIMKL) return WatchProgressSource.SIMKL;
  if (normalized === WatchProgressSource.MDBLIST) return WatchProgressSource.MDBLIST;
  return WatchProgressSource.TRAKT;
}

function normalizeLibrarySourceMode(value) {
  const normalized = String(value || TraktLibrarySourceMode.TRAKT).toLowerCase();
  if (normalized === TraktLibrarySourceMode.LOCAL) return TraktLibrarySourceMode.LOCAL;
  if (normalized === TraktLibrarySourceMode.SIMKL) return TraktLibrarySourceMode.SIMKL;
  if (normalized === TraktLibrarySourceMode.MDBLIST) return TraktLibrarySourceMode.MDBLIST;
  return TraktLibrarySourceMode.TRAKT;
}

function normalizeSimklAnimeIdPreference(value) {
  const normalized = String(value || SimklAnimeIdPreference.IMDB).toLowerCase();
  return Object.values(SimklAnimeIdPreference).includes(normalized)
    ? normalized
    : SimklAnimeIdPreference.IMDB;
}

function normalizeMoreLikeThisSource(value) {
  return String(value || MoreLikeThisSourcePreference.TRAKT).toLowerCase() ===
    MoreLikeThisSourcePreference.TMDB
    ? MoreLikeThisSourcePreference.TMDB
    : MoreLikeThisSourcePreference.TRAKT;
}

export function normalizeTraktContinueWatchingDaysCap(days) {
  const value = Number(days);
  if (value === TRAKT_CONTINUE_WATCHING_DAYS_CAP_ALL) {
    return TRAKT_CONTINUE_WATCHING_DAYS_CAP_ALL;
  }
  if (!Number.isFinite(value)) {
    return TRAKT_DEFAULT_CONTINUE_WATCHING_DAYS_CAP;
  }
  return Math.max(7, Math.min(365, Math.trunc(value)));
}

function normalize(settings = {}) {
  return {
    continueWatchingDaysCap: normalizeTraktContinueWatchingDaysCap(
      settings.continueWatchingDaysCap
    ),
    showMetaComments: settings.showMetaComments !== false,
    watchProgressSource: normalizeWatchProgressSource(settings.watchProgressSource),
    librarySourceMode: normalizeLibrarySourceMode(settings.librarySourceMode),
    simklAnimeIdPreference: normalizeSimklAnimeIdPreference(settings.simklAnimeIdPreference),
    moreLikeThisSource: normalizeMoreLikeThisSource(settings.moreLikeThisSource),
    ratingSource: normalizeRatingSource(settings.ratingSource)
  };
}

const store = createProfileScopedStore({
  key: STORE_KEY,
  normalize
});

export const TraktSettingsStore = {
  get() {
    return store.get();
  },

  set(partial, options = {}) {
    return store.set(partial, options);
  },

  getForProfile(profileId) {
    return store.getForProfile(profileId);
  },

  setForProfile(profileId, partial, options = {}) {
    return store.setForProfile(profileId, partial, options);
  },

  setContinueWatchingDaysCap(days) {
    return this.set({ continueWatchingDaysCap: normalizeTraktContinueWatchingDaysCap(days) });
  },

  setShowMetaComments(enabled) {
    return this.set({ showMetaComments: Boolean(enabled) });
  },

  setWatchProgressSource(source) {
    return this.set({ watchProgressSource: normalizeWatchProgressSource(source) });
  },

  setLibrarySourceMode(mode) {
    // Library Source is a client-local preference. Persist it for this Web
    // browser/profile without scheduling a shared Profile Settings push.
    const previousMode = this.get().librarySourceMode;
    const next = this.set(
      { librarySourceMode: normalizeLibrarySourceMode(mode) },
      { silentSync: true }
    );
    if (next.librarySourceMode !== previousMode) {
      notifyLibrarySourceChange();
    }
    return next;
  },

  subscribeLibrarySource(listener) {
    if (typeof listener !== "function") {
      return () => {};
    }
    librarySourceListeners.add(listener);
    return () => librarySourceListeners.delete(listener);
  },

  setSimklAnimeIdPreference(preference) {
    return this.set({
      simklAnimeIdPreference: normalizeSimklAnimeIdPreference(preference)
    });
  },

  setMoreLikeThisSource(source) {
    return this.set({ moreLikeThisSource: normalizeMoreLikeThisSource(source) });
  },

  setRatingSource(source) {
    return this.set({ ratingSource: normalizeRatingSource(source) });
  }
};
