import { renderAutoplaySources, bindAutoplaySources } from "./autoplaySourcesDialog.js";
import { renderDownloadSources, bindDownloadSources } from "./downloadSourcesDialog.js";
import { LibrarySyncService } from "../../../core/profile/librarySyncService.js";
import { listAutoplayStreamAddons } from "./autoplayAddonSelection.js";
import { getDownloadAutoSourcePolicy } from "../../../core/offline/downloadSourcePolicy.js";
import { MediaConnectionsStore } from "../../../core/media/mediaConnections.js";
import { WatchProgressStore } from "../../../data/local/watchProgressStore.js";
import { normalizeAccentColor, accentTextColor } from "../../../core/theme/accentColor.js";
import {
  INTEGRATION_SERVICES,
  activeIntegrationService,
  integrationControlGroups,
  debridRuleGroups
} from "./integrationSettingsPresentation.js";
import {
  LAYOUT_SETTINGS_GROUPS,
  activeLayoutSettingsGroup,
  toggleLayoutSettingsGroup,
  LAYOUT_DEPTH_FIELDS,
  layoutDepthValue,
  layoutPreviewDepth
} from "./layoutSettingsPresentation.js";
import {
  visibleContentDiscoveryTopics,
  activeContentDiscoveryTopic
} from "./contentDiscoveryPresentation.js";
import {
  PLAYBACK_SETTINGS_GROUPS,
  activePlaybackSettingsGroup,
  togglePlaybackSettingsGroup,
  subtitleSettingsPreviewStyle,
  settingsStreamPreviewSources,
  filenameStreamFilterOptions,
  filenameStreamFilterSummary,
  shouldOfferProbeStream
} from "./playbackSettingsPresentation.js";
import { renderBrowserStreamCard } from "../../components/browserStreamSourceCard.js";
import {
  filenameStreamFilter,
  filenameStreamFilterKey,
  toggleFilenameStreamFilter,
  FILENAME_ESTIMATE_NOTICE,
  FILENAME_FILTER_NOTICE
} from "../../../core/streams/filenameStreamPolicy.js";
import { getHdrPlaybackSupport } from "../../../core/player/hdrSupport.js";
import { probeMetadataCache } from "../../../core/player/probeMetadataCache.js";

import { resolveHdrPreference } from "../../../core/streams/streamHdrPreference.js";
import { deferWhileReordering } from "../../components/listReorderDrag.js";
import { renderBackButtonIcon } from "../../components/backButtonIcon.js";
import { Router } from "../../navigation/router.js";
import { createScreenPrototype } from "../../navigation/routeLayerInstances.js";
import {
  readSettingsRouteSection,
  SETTINGS_ROUTE,
  SETTINGS_SECTION_ROUTE
} from "./settingsRoutes.js";
import { resolveSettingsHeadingProgress } from "./settingsHeaderCollapse.js";
import { APP_IDENTITY } from "../../../core/app/appIdentity.js";
import { ensureSpatialFocusVisible, ScreenUtils } from "../../navigation/screen.js";
import { addonRepository } from "../../../data/repository/addonRepository.js";
import { LocalStore } from "../../../core/storage/localStore.js";
import { SessionStore } from "../../../core/storage/sessionStore.js";
import { TmdbSettingsStore } from "../../../data/local/tmdbSettingsStore.js";
import { HomeCatalogStore } from "../../../data/local/homeCatalogStore.js";
import { buildCatalogOrderKey } from "../../../core/addons/homeCatalogs.js";
import { CollectionsStore, buildCollectionHomeKey } from "../../../data/local/collectionsStore.js";
import { ThemeStore } from "../../../data/local/themeStore.js";
import { ThemeManager } from "../../theme/themeManager.js";
import { ThemeColors } from "../../theme/themeColors.js";
import { PlayerSettingsStore } from "../../../data/local/playerSettingsStore.js";
import { canUseDecodePlayback } from "../../../core/player/mediabunnySettings.js";
import {
  SUBTITLE_VERTICAL_OFFSET_DEFAULT,
  SUBTITLE_VERTICAL_OFFSET_MAX,
  SUBTITLE_VERTICAL_OFFSET_MIN,
  normalizeSubtitleVerticalOffset
} from "../../../core/player/subtitleVerticalOffset.js";
import {
  SUBTITLE_AUTO_SYNC_TOLERANCE_OPTIONS_MS,
  normalizeSubtitleAutoSyncToleranceMs
} from "../../../core/player/subtitleAutoSync.js";
import { TorrentSettingsStore } from "../../../data/local/torrentSettingsStore.js";
import {
  clearHeroArtworkCache,
  describeHeroArtworkCache
} from "../../../data/local/heroArtworkCache.js";
import {
  resolveBrowserNavigationStyle,
  normalizeBrowserNavigationRailCorner,
  normalizeBrowserNavigationSidebarSide,
  normalizeCatalogCardOrientation,
  LayoutPreferences
} from "../../../data/local/layoutPreferences.js";
import { ExperienceModeStore } from "../../../data/local/experienceModeStore.js";
import { MdbListSettingsStore } from "../../../data/local/mdbListSettingsStore.js";
import { AnimeSkipSettingsStore } from "../../../data/local/animeSkipSettingsStore.js";
import {
  DEBRID_SETTINGS_DEFAULTS,
  DEBRID_SORT_PROFILES,
  DEBRID_STREAM_AUDIO_CHANNELS,
  DEBRID_STREAM_AUDIO_TAGS,
  DEBRID_STREAM_ENCODES,
  DEBRID_STREAM_LANGUAGES,
  DEBRID_STREAM_QUALITIES,
  DEBRID_STREAM_RESOLUTIONS,
  DEBRID_STREAM_VISUAL_TAGS,
  DEFAULT_STREAM_PREFERENCES,
  normalizeDebridStreamPreferences,
  DebridSettingsStore
} from "../../../data/local/debridSettingsStore.js";
import { StreamBadgeSettingsStore } from "../../../data/local/streamBadgeSettingsStore.js";
import { TranscodeSettingsStore } from "../../../data/local/transcodeSettingsStore.js";
import { DebridApi } from "../../../data/remote/api/debridApi.js";
import { DEBRID_AUTH_METHODS, DebridProviders } from "../../../core/debrid/debridProviders.js";
import {
  DEBRID_DEVICE_AUTH_STATUS,
  DebridDeviceAuthService,
  isDeviceAuthorizationExpired
} from "../../../core/debrid/debridDeviceAuthService.js";
import { ProfileManager } from "../../../core/profile/profileManager.js";
import { resolveBrowserProfileAvatar } from "../../../core/profile/browserProfileAvatarCache.js";
import { AuthManager } from "../../../core/auth/authManager.js";
import { SupabaseApi } from "../../../data/remote/supabase/supabaseApi.js";
import { Platform } from "../../../platform/index.js";
import {
  getBrowserExternalPlayerPlatform,
  getBrowserExternalPlayerOptions,
  getBrowserExternalPlayerStoreUrl,
  normalizeBrowserExternalPlayer
} from "../../components/browserExternalPlayer.js";
import {
  OFFLINE_PLAYBACK_TARGETS,
  normalizeOfflinePlaybackTarget
} from "../../../core/offline/offlineHandoffPolicy.js";
import {
  enableBrowserPushReturn,
  getBrowserPushReturnState
} from "../../components/browserPushReturn.js";
import {
  copyAutomationShortcutTarget,
  getAutomationReturnAvailability,
  openAutomationShortcut,
  openAutomationTutorial,
  renderAutomationReturnGuide
} from "../../components/browserAutomationReturn.js";
import { selectReturnMethodsOffered } from "../onboarding/quickSetupSteps.js";
import { QuickSetupDialog } from "../onboarding/quickSetupDialog.js";
import { bindBrowserHorizontalTabScroll } from "../../components/browserHorizontalTabScroll.js";
import { bindHorizontalRailDragScroll } from "../../components/horizontalRailDragScroll.js";
import {
  copyDeviceAuthorizationCode,
  openDeviceAuthorizationLink
} from "../../components/browserDeviceCodeActions.js";
import { isFastHorizontalNavigationEnabled } from "../../../platform/sharedKeys.js";
import { CW_DISPLAY_SNAPSHOT_KEY, CW_ENRICHMENT_CACHE_KEY } from "../home/homeConstants.js";
import { I18n } from "../../../i18n/index.js";
import { PluginManager } from "../../../core/player/pluginManager.js";
import { QrCodeGenerator } from "../../../core/qr/qrCodeGenerator.js";
import { TraktAuthService } from "../../../data/repository/traktAuthService.js";
import { SimklAuthService } from "../../../data/repository/simklAuthService.js";
import { SimklSyncService } from "../../../data/repository/simklSyncService.js";
import { MdbListAuthService } from "../../../data/repository/mdbListAuthService.js";
import { MdbListSyncService } from "../../../data/repository/mdbListSyncService.js";
import { MdbListLibraryService } from "../../../data/repository/mdbListLibraryService.js";
import { mdbListRepository } from "../../../data/repository/mdbListRepository.js";
import {
  getStreamBadgePreviewSections,
  normalizeStreamBadgeChipColor,
  STREAM_BADGE_IMPORT_LIMIT
} from "../../../core/streams/streamBadgeRules.js";
import {
  TRAKT_CONTINUE_WATCHING_DAYS_CAP_ALL,
  MoreLikeThisSourcePreference,
  SimklAnimeIdPreference,
  TraktLibrarySourceMode,
  TraktSettingsStore,
  WatchProgressSource
} from "../../../data/local/traktSettingsStore.js";
import { TrackingRatings } from "../../../core/tracking/trackingRatings.js";
import {
  activateLegacySidebarAction,
  bindRootSidebarEvents,
  getRootSidebarNodes,
  getRootSidebarSelectedNode,
  getSidebarProfileState,
  isModernSidebarBlurAvailable,
  isSelectedSidebarAction,
  isRootSidebarNode,
  renderRootSidebar,
  setModernSidebarExpanded,
  setLegacySidebarExpanded
} from "../../components/sidebarNavigation.js";
import {
  bindDesktopNavigationEvents,
  deferUntilNavigationSearchIdle,
  renderDesktopNavigation,
  renderNavigationRevealButton
} from "../../components/desktopNavigation.js";
import { createDesktopAddonManager } from "../../components/desktopAddonManager.js";
import { createDesktopMediaServersManager } from "../../components/desktopMediaServersManager.js";
import { createDesktopPluginManager } from "../../components/desktopPluginManager.js";
import { createDesktopHomeCatalogManager } from "../../components/desktopHomeCatalogManager.js";
import { createDesktopCollectionManager } from "../../components/desktopCollectionManager.js";
import { renderLoadingIndicator } from "../../components/loadingIndicator.js";
import { getLatestAppUpdate } from "../../../core/update/appUpdateService.js";
import { showAppUpdatePrompt } from "../../components/appUpdatePrompt.js";
import {
  DONATIONS_BASE_URL,
  TRANSCODE_ENDPOINT,
  UNIQUE_CONTRIBUTIONS_BASE_URL
} from "../../../config.js";
import {
  normalizeContributors,
  normalizeDonationProgress,
  normalizeSupporterDonations
} from "../supporters/supportersData.js";
import { LICENSES_ATTRIBUTION_SECTIONS } from "./licensesAttributionsScreen.js";
import { AvatarRepository } from "../../../data/remote/supabase/avatarRepository.js";
import { PartyRepository } from "../../../core/party/partyRepository.js";
import {
  formatPartyCode,
  isValidPartyCode,
  normalizePartyCode
} from "../../../core/party/partyModels.js";
import { PartySync } from "../../../core/party/partySync.js";
import { openPartyMedia } from "../party/partyNavigation.js";
import { partyWebJoinLink } from "../party/partyLinks.js";
import { partyErrorText } from "../party/partyScreenContent.js";
import { openPartyConfirm } from "../../components/partyConfirm.js";
import {
  deleteAllBrowserOfflineMedia,
  deleteAllBrowserOfflineSubtitles,
  deleteBrowserOfflineIncompleteDownloads,
  getBrowserOfflineStorageSummary,
  requestBrowserOfflinePersistentStorage,
  subscribeToOfflineDownloads
} from "../../../core/offline/browserOfflineDownloads.js";

let settingsPlaybackContentSequence = 0;
const SETTINGS_UI_STATE_KEY = "settingsScreenUiState";
const SETTINGS_PANELS_QUERY = "(min-width: 1024px)";
const SETTINGS_RAIL_SCROLL_TARGET_RATIO = 0.42;
const SETTINGS_RAIL_SCROLL_STIFFNESS = 180;
const SETTINGS_RAIL_SCROLL_DAMPING_RATIO = 0.95;
const SETTINGS_MARQUEE_VELOCITY_PX_PER_SECOND = 90; // ATV 45dp/s -> 90px/s
const CURRENT_APP_VERSION = APP_IDENTITY.version;
const PRIVACY_URL = "https://nuvio.tv/privacy-policy";

function isDesktopSettingsBrowser() {
  return Platform.isBrowser();
}

function normalizeDesktopAboutUrl(value) {
  return String(value || "")
    .trim()
    .replace(/\/+$/, "");
}

function desktopContributorsUrl() {
  const baseUrl = normalizeDesktopAboutUrl(UNIQUE_CONTRIBUTIONS_BASE_URL);
  return baseUrl ? `${baseUrl}/api/unique-contributions` : "";
}

function hasDesktopSupporterSource() {
  return Boolean(normalizeDesktopAboutUrl(DONATIONS_BASE_URL));
}

function openExternalUrl(url) {
  if (url) window.open?.(url, "_blank", "noopener,noreferrer");
}

async function requestDesktopAboutJson(url, errorMessage) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`${errorMessage}: ${response.status}`);
  }
  return await response.json();
}

function createDesktopAboutCommunityState() {
  return {
    supporters: { loading: false, loaded: false, items: [], error: null, canRetry: false },
    contributors: { loading: false, loaded: false, items: [], error: null, canRetry: false },
    donationProgress: null
  };
}

function getFusionSourceDisplay(sourceUrl, index = 0) {
  const fallbackTitle = `Fusion Source ${Number(index) + 1}`;
  const rawSourceUrl = String(sourceUrl || "").trim();
  if (!rawSourceUrl) {
    return { title: fallbackTitle, subtitle: "" };
  }

  try {
    const url = new URL(rawSourceUrl);
    const host = String(url.host || "").trim();
    const path = String(url.pathname || "/").trim() || "/";
    return {
      title: fallbackTitle,
      subtitle: host ? `${host}${path}` : path
    };
  } catch (_) {
    return {
      title: fallbackTitle,
      subtitle: rawSourceUrl === "Pasted badge rules" ? "Pasted badge rules" : "Saved badge rules"
    };
  }
}

function catalogMediaTypeLabel(type) {
  const normalized = String(type || "")
    .trim()
    .toLowerCase();
  if (normalized === "movie") return "Movie";
  if (normalized === "series" || normalized === "show" || normalized === "tv") return "Show";
  return "";
}

function formatHalfStepSettingValue(value, suffix = "") {
  const rounded = Math.round(Number(value || 0) * 2) / 2;
  const text = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(/\.0$/, "");
  return `${text}${suffix}`;
}

const NEXT_EPISODE_THRESHOLD_MODE_OPTIONS = [
  { id: "PERCENTAGE", label: "Percentage" },
  { id: "MINUTES_BEFORE_END", label: "Minutes before end" }
];

const NEXT_EPISODE_THRESHOLD_PERCENT_OPTIONS = [97, 97.5, 98, 98.5, 99, 99.5, 100].map((value) => ({
  id: value,
  label: `${formatHalfStepSettingValue(value, "")}%`
}));

const NEXT_EPISODE_THRESHOLD_MINUTE_OPTIONS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((value) => ({
  id: value,
  label: `${formatHalfStepSettingValue(value, "")} min`
}));

const STILL_WATCHING_THRESHOLD_OPTIONS = [2, 3, 4, 5, 6].map((value) => ({
  id: value,
  label: String(value)
}));

const THEME_OPTIONS = [
  {
    id: "WHITE",
    labelKey: "settings.appearance.themes.white",
    color: "#f5f5f5",
    onColor: "#111111"
  },
  {
    id: "CRIMSON",
    labelKey: "settings.appearance.themes.crimson",
    color: "#e53935",
    onColor: "#ffffff"
  },
  {
    id: "OCEAN",
    labelKey: "settings.appearance.themes.ocean",
    color: "#1e88e5",
    onColor: "#ffffff"
  },
  {
    id: "VIOLET",
    labelKey: "settings.appearance.themes.violet",
    color: "#8e24aa",
    onColor: "#ffffff"
  },
  {
    id: "EMERALD",
    labelKey: "settings.appearance.themes.emerald",
    color: "#43a047",
    onColor: "#ffffff"
  },
  {
    id: "AMBER",
    labelKey: "settings.appearance.themes.amber",
    color: "#fb8c00",
    onColor: "#ffffff"
  },
  { id: "ROSE", labelKey: "settings.appearance.themes.rose", color: "#d81b60", onColor: "#ffffff" }
];

const FONT_OPTIONS = [
  { id: "INTER", label: "Inter" },
  { id: "DM_SANS", label: "DM Sans" },
  { id: "OPEN_SANS", label: "Open Sans" }
];

const APP_LANGUAGE_NATIVE_LABELS = {
  ar: "Arabic",
  bs: "Bosnian",
  cs: "Cestina",
  de: "Deutsch",
  en: "English",
  el: "Greek",
  es: "Espanol",
  "es-419": "Espanol (Latinoamerica)",
  fr: "Francais",
  he: "Hebrew",
  hi: "Hindi",
  hu: "Magyar",
  id: "Bahasa Indonesia",
  it: "Italiano",
  ja: "Japanese",
  lt: "Lietuviu",
  nl: "Nederlands",
  no: "Norsk",
  pl: "Polski",
  "pt-br": "Portugues (Brasil)",
  "pt-pt": "Portugues (Portugal)",
  ro: "Romana",
  ru: "Russian",
  sk: "Slovencina",
  sl: "Slovenscina",
  sv: "Svenska",
  ta: "Tamil",
  tr: "Turkce",
  vi: "Tieng Viet",
  "zh-cn": "Chinese (Simplified)"
};

function appLanguageOptionLabel(localeId) {
  const normalized = String(localeId || "")
    .trim()
    .toLowerCase();
  if (!normalized) {
    return "System Default";
  }
  return APP_LANGUAGE_NATIVE_LABELS[normalized] || normalized.toUpperCase();
}

const LANGUAGE_OPTIONS = [
  { id: null, labelKey: "common.systemDefault" },
  ...I18n.getSupportedLocales()
    .map((localeId) => ({
      id: localeId,
      label: appLanguageOptionLabel(localeId)
    }))
    .sort((left, right) => String(left.label || "").localeCompare(String(right.label || "")))
];

// Shared language catalogue used to build the subtitle, audio and TMDB
// language pickers below.
const AVAILABLE_LANGUAGES = [
  { id: "af", label: "Afrikaans" },
  { id: "sq", label: "Albanian" },
  { id: "am", label: "Amharic" },
  { id: "ar", label: "Arabic" },
  { id: "hy", label: "Armenian" },
  { id: "az", label: "Azerbaijani" },
  { id: "eu", label: "Basque" },
  { id: "be", label: "Belarusian" },
  { id: "bn", label: "Bengali" },
  { id: "bs", label: "Bosnian" },
  { id: "bg", label: "Bulgarian" },
  { id: "my", label: "Burmese" },
  { id: "ca", label: "Catalan" },
  { id: "zh", label: "Chinese" },
  { id: "zh-cn", label: "Chinese (Simplified)" },
  { id: "zh-tw", label: "Chinese (Traditional)" },
  { id: "hr", label: "Croatian" },
  { id: "cs", label: "Czech" },
  { id: "da", label: "Danish" },
  { id: "nl", label: "Dutch" },
  { id: "en", label: "English" },
  { id: "et", label: "Estonian" },
  { id: "tl", label: "Filipino" },
  { id: "fi", label: "Finnish" },
  { id: "fr", label: "French" },
  { id: "gl", label: "Galician" },
  { id: "ka", label: "Georgian" },
  { id: "de", label: "German" },
  { id: "el", label: "Greek" },
  { id: "gu", label: "Gujarati" },
  { id: "he", label: "Hebrew" },
  { id: "hi", label: "Hindi" },
  { id: "hu", label: "Hungarian" },
  { id: "is", label: "Icelandic" },
  { id: "id", label: "Indonesian" },
  { id: "ga", label: "Irish" },
  { id: "it", label: "Italian" },
  { id: "ja", label: "Japanese" },
  { id: "kn", label: "Kannada" },
  { id: "kk", label: "Kazakh" },
  { id: "km", label: "Khmer" },
  { id: "ko", label: "Korean" },
  { id: "lo", label: "Lao" },
  { id: "lv", label: "Latvian" },
  { id: "lt", label: "Lithuanian" },
  { id: "mk", label: "Macedonian" },
  { id: "ms", label: "Malay" },
  { id: "ml", label: "Malayalam" },
  { id: "mt", label: "Maltese" },
  { id: "mr", label: "Marathi" },
  { id: "mn", label: "Mongolian" },
  { id: "ne", label: "Nepali" },
  { id: "no", label: "Norwegian" },
  { id: "pa", label: "Punjabi" },
  { id: "fa", label: "Persian" },
  { id: "pl", label: "Polish" },
  { id: "pt", label: "Portuguese (Portugal)" },
  { id: "pt-br", label: "Portuguese (Brazil)" },
  { id: "ro", label: "Romanian" },
  { id: "ru", label: "Russian" },
  { id: "sr", label: "Serbian" },
  { id: "si", label: "Sinhala" },
  { id: "sk", label: "Slovak" },
  { id: "sl", label: "Slovenian" },
  { id: "es", label: "Spanish" },
  { id: "es-419", label: "Spanish (Latin America)" },
  { id: "sw", label: "Swahili" },
  { id: "sv", label: "Swedish" },
  { id: "ta", label: "Tamil" },
  { id: "te", label: "Telugu" },
  { id: "th", label: "Thai" },
  { id: "tr", label: "Turkish" },
  { id: "uk", label: "Ukrainian" },
  { id: "ur", label: "Urdu" },
  { id: "uz", label: "Uzbek" },
  { id: "vi", label: "Vietnamese" },
  { id: "cy", label: "Welsh" },
  { id: "zu", label: "Zulu" }
].sort((left, right) => left.label.localeCompare(right.label));

const PREFERRED_SUBTITLE_LANGUAGE_OPTIONS = [
  { id: "off", labelKey: "common.none", label: "None" },
  ...AVAILABLE_LANGUAGES
];

// Preferred audio language previously only offered System / English / Italian.
// The selected value is matched generically against each stream's audio tracks,
// so the full shared language catalogue can be offered.
const PREFERRED_PLAYBACK_LANGUAGE_OPTIONS = [
  { id: "system", labelKey: "common.system" },
  { id: "original", labelKey: "audio_lang_original", label: "Original language" },
  // "None" never auto-selects an audio track, leaving the stream's own
  // default playing (the player already treats "none" as no preference).
  { id: "none", labelKey: "common.none" },
  ...AVAILABLE_LANGUAGES
];
const SECONDARY_PLAYBACK_LANGUAGE_OPTIONS = [
  { id: "none", labelKey: "common.none" },
  { id: "original", labelKey: "audio_lang_original", label: "Original language" },
  ...AVAILABLE_LANGUAGES
];

const STREAM_AUTOPLAY_MODE_OPTIONS = [
  {
    id: "MANUAL",
    labelKey: "autoplay_mode_manual",
    captionKey: "autoplay_mode_manual_desc",
    label: "Manual (choose stream)"
  },
  {
    id: "FIRST_STREAM",
    labelKey: "autoplay_mode_first",
    captionKey: "autoplay_mode_first_desc",
    label: "Automatic selection"
  },
  {
    id: "REGEX_MATCH",
    labelKey: "autoplay_mode_regex",
    captionKey: "autoplay_mode_regex_desc",
    label: "Auto-play regex match"
  }
];

const STREAM_AUTOPLAY_STRATEGY_OPTIONS = [
  { id: "PRIORITY", labelKey: "autoplay_strategy_priority", label: "Follow priority" },
  { id: "FIRST_READY", labelKey: "autoplay_strategy_first_ready", label: "First available" }
];

function collectSourcePriorityChoices() {
  const addons = addonRepository.getConfiguredAddons();
  const repositories = PluginManager.repositories;
  const pluginNames = repositories
    .listRepositories()
    .filter((repo) => repo.enabled !== false)
    .flatMap((repo) => {
      const names = repositories
        .listScrapers(repo.id)
        .filter((scraper) => scraper.enabled !== false);
      return repositories.groupStreamsByRepository && names.length ? [repo] : names;
    });
  const plugins = [...PluginManager.listPluginSources(), ...pluginNames]
    .filter((source) => source?.enabled !== false)
    .map((source) => String(source?.name || "").trim())
    .filter(Boolean);
  return {
    addons: listAutoplayStreamAddons(addons),
    plugins,
    servers: MediaConnectionsStore.get().servers.map((server) => ({
      id: server.id,
      label: server.name
    }))
  };
}

const STREAM_AUTOPLAY_TIMEOUT_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 25, 30]
  .map((seconds) => ({
    id: seconds,
    labelKey: seconds === 0 ? "autoplay_timeout_instant" : null,
    label: seconds === 0 ? "Instant" : `${seconds}s`
  }))
  .concat([{ id: 2147483647, labelKey: "autoplay_timeout_unlimited", label: "Unlimited" }]);

const STREAM_REUSE_CACHE_HOURS_OPTIONS = [1, 2, 3, 6, 12, 24, 48, 72, 168].map((hours) => ({
  id: hours,
  label: ""
}));

function labelForOptionId(options, id, fallback) {
  const match = options.find((option) => String(option.id) === String(id));
  return match ? translateOptionLabel(match, fallback) : fallback;
}

function formatReuseCacheDuration(hoursValue) {
  const hours = Math.min(168, Math.max(1, Math.trunc(Number(hoursValue) || 24)));
  if (hours < 24) {
    return `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  if (!remainingHours) {
    return `${days}d`;
  }
  return `${days}d ${remainingHours}h`;
}

// Subtitle appearance options, kept in sync with the in-player subtitle style
// rail (playerScreen.js): same colour palettes, same size/offset ranges so the
// settings screen and the player edit the exact same values. Mirrors the Android
// TV app, which exposes these under Settings > Playback > Subtitles.
const SUBTITLE_SIZE_OPTIONS = [
  { id: 50, label: "50%" },
  { id: 60, label: "60%" },
  { id: 70, label: "70%" },
  { id: 80, label: "80%" },
  { id: 90, label: "90%" },
  { id: 100, label: "100%" },
  { id: 110, label: "110%" },
  { id: 120, label: "120%" },
  { id: 130, label: "130%" },
  { id: 140, label: "140%" },
  { id: 150, label: "150%" },
  { id: 160, label: "160%" },
  { id: 170, label: "170%" },
  { id: 180, label: "180%" },
  { id: 190, label: "190%" },
  { id: 200, label: "200%" }
];

const SUBTITLE_OFFSET_OPTIONS = Array.from(
  { length: SUBTITLE_VERTICAL_OFFSET_MAX - SUBTITLE_VERTICAL_OFFSET_MIN + 1 },
  (_, index) => {
    const value = SUBTITLE_VERTICAL_OFFSET_MIN + index;
    return {
      id: value,
      label: value === SUBTITLE_VERTICAL_OFFSET_DEFAULT ? `Default (${value}%)` : `${value}%`
    };
  }
);

const SUBTITLE_TEXT_COLOR_OPTIONS = [
  { id: "#FFFFFF", label: "White" },
  { id: "#D9D9D9", label: "Silver" },
  { id: "#FFD700", label: "Gold" },
  { id: "#00E5FF", label: "Cyan" },
  { id: "#FF5C5C", label: "Red" },
  { id: "#00FF88", label: "Green" }
];

const SUBTITLE_OUTLINE_COLOR_OPTIONS = [
  { id: "#000000", label: "Black" },
  { id: "#FFFFFF", label: "White" },
  { id: "#00E5FF", label: "Cyan" },
  { id: "#FF5C5C", label: "Red" }
];

function normalizeSubtitleStyleHex(value, fallback) {
  const hex = String(value || "")
    .trim()
    .toUpperCase();
  return /^#[0-9A-F]{6}$/.test(hex) ? hex : fallback;
}

function clampSubtitleSize(value) {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) {
    return 120;
  }
  return Math.min(200, Math.max(50, parsed));
}

function clampSubtitleOffset(value) {
  return normalizeSubtitleVerticalOffset(value);
}

const TMDB_LANGUAGE_OPTIONS = [
  { id: "en", label: "English" },
  { id: "en-AU", label: "English (Australia)" },
  { id: "en-CA", label: "English (Canada)" },
  { id: "en-GB", label: "English (United Kingdom)" },
  ...AVAILABLE_LANGUAGES.filter((option) => option.id !== "en")
].sort((left, right) => String(left.label || "").localeCompare(String(right.label || "")));

const DEBRID_PREPARE_LIMIT_OPTIONS = [
  { id: 0, labelKey: "common.off", label: "Off" },
  { id: 1, labelKey: "settings.integration.debrid.prepare.countOne", label: "1 link" },
  {
    id: 2,
    labelKey: "settings.integration.debrid.prepare.countMany",
    labelParams: { count: 2 },
    label: "2 links"
  },
  {
    id: 3,
    labelKey: "settings.integration.debrid.prepare.countMany",
    labelParams: { count: 3 },
    label: "3 links"
  },
  {
    id: 5,
    labelKey: "settings.integration.debrid.prepare.countMany",
    labelParams: { count: 5 },
    label: "5 links"
  }
];

const DEBRID_PREPARE_COUNT_OPTIONS = DEBRID_PREPARE_LIMIT_OPTIONS.filter(
  (option) => Number(option.id) > 0
);

const DEBRID_MAX_RESULTS_OPTIONS = [
  { id: 0, labelKey: "settings.integration.debrid.maxResults.all", label: "All streams" },
  {
    id: 5,
    labelKey: "settings.integration.debrid.maxResults.count",
    labelParams: { count: 5 },
    label: "5 streams"
  },
  {
    id: 10,
    labelKey: "settings.integration.debrid.maxResults.count",
    labelParams: { count: 10 },
    label: "10 streams"
  },
  {
    id: 20,
    labelKey: "settings.integration.debrid.maxResults.count",
    labelParams: { count: 20 },
    label: "20 streams"
  },
  {
    id: 50,
    labelKey: "settings.integration.debrid.maxResults.count",
    labelParams: { count: 50 },
    label: "50 streams"
  }
];

const DEBRID_SORT_PROFILE_OPTIONS = [
  { id: "ORIGINAL", labelKey: "debrid_stream_sort_original", label: "Original order" },
  { id: "BEST_QUALITY", labelKey: "debrid_stream_sort_best_quality", label: "Best quality first" },
  { id: "LARGEST", labelKey: "debrid_stream_sort_largest", label: "Largest first" },
  { id: "SMALLEST", labelKey: "debrid_stream_sort_smallest", label: "Smallest first" },
  { id: "AUDIO", labelKey: "debrid_stream_sort_best_audio", label: "Best audio first" },
  { id: "LANGUAGE", labelKey: "debrid_stream_sort_language", label: "Language first" }
];

const DEBRID_SIZE_RANGE_OPTIONS = [
  { id: "0:0", min: 0, max: 0 },
  { id: "0:5", min: 0, max: 5 },
  { id: "0:10", min: 0, max: 10 },
  { id: "5:20", min: 5, max: 20 },
  { id: "10:50", min: 10, max: 50 },
  { id: "20:100", min: 20, max: 100 }
];

const DEBRID_MIN_QUALITY_OPTIONS = [
  { id: "ANY", labelKey: "settings.integration.debrid.minQuality.any", label: "Any quality" },
  { id: "P720", labelKey: "settings.integration.debrid.minQuality.720", label: "720p and above" },
  {
    id: "P1080",
    labelKey: "settings.integration.debrid.minQuality.1080",
    label: "1080p and above"
  },
  { id: "P2160", labelKey: "settings.integration.debrid.minQuality.2160", label: "4K only" }
];

const DEBRID_FEATURE_FILTER_OPTIONS = [
  { id: "ANY", labelKey: "settings.integration.debrid.feature.any", label: "Any" },
  { id: "EXCLUDE", labelKey: "settings.integration.debrid.feature.exclude", label: "Hide" },
  { id: "ONLY", labelKey: "settings.integration.debrid.feature.only", label: "Only" }
];

const DEBRID_CODEC_OPTIONS = [
  { id: "ANY", labelKey: "settings.integration.debrid.codec.any", label: "Any codec" },
  { id: "H264", labelKey: "settings.integration.debrid.codec.h264", label: "H.264 / AVC" },
  { id: "HEVC", labelKey: "settings.integration.debrid.codec.hevc", label: "HEVC / H.265" },
  { id: "AV1", labelKey: "settings.integration.debrid.codec.av1", label: "AV1" }
];

// Where the navigation goes, drawn rather than described. A sentence about a
// bar moving to the bottom of the screen is a worse answer than a picture of a
// bar at the bottom of the screen.
const CARD_ORIENTATION_OPTIONS = [
  {
    id: "source",
    labelKey: "settings_card_orientation_source",
    label: "Follow the addon"
  },
  {
    id: "portrait",
    labelKey: "settings_card_orientation_portrait",
    label: "Portrait"
  },
  {
    id: "landscape",
    labelKey: "settings_card_orientation_landscape",
    label: "Landscape"
  }
];

function renderCardOrientationPreviewMarkup(orientationId) {
  const normalized = String(orientationId || "source").toLowerCase();
  const tall = (count) =>
    Array.from(
      { length: count },
      () => `<span class="settings-orientation-card is-tall"></span>`
    ).join("");
  const wide = (count) =>
    Array.from(
      { length: count },
      () => `<span class="settings-orientation-card is-wide"></span>`
    ).join("");
  if (normalized === "portrait") {
    return `<span class="settings-orientation-stage">${tall(4)}</span>`;
  }
  if (normalized === "landscape") {
    return `<span class="settings-orientation-stage">${wide(2)}</span>`;
  }
  // Following the addon means both shapes can appear, so both are drawn.
  return `<span class="settings-orientation-stage">${wide(1)}${tall(2)}</span>`;
}

// Two shapes, not three positions. Where the floating bar sits is decided by the
// layout -- bottom on a phone, top on a desktop -- so offering it as a choice
// only created a setting that could disagree with the device it ran on.
const BROWSER_NAV_STYLE_OPTIONS = [
  {
    id: "top",
    labelKey: "settings_nav_style_top",
    label: "Top bar"
  },
  {
    id: "bottom",
    labelKey: "settings_nav_style_bottom",
    label: "Bottom bar"
  },
  {
    id: "rail",
    labelKey: "settings_nav_style_rail",
    label: "Side rail"
  },
  {
    id: "sidepanel",
    labelKey: "settings_nav_style_sidebar",
    label: "Sidebar"
  }
];

// Three corners, not four: top left is Back on every screen.
const BROWSER_NAV_RAIL_CORNER_OPTIONS = [
  {
    id: "top-right",
    labelKey: "settings_nav_rail_corner_top_right",
    label: "Top right"
  },
  {
    id: "bottom-right",
    labelKey: "settings_nav_rail_corner_bottom_right",
    label: "Bottom right"
  },
  {
    id: "bottom-left",
    labelKey: "settings_nav_rail_corner_bottom_left",
    label: "Bottom left"
  }
];

const BROWSER_NAV_SIDEPANEL_SIDE_OPTIONS = [
  {
    id: "left",
    labelKey: "settings_nav_sidepanel_side_left",
    label: "Left"
  },
  {
    id: "right",
    labelKey: "settings_nav_sidepanel_side_right",
    label: "Right"
  }
];

function renderNavPlacementPreviewMarkup(placementId, railCorner = "top-right") {
  const normalized = String(placementId || "top").toLowerCase();
  const items = (count) =>
    Array.from(
      { length: count },
      (_, index) =>
        `<span class="settings-nav-preview-item${index === 0 ? " is-active" : ""}"></span>`
    ).join("");
  const page = `
    <span class="settings-nav-preview-page">
      <span class="settings-nav-preview-hero"></span>
      <span class="settings-nav-preview-row"></span>
      <span class="settings-nav-preview-row is-short"></span>
    </span>
  `;
  if (normalized === "bottom") {
    return `
      <span class="settings-nav-preview-stage">
        ${page}
        <span class="settings-nav-preview-bar is-bottom">${items(5)}</span>
      </span>
    `;
  }
  if (normalized === "sidebar") {
    // Button in a corner, rail beside it. The placement card shows whichever
    // corner is in force, so the two illustrations never disagree.
    const corner = normalizeBrowserNavigationRailCorner(railCorner);
    return `
      <span class="settings-nav-preview-stage is-corner-${corner}">
        ${page}
        <span class="settings-nav-preview-fab"></span>
        <span class="settings-nav-preview-rail">${items(4)}</span>
      </span>
    `;
  }
  if (normalized === "sidepanel") {
    // The persistent sidebar docks left or right; there is no opener button to
    // draw on these cards.
    const orientation = String(railCorner || "").toLowerCase();
    const side = orientation === "left" || orientation === "bottom-left" ? "is-left" : "is-right";
    return `
      <span class="settings-nav-preview-stage is-sidepanel ${side}">
        ${page}
        <span class="settings-nav-preview-sidepanel">
          ${items(4)}
          <span class="settings-nav-preview-profile">
            <span class="settings-nav-preview-avatar"></span>
            <span class="settings-nav-preview-name"></span>
          </span>
        </span>
      </span>
    `;
  }
  return `
    <span class="settings-nav-preview-stage">
      ${page}
      <span class="settings-nav-preview-bar is-top">${items(5)}</span>
    </span>
  `;
}

const HOME_LAYOUT_OPTIONS = [
  {
    id: "modern",
    labelKey: "settings.layout.homeLayouts.modern.label",
    captionKey: "settings.layout.homeLayouts.modern.caption"
  },
  {
    id: "grid",
    labelKey: "settings.layout.homeLayouts.grid.label",
    captionKey: "settings.layout.homeLayouts.grid.caption"
  },
  {
    id: "classic",
    labelKey: "settings.layout.homeLayouts.classic.label",
    captionKey: "settings.layout.homeLayouts.classic.caption"
  }
];

const TRAKT_CONTINUE_WATCHING_DAY_OPTIONS = [
  14,
  30,
  60,
  90,
  180,
  365,
  TRAKT_CONTINUE_WATCHING_DAYS_CAP_ALL
];

const TRAKT_WATCH_PROGRESS_OPTIONS = [
  { id: WatchProgressSource.TRAKT, labelKey: "trakt_watch_progress_source_trakt" },
  { id: WatchProgressSource.MDBLIST, label: "MDBList" },
  { id: WatchProgressSource.NUVIO_SYNC, labelKey: "trakt_watch_progress_source_nuvio" }
];

const TRAKT_LIBRARY_SOURCE_OPTIONS = [
  { id: TraktLibrarySourceMode.TRAKT, labelKey: "trakt_library_source_trakt" },
  { id: TraktLibrarySourceMode.MDBLIST, label: "MDBList" },
  { id: TraktLibrarySourceMode.LOCAL, labelKey: "trakt_library_source_nuvio" }
];

const TRAKT_COMMENTS_OPTIONS = [
  { id: "on", labelKey: "trakt_setting_on" },
  { id: "off", labelKey: "trakt_setting_off" }
];

const SECTION_META = [
  {
    id: "account",
    labelKey: "settings.sections.account.label",
    subtitleKey: "settings.sections.account.subtitle"
  },
  {
    id: "profiles",
    labelKey: "settings.sections.profiles.label",
    subtitleKey: "settings.sections.profiles.subtitle"
  },
  {
    id: "appearance",
    labelKey: "settings.sections.appearance.label",
    subtitleKey: "settings.sections.appearance.subtitle"
  },
  {
    id: "layout",
    labelKey: "settings.sections.layout.label",
    subtitleKey: "settings.sections.layout.subtitle"
  },
  {
    id: "streams",
    labelKey: "settings_stream_badges_section",
    subtitleKey: "settings_stream_badges_description"
  },
  {
    id: "contentDiscovery",
    labelKey: "settings.sections.contentDiscovery.label",
    label: "Content & Discovery",
    subtitleKey: "settings.sections.contentDiscovery.subtitle",
    subtitle: "Add-ons, plugins, catalogs, and discovery sources"
  },
  {
    id: "plugins",
    labelKey: "settings.sections.plugins.label",
    subtitleKey: "settings.sections.plugins.subtitle",
    hideFromNav: true
  },
  {
    id: "integration",
    labelKey: "settings.sections.integration.label",
    subtitleKey: "settings.sections.integration.subtitle"
  },
  {
    id: "watchParty",
    labelKey: "party_title",
    subtitleKey: "party_settings_description"
  },
  {
    id: "playback",
    labelKey: "settings.sections.playback.label",
    subtitleKey: "settings.sections.playback.subtitle"
  },
  {
    id: "downloads",
    label: "Downloads",
    subtitle: "Offline storage, queue, and cleanup"
  },
  {
    id: "trakt",
    labelKey: "settings_tracking_title",
    subtitleKey: "settings_tracking_subtitle"
  },
  {
    id: "advanced",
    labelKey: "settings_advanced",
    subtitleKey: "settings_advanced_subtitle"
  },
  {
    id: "about",
    labelKey: "settings.sections.about.label",
    subtitleKey: "settings.sections.about.subtitle"
  }
];

// The index reads as one long list otherwise: eleven rows with nothing to say
// which of them belong together. Account is not in a group -- it is the card
// above them all.
const SECTION_GROUPS = [
  {
    key: "personalize",
    labelKey: "settings_group_personalize",
    fallback: "Personalize",
    ids: ["profiles", "appearance", "layout", "streams"]
  },
  {
    key: "content",
    labelKey: "settings_group_content",
    fallback: "Content",
    ids: ["contentDiscovery", "integration", "trakt"]
  },
  {
    key: "watching",
    labelKey: "settings_group_watching",
    fallback: "Watching",
    ids: ["playback", "watchParty", "downloads"]
  },
  {
    key: "system",
    labelKey: "settings_group_system",
    fallback: "System",
    ids: ["advanced", "about"]
  }
];

// A tint per row, so the eye can find a section by its colour before it has
// read the label.
const SECTION_ACCENTS = {
  profiles: "139 92 246",
  appearance: "236 72 153",
  layout: "59 130 246",
  contentDiscovery: "16 185 129",
  integration: "56 189 248",
  watchParty: "56 189 248",
  streams: "245 158 11",
  trakt: "239 68 68",
  playback: "167 139 250",
  downloads: "34 197 94",
  advanced: "148 163 184",
  about: "148 163 184"
};

const SECTION_ICONS = {
  account: "person",
  profiles: "people",
  appearance: "palette",
  layout: "grid_view",
  contentDiscovery: "explore",
  plugins: "build",
  integration: "link",
  watchParty: "groups",
  streams: "style",
  downloads: "download",
  advanced: "tune",
  trakt: "trakt",
  about: "info"
};

const ROW_ICONS = {
  external:
    '<path d="M14 3h7v7h-2V6.41l-9.29 9.3-1.42-1.42 9.3-9.29H14z"></path><path d="M5 5h7v2H7v10h10v-5h2v7H5z"></path>',
  chevron: '<path d="m9 6 6 6-6 6"></path>',
  expand: '<path d="m7 10 5 5 5-5"></path>',
  qr: '<path d="M3 3h7v7H3zm2 2v3h3V5zm6-2h2v2h-2zm3 0h7v7h-7zm2 2v3h3V5zM3 14h7v7H3zm2 2v3h3v-3zm8-1h2v2h-2zm2 2h2v2h-2zm-4 0h2v2h-2zm8-3h2v2h-2zm-6 6h2v2h-2zm3-3h5v5h-5zm2 2v1h1v-1z"></path>',
  phone:
    '<path d="M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm0 3v13h10V5zm4 15h2v1h-2z"></path>',
  plus: '<path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"></path>',
  back: '<path d="m15 6-6 6 6 6"></path>',
  check: '<path d="m5 13 4 4L19 7"></path>',
  refresh:
    '<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4"></path><path d="M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"></path>',
  trash:
    '<path d="M4 7h16"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M6 7l1 12h10l1-12"></path><path d="M9 7V4h6v3"></path>',
  plugins:
    '<path d="m11 17-5-5.28 1.4-1.42 3.6 3.8L17.6 7.5 19 8.92 11 17zM12 22q-2.075 0-3.9-.788t-3.175-2.137Q3.6 17.725 2.8 15.9T2 12q0-2.075.788-3.9t2.137-3.175Q6.275 3.6 8.1 2.8T12 2q2.075 0 3.9.788t3.175 2.137Q20.4 6.275 21.2 8.1T22 12q0 2.075-.788 3.9t-2.137 3.175Q17.725 20.4 15.9 21.2T12 22z"></path>'
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function t(key, params = {}, fallback = key) {
  return I18n.t(key, params, { fallback });
}

function formatOfflineStorageBytes(value) {
  const bytes = Number(value || 0);
  if (!(bytes > 0)) return "0 B";
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.round(bytes / 1e3)} KB`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/'/g, "&#39;");
}

function renderLayoutPreviewMarkup(layoutId) {
  const normalized = String(layoutId || "classic").toLowerCase();
  if (normalized === "modern") {
    return `
      <span class="settings-layout-preview-modern-stage">
        <span class="settings-layout-preview-modern-hero"></span>
        <span class="settings-layout-preview-modern-row">
          ${Array.from({ length: 12 }, (_, index) => `<span class="settings-layout-preview-modern-card${index % 3 === 1 ? " is-strong" : ""}"></span>`).join("")}
        </span>
      </span>
    `;
  }

  if (normalized === "grid") {
    return `
      <span class="settings-layout-preview-grid-canvas">
        ${Array.from(
          { length: 35 },
          (_, index) => `
          <span class="settings-layout-preview-grid-cell${Math.floor(index / 5) % 3 === 2 ? " is-dim" : ""}"></span>
        `
        ).join("")}
      </span>
    `;
  }

  return `
    <span class="settings-layout-preview-classic-stage">
      <span class="settings-layout-preview-classic-row is-top">
        ${Array.from({ length: 7 }, () => '<span class="settings-layout-preview-classic-card"></span>').join("")}
      </span>
      <span class="settings-layout-preview-classic-row is-featured">
        ${Array.from({ length: 7 }, () => '<span class="settings-layout-preview-classic-card is-strong"></span>').join("")}
      </span>
      <span class="settings-layout-preview-classic-row is-bottom">
        ${Array.from({ length: 7 }, () => '<span class="settings-layout-preview-classic-card"></span>').join("")}
      </span>
    </span>
  `;
}

function renderLayoutPreviewPlaceholderMarkup() {
  return `
    <span class="settings-layout-preview-placeholder" aria-hidden="true">
      <span class="settings-layout-placeholder-line is-short"></span>
      <span class="settings-layout-placeholder-panel"></span>
      <span class="settings-layout-placeholder-bars">
        <span class="settings-layout-placeholder-line"></span>
        <span class="settings-layout-placeholder-line"></span>
        <span class="settings-layout-placeholder-line"></span>
      </span>
    </span>
  `;
}

function setLayoutPreviewMetric(node, name, value) {
  if (!node?.style || !Number.isFinite(value)) return;
  node.style.setProperty(name, `${Math.round(value * 100) / 100}px`);
}

function syncLayoutPreviewMetrics(root) {
  const previews = Array.from(root?.querySelectorAll?.(".settings-layout-preview") || []);
  previews.forEach((preview) => {
    const card = preview.closest?.(".settings-layout-card");
    const cardRect = card?.getBoundingClientRect?.();
    if (!card || !cardRect) return;

    const cardStyle = getComputedStyle(card);
    const previewStyle = getComputedStyle(preview);
    const paddingX =
      (parseFloat(cardStyle.paddingLeft) || 0) + (parseFloat(cardStyle.paddingRight) || 0);
    const borderX =
      (parseFloat(cardStyle.borderLeftWidth) || 0) + (parseFloat(cardStyle.borderRightWidth) || 0);
    const previewRect = preview.getBoundingClientRect?.();
    const width = Math.max(0, previewRect?.width || cardRect.width - paddingX - borderX);
    const height = Math.max(0, parseFloat(previewStyle.height) || previewRect?.height || 224);
    if (!width || !height) return;

    if (preview.classList.contains("settings-layout-preview-modern")) {
      const cardHeight = height * 0.24;
      const cardWidth = cardHeight * 1.45;
      const gap = width * 0.03;
      setLayoutPreviewMetric(preview, "--settings-layout-modern-card-width", cardWidth);
      setLayoutPreviewMetric(preview, "--settings-layout-modern-gap", gap);
      setLayoutPreviewMetric(
        preview,
        "--settings-layout-modern-cycle-width",
        (cardWidth + gap) * 3
      );
      return;
    }

    if (preview.classList.contains("settings-layout-preview-grid")) {
      const gap = width * 0.025;
      const cardWidth = (width - gap * 6) / 5;
      const cardHeight = cardWidth * 1.4;
      setLayoutPreviewMetric(preview, "--settings-layout-grid-gap", gap);
      setLayoutPreviewMetric(preview, "--settings-layout-grid-card-width", cardWidth);
      setLayoutPreviewMetric(preview, "--settings-layout-grid-card-height", cardHeight);
      setLayoutPreviewMetric(
        preview,
        "--settings-layout-grid-canvas-height",
        cardHeight * 7 + gap * 6
      );
      setLayoutPreviewMetric(
        preview,
        "--settings-layout-grid-cycle-height",
        (cardHeight + gap) * 3
      );
      return;
    }

    if (preview.classList.contains("settings-layout-preview-classic")) {
      const rowSpacing = height * 0.04;
      const rowHeight = (height - rowSpacing * 4) / 3;
      const cardWidth = width / 5.5;
      const gap = width / 40;
      setLayoutPreviewMetric(preview, "--settings-layout-classic-row-spacing", rowSpacing);
      setLayoutPreviewMetric(preview, "--settings-layout-classic-row-height", rowHeight);
      setLayoutPreviewMetric(preview, "--settings-layout-classic-card-width", cardWidth);
      setLayoutPreviewMetric(preview, "--settings-layout-classic-gap", gap);
      setLayoutPreviewMetric(
        preview,
        "--settings-layout-classic-cycle-width",
        (cardWidth + gap) * 2
      );
    }
  });
}

function syncLayoutPreviewMetricsSoon(root) {
  if (!root) return;
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => syncLayoutPreviewMetrics(root));
    return;
  }
  syncLayoutPreviewMetrics(root);
}

function iconSvg(path, className = "settings-inline-icon", viewBox = "0 0 24 24") {
  return `<svg class="${className}" viewBox="${viewBox}" aria-hidden="true" focusable="false">${path}</svg>`;
}

function translateOptionLabel(option, fallback = "") {
  if (!option) {
    return fallback;
  }
  if (option.labelKey) {
    return t(option.labelKey, option.labelParams || {}, option.label || fallback);
  }
  return String(option.label || fallback);
}

function translateOptionCaption(option, fallback = "") {
  if (!option) {
    return fallback;
  }
  if (option.captionKey) {
    return t(option.captionKey, option.captionParams || {}, option.caption || fallback);
  }
  return String(option.caption || fallback);
}

function translateSectionCopy(section) {
  if (!section) {
    return { label: "", subtitle: "" };
  }
  return {
    label: section.labelKey
      ? t(section.labelKey, section.labelParams || {}, section.label || "")
      : String(section.label || ""),
    subtitle: section.subtitleKey
      ? t(section.subtitleKey, section.subtitleParams || {}, section.subtitle || "")
      : String(section.subtitle || "")
  };
}

function renderSectionNavIcon(sectionId) {
  if (sectionId === "trakt") {
    return '<span class="settings-nav-icon settings-nav-icon-material material-icons" aria-hidden="true">sync</span>';
  }
  if (sectionId === "playback") {
    return iconSvg(
      '<path d="M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18c.62-.39.62-1.29 0-1.69L9.54 5.98C8.87 5.55 8 6.03 8 6.82z"></path>',
      "settings-nav-icon settings-nav-icon-svg"
    );
  }
  const iconName = SECTION_ICONS[sectionId] || "settings";
  return `<span class="settings-nav-icon settings-nav-icon-material material-icons" aria-hidden="true">${iconName}</span>`;
}

function maskValue(value, fallback) {
  const trimmed = String(value || "").trim();
  if (!trimmed) {
    return fallback;
  }
  if (trimmed.length <= 4) {
    return "••••";
  }
  return `••••••${trimmed.slice(-4)}`;
}

// A client id is a credential, not a hint: show nothing of it, only that one is set.
function maskSecret(value, fallback) {
  return String(value || "").trim() ? "\u2022".repeat(8) : fallback;
}

function labelForFont(fontFamily) {
  return (
    FONT_OPTIONS.find((item) => item.id === String(fontFamily || "").toUpperCase())?.label ||
    "Inter"
  );
}

function labelForLanguage(language) {
  return translateOptionLabel(
    LANGUAGE_OPTIONS.find((item) => String(item.id) === String(language)),
    t("common.systemDefault")
  );
}

function labelForTraktContinueWatchingDays(days) {
  const normalizedDays = Number(days || 0);
  if (normalizedDays === TRAKT_CONTINUE_WATCHING_DAYS_CAP_ALL) {
    return t("trakt_all_history", {}, "All history");
  }
  return t("trakt_days_format", [normalizedDays], `${normalizedDays} days`);
}

function labelForTraktWatchProgressSource(source) {
  return translateOptionLabel(
    TRAKT_WATCH_PROGRESS_OPTIONS.find(
      (item) => item.id === String(source || WatchProgressSource.TRAKT)
    ),
    t("trakt_watch_progress_source_trakt", {}, "Trakt")
  );
}

function ratingSourceLabel(source) {
  if (source === "trakt") return t("trakt_name", {}, "Trakt");
  if (source === "simkl") return t("simkl_name", {}, "Simkl");
  if (source === "mdblist") return t("mdblist_name", {}, "MDBList");
  return t("trakt_setting_off", {}, "Off");
}

function ratingSourceDescription(source) {
  if (source === "trakt")
    return t("tracking_ratings_trakt_description", {}, "Rate movies, shows and episodes.");
  if (source === "simkl") {
    return t(
      "tracking_ratings_simkl_description",
      {},
      "Rate movies and shows. Rating a title that is not in your Simkl lists adds it to them."
    );
  }
  if (source === "mdblist") {
    return t("tracking_ratings_mdblist_description", {}, "Rate movies, shows and episodes.");
  }
  return t("tracking_ratings_off_description", {}, "Hide the rating controls.");
}

function labelForTraktLibrarySource(mode) {
  return translateOptionLabel(
    TRAKT_LIBRARY_SOURCE_OPTIONS.find(
      (item) => item.id === String(mode || TraktLibrarySourceMode.TRAKT)
    ),
    t("trakt_library_source_trakt", {}, "Trakt")
  );
}

function labelForTraktComments(enabled) {
  return enabled ? t("trakt_setting_on", {}, "On") : t("trakt_setting_off", {}, "Off");
}

function formatTraktDuration(valueMs) {
  const totalSeconds = Math.max(0, Math.floor(Number(valueMs || 0) / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor(totalSeconds / 3600) % 24;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function renderTraktCountdownText(key, remainingMs, fallbackPrefix, attributeName) {
  const duration = formatTraktDuration(remainingMs);
  const text = t(key, [duration], `${fallbackPrefix} ${duration}`);
  const escapedDuration = escapeHtml(duration);
  return escapeHtml(text).replace(
    escapedDuration,
    `<span ${attributeName}>${escapedDuration}</span>`
  );
}

function createTraktQrDataUrl(userCode) {
  if (!userCode || typeof document === "undefined") {
    return "";
  }
  try {
    const canvas = document.createElement("canvas");
    QrCodeGenerator.generate(
      canvas,
      `https://trakt.tv/activate/${encodeURIComponent(userCode)}`,
      420
    );
    return canvas.toDataURL("image/png");
  } catch (error) {
    console.warn("Failed to generate Trakt QR", error);
    return "";
  }
}

function labelForTmdbLanguage(language) {
  const normalized = normalizeTmdbLanguageCode(language);
  return translateOptionLabel(
    TMDB_LANGUAGE_OPTIONS.find((item) => String(item.id) === normalized),
    String(language || normalized || "en")
  );
}

function labelForPlaybackLanguage(language) {
  return translateOptionLabel(
    PREFERRED_PLAYBACK_LANGUAGE_OPTIONS.find((item) => String(item.id) === String(language)),
    t("common.system")
  );
}

function labelForDebridProvider(providerId) {
  const provider = DebridProviders.byId(providerId);
  return provider?.displayName || t("common.none", {}, "None");
}

function labelForOption(options, value, fallback = "") {
  return translateOptionLabel(
    options.find((option) => String(option.id) === String(value)),
    fallback || String(value ?? "")
  );
}

function sameDebridSortCriteria(left = [], right = []) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
    return false;
  }
  return left.every(
    (criterion, index) =>
      criterion?.key === right[index]?.key && criterion?.direction === right[index]?.direction
  );
}

function debridSortProfileFor(criteria = []) {
  const normalized = Array.isArray(criteria) ? criteria : [];
  const legacyQuality = [
    { key: "RESOLUTION", direction: "DESC" },
    { key: "QUALITY", direction: "DESC" },
    { key: "SIZE", direction: "DESC" }
  ];
  if (!normalized.length) return "ORIGINAL";
  if (
    sameDebridSortCriteria(normalized, DEBRID_SORT_PROFILES.BEST_QUALITY) ||
    sameDebridSortCriteria(normalized, legacyQuality)
  ) {
    return "BEST_QUALITY";
  }
  if (sameDebridSortCriteria(normalized, DEBRID_SORT_PROFILES.LARGEST)) return "LARGEST";
  if (sameDebridSortCriteria(normalized, DEBRID_SORT_PROFILES.SMALLEST)) return "SMALLEST";
  if (
    normalized[0]?.key === "AUDIO_TAG" &&
    normalized[0]?.direction === "DESC" &&
    normalized[1]?.key === "AUDIO_CHANNEL" &&
    normalized[1]?.direction === "DESC"
  ) {
    return "AUDIO";
  }
  if (normalized[0]?.key === "LANGUAGE" && normalized[0]?.direction === "DESC") {
    return "LANGUAGE";
  }
  return "BEST_QUALITY";
}

function debridSortProfileLabel(criteria = []) {
  return labelForOption(
    DEBRID_SORT_PROFILE_OPTIONS,
    debridSortProfileFor(criteria),
    t("debrid_stream_sort_best_quality", {}, "Best quality first")
  );
}

function debridSelectionCountLabel(values = []) {
  const count = Array.isArray(values) ? values.length : 0;
  if (!count) {
    return t("debrid_selection_count_any", {}, "Any");
  }
  return t("debrid_selection_count_value", { count }, `${count} selected`);
}

function debridSizeRangeId(preferences = {}) {
  const min = Math.max(0, Math.trunc(Number(preferences.sizeMinGb || 0)));
  const max = Math.max(0, Math.trunc(Number(preferences.sizeMaxGb || 0)));
  return `${min}:${max}`;
}

function debridSizeRangeLabel(minGb = 0, maxGb = 0) {
  const min = Math.max(0, Math.trunc(Number(minGb || 0)));
  const max = Math.max(0, Math.trunc(Number(maxGb || 0)));
  if (min <= 0 && max <= 0) {
    return t("debrid_size_range_any", {}, "Any");
  }
  if (min <= 0) {
    return t("debrid_size_range_up_to", { count: max, max }, `Up to ${max} GB`);
  }
  if (max <= 0) {
    return t("debrid_size_range_min_plus", { count: min, min }, `${min} GB+`);
  }
  return t("debrid_size_range_min_max", { min, max }, `${min}-${max} GB`);
}

function debridOptionList(items = []) {
  return items.map((item) => ({ id: item.id, label: item.label }));
}

function debridRuleRows(preferences = {}) {
  return [
    {
      field: "preferredResolutions",
      titleKey: "debrid_picker_preferred_resolutions_title",
      subtitleKey: "debrid_picker_preferred_resolutions_subtitle",
      dialogTitleKey: "debrid_stream_resolutions_preferred",
      options: debridOptionList(DEBRID_STREAM_RESOLUTIONS),
      defaultWhenEmpty: DEFAULT_STREAM_PREFERENCES.preferredResolutions
    },
    {
      field: "requiredResolutions",
      titleKey: "debrid_picker_required_resolutions_title",
      subtitleKey: "debrid_picker_required_resolutions_subtitle",
      dialogTitleKey: "debrid_stream_resolutions_required",
      options: debridOptionList(DEBRID_STREAM_RESOLUTIONS)
    },
    {
      field: "excludedResolutions",
      titleKey: "debrid_picker_excluded_resolutions_title",
      subtitleKey: "debrid_picker_excluded_resolutions_subtitle",
      dialogTitleKey: "debrid_stream_resolutions_excluded",
      options: debridOptionList(DEBRID_STREAM_RESOLUTIONS)
    },
    {
      field: "preferredQualities",
      titleKey: "debrid_picker_preferred_qualities_title",
      subtitleKey: "debrid_picker_preferred_qualities_subtitle",
      dialogTitleKey: "debrid_stream_qualities_preferred",
      options: debridOptionList(DEBRID_STREAM_QUALITIES),
      defaultWhenEmpty: DEFAULT_STREAM_PREFERENCES.preferredQualities
    },
    {
      field: "requiredQualities",
      titleKey: "debrid_picker_required_qualities_title",
      subtitleKey: "debrid_picker_required_qualities_subtitle",
      dialogTitleKey: "debrid_stream_qualities_required",
      options: debridOptionList(DEBRID_STREAM_QUALITIES)
    },
    {
      field: "excludedQualities",
      titleKey: "debrid_picker_excluded_qualities_title",
      subtitleKey: "debrid_picker_excluded_qualities_subtitle",
      dialogTitleKey: "debrid_stream_qualities_excluded",
      options: debridOptionList(DEBRID_STREAM_QUALITIES)
    },
    {
      field: "preferredVisualTags",
      titleKey: "debrid_picker_preferred_visual_tags_title",
      subtitleKey: "debrid_picker_preferred_visual_tags_subtitle",
      dialogTitleKey: "debrid_stream_visual_tags_preferred",
      options: debridOptionList(DEBRID_STREAM_VISUAL_TAGS),
      defaultWhenEmpty: DEFAULT_STREAM_PREFERENCES.preferredVisualTags
    },
    {
      field: "requiredVisualTags",
      titleKey: "debrid_picker_required_visual_tags_title",
      subtitleKey: "debrid_picker_required_visual_tags_subtitle",
      dialogTitleKey: "debrid_stream_visual_tags_required",
      options: debridOptionList(DEBRID_STREAM_VISUAL_TAGS)
    },
    {
      field: "excludedVisualTags",
      titleKey: "debrid_picker_excluded_visual_tags_title",
      subtitleKey: "debrid_picker_excluded_visual_tags_subtitle",
      dialogTitleKey: "debrid_stream_visual_tags_excluded",
      options: debridOptionList(DEBRID_STREAM_VISUAL_TAGS)
    },
    {
      field: "preferredAudioTags",
      titleKey: "debrid_picker_preferred_audio_tags_title",
      subtitleKey: "debrid_picker_preferred_audio_tags_subtitle",
      dialogTitleKey: "debrid_stream_audio_tags_preferred",
      options: debridOptionList(DEBRID_STREAM_AUDIO_TAGS),
      defaultWhenEmpty: DEFAULT_STREAM_PREFERENCES.preferredAudioTags
    },
    {
      field: "requiredAudioTags",
      titleKey: "debrid_picker_required_audio_tags_title",
      subtitleKey: "debrid_picker_required_audio_tags_subtitle",
      dialogTitleKey: "debrid_stream_audio_tags_required",
      options: debridOptionList(DEBRID_STREAM_AUDIO_TAGS)
    },
    {
      field: "excludedAudioTags",
      titleKey: "debrid_picker_excluded_audio_tags_title",
      subtitleKey: "debrid_picker_excluded_audio_tags_subtitle",
      dialogTitleKey: "debrid_stream_audio_tags_excluded",
      options: debridOptionList(DEBRID_STREAM_AUDIO_TAGS)
    },
    {
      field: "preferredAudioChannels",
      titleKey: "debrid_picker_preferred_audio_channels_title",
      subtitleKey: "debrid_picker_preferred_audio_channels_subtitle",
      dialogTitleKey: "debrid_stream_channels_preferred",
      options: debridOptionList(DEBRID_STREAM_AUDIO_CHANNELS),
      defaultWhenEmpty: DEFAULT_STREAM_PREFERENCES.preferredAudioChannels
    },
    {
      field: "requiredAudioChannels",
      titleKey: "debrid_picker_required_audio_channels_title",
      subtitleKey: "debrid_picker_required_audio_channels_subtitle",
      dialogTitleKey: "debrid_stream_channels_required",
      options: debridOptionList(DEBRID_STREAM_AUDIO_CHANNELS)
    },
    {
      field: "excludedAudioChannels",
      titleKey: "debrid_picker_excluded_audio_channels_title",
      subtitleKey: "debrid_picker_excluded_audio_channels_subtitle",
      dialogTitleKey: "debrid_stream_channels_excluded",
      options: debridOptionList(DEBRID_STREAM_AUDIO_CHANNELS)
    },
    {
      field: "preferredEncodes",
      titleKey: "debrid_picker_preferred_encodes_title",
      subtitleKey: "debrid_picker_preferred_encodes_subtitle",
      dialogTitleKey: "debrid_stream_encodes_preferred",
      options: debridOptionList(DEBRID_STREAM_ENCODES),
      defaultWhenEmpty: DEFAULT_STREAM_PREFERENCES.preferredEncodes
    },
    {
      field: "requiredEncodes",
      titleKey: "debrid_picker_required_encodes_title",
      subtitleKey: "debrid_picker_required_encodes_subtitle",
      dialogTitleKey: "debrid_stream_encodes_required",
      options: debridOptionList(DEBRID_STREAM_ENCODES)
    },
    {
      field: "excludedEncodes",
      titleKey: "debrid_picker_excluded_encodes_title",
      subtitleKey: "debrid_picker_excluded_encodes_subtitle",
      dialogTitleKey: "debrid_stream_encodes_excluded",
      options: debridOptionList(DEBRID_STREAM_ENCODES)
    },
    {
      field: "preferredLanguages",
      titleKey: "debrid_picker_preferred_languages_title",
      subtitleKey: "debrid_picker_preferred_languages_subtitle",
      dialogTitleKey: "debrid_stream_languages_preferred",
      options: debridOptionList(DEBRID_STREAM_LANGUAGES)
    },
    {
      field: "requiredLanguages",
      titleKey: "debrid_picker_required_languages_title",
      subtitleKey: "debrid_picker_required_languages_subtitle",
      dialogTitleKey: "debrid_stream_languages_required",
      options: debridOptionList(DEBRID_STREAM_LANGUAGES)
    },
    {
      field: "excludedLanguages",
      titleKey: "debrid_picker_excluded_languages_title",
      subtitleKey: "debrid_picker_excluded_languages_subtitle",
      dialogTitleKey: "debrid_stream_languages_excluded",
      options: debridOptionList(DEBRID_STREAM_LANGUAGES)
    },
    {
      field: "requiredReleaseGroups",
      titleKey: "debrid_picker_required_release_groups_title",
      subtitleKey: "debrid_picker_required_release_groups_subtitle",
      dialogTitleKey: "debrid_stream_release_groups_required",
      textList: true
    },
    {
      field: "excludedReleaseGroups",
      titleKey: "debrid_picker_excluded_release_groups_title",
      subtitleKey: "debrid_picker_excluded_release_groups_subtitle",
      dialogTitleKey: "debrid_stream_release_groups_excluded",
      textList: true
    }
  ].map((row) => ({
    ...row,
    selectedValues: Array.isArray(preferences[row.field]) ? preferences[row.field] : []
  }));
}

async function validateDebridApiKey(providerId, apiKey) {
  const normalized = String(apiKey || "").trim();
  if (!normalized) {
    return true;
  }
  const provider = DebridProviders.byId(providerId);
  if (!provider) {
    return false;
  }
  if (provider.id === "torbox") {
    return DebridApi.validateTorboxApiKey(normalized);
  }
  if (provider.id === "premiumize") {
    return DebridApi.validatePremiumizeApiKey(normalized);
  }
  if (provider.id === "realdebrid") {
    return DebridApi.validateRealDebridApiKey(normalized);
  }
  return false;
}

function normalizeSelectableSubtitleLanguageCode(language) {
  const code = String(language ?? "")
    .trim()
    .toLowerCase();
  if (!code) {
    return "off";
  }
  switch (code) {
    case "pt-br":
    case "pt_br":
    case "br":
    case "pob":
      return "pt-br";
    case "pt-pt":
    case "pt_pt":
    case "por":
      return "pt";
    case "forced":
    case "force":
    case "forc":
      return "forced";
    case "none":
    case "off":
      return "off";
    default:
      return code;
  }
}

function normalizeTmdbLanguageCode(language) {
  const code = String(language ?? "")
    .trim()
    .replace(/_/g, "-");
  if (!code) {
    return "en";
  }

  switch (code.toLowerCase()) {
    case "en":
    case "en-us":
      return "en";
    case "en-au":
      return "en-AU";
    case "en-ca":
      return "en-CA";
    case "en-gb":
      return "en-GB";
    case "it-it":
      return "it";
    case "es-es":
      return "es";
    case "pt-pt":
      return "pt";
    default:
      return code.toLowerCase();
  }
}

function labelForSubtitlePlaybackLanguage(language) {
  const normalized = normalizeSelectableSubtitleLanguageCode(language);
  return translateOptionLabel(
    PREFERRED_SUBTITLE_LANGUAGE_OPTIONS.find((item) => String(item.id) === normalized),
    normalized === "off"
      ? "Off"
      : normalized === "forced"
        ? t("settings.playback.useForcedSubtitles.title", {}, "Use forced subtitles")
        : normalized === "system"
          ? t("common.system")
          : String(language || "system")
  );
}

function subtitleLanguageOptionCode(option) {
  const normalized = normalizeSelectableSubtitleLanguageCode(option?.id);
  if (!normalized || normalized === "off") {
    return "";
  }
  return normalized.toUpperCase();
}

function renderModeLabel(value) {
  return String(value || "native").toLowerCase() === "html"
    ? t("common.htmlOverlay")
    : t("common.native");
}

function escapeSelector(value) {
  return String(value ?? "").replace(/["\\]/g, "\\$&");
}

function focusKeySelector(selector, key) {
  return `${selector}[data-focus-key="${escapeSelector(String(key))}"]`;
}

function isSettingsActivateEvent(event) {
  const code = Number(event?.keyCode || event?.which || 0);
  const key = String(event?.key || "");
  return (
    code === 13 ||
    code === 23 ||
    key === "Enter" ||
    key === "NumpadEnter" ||
    key === "OK" ||
    key === "Select"
  );
}

function getScrollMax(node, axis = "y") {
  if (!node) {
    return 0;
  }
  return Math.max(
    0,
    axis === "x" ? node.scrollWidth - node.clientWidth : node.scrollHeight - node.clientHeight
  );
}

function getScrollPosition(node, axis = "y") {
  return Number(axis === "x" ? node?.scrollLeft || 0 : node?.scrollTop || 0);
}

function setScrollPosition(node, value, axis = "y") {
  if (!node) {
    return;
  }
  if (axis === "x") {
    node.scrollLeft = value;
    return;
  }
  node.scrollTop = value;
}

function animateSettingsScroll(container, nextPosition, axis = "y") {
  if (!container) {
    return;
  }

  const frameKey = axis === "x" ? "settingsScrollAnimationFrameX" : "settingsScrollAnimationFrameY";
  if (container[frameKey]) {
    cancelAnimationFrame(container[frameKey]);
    container[frameKey] = null;
  }

  const startPosition = getScrollPosition(container, axis);
  if (Math.abs(nextPosition - startPosition) < 1 || typeof requestAnimationFrame !== "function") {
    setScrollPosition(container, nextPosition, axis);
    updateSettingsScrollIndicators(container);
    return;
  }

  let position = startPosition;
  let velocity = 0;
  let lastTime = performance.now();
  const damping =
    2 * SETTINGS_RAIL_SCROLL_DAMPING_RATIO * Math.sqrt(SETTINGS_RAIL_SCROLL_STIFFNESS);
  const step = (now) => {
    const deltaSeconds = Math.min(0.034, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    const displacement = position - nextPosition;
    const acceleration = -SETTINGS_RAIL_SCROLL_STIFFNESS * displacement - damping * velocity;
    velocity += acceleration * deltaSeconds;
    position += velocity * deltaSeconds;
    setScrollPosition(container, position, axis);
    updateSettingsScrollIndicators(container);

    if (Math.abs(position - nextPosition) > 0.5 || Math.abs(velocity) > 0.5) {
      container[frameKey] = requestAnimationFrame(step);
    } else {
      setScrollPosition(container, nextPosition, axis);
      container[frameKey] = null;
      updateSettingsScrollIndicators(container);
    }
  };

  container[frameKey] = requestAnimationFrame(step);
}

function scrollSettingsNodeIntoContainer(node, container, axis = "y") {
  if (!node || !container) {
    return;
  }

  const maxScroll = getScrollMax(container, axis);
  if (maxScroll <= 0) {
    updateSettingsScrollIndicators(container);
    return;
  }

  const containerRect = container.getBoundingClientRect();
  const nodeRect = node.getBoundingClientRect();
  const containerSize = axis === "x" ? container.clientWidth : container.clientHeight;
  const nodeStart =
    axis === "x" ? nodeRect.left - containerRect.left : nodeRect.top - containerRect.top;
  const nodeSize =
    axis === "x"
      ? nodeRect.width || node.offsetWidth || 0
      : nodeRect.height || node.offsetHeight || 0;
  const itemCenterInViewport = nodeStart + nodeSize / 2;
  const targetCenter = containerSize * SETTINGS_RAIL_SCROLL_TARGET_RATIO;
  const nextPosition = clamp(
    getScrollPosition(container, axis) + itemCenterInViewport - targetCenter,
    0,
    maxScroll
  );

  if (Math.abs(getScrollPosition(container, axis) - nextPosition) < 1) {
    updateSettingsScrollIndicators(container);
    return;
  }
  animateSettingsScroll(container, nextPosition, axis);
}

export function scrollSettingsContentItem(node) {
  if (!node) {
    return;
  }

  const dialogContainer = node.closest?.(".settings-dialog-list");
  if (dialogContainer) {
    scrollSettingsNodeIntoContainer(node, dialogContainer, "y");
    return;
  }

  const horizontalContainer = node.closest?.(".settings-theme-row");
  if (horizontalContainer) {
    scrollSettingsNodeIntoContainer(node, horizontalContainer, "x");
  }

  const verticalContainer = node.closest?.(
    ".settings-content, .settings-group-card-fill, .settings-trakt-scroll-area, .supporters-list"
  );
  if (verticalContainer) {
    scrollSettingsNodeIntoContainer(node, verticalContainer, "y");
    return;
  }

  ensureSpatialFocusVisible(node);
}

function updateSettingsScrollIndicators(container) {
  if (!container) {
    return;
  }

  const verticalFrame = container.closest?.(
    ".settings-content-frame, .settings-sidebar-frame, .settings-trakt-scroll-frame"
  );
  if (
    verticalFrame &&
    (container.classList?.contains("settings-content") ||
      container.classList?.contains("settings-sidebar") ||
      container.classList?.contains("settings-trakt-scroll-area"))
  ) {
    const maxScroll = getScrollMax(container, "y");
    const scrollTop = getScrollPosition(container, "y");
    verticalFrame.classList.toggle("can-scroll-backward", scrollTop > 1);
    verticalFrame.classList.toggle(
      "can-scroll-forward",
      maxScroll > 1 && scrollTop < maxScroll - 1
    );
  }

  const horizontalFrame = container.closest?.(".settings-horizontal-scroll-frame");
  if (horizontalFrame && container.classList?.contains("settings-theme-row")) {
    const maxScroll = getScrollMax(container, "x");
    const scrollLeft = getScrollPosition(container, "x");
    horizontalFrame.classList.toggle("can-scroll-backward", scrollLeft > 1);
    horizontalFrame.classList.toggle(
      "can-scroll-forward",
      maxScroll > 1 && scrollLeft < maxScroll - 1
    );
  }
}

function updateSettingsScrollIndicatorsSoon(container) {
  if (!container) {
    return;
  }
  requestAnimationFrame(() => updateSettingsScrollIndicators(container));
}

export function bindSettingsScrollIndicators(root) {
  if (!root) {
    return;
  }

  root
    .querySelectorAll?.(
      ".settings-sidebar, .settings-content, .settings-theme-row, .settings-trakt-scroll-area"
    )
    .forEach((container) => {
      if (!container.settingsScrollIndicatorBound) {
        container.settingsScrollIndicatorBound = true;
        container.addEventListener("scroll", () => updateSettingsScrollIndicators(container), {
          passive: true
        });
      }
      updateSettingsScrollIndicatorsSoon(container);
    });
}

export function settingsScrollIndicatorMarkup(axis = "vertical") {
  if (axis === "horizontal") {
    return `
      <span class="settings-scroll-indicator settings-scroll-indicator-left" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false"><path d="M14.6 7.4 10 12l4.6 4.6" /></svg>
      </span>
      <span class="settings-scroll-indicator settings-scroll-indicator-right" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false"><path d="m9.4 7.4 4.6 4.6-4.6 4.6" /></svg>
      </span>
    `;
  }
  return `
    <span class="settings-scroll-indicator settings-scroll-indicator-up" aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false"><path d="M7.4 14.6 12 10l4.6 4.6" /></svg>
    </span>
    <span class="settings-scroll-indicator settings-scroll-indicator-down" aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false"><path d="m7.4 9.4 4.6 4.6 4.6-4.6" /></svg>
    </span>
  `;
}

function decodeJwtPayload(token) {
  try {
    const [, payload] = String(token || "").split(".");
    if (!payload) {
      return null;
    }
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

function getSessionEmail() {
  const payload = decodeJwtPayload(SessionStore.accessToken);
  return String(payload?.email || payload?.user_metadata?.email || "").trim() || null;
}

async function fetchAccountSyncOverview() {
  const response = await SupabaseApi.rpc("get_sync_overview", {}, true);
  const source =
    response && typeof response === "object" && !Array.isArray(response) ? response : {};
  const addons = source.addons && typeof source.addons === "object" ? source.addons : {};
  const plugins = source.plugins && typeof source.plugins === "object" ? source.plugins : {};
  const libraryItems =
    source.library_items && typeof source.library_items === "object" ? source.library_items : {};
  const watchProgress =
    source.watch_progress && typeof source.watch_progress === "object" ? source.watch_progress : {};
  const watchedItems =
    source.watched_items && typeof source.watched_items === "object" ? source.watched_items : {};
  const remoteProfiles =
    source.profiles && typeof source.profiles === "object" ? source.profiles : {};
  const profiles = await ProfileManager.getProfiles();
  // A missing catalog costs the picture, not the row: the coloured initial is
  // still a correct fallback, so this must not fail the overview.
  const avatarCatalog = await AvatarRepository.getAvatarCatalog().catch(() => []);
  const allProfileIds = Array.from(
    new Set([
      ...Object.keys(addons),
      ...Object.keys(plugins),
      ...Object.keys(libraryItems),
      ...Object.keys(watchProgress),
      ...Object.keys(watchedItems),
      ...Object.keys(remoteProfiles)
    ])
  )
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0)
    .sort((left, right) => left - right);

  const readCount = (bucket, id) => {
    const value = Number(bucket[String(id)] || 0);
    return Number.isFinite(value) ? value : 0;
  };
  const total = (bucket) =>
    Object.values(bucket).reduce((sum, value) => {
      const count = Number(value || 0);
      return sum + (Number.isFinite(count) ? count : 0);
    }, 0);

  return {
    profileCount: Object.keys(remoteProfiles).length,
    totalAddons: total(addons),
    totalPlugins: total(plugins),
    totalLibrary: total(libraryItems),
    totalWatchProgress: total(watchProgress),
    totalWatchedItems: total(watchedItems),
    perProfile: allProfileIds.map((profileId) => {
      const profileIdString = String(profileId);
      const localProfile = profiles.find(
        (profile) =>
          String(profile?.id) === profileIdString ||
          String(profile?.profileIndex) === profileIdString
      );
      const remoteProfile = remoteProfiles[profileIdString] || {};
      return {
        profileId,
        profileName:
          localProfile?.name ||
          remoteProfile.name ||
          t("profile_default_name", { index: profileId }, `Profile ${profileId}`),
        avatarColorHex: localProfile?.avatarColorHex || remoteProfile.color || "#1E88E5",
        // The picture the profile is known by everywhere else in the app. The
        // row drew a coloured disc with an initial in it instead, which is the
        // fallback for a profile that has no picture, not a stand-in for one
        // that has.
        avatarUrl:
          String(localProfile?.avatarUrl || "").trim() ||
          AvatarRepository.getAvatarImageUrl(localProfile?.avatarId, avatarCatalog) ||
          null,
        addons: readCount(addons, profileId),
        plugins: readCount(plugins, profileId),
        library: readCount(libraryItems, profileId),
        watchProgress: readCount(watchProgress, profileId),
        watchedItems: readCount(watchedItems, profileId)
      };
    })
  };
}

function getVisibleSections(model) {
  const isPrimaryProfileActive = String(model?.activeProfileId || "1") === "1";
  const isEssential = model?.experience?.mode === "ESSENTIAL";
  return SECTION_META.filter((section) => {
    if (section.hideFromNav) {
      return false;
    }
    // Android keeps Fusion/stream presentation controls inside the advanced
    // part of Layout, which is not exposed in Essential mode.
    if (isEssential && section.id === "streams") {
      return false;
    }
    if (section.id === "account" || section.id === "profiles") {
      return isPrimaryProfileActive;
    }
    if (section.id === "downloads") return Platform.isBrowser();
    return true;
  });
}

function getSettingsSectionById(sectionId) {
  return SECTION_META.find((section) => section.id === sectionId) || null;
}

/**
 * Whether Settings navigates as an index page rather than a rail beside the
 * content.
 *
 * In the browser the index is a page of its own and choosing a section opens a
 * page of its own -- two routes, the same shape Search and Discover already
 * have, so Back is the browser's Back instead of a handler inside one screen.
 * It stays a browser answer: a television keeps the rail-and-content model its
 * directional keys are built around.
 */
function settingsUsesRoutePages() {
  return Platform.isBrowser();
}

// Which of the two Settings routes is on display, if either. Async work that
// redraws "the Settings screen" has to ask this rather than compare against
// `settings` alone: the section page is a route of its own now, and a redraw
// that never happens looks exactly like a control that does nothing.
function isSettingsPageCurrent() {
  const route = Router.getCurrent?.();
  return route === SETTINGS_ROUTE || route === SETTINGS_SECTION_ROUTE;
}

function updateSettingsMarqueeTargets(root) {
  root?.querySelectorAll?.(".settings-nav-label").forEach((label) => {
    label._settingsMarqueeAnimation?.cancel?.();
    label._settingsMarqueeAnimation = null;
    label.classList.remove("is-marquee-active");
    label.style.transform = "";
    label.style.removeProperty("--settings-marquee-gap");
    const originalText = label.dataset.marqueeText || String(label.textContent || "");
    label.dataset.marqueeText = originalText;
    label.textContent = originalText;

    const item = label.closest(".settings-nav-item");
    if (!item?.classList.contains("focused")) {
      return;
    }

    const textWidth = Number(label.scrollWidth || 0);
    const viewportWidth = Number(label.clientWidth || 0);
    if (textWidth <= viewportWidth + 1) {
      return;
    }

    const spacing = Math.max(24, viewportWidth / 3);
    const distance = textWidth + spacing;
    const travelMs = (distance / SETTINGS_MARQUEE_VELOCITY_PX_PER_SECOND) * 1000;

    label.style.setProperty("--settings-marquee-gap", `${spacing}px`);
    label.classList.add("is-marquee-active");
    if (typeof label.animate === "function") {
      label._settingsMarqueeAnimation = label.animate(
        [{ transform: "translateX(0)" }, { transform: `translateX(-${distance}px)` }],
        {
          duration: travelMs,
          iterations: Infinity,
          easing: "linear"
        }
      );
    }
  });
}

function scrollSettingsRailItem(node, options = {}) {
  const rail = node?.closest?.(".settings-sidebar");
  if (!rail || !node) {
    return;
  }

  const clientHeight = rail.clientHeight || 0;
  const maxScroll = Math.max(0, rail.scrollHeight - clientHeight);
  if (!clientHeight || maxScroll <= 0) {
    return;
  }

  const railRect = rail.getBoundingClientRect();
  const itemRect = node.getBoundingClientRect();
  const itemCenterInViewport =
    itemRect.top - railRect.top + (itemRect.height || node.offsetHeight || 0) / 2;
  const targetCenter = clientHeight * SETTINGS_RAIL_SCROLL_TARGET_RATIO;
  const nextScrollTop = clamp(rail.scrollTop + itemCenterInViewport - targetCenter, 0, maxScroll);

  if (Math.abs(rail.scrollTop - nextScrollTop) < 1) {
    return;
  }
  if (options?.immediate) {
    if (rail.settingsScrollAnimationFrame) {
      cancelAnimationFrame(rail.settingsScrollAnimationFrame);
      rail.settingsScrollAnimationFrame = null;
    }
    rail.scrollTop = nextScrollTop;
    updateSettingsRailIndicators(rail);
    return;
  }
  animateSettingsRailScroll(rail, nextScrollTop);
}

function animateSettingsRailScroll(rail, nextScrollTop) {
  if (!rail) {
    return;
  }

  if (rail.settingsScrollAnimationFrame) {
    cancelAnimationFrame(rail.settingsScrollAnimationFrame);
    rail.settingsScrollAnimationFrame = null;
  }

  const startTop = Number(rail.scrollTop || 0);
  if (Math.abs(nextScrollTop - startTop) < 1 || typeof requestAnimationFrame !== "function") {
    rail.scrollTop = nextScrollTop;
    updateSettingsRailIndicators(rail);
    return;
  }

  let position = startTop;
  let velocity = 0;
  let lastTime = performance.now();
  const damping =
    2 * SETTINGS_RAIL_SCROLL_DAMPING_RATIO * Math.sqrt(SETTINGS_RAIL_SCROLL_STIFFNESS);
  const step = (now) => {
    const deltaSeconds = Math.min(0.034, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    const displacement = position - nextScrollTop;
    const acceleration = -SETTINGS_RAIL_SCROLL_STIFFNESS * displacement - damping * velocity;
    velocity += acceleration * deltaSeconds;
    position += velocity * deltaSeconds;
    rail.scrollTop = position;
    updateSettingsRailIndicators(rail);

    if (Math.abs(position - nextScrollTop) > 0.5 || Math.abs(velocity) > 0.5) {
      rail.settingsScrollAnimationFrame = requestAnimationFrame(step);
    } else {
      rail.scrollTop = nextScrollTop;
      rail.settingsScrollAnimationFrame = null;
      updateSettingsRailIndicators(rail);
    }
  };

  rail.settingsScrollAnimationFrame = requestAnimationFrame(step);
}

function updateSettingsRailIndicators(rail) {
  if (!rail) {
    return;
  }

  const frame = rail.closest?.(".settings-sidebar-frame");
  if (!frame) {
    return;
  }

  const maxScroll = Math.max(0, rail.scrollHeight - rail.clientHeight);
  const scrollTop = Number(rail.scrollTop || 0);
  frame.classList.toggle("can-scroll-backward", scrollTop > 1);
  frame.classList.toggle("can-scroll-forward", maxScroll > 1 && scrollTop < maxScroll - 1);
}

function updateSettingsRailIndicatorsSoon(rail) {
  if (!rail) {
    return;
  }
  requestAnimationFrame(() => updateSettingsRailIndicators(rail));
}

function focusSettingsNode(node) {
  if (!node || typeof node.focus !== "function") {
    return;
  }

  try {
    node.focus({ preventScroll: true });
  } catch (_) {
    node.focus();
  }
}

function isScrollContainerAtBoundary(node, direction) {
  if (!node) {
    return true;
  }

  const maxScrollTop = Math.max(0, node.scrollHeight - node.clientHeight);
  if (maxScrollTop <= 0) {
    return true;
  }

  const scrollTop = Number(node.scrollTop || 0);
  if (direction === "up") {
    return scrollTop <= 1;
  }
  if (direction === "down") {
    return scrollTop >= maxScrollTop - 1;
  }
  return false;
}

function captureSettingsScrollState(contentNode) {
  if (!contentNode) {
    return null;
  }

  const fillScrollers = Array.from(
    contentNode.querySelectorAll(".settings-group-card-fill, .settings-trakt-scroll-area")
  );
  const horizontalScrollers = Array.from(contentNode.querySelectorAll(".settings-theme-row"));
  return {
    contentScrollTop: Number(contentNode.scrollTop || 0),
    fillScrollTops: fillScrollers.map((node) => Number(node.scrollTop || 0)),
    horizontalScrollLefts: horizontalScrollers.map((node) => Number(node.scrollLeft || 0))
  };
}

function restoreSettingsScrollState(contentNode, scrollState) {
  if (!contentNode || !scrollState) {
    return;
  }

  contentNode.scrollTop = Number(scrollState.contentScrollTop || 0);
  Array.from(
    contentNode.querySelectorAll(".settings-group-card-fill, .settings-trakt-scroll-area")
  ).forEach((node, index) => {
    node.scrollTop = Number(scrollState.fillScrollTops?.[index] || 0);
  });
  Array.from(contentNode.querySelectorAll(".settings-theme-row")).forEach((node, index) => {
    node.scrollLeft = Number(scrollState.horizontalScrollLefts?.[index] || 0);
  });
}

function addonKindsLabel(addon) {
  const kinds = Array.isArray(addon?.types) ? addon.types.filter(Boolean) : [];
  if (!kinds.length) {
    return t("common.repository");
  }
  return kinds.map((entry) => String(entry)).join(", ");
}

function createDefaultExpandedState(sectionId) {
  if (sectionId === "layout") {
    return {
      homeLayout: false,
      navStyle: false,
      homeContent: false,
      homeCatalogs: false,
      continueWatching: false,
      detailPage: false,
      focusedPoster: false,
      cardAppearance: false
    };
  }

  if (sectionId === "playback") {
    return {
      general: false,
      autoplay: false,
      skipping: false,
      external: false,
      stream: false,
      audio: false,
      subtitles: false,
      p2p: false
    };
  }

  if (sectionId === "integration") {
    return { debridPreferences: false, debridFormatting: false, tmdbMore: false };
  }

  if (sectionId === "about") {
    return {
      supportersContributors: false,
      licensesAttribution: false
    };
  }

  return {};
}

function normalizeExpandedState(sectionId, value) {
  const defaults = createDefaultExpandedState(sectionId);
  if (!value || typeof value !== "object") {
    return { ...defaults };
  }

  const normalized = { ...defaults };
  Object.keys(defaults).forEach((key) => {
    normalized[key] = Boolean(value[key]);
  });
  return normalized;
}

function normalizeExpandedSections(value) {
  const source = value && typeof value === "object" ? value : {};
  return {
    layout: normalizeExpandedState("layout", source.layout),
    playback: normalizeExpandedState("playback", source.playback),
    integration: normalizeExpandedState("integration", source.integration),
    about: normalizeExpandedState("about", source.about)
  };
}

function readSettingsUiState() {
  const state = LocalStore.get(SETTINGS_UI_STATE_KEY, null);
  return {
    activeSection: typeof state?.activeSection === "string" ? state.activeSection : null,
    navIndex: Number.isFinite(state?.navIndex) ? state.navIndex : null,
    railScrollTop: Number.isFinite(state?.railScrollTop) ? Math.max(0, state.railScrollTop) : 0,
    contentFocusKey: typeof state?.contentFocusKey === "string" ? state.contentFocusKey : null,
    appearanceThemeFocusKey:
      typeof state?.appearanceThemeFocusKey === "string" ? state.appearanceThemeFocusKey : null,
    integrationView: typeof state?.integrationView === "string" ? state.integrationView : "hub",
    expandedSections: normalizeExpandedSections(state?.expandedSections)
  };
}

function isAppearanceThemeFocusKey(focusKey) {
  return String(focusKey || "").startsWith("appearance:theme:");
}

export const SettingsScreen = {
  usesSettingsPanels() {
    return Platform.isBrowser() && Boolean(globalThis.matchMedia?.(SETTINGS_PANELS_QUERY).matches);
  },

  bindSettingsPanelLayout() {
    if (!Platform.isBrowser() || this.settingsPanelLayoutQuery || !globalThis.matchMedia) return;
    this.settingsPanelLayoutQuery = globalThis.matchMedia(SETTINGS_PANELS_QUERY);
    this.settingsPanelLayoutChanged = () => {
      // Retained routes may still be mounted underneath the current page.
      // Only redraw this route; never navigate or change history on resize.
      if (this.container?.id !== Router.getCurrent?.()) return;
      const usesPanels = this.usesSettingsPanels();
      if (this.container.id === SETTINGS_ROUTE) {
        this.activeSection = usesPanels
          ? this.panelSection || readSettingsUiState().activeSection
          : null;
        this.focusZone = usesPanels ? "content" : "nav";
      }
      this.suppressNextContentFocusScroll = true;
      this.suppressNextRailFocusScroll = true;
      void this.render({ refreshModel: false });
    };
    this.settingsPanelLayoutQuery.addEventListener?.("change", this.settingsPanelLayoutChanged);
  },

  getCurrentRailScrollTop() {
    const rail = this.container?.querySelector?.("[data-settings-nav]");
    if (rail) {
      this.railScrollTop = Number(rail.scrollTop || 0);
    }
    return Number.isFinite(this.railScrollTop) ? Math.max(0, this.railScrollTop) : 0;
  },

  ensureShell() {
    if (
      this.container?.querySelector?.(".settings-shell .settings-sidebar-frame") &&
      this.container?.querySelector?.(".settings-shell .settings-content-frame")
    ) {
      return;
    }
    this.container.innerHTML = `
      <div class="home-shell settings-shell${Platform.isBrowser() ? " browser-settings" : ""}">
        <div class="settings-root-sidebar-slot" data-settings-root-sidebar></div>
        <div class="settings-workspace">
          <div class="settings-sidebar-frame">
            <aside class="settings-sidebar" data-settings-nav></aside>
            ${settingsScrollIndicatorMarkup("vertical")}
          </div>
          <div class="settings-content-frame">
            <section class="settings-content" data-settings-content></section>
            ${settingsScrollIndicatorMarkup("vertical")}
          </div>
        </div>
        <div data-settings-dialog></div>
      </div>
    `;
  },

  async mount(_params = {}, navigationContext = {}) {
    // Two routes share this screen, so the page is whichever one is current:
    // the index in `#settings`, a section in `#settingsSection`.
    const routeName = Router.getCurrent?.() || SETTINGS_ROUTE;
    this.container = document.getElementById(routeName) || document.getElementById(SETTINGS_ROUTE);
    ScreenUtils.show(this.container);
    this.mediaServerSettingsUnsubscribe ||= MediaConnectionsStore.subscribe(
      ({ profileId, syncSource }) => {
        if (
          syncSource === "media-server-cloud" &&
          String(profileId) === String(ProfileManager.getActiveProfileId()) &&
          this.container?.id === Router.getCurrent?.() &&
          this.presentedSectionId === "contentDiscovery"
        ) {
          void this.render({ refreshModel: false });
        }
      }
    );
    // Two routes share this screen, so the listeners belong to the container,
    // not to this object: a page that mounted first had already marked the
    // click binding done, and the second page -- the section -- had no click
    // handler at all. Every row and control there was dead, Back included.
    if (!this.container.__settingsListeners) {
      const listeners = {
        wheel: (event) => this.handleWheelEvent(event),
        click: (event) => this.handleClickEvent(event),
        input: (event) => {
          this.handleWatchPartyInput(event);
          this.handleLayoutRangeInput(event);
        },
        keydown: (event) => this.handleWatchPartyKeydown(event),
        paste: (event) => this.handleWatchPartyPaste(event),
        change: (event) => {
          if (event.target?.matches?.("[data-appearance-color]"))
            void this.handleCustomAccentChange(event);
          else void this.handleLayoutRangeChange(event);
        },
        pointercancel: (event) => this.handleLayoutRangeCancel(event)
      };
      this.container.__settingsListeners = listeners;
      this.container.addEventListener("wheel", listeners.wheel, { passive: false });
      this.container.addEventListener("click", listeners.click);
      this.container.addEventListener("input", listeners.input);
      this.container.addEventListener("keydown", listeners.keydown);
      this.container.addEventListener("paste", listeners.paste);
      this.container.addEventListener("change", listeners.change);
      this.container.addEventListener("pointercancel", listeners.pointercancel);
    }
    if (!this.watchPartyDelegationInstalled) {
      this.watchPartyDelegationInstalled = true;
      this.watchPartyDelegationHandler = (event) => this.handleWatchPartyDelegatedClick(event);
      document.addEventListener("click", this.watchPartyDelegationHandler, true);
    }
    if (!this.watchPartyKeydownInstalled) {
      this.watchPartyKeydownInstalled = true;
      this.watchPartyKeydownHandler = (event) => this.handleWatchPartyWindowKeydown(event);
      window.addEventListener("keydown", this.watchPartyKeydownHandler, true);
    }
    if (!this.watchPartyMessagesSubscribed) {
      this.watchPartyMessagesSubscribed = true;
      PartyRepository.subscribeMessages(() => this.handleWatchPartyMessagesChanged());
    }
    if (!this.watchPartyStateSubscribed) {
      this.watchPartyStateSubscribed = true;
      PartyRepository.subscribeState(() => this.refreshWatchPartyMembers());
    }
    if (!this.watchPartyPlaybackSubscribed) {
      this.watchPartyPlaybackSubscribed = true;
      PartyRepository.subscribePlayback(() => this.refreshWatchPartyProgress());
    }
    if (PartyRepository.getState().party) {
      void PartyRepository.loadMessages?.().catch?.(() => {});
    }
    if (Platform.isBrowser()) {
      this.browserHorizontalTabScrollCleanup?.();
      this.browserHorizontalTabScrollCleanup = bindBrowserHorizontalTabScroll(this.container, [
        { rowSelector: ".settings-sidebar", tabSelector: ".settings-nav-item" }
      ]);
      this.settingsRailDragCleanup?.();
      this.settingsRailDragCleanup = bindHorizontalRailDragScroll({
        container: this.container,
        trackSelector: ".settings-sidebar, .settings-theme-row"
      });
    }
    this.settingsRouteEnterPending = true;
    const persistedUiState = readSettingsUiState();
    this.restoreRailScrollTop = persistedUiState.railScrollTop;
    this.railScrollTop = persistedUiState.railScrollTop;
    this.suppressNextRailFocusScroll = Boolean(navigationContext?.isBackNavigation);
    // The route says which page this is: the index carries no section, and a
    // section page carries the one it was opened for. A television keeps the
    // rail beside the content and remembers its section instead.
    const routeSection = readSettingsRouteSection(routeName, _params);
    this.activeSection = settingsUsesRoutePages()
      ? routeSection || (this.usesSettingsPanels() ? persistedUiState.activeSection : null)
      : persistedUiState.activeSection || this.activeSection || null;
    // The index page focuses the list; a section page has no list to focus, so
    // focus starts in the section it was opened for.
    this.focusZone = this.activeSection === null ? "nav" : "content";
    this.sidebarFocusIndex = Number.isFinite(this.sidebarFocusIndex) ? this.sidebarFocusIndex : 0;
    this.navIndex = Number.isFinite(persistedUiState.navIndex)
      ? persistedUiState.navIndex
      : Number.isFinite(this.navIndex)
        ? this.navIndex
        : SECTION_META.findIndex((section) => section.id === this.activeSection);
    this.contentFocusKey = persistedUiState.contentFocusKey || this.contentFocusKey || null;
    this.appearanceThemeFocusKey =
      persistedUiState.appearanceThemeFocusKey || this.appearanceThemeFocusKey || null;
    this.pluginDraft = this.pluginDraft || "";
    this.integrationView = persistedUiState.integrationView || this.integrationView || "hub";
    this.expandedSections = normalizeExpandedSections(
      persistedUiState.expandedSections || this.expandedSections
    );
    this.streamBadgePreviewSourceUrl = null;
    // Desktop-only, temporary presentation state. Do not persist or sync this.
    this.streamBadgeSourcesExpanded = false;
    this.desktopAboutCommunityState =
      this.desktopAboutCommunityState || createDesktopAboutCommunityState();
    this.advancedCacheCleared = false;
    this.advancedHeroArtworkCacheCleared = false;
    this.optionDialog = this.optionDialog || null;
    this.pushReturnState = this.pushReturnState || "checking";
    if (Platform.isBrowser() && !this.pushReturnStateLoading) {
      this.pushReturnStateLoading = true;
      void getBrowserPushReturnState()
        .then((result) => {
          this.pushReturnState = result.state;
          this.pushReturnStateLoading = false;
          void this.render();
        })
        .catch(() => {
          this.pushReturnState = "unavailable";
          this.pushReturnStateLoading = false;
          void this.render();
        });
    }
    this.textDialog = this.textDialog || null;
    this.debridAuthDialog = null;
    this.debridAuthPollTimer = null;
    this.debridAuthCopyFeedbackTimer = null;
    this.dialogFocusIndex = Number.isFinite(this.dialogFocusIndex) ? this.dialogFocusIndex : 0;
    this.sidebarExpanded = false;
    this.pillIconOnly = false;
    this.desktopAddonExpanded = Boolean(this.desktopAddonExpanded);
    this.desktopPluginExpanded = Boolean(this.desktopPluginExpanded);
    this.desktopCollectionExpanded = Boolean(this.desktopCollectionExpanded);
    this.desktopTrackingExpanded = this.desktopTrackingExpanded || {
      trakt: false,
      simkl: false,
      mdblist: false
    };
    this.desktopTraktStatusMessage = this.desktopTraktStatusMessage || null;
    this.desktopTraktErrorMessage = this.desktopTraktErrorMessage || null;
    this.desktopMdbListStatusMessage = this.desktopMdbListStatusMessage || null;
    this.desktopMdbListErrorMessage = this.desktopMdbListErrorMessage || null;
    this.desktopAddonManager =
      this.desktopAddonManager ||
      createDesktopAddonManager({
        requestRender: () => this.render({ refreshModel: false }),
        isActive: () =>
          Platform.isBrowser() &&
          this.activeSection === "contentDiscovery" &&
          Boolean(this.desktopAddonExpanded) &&
          Boolean(this.container)
      });
    this.desktopMediaServersManager =
      this.desktopMediaServersManager ||
      createDesktopMediaServersManager({
        requestRender: () => this.render({ refreshModel: false }),
        t
      });
    this.desktopPluginManager =
      this.desktopPluginManager ||
      createDesktopPluginManager({
        requestRender: () => this.render({ refreshModel: false })
      });
    this.desktopHomeCatalogManager =
      this.desktopHomeCatalogManager ||
      createDesktopHomeCatalogManager({
        requestRender: () => this.render({ refreshModel: false })
      });
    this.desktopCollectionManager =
      this.desktopCollectionManager ||
      createDesktopCollectionManager({
        requestRender: () => this.render({ refreshModel: false })
      });
    const [sidebarProfile, initialModel] = await Promise.all([
      getSidebarProfileState(),
      this.collectModel()
    ]);
    this.sidebarProfile = sidebarProfile;
    this.model = initialModel;
    if (Platform.isBrowser()) {
      void Promise.all([
        TraktAuthService.refreshBrowserBridgeAvailability(),
        MdbListAuthService.refreshBrowserBridgeAvailability()
      ]).then(() => {
        if (this.container && isSettingsPageCurrent()) {
          void this.render();
        }
      });
    }
    if (Platform.isBrowser()) {
      this.offlineDownloadsUnsubscribe?.();
      this.offlineDownloadsUnsubscribe = subscribeToOfflineDownloads(() => {
        if (this.container && isSettingsPageCurrent() && this.activeSection === "downloads") {
          void this.render();
        }
      });
    }
    await this.render({ refreshModel: false });
    // After the heading exists: a page restored by Back is already scrolled, so
    // its heading has to be in the right state on the first frame.
    this.bindHeaderCollapse();
  },

  /**
   * Collapses the page heading once the page has scrolled past its threshold.
   *
   * A passive scroll listener with one `requestAnimationFrame` per burst: the
   * heading is a class on the shell, and the animation is the stylesheet's. The
   * listener belongs to this mount, so it is removed by `unbindHeaderCollapse`.
   */
  bindHeaderCollapse() {
    this.unbindHeaderCollapse();
    if (!settingsUsesRoutePages()) {
      return;
    }
    let frame = 0;

    // The page scrolls inside its own screen element in this layout, not the
    // document, so the position is read from whichever of the two is actually
    // scrolling. Scroll events do not bubble, but they are delivered in the
    // capture phase, which is why the listener sits on the document.
    const readScrollTop = () => {
      const container = this.container;
      if (container && container.scrollHeight > container.clientHeight + 1) {
        return Number(container.scrollTop || 0);
      }
      const document = globalThis.document;
      return Number(document?.scrollingElement?.scrollTop ?? globalThis.scrollY ?? 0);
    };

    const apply = () => {
      frame = 0;
      const shell = this.container?.querySelector(".settings-shell");
      if (!shell) {
        return;
      }
      // The wide layout keeps its heading in the page, so there is nothing to
      // collapse: the title is not a bar there, and shrinking it while it scrolls
      // away would only make the page twitch. Phones keep the sticky bar.
      // Which layout this is comes from the shell's own attribute, not from the
      // width: a tablet can be running the wide layout at a width a phone would
      // call narrow.
      const layout = String(globalThis?.document?.documentElement?.dataset?.layout || "");
      const wideLayout = layout
        ? layout === "desktop"
        : typeof globalThis.matchMedia === "function" &&
          globalThis.matchMedia("(min-width: 601px)").matches;
      if (wideLayout) {
        shell.style.setProperty("--settings-heading-progress", "0");
        if (shell.dataset.settingsHeaderCollapsed !== "false") {
          shell.dataset.settingsHeaderCollapsed = "false";
        }
        return;
      }
      const progress = resolveSettingsHeadingProgress(readScrollTop());
      shell.style.setProperty("--settings-heading-progress", progress.toFixed(4));
      const next = progress >= 0.999 ? "true" : "false";
      if (shell.dataset.settingsHeaderCollapsed !== next) {
        shell.dataset.settingsHeaderCollapsed = next;
      }
    };

    const onScroll = () => {
      if (frame) {
        return;
      }
      const request = globalThis.requestAnimationFrame?.(apply);
      if (request) {
        frame = request;
        return;
      }
      apply();
    };

    this.headerCollapseCleanup = () => {
      globalThis.document?.removeEventListener?.("scroll", onScroll, true);
      if (frame) {
        globalThis.cancelAnimationFrame?.(frame);
        frame = 0;
      }
    };
    globalThis.document?.addEventListener?.("scroll", onScroll, {
      capture: true,
      passive: true
    });
    apply();
  },

  unbindHeaderCollapse() {
    this.headerCollapseCleanup?.();
    this.headerCollapseCleanup = null;
  },

  ensureExpandedState(sectionId) {
    this.expandedSections[sectionId] = normalizeExpandedState(
      sectionId,
      this.expandedSections[sectionId]
    );
  },

  persistUiState() {
    LocalStore.set(SETTINGS_UI_STATE_KEY, {
      activeSection: this.activeSection || null,
      navIndex: Number.isFinite(this.navIndex) ? this.navIndex : null,
      railScrollTop: this.getCurrentRailScrollTop(),
      contentFocusKey: this.contentFocusKey || null,
      appearanceThemeFocusKey: this.appearanceThemeFocusKey || null,
      integrationView: this.integrationView || "hub",
      expandedSections: normalizeExpandedSections(this.expandedSections)
    });
  },

  rememberAppearanceThemeFocusKey(focusKey = this.contentFocusKey) {
    if (!isAppearanceThemeFocusKey(focusKey)) {
      return;
    }
    if (this.appearanceThemeFocusKey === focusKey) {
      return;
    }
    this.appearanceThemeFocusKey = focusKey;
    this.persistUiState();
  },

  getAppearanceThemeFocusKey() {
    return this.appearanceThemeFocusKey || `appearance:theme:${THEME_OPTIONS[0]?.id || "WHITE"}`;
  },

  collapseExpandedSection(sectionId) {
    if (!sectionId) {
      return;
    }
    this.expandedSections[sectionId] = createDefaultExpandedState(sectionId);
  },

  setActiveSection(sectionId) {
    const nextSectionId = sectionId || null;
    if (this.activeSection && this.activeSection !== nextSectionId) {
      this.rememberAppearanceThemeFocusKey();
      this.collapseExpandedSection(this.activeSection);
      if (this.activeSection === "trakt") {
        this.stopDesktopSimklPolling?.();
        this.stopDesktopTraktPolling?.();
        this.stopDesktopMdbListPolling?.();
      }
    }
    this.activeSection = sectionId || null;
    this.contentFocusKey =
      this.activeSection === "appearance" ? this.getAppearanceThemeFocusKey() : null;
    this.persistUiState();
  },

  toggleExpandedSection(sectionId, groupId) {
    this.ensureExpandedState(sectionId);
    if (sectionId === "playback" && Platform.isBrowser()) {
      this.expandedSections.playback = togglePlaybackSettingsGroup(
        this.expandedSections.playback,
        groupId,
        this.isWidePlaybackSettings()
      );
    } else if (
      sectionId === "layout" &&
      Platform.isBrowser() &&
      LAYOUT_SETTINGS_GROUPS.includes(groupId)
    ) {
      this.expandedSections.layout = toggleLayoutSettingsGroup(
        this.expandedSections.layout,
        groupId,
        this.usesSettingsPanels()
      );
    } else {
      this.expandedSections[sectionId][groupId] = !this.expandedSections[sectionId][groupId];
    }
    this.persistUiState();
  },

  registerAction(focusKey, action) {
    this.actionMap.set(focusKey, action);
    return `data-focus-key="${escapeHtml(focusKey)}"`;
  },

  async collectModel() {
    const authState = AuthManager.getAuthState();
    this.ensureAccountSyncOverview(authState);
    const [addons, profiles, downloads] = await Promise.all([
      addonRepository.getInstalledAddons(),
      ProfileManager.getProfiles(),
      Platform.isBrowser()
        ? getBrowserOfflineStorageSummary().catch(() => ({ supported: false }))
        : Promise.resolve(null)
    ]);
    const activeProfileId = ProfileManager.getActiveProfileId();
    const pluginSources = PluginManager.listPluginSources();

    return {
      addons,
      profiles,
      activeProfileId,
      accountEmail: getSessionEmail(),
      pluginSources,
      pluginsEnabled: PluginManager.pluginsEnabled,
      theme: ThemeStore.get(),
      player: PlayerSettingsStore.get(),
      torrent: TorrentSettingsStore.get(),
      layout: LayoutPreferences.get(),
      homeCatalog: HomeCatalogStore.get(),
      tmdb: TmdbSettingsStore.get(),
      mdbList: MdbListSettingsStore.get(),
      animeSkip: AnimeSkipSettingsStore.get(),
      streamBadgeSettings: StreamBadgeSettingsStore.get(),
      debrid: DebridSettingsStore.get(),
      trakt: this.collectTraktModel(),
      experience: ExperienceModeStore.get(),
      fastHorizontalNavigation: isFastHorizontalNavigationEnabled(),
      authState,
      accountSyncOverview: this.accountSyncOverview || null,
      accountSyncOverviewLoading: Boolean(this.accountSyncOverviewPromise),
      downloads
    };
  },

  collectTraktModel() {
    const auth = TraktAuthService.getCurrentAuthState();
    const settings = TraktSettingsStore.get();
    const mode =
      auth.accessToken && auth.refreshToken
        ? "connected"
        : auth.deviceCode
          ? "awaiting_approval"
          : "disconnected";
    return {
      auth,
      settings,
      mode,
      credentialsConfigured: TraktAuthService.hasRequiredCredentials(),
      browserBridgeStatus: TraktAuthService.getBrowserBridgeStatus(),
      isLoading: Boolean(this.traktLoading),
      isStatsLoading: Boolean(this.traktStatsLoading),
      statusMessage: this.traktStatusMessage || null,
      errorMessage: this.traktErrorMessage || null,
      stats: this.traktStats || null
    };
  },

  ensureAccountSyncOverview(authState = AuthManager.getAuthState()) {
    if (authState !== "authenticated") {
      this.accountSyncOverview = null;
      this.accountSyncOverviewPromise = null;
      this.accountSyncOverviewLoaded = false;
      return;
    }
    if (this.accountSyncOverviewLoaded || this.accountSyncOverviewPromise) {
      return;
    }
    this.accountSyncOverviewPromise = fetchAccountSyncOverview()
      .then((overview) => {
        this.accountSyncOverview = overview;
      })
      .catch((error) => {
        console.warn("Account sync overview failed", error);
      })
      .finally(() => {
        this.accountSyncOverviewLoaded = true;
        this.accountSyncOverviewPromise = null;
        if (this.container && this.activeSection === "account") {
          void this.render();
        }
      });
  },

  renderNav() {
    // The index page is a page, so it carries the screen's own title. The
    // rail beside the content is not, and each section's own header titles
    // it there.
    const showsIndex =
      settingsUsesRoutePages() && !this.usesSettingsPanels() && this.activeSection === null;
    const showRailReveal = showsIndex && Platform.isBrowser();
    const order = new Map(this.visibleSections.map((item, index) => [item.id, index]));
    if (!showsIndex) {
      // The rail reads as one long list of twelve otherwise. It gets the same
      // grouping as the index page, Account included as a group of its own.
      const account = this.renderNavGroup(
        { labelKey: "settings.sections.account.label", fallback: "Account", ids: ["account"] },
        order
      );
      return `
        <header class="settings-nav-rail-header">
          <h2 class="settings-nav-rail-title">${escapeHtml(t("nav.settings", {}, "Settings"))}</h2>
        </header>
        ${account}
        ${SECTION_GROUPS.map((group) => this.renderNavGroup(group, order)).join("")}
        ${this.renderUngroupedNavItems(order)}
      `;
    }

    const grouped = SECTION_GROUPS.map((group) => this.renderNavGroup(group, order)).join("");
    const ungroupedMarkup = this.renderUngroupedNavItems(order);

    return `
      <header class="settings-nav-index-header">
        <h1 class="settings-title">${escapeHtml(t("nav.settings", {}, "Settings"))}</h1>
        ${showRailReveal ? renderNavigationRevealButton() : ""}
      </header>
      ${this.renderAccountNavCard(order)}
      <div class="settings-category-grid">${grouped}${ungroupedMarkup}</div>
    `;
  },

  // The picture itself lives in the avatar cache the profile picker fills.
  // Only the cache is consulted: a settings page is no place to start a
  // network fetch for decoration, and the initial stands in perfectly well.
  async hydrateAccountCardAvatar() {
    const slot = this.container?.querySelector(".settings-account-card-avatar.is-initial");
    if (!slot) {
      return;
    }
    const profiles = Array.isArray(this.model?.profiles) ? this.model.profiles : [];
    const active = profiles.find(
      (profile) => String(profile?.id) === String(this.model?.activeProfileId)
    );
    if (!active) {
      return;
    }
    const url = await resolveBrowserProfileAvatar(active, String(active.avatarUrl || ""), {
      allowNetwork: false
    }).catch(() => "");
    if (!url || !slot.isConnected) {
      return;
    }
    const image = document.createElement("img");
    image.className = "settings-account-card-avatar";
    image.src = url;
    image.alt = "";
    slot.replaceWith(image);
  },

  renderNavGroup(group, order) {
    const items = group.ids
      .filter((id) => order.has(id))
      .map((id) => this.visibleSections[order.get(id)]);
    if (!items.length) {
      return "";
    }
    const markup = `
      <h2 class="settings-nav-group-title">${escapeHtml(t(group.labelKey, {}, group.fallback))}</h2>
      <div class="settings-nav-group">
        ${items.map((item) => this.renderNavItem(item, order.get(item.id))).join("")}
      </div>
    `;
    return Platform.isBrowser() ? `<div class="settings-category">${markup}</div>` : markup;
  },

  // Anything the grouping does not account for still has to appear; a section
  // added later must not fall off the page silently.
  renderUngroupedNavItems(order) {
    const groupedIds = new Set(SECTION_GROUPS.flatMap((group) => group.ids).concat("account"));
    const ungrouped = this.visibleSections.filter((item) => !groupedIds.has(item.id));
    if (!ungrouped.length) {
      return "";
    }
    return `<div class="settings-nav-group">${ungrouped
      .map((item) => this.renderNavItem(item, order.get(item.id)))
      .join("")}</div>`;
  },

  renderNavItem(item, index) {
    const accent = SECTION_ACCENTS[item.id];
    const selected = (this.presentedSectionId || this.activeSection) === item.id;
    return `
      <button class="settings-nav-item focusable${selected ? " selected" : ""}"
              type="button"${Platform.isBrowser() && selected ? ' aria-current="page"' : ""}
              data-zone="nav"
              data-nav-index="${index}"
              data-focus-key="nav:${item.id}"
              data-section="${item.id}"
              ${accent ? `style="--settings-nav-accent: ${accent}"` : ""}>
        <span class="settings-nav-leading">
          ${renderSectionNavIcon(item.id)}
          <span class="settings-nav-label-wrap">
            <span class="settings-nav-label">${escapeHtml(translateSectionCopy(item).label)}</span>

            <span class="settings-nav-subtitle">${escapeHtml(translateSectionCopy(item).subtitle)}</span>
          </span>
        </span>
        ${iconSvg(ROW_ICONS.chevron, "settings-nav-chevron")}
      </button>
    `;
  },

  // Account leads the index as the person using the app, not as a row of
  // settings like the rest.
  renderAccountNavCard(order) {
    const item = order.has("account") ? this.visibleSections[order.get("account")] : null;
    if (!item) {
      return "";
    }
    const profiles = Array.isArray(this.model?.profiles) ? this.model.profiles : [];
    const active =
      profiles.find((profile) => String(profile?.id) === String(this.model?.activeProfileId)) ||
      null;
    const name = String(active?.name || "").trim();
    const avatarUrl = String(active?.avatarUrl || "").trim();
    const colour = String(active?.avatarColorHex || "#1E88E5");
    const avatar = avatarUrl
      ? `<img class="settings-account-card-avatar" src="${escapeHtml(avatarUrl)}" alt="" />`
      : `<span class="settings-account-card-avatar is-initial" style="background:${escapeHtml(colour)}" aria-hidden="true">${escapeHtml(
          (name || "?").slice(0, 1).toUpperCase()
        )}</span>`;
    // Only what was observed: the device being offline, or the last pull from
    // the account service having failed.
    const online = globalThis.navigator?.onLine !== false;
    const paused = online && LibrarySyncService.getLastPullStatus().state === "error";
    const status = `<span class="settings-account-card-status${online && !paused ? "" : " is-offline"}">${escapeHtml(
      paused
        ? t("account_sync_paused", {}, "Sync paused")
        : online
          ? t("network_connection_online", {}, "Online")
          : t("network_connection_offline", {}, "Offline")
    )}</span>`;
    return `
      <button class="settings-nav-item settings-account-card focusable${
        this.activeSection === "account" ? " selected" : ""
      }"
              data-zone="nav"
              data-nav-index="${order.get("account")}"
              data-focus-key="nav:account"
              data-section="account">
        <span class="settings-nav-leading">
          ${avatar}
          <span class="settings-nav-label-wrap">
            <span class="settings-nav-label">${escapeHtml(name || translateSectionCopy(item).label)}</span>
            <span class="settings-nav-subtitle">${escapeHtml(translateSectionCopy(item).subtitle)}</span>
            ${status}
          </span>
        </span>
        ${iconSvg(ROW_ICONS.chevron, "settings-nav-chevron")}
      </button>
    `;
  },

  renderSectionHeader(section) {
    const copy = translateSectionCopy(section);
    const back =
      Platform.isBrowser() &&
      this.container?.id === SETTINGS_SECTION_ROUTE &&
      !this.usesSettingsPanels()
        ? `
      <button class="settings-section-back focusable" type="button" data-settings-back
              aria-label="${escapeAttribute(t("common.back", {}, "Back"))}">
        ${renderBackButtonIcon("round-back-icon settings-section-back-icon")}
      </button>
    `
        : "";
    return `
      <header class="settings-content-header">
        ${back}
        <div class="settings-header-copy">
          <h1 class="settings-title"${this.usesSettingsPanels() ? ' tabindex="-1"' : ""}>${escapeHtml(copy.label)}</h1>
          <p class="settings-subtitle">${escapeHtml(copy.subtitle)}</p>
        </div>
      </header>
    `;
  },

  /**
   * Is playback being handed to another app?
   *
   * `browserExternalPlayer` stores "disabled" for "inside Nuvio", so this is the
   * one question the Play-with row and every external-only row below it ask.
   */
  playWithUsesExternal(model = {}) {
    const player = normalizeBrowserExternalPlayer(model.player?.browserExternalPlayer);
    return player !== "disabled" && getBrowserExternalPlayerOptions().includes(player);
  },

  renderActionRow({
    focusKey,
    title,
    subtitle = "",
    value = "",
    icon = "chevron",
    leadingIcon = "",
    leadingIconSrc = "",
    external = false,
    classes = "",
    disabled = false,
    planned = false
  }) {
    const inert = disabled || planned;
    // An unknown icon name used to crash the whole section: `ROW_ICONS[name]` was
    // undefined and the renderer tried to draw it. Fall back to the chevron instead.
    const iconName = external ? "external" : ROW_ICONS[icon] ? icon : "chevron";
    const trailing = iconName;
    const tailContent = [
      planned ? `<span class="settings-row-badge">${escapeHtml(t("common.soon"))}</span>` : "",
      value ? `<span class="settings-row-value">${escapeHtml(value)}</span>` : "",
      trailing
        ? iconSvg(ROW_ICONS[trailing], `settings-row-icon${external ? " is-external" : ""}`)
        : ""
    ]
      .filter(Boolean)
      .join("");
    return `
      <button class="settings-action-row settings-content-focusable focusable${classes ? ` ${classes}` : ""}${inert ? " is-disabled" : ""}${planned ? " is-planned" : ""}"
              data-zone="content"
              ${this.registerAction(focusKey, inert ? () => {} : this.actionMap.get(focusKey))}
              data-role="action"${inert ? ' aria-disabled="true"' : ""}>
        ${leadingIconSrc ? `<img class="settings-row-leading-image" src="${escapeHtml(leadingIconSrc)}" alt="" aria-hidden="true">` : leadingIcon ? `<span class="settings-row-leading-icon material-icons" aria-hidden="true">${escapeHtml(leadingIcon)}</span>` : ""}
        <span class="settings-row-copy">
          <span class="settings-row-title">${escapeHtml(title)}</span>
          ${subtitle ? `<span class="settings-row-subtitle">${escapeHtml(subtitle)}</span>` : ""}
        </span>
        ${tailContent ? `<span class="settings-row-tail">${tailContent}</span>` : ""}
      </button>
    `;
  },

  renderToggleRow({
    focusKey,
    title,
    subtitle = "",
    checked = false,
    disabled = false,
    planned = false
  }) {
    const inert = disabled || planned;
    return `
      <button class="settings-action-row settings-toggle-row settings-content-focusable focusable${inert ? " is-disabled" : ""}${planned ? " is-planned" : ""}"
              data-zone="content"
              ${this.registerAction(focusKey, inert ? () => {} : this.actionMap.get(focusKey))}
              data-role="toggle"${Platform.isBrowser() ? ` role="switch" aria-checked="${Boolean(checked)}"` : ""}${inert ? ' aria-disabled="true"' : ""}>
        <span class="settings-row-copy">
          <span class="settings-row-title">${escapeHtml(title)}</span>
          ${subtitle ? `<span class="settings-row-subtitle">${escapeHtml(subtitle)}</span>` : ""}
        </span>
        <span class="settings-row-tail">
          ${planned ? `<span class="settings-row-badge">${escapeHtml(t("common.soon"))}</span>` : ""}
          <span class="settings-toggle-pill${checked ? " is-checked" : ""}">
            <span class="settings-toggle-thumb"></span>
          </span>
        </span>
      </button>
    `;
  },

  renderThemeCard(theme, selected, focusKey) {
    const selectedClass = selected ? " is-selected" : "";
    const swatchClass = theme.id === "WHITE" ? " settings-theme-swatch-light" : "";
    return `
      <button class="settings-theme-card settings-content-focusable focusable${selectedClass}"
              type="button"${Platform.isBrowser() ? ` aria-pressed="${selected}"` : ""}
              data-zone="content"
              ${this.registerAction(focusKey, this.actionMap.get(focusKey))}>
        <span class="settings-theme-swatch-wrap">
          <span class="settings-theme-swatch${swatchClass}" style="background:${escapeHtml(theme.color)};">
            ${selected ? `<span class="settings-theme-check-wrap" style="color:${escapeHtml(Platform.isBrowser() ? accentTextColor(theme.color) : theme.onColor || "#fff")};">${iconSvg(ROW_ICONS.check, "settings-theme-check")}</span>` : ""}
          </span>
        </span>
        <span class="settings-theme-name">${escapeHtml(translateOptionLabel(theme))}</span>
      </button>
    `;
  },

  renderCardOrientationCard(option, selected, focusKey) {
    return `
      <button class="settings-layout-card settings-nav-placement-card settings-content-focusable focusable${selected ? " is-selected" : ""}"
              data-zone="content"
              ${this.registerAction(focusKey, this.actionMap.get(focusKey))}>
        <span class="settings-layout-preview settings-nav-preview settings-orientation-preview">${renderCardOrientationPreviewMarkup(option.id)}</span>
        <span class="settings-layout-name">${escapeHtml(translateOptionLabel(option))}</span>
      </button>
    `;
  },

  renderNavPlacementCard(option, selected, focusKey, previewHtml) {
    return `
      <button class="settings-layout-card settings-nav-placement-card settings-content-focusable focusable${selected ? " is-selected" : ""}"
              data-zone="content"
              ${this.registerAction(focusKey, this.actionMap.get(focusKey))}>
        <span class="settings-layout-preview settings-nav-preview">${previewHtml}</span>
        <span class="settings-layout-name">${escapeHtml(translateOptionLabel(option))}</span>
      </button>
    `;
  },

  renderLayoutCard(option, selected, focusKey) {
    return `
      <button class="settings-layout-card settings-content-focusable focusable${selected ? " is-selected" : ""}"
              data-zone="content"
              ${this.registerAction(focusKey, this.actionMap.get(focusKey))}>
        <span class="settings-layout-badge">${escapeHtml(t("common.beta", {}, "Beta"))}</span>
        ${renderLayoutPreviewPlaceholderMarkup()}
        <span class="settings-layout-preview settings-layout-preview-${escapeHtml(option.id)}">${renderLayoutPreviewMarkup(option.id)}</span>
        <span class="settings-layout-name">${escapeHtml(translateOptionLabel(option))}</span>
      </button>
    `;
  },

  renderPluginIconButton({
    focusKey,
    icon,
    label,
    destructive = false,
    disabled = false,
    planned = false
  }) {
    const inert = disabled || planned;
    return `
      <button class="settings-plugin-icon-button settings-content-focusable focusable${inert ? " is-disabled" : ""}${destructive ? " is-destructive" : ""}${planned ? " is-planned" : ""}"
              data-zone="content"
              aria-label="${escapeHtml(label)}"
              title="${escapeHtml(label)}"
              ${this.registerAction(focusKey, inert ? () => {} : this.actionMap.get(focusKey))}>
        ${planned ? `<span class="settings-plugin-icon-badge">${escapeHtml(t("common.soon"))}</span>` : iconSvg(ROW_ICONS[icon], "settings-plugin-icon-symbol")}
      </button>
    `;
  },

  renderPluginRepositoryCard(addon, index) {
    const streamResourceCount = Array.isArray(addon.resources)
      ? addon.resources.filter((resource) => resource?.name === "stream").length
      : 0;
    return `
      <article class="settings-plugin-repo-card">
        <div class="settings-plugin-repo-copy">
          <div class="settings-plugin-repo-title">${escapeHtml(addon.displayName || addon.name || t("common.repository"))}</div>
          <div class="settings-plugin-repo-meta">
            ${escapeHtml(
              t(
                streamResourceCount === 1
                  ? "settings.plugins.repoMetaSingular"
                  : "settings.plugins.repoMetaPlural",
                { count: streamResourceCount, version: addon.version || "0.0.0" }
              )
            )}
          </div>
          <div class="settings-plugin-repo-url">${escapeHtml(addon.baseUrl || addon.description || addonKindsLabel(addon))}</div>
        </div>
        <div class="settings-plugin-repo-actions">
          ${this.renderPluginIconButton({
            focusKey: `plugins:refresh:${index}`,
            icon: "refresh",
            label: t("settings.plugins.refreshRepository")
          })}
          ${this.renderPluginIconButton({
            focusKey: `plugins:remove:${index}`,
            icon: "trash",
            label: t("settings.plugins.removeRepository"),
            destructive: true
          })}
        </div>
      </article>
    `;
  },

  showReturnNotificationsBlocked() {
    this.openOptionDialog({
      title: "Notifications are blocked",
      message:
        "Your device is blocking notifications for Nuvio, and a browser only asks once, so this cannot be undone from here.\n\nOpen your device settings, find Nuvio under Notifications, allow them, then choose this again.",
      options: [{ id: "close", label: t("common_close", {}, "Close") }],
      returnFocusKey: "playback:returnMethod"
    });
  },

  openOptionDialog({
    title,
    message = "",
    messageHtml = "",
    options,
    selectedId,
    onSelect,
    returnFocusKey,
    dialogClassName = "",
    optionRenderer = "default",
    optionColumns = null,
    onRender = null,
    onClose = null
  }) {
    this.textDialog = null;
    this.optionDialog = {
      title,
      message,
      messageHtml,
      options: Array.isArray(options) ? options : [],
      selectedId: selectedId ?? null,
      onSelect,
      returnFocusKey,
      dialogClassName,
      optionRenderer,
      onRender,
      onClose,
      // Compact action dialogs can opt into multiple columns so dpad left/right
      // can move between visually adjacent options.
      optionColumns: Number.isFinite(Number(optionColumns))
        ? Math.max(1, Math.trunc(Number(optionColumns)))
        : 1
    };
    const selectedIndex = this.optionDialog.options.findIndex(
      (option) => String(option.id) === String(selectedId)
    );
    this.dialogFocusIndex = clamp(
      selectedIndex >= 0 ? selectedIndex : 0,
      0,
      Math.max(0, this.optionDialog.options.length - 1)
    );
    this.focusZone = "dialog";
  },

  openMultiChoiceDialog({
    title,
    message = "",
    options,
    selectedIds = [],
    onToggle,
    returnFocusKey,
    dialogClassName = "",
    optionRenderer = "multi"
  }) {
    this.textDialog = null;
    this.optionDialog = {
      title,
      message,
      options: Array.isArray(options) ? options : [],
      selectedId: null,
      selectedIds: new Set((Array.isArray(selectedIds) ? selectedIds : []).map((id) => String(id))),
      onToggle,
      returnFocusKey,
      dialogClassName,
      optionRenderer,
      multiChoice: true,
      optionColumns: 1
    };
    this.dialogFocusIndex = 0;
    this.focusZone = "dialog";
  },

  openTextDialog({
    title,
    value = "",
    multiline = false,
    sensitive = false,
    placeholder = "",
    returnFocusKey,
    saveLabel = t("common.save", {}, "Save"),
    cancelLabel = t("common.cancel", {}, "Cancel"),
    clearLabel = "",
    onClear,
    onSubmit
  }) {
    this.optionDialog = null;
    this.textDialog = {
      title,
      value: String(value ?? ""),
      draft: String(value ?? ""),
      multiline: Boolean(multiline),
      sensitive: Boolean(sensitive),
      sensitiveVisible: false,
      placeholder,
      returnFocusKey,
      saveLabel,
      cancelLabel,
      clearLabel,
      statusMessage: "",
      statusKind: "error",
      onClear,
      onSubmit
    };
    this.dialogFocusIndex = 0;
    this.focusZone = "dialog";
  },

  closeOptionDialog() {
    if (!this.optionDialog) {
      return;
    }
    this.contentFocusKey = this.optionDialog.returnFocusKey || this.contentFocusKey;
    const onClose = this.optionDialog.onClose;
    this.optionDialog = null;
    if (typeof onClose === "function") onClose();
    this.focusZone = "content";
  },

  closeTextDialog() {
    if (!this.textDialog) {
      return;
    }
    this.contentFocusKey = this.textDialog.returnFocusKey || this.contentFocusKey;
    this.textDialog = null;
    this.focusZone = "content";
  },

  renderOptionDialog() {
    if (!this.optionDialog) {
      return "";
    }

    const dialogClassName = this.optionDialog.dialogClassName
      ? ` ${escapeHtml(this.optionDialog.dialogClassName)}`
      : "";
    const useLanguageRenderer = this.optionDialog.optionRenderer === "subtitle-language";
    const useSingleChoiceRenderer = this.optionDialog.optionRenderer === "single-choice";
    const useHeroCatalogRenderer = this.optionDialog.optionRenderer === "hero-catalog";
    const useMultiRenderer = this.optionDialog.optionRenderer === "multi" || useHeroCatalogRenderer;
    const isP2pConsentDialog =
      String(this.optionDialog.dialogClassName || "") === "settings-p2p-consent-dialog";
    const messageHtml = this.optionDialog.message
      ? `<div class="settings-text-dialog-message settings-option-dialog-message${isP2pConsentDialog ? " settings-p2p-consent-message" : ""}">${escapeHtml(String(this.optionDialog.message)).replace(/\n/g, "<br>")}</div>`
      : String(this.optionDialog.messageHtml || "");

    return `
      <div class="settings-dialog-backdrop">
        <div class="settings-dialog${dialogClassName}" role="dialog" aria-modal="true"
             aria-label="${escapeAttribute(this.optionDialog.title || t("common.selectOption"))}" tabindex="-1">
          <div class="settings-dialog-title">${escapeHtml(this.optionDialog.title || t("common.selectOption"))}</div>
          ${messageHtml}
          <div class="settings-dialog-list${useLanguageRenderer ? " settings-language-dialog-list" : ""}${useHeroCatalogRenderer ? " settings-hero-catalog-dialog-list" : ""}">
            ${this.optionDialog.options
              .map((option, index) => {
                const optionId = String(option.id);
                const isSelected = useMultiRenderer
                  ? this.optionDialog.selectedIds?.has?.(optionId)
                  : optionId === String(this.optionDialog.selectedId);
                return `
              <button class="settings-dialog-option settings-content-focusable focusable${useLanguageRenderer ? " settings-language-option" : ""}${useHeroCatalogRenderer ? " settings-hero-catalog-option" : ""}${useSingleChoiceRenderer ? " settings-single-choice-option" : ""}${isSelected ? " is-selected" : ""}"
                      data-zone="dialog"
                      data-dialog-index="${index}"
                      data-dialog-option-id="${escapeHtml(option.id)}" aria-pressed="${Boolean(isSelected)}">
                ${
                  useHeroCatalogRenderer
                    ? `<span class="settings-hero-catalog-copy">
                      <span class="settings-dialog-option-label">${escapeHtml(translateOptionLabel(option))}</span>
                      <span class="settings-hero-catalog-meta">${escapeHtml(String(option.secondary || ""))}</span>
                    </span>`
                    : useLanguageRenderer
                      ? `<span class="settings-language-option-copy">
                      <span class="settings-dialog-option-label">${escapeHtml(translateOptionLabel(option))}</span>
                    </span>
                    <span class="settings-language-option-meta">
                      ${
                        subtitleLanguageOptionCode(option)
                          ? `<span class="settings-language-option-code">${escapeHtml(subtitleLanguageOptionCode(option))}</span>`
                          : ""
                      }
                      ${
                        isSelected
                          ? `<span class="settings-language-option-check" aria-hidden="true">&#10003;</span>`
                          : ""
                      }
                    </span>`
                      : useMultiRenderer
                        ? `<span class="settings-dialog-option-label">${escapeHtml(translateOptionLabel(option))}</span><span class="settings-language-option-check" aria-hidden="true">${isSelected ? "&#10003;" : ""}</span>`
                        : useSingleChoiceRenderer
                          ? `<span class="settings-dialog-option-label">${escapeHtml(translateOptionLabel(option))}${option.secondary ? `<small class="settings-single-choice-subtitle">${escapeHtml(option.secondary)}</small>` : ""}</span>${isSelected ? '<span class="settings-single-choice-option-check" aria-hidden="true">&#10003;</span>' : ""}`
                          : `<span class="settings-dialog-option-label">${escapeHtml(translateOptionLabel(option))}</span>${isSelected ? '<span class="settings-single-choice-option-check" aria-hidden="true">&#10003;</span>' : ""}`
                }
              </button>
            `;
              })
              .join("")}
          </div>
        </div>
      </div>
    `;
  },

  renderTextDialog() {
    if (!this.textDialog) {
      return "";
    }
    const isSensitive = Boolean(this.textDialog.sensitive);
    const isSensitiveVisible = Boolean(this.textDialog.sensitiveVisible);
    const clearButtonIndex = isSensitive ? 3 : 2;
    const cancelButtonIndex = isSensitive
      ? typeof this.textDialog.onClear === "function"
        ? 4
        : 3
      : typeof this.textDialog.onClear === "function"
        ? 3
        : 2;
    const field = this.textDialog.multiline
      ? `<textarea class="settings-text-dialog-field settings-text-dialog-textarea focusable"
                   data-zone="dialog"
                   data-text-dialog-role="field"
                   placeholder="${escapeAttribute(this.textDialog.placeholder || "")}">${escapeHtml(this.textDialog.draft)}</textarea>`
      : `<input class="settings-text-dialog-field settings-text-dialog-input focusable"
                data-zone="dialog"
                data-text-dialog-role="field"
                type="${isSensitive && !isSensitiveVisible ? "password" : "text"}"
                autocomplete="off"
                autocapitalize="none"
                spellcheck="false"
                placeholder="${escapeAttribute(this.textDialog.placeholder || "")}"
                value="${escapeAttribute(this.textDialog.draft)}" />`;
    return `
      <div class="settings-dialog-backdrop">
        <div class="settings-dialog settings-text-dialog" role="dialog" aria-modal="true"
             aria-label="${escapeAttribute(this.textDialog.title || t("common.selectOption"))}" tabindex="-1">
          <div class="settings-dialog-title">${escapeHtml(this.textDialog.title || "")}</div>
          ${field}
          ${
            this.textDialog.statusMessage
              ? `<p class="settings-text-dialog-message ${escapeHtml(this.textDialog.statusKind || "error")}">${escapeHtml(this.textDialog.statusMessage)}</p>`
              : ""
          }
          <div class="settings-text-dialog-actions">
            <button class="settings-dialog-option settings-text-dialog-button settings-content-focusable focusable"
                    data-zone="dialog"
                    data-text-dialog-action="save"
                    data-dialog-index="1">
              <span class="settings-dialog-option-label">${escapeHtml(this.textDialog.saveLabel || t("common.save", {}, "Save"))}</span>
            </button>
            ${
              isSensitive
                ? `<button class="settings-dialog-option settings-text-dialog-button settings-content-focusable focusable"
                    data-zone="dialog"
                    data-text-dialog-action="toggleSensitive"
                    data-dialog-index="2">
              <span class="settings-dialog-option-label">${isSensitiveVisible ? t("common.hide", {}, "Hide") : t("common.show", {}, "Show")}</span>
            </button>`
                : ""
            }
            ${
              typeof this.textDialog.onClear === "function"
                ? `<button class="settings-dialog-option settings-text-dialog-button settings-content-focusable focusable"
                    data-zone="dialog"
                    data-text-dialog-action="clear"
                    data-dialog-index="${clearButtonIndex}">
              <span class="settings-dialog-option-label">${escapeHtml(this.textDialog.clearLabel || t("common.clear", {}, "Clear"))}</span>
            </button>`
                : ""
            }
            <button class="settings-dialog-option settings-text-dialog-button settings-content-focusable focusable"
                    data-zone="dialog"
                    data-text-dialog-action="cancel"
                    data-dialog-index="${cancelButtonIndex}">
              <span class="settings-dialog-option-label">${escapeHtml(this.textDialog.cancelLabel || t("common.cancel", {}, "Cancel"))}</span>
            </button>
          </div>
        </div>
      </div>
    `;
  },

  bindTextDialogEvents() {
    if (!this.textDialog) {
      return;
    }
    const field = this.container?.querySelector?.("[data-text-dialog-role='field']");
    if (field && !field.__settingsTextDialogBound) {
      field.__settingsTextDialogBound = true;
      field.addEventListener("input", (event) => {
        if (this.textDialog) {
          this.textDialog.draft = String(event.target?.value ?? "");
          this.textDialog.statusMessage = "";
        }
      });
    }
  },

  async submitTextDialog() {
    if (!this.textDialog) {
      return;
    }
    const field = this.container?.querySelector?.("[data-text-dialog-role='field']");
    const value = String(field?.value ?? this.textDialog.draft ?? "");
    const submit = this.textDialog.onSubmit;
    const returnFocusKey = this.textDialog.returnFocusKey;
    if (typeof submit === "function") {
      const shouldClose = await submit(value);
      if (shouldClose === false) {
        return;
      }
    }
    this.textDialog = null;
    this.contentFocusKey = returnFocusKey || this.contentFocusKey;
    this.focusZone = "content";
  },

  async clearTextDialog() {
    if (!this.textDialog || typeof this.textDialog.onClear !== "function") {
      return;
    }
    const returnFocusKey = this.textDialog.returnFocusKey;
    const shouldClose = await this.textDialog.onClear();
    if (shouldClose === false) {
      return;
    }
    this.textDialog = null;
    this.contentFocusKey = returnFocusKey || this.contentFocusKey;
    this.focusZone = "content";
  },

  getTextDialogMaxFocusIndex() {
    if (!this.textDialog) {
      return 0;
    }
    if (this.textDialog.sensitive) {
      return typeof this.textDialog.onClear === "function" ? 4 : 3;
    }
    return typeof this.textDialog.onClear === "function" ? 3 : 2;
  },

  stopDebridDeviceAuth({ clearState = true } = {}) {
    if (this.debridAuthPollTimer) {
      clearTimeout(this.debridAuthPollTimer);
      this.debridAuthPollTimer = null;
    }
    if (this.debridAuthCopyFeedbackTimer) {
      clearTimeout(this.debridAuthCopyFeedbackTimer);
      this.debridAuthCopyFeedbackTimer = null;
    }
    this.debridAuthNonce = Number(this.debridAuthNonce || 0) + 1;
    if (clearState) this.debridAuthDialog = null;
  },

  isCurrentDebridAuth(nonce) {
    return Boolean(this.debridAuthDialog && Number(this.debridAuthDialog.nonce) === Number(nonce));
  },

  debridAuthDialogMessageHtml() {
    const state = this.debridAuthDialog;
    if (!state) return "";
    const providerName = escapeHtml(state.provider.displayName);
    if (state.status === "connected") {
      return `<div class="settings-debrid-auth-copy">${escapeHtml(
        t(
          "debrid_device_auth_connected",
          { provider: state.provider.displayName },
          `${state.provider.displayName} is connected.`
        )
      )}</div>`;
    }
    if (state.status === "starting") {
      return `<div class="settings-debrid-auth-loading">${renderLoadingIndicator({ size: "small" })}<span>${escapeHtml(
        t("debrid_device_auth_starting", {}, `Starting ${state.provider.displayName} sign-in…`)
      )}</span></div>`;
    }
    if (state.status === "waiting" && state.session) {
      const verificationUrl =
        state.session.friendlyVerificationUrl || state.session.verificationUrl;
      const copyLabel = state.copyFeedback
        ? t("common.copied", {}, "Copied!")
        : t("debrid_device_auth_copy_code", {}, "Copy Code");
      return `
        <div class="settings-debrid-auth-body">
          <p class="settings-debrid-auth-copy">${escapeHtml(
            t(
              "debrid_device_auth_instructions",
              {},
              "Scan the QR code or open the address on another device, then enter the code."
            )
          )}</p>
          <div class="settings-debrid-auth-grid">
            <div class="settings-debrid-auth-qr-frame">
              <canvas class="settings-debrid-auth-qr" data-debrid-auth-qr aria-label="${escapeHtml(
                t("cd_qr_code", {}, `${providerName} QR code`)
              )}"></canvas>
            </div>
            <div class="settings-debrid-auth-details">
              <div class="settings-debrid-auth-code">${escapeHtml(state.session.userCode)}</div>
              <div class="settings-debrid-auth-url">${escapeHtml(verificationUrl)}</div>
              <div class="settings-debrid-auth-actions">
                <button type="button" class="settings-debrid-auth-action" data-debrid-auth-action="copy" aria-label="Copy device code">${escapeHtml(copyLabel)}</button>
                <button type="button" class="settings-debrid-auth-action" data-debrid-auth-action="open" aria-label="Open verification link">${escapeHtml(
                  t("debrid_device_auth_open_link", {}, "Open Link")
                )}</button>
              </div>
            </div>
          </div>
          <div class="settings-debrid-auth-status">${renderLoadingIndicator({ size: "small" })}<span>${escapeHtml(
            t("debrid_device_auth_waiting", {}, "Waiting for authorization…")
          )}</span></div>
        </div>`;
    }
    const fallback =
      state.status === "expired"
        ? t("debrid_device_auth_expired", {}, "The authorization code expired. Try again.")
        : state.status === "missingConfiguration"
          ? t(
              "debrid_device_auth_missing_configuration",
              {},
              "Premiumize sign-in is not configured in this build."
            )
          : t("debrid_device_auth_failed", {}, `Could not connect ${state.provider.displayName}.`);
    return `<div class="settings-debrid-auth-error"><strong>${providerName}</strong><span>${escapeHtml(
      state.message || fallback
    )}</span></div>`;
  },

  refreshDebridDeviceAuthDialog() {
    const state = this.debridAuthDialog;
    if (!state) return;
    const isConnected = state.status === "connected";
    const canRetry = ["failed", "expired", "missingConfiguration"].includes(state.status);
    const options = isConnected
      ? [
          { id: "cancel", label: t("common.cancel", {}, "Cancel") },
          { id: "disconnect", label: t("debrid_disconnect", {}, "Disconnect") }
        ]
      : [
          ...(canRetry ? [{ id: "retry", label: t("common.retry", {}, "Retry") }] : []),
          { id: "cancel", label: t("common.cancel", {}, "Cancel") }
        ];
    this.openOptionDialog({
      title: isConnected
        ? t(
            "debrid_disconnect_provider",
            { provider: state.provider.displayName },
            `Disconnect ${state.provider.displayName}`
          )
        : t(
            "debrid_connect_provider",
            { provider: state.provider.displayName },
            `Connect ${state.provider.displayName}`
          ),
      messageHtml: this.debridAuthDialogMessageHtml(),
      options,
      optionColumns: options.length,
      returnFocusKey: `integration:debrid:key:${state.provider.id}`,
      dialogClassName: isConnected
        ? "settings-debrid-auth-dialog is-connected"
        : "settings-debrid-auth-dialog",
      onRender: (dialogSlot) => {
        const canvas = dialogSlot.querySelector?.("[data-debrid-auth-qr]");
        const content =
          this.debridAuthDialog?.session?.friendlyVerificationUrl ||
          this.debridAuthDialog?.session?.verificationUrl ||
          "";
        if (canvas && content) {
          try {
            QrCodeGenerator.generate(canvas, content, 420);
          } catch (error) {
            console.warn("Failed to generate Debrid authorization QR", error);
          }
        }
        dialogSlot.querySelectorAll?.("[data-debrid-auth-action]").forEach((button) => {
          button.addEventListener("click", async () => {
            const currentState = this.debridAuthDialog;
            if (!currentState?.session || currentState.status !== "waiting") return;
            const action = button.dataset.debridAuthAction;
            if (action === "open") {
              openDeviceAuthorizationLink(
                currentState.provider.id,
                currentState.session.friendlyVerificationUrl || currentState.session.verificationUrl
              );
              return;
            }
            if (action !== "copy") return;
            const copied = await copyDeviceAuthorizationCode(currentState.session.userCode);
            if (!copied || !this.isCurrentDebridAuth(currentState.nonce)) return;
            this.debridAuthDialog.copyFeedback = true;
            this.refreshDebridDeviceAuthDialog();
            await this.render({ refreshModel: false });
            if (this.debridAuthCopyFeedbackTimer) clearTimeout(this.debridAuthCopyFeedbackTimer);
            this.debridAuthCopyFeedbackTimer = setTimeout(() => {
              if (!this.isCurrentDebridAuth(currentState.nonce)) return;
              this.debridAuthDialog.copyFeedback = false;
              this.refreshDebridDeviceAuthDialog();
              void this.render({ refreshModel: false });
            }, 1800);
          });
        });
      },
      onClose: () => this.stopDebridDeviceAuth(),
      onSelect: async (option) => {
        if (option.id === "retry") {
          this.restartDebridDeviceAuth();
          return false;
        }
        if (option.id === "disconnect") {
          DebridSettingsStore.setProviderApiKey(state.provider.id, "");
        }
        return true;
      }
    });
  },

  openDebridDeviceAuthDialog(provider) {
    this.stopDebridDeviceAuth();
    const connected = Boolean(DebridProviders.apiKeyFor(DebridSettingsStore.get(), provider.id));
    const nonce = Number(this.debridAuthNonce || 0) + 1;
    this.debridAuthNonce = nonce;
    this.debridAuthDialog = {
      nonce,
      provider,
      status: connected ? "connected" : "starting",
      session: null,
      message: ""
    };
    this.refreshDebridDeviceAuthDialog();
    if (!connected) setTimeout(() => void this.startDebridDeviceAuth(nonce), 0);
  },

  restartDebridDeviceAuth() {
    const provider = this.debridAuthDialog?.provider;
    if (!provider) return;
    this.stopDebridDeviceAuth({ clearState: false });
    const nonce = Number(this.debridAuthNonce || 0) + 1;
    this.debridAuthNonce = nonce;
    this.debridAuthDialog = { nonce, provider, status: "starting", session: null, message: "" };
    this.refreshDebridDeviceAuthDialog();
    setTimeout(() => void this.startDebridDeviceAuth(nonce), 0);
  },

  async startDebridDeviceAuth(nonce) {
    try {
      const state = this.debridAuthDialog;
      if (!state || !this.isCurrentDebridAuth(nonce)) return;
      const session = await DebridDeviceAuthService.start(state.provider.id);
      if (!this.isCurrentDebridAuth(nonce)) return;
      this.debridAuthDialog.session = session;
      this.debridAuthDialog.status = "waiting";
      this.debridAuthDialog.message = "";
      this.refreshDebridDeviceAuthDialog();
      await this.render({ refreshModel: false });
      this.scheduleDebridDeviceAuthPoll(nonce);
    } catch (error) {
      if (!this.isCurrentDebridAuth(nonce)) return;
      const message = String(error?.message || error || "");
      this.debridAuthDialog.status = message.includes("PREMIUMIZE_CLIENT_ID")
        ? "missingConfiguration"
        : "failed";
      this.debridAuthDialog.message = message.includes("PREMIUMIZE_CLIENT_ID") ? "" : message;
      this.refreshDebridDeviceAuthDialog();
      await this.render({ refreshModel: false });
    }
  },

  scheduleDebridDeviceAuthPoll(nonce) {
    if (!this.isCurrentDebridAuth(nonce)) return;
    const seconds = Math.max(
      1,
      Math.trunc(Number(this.debridAuthDialog?.session?.intervalSeconds || 5))
    );
    this.debridAuthPollTimer = setTimeout(
      () => void this.pollDebridDeviceAuth(nonce),
      seconds * 1000
    );
  },

  async pollDebridDeviceAuth(nonce) {
    const state = this.debridAuthDialog;
    if (!state?.session || !this.isCurrentDebridAuth(nonce)) return;
    if (isDeviceAuthorizationExpired(state.session.expiresAt)) {
      this.debridAuthDialog.status = "expired";
      this.debridAuthDialog.message = "";
      this.refreshDebridDeviceAuthDialog();
      await this.render({ refreshModel: false });
      return;
    }
    const result = await DebridDeviceAuthService.redeem(
      state.provider.id,
      state.session.deviceCode
    ).catch((error) => ({
      status: DEBRID_DEVICE_AUTH_STATUS.FAILED,
      message: String(error?.message || error || "")
    }));
    if (!this.isCurrentDebridAuth(nonce)) return;
    if (result.status === DEBRID_DEVICE_AUTH_STATUS.AUTHORIZED) {
      DebridSettingsStore.setProviderApiKey(state.provider.id, result.accessToken);
      this.closeOptionDialog();
      await this.render();
      return;
    }
    if (result.status === DEBRID_DEVICE_AUTH_STATUS.PENDING) {
      this.scheduleDebridDeviceAuthPoll(nonce);
      return;
    }
    this.debridAuthDialog.status =
      result.status === DEBRID_DEVICE_AUTH_STATUS.EXPIRED ? "expired" : "failed";
    this.debridAuthDialog.message = String(result.message || "");
    this.refreshDebridDeviceAuthDialog();
    await this.render({ refreshModel: false });
  },

  renderCollapsibleRow({
    focusKey,
    title,
    subtitle,
    expanded,
    bodyHtml = "",
    classes = "",
    leadingIconSrc = ""
  }) {
    return `
      <div class="settings-collapsible${classes ? ` ${classes}` : ""}${expanded ? " is-open" : ""}">
        <button class="settings-action-row settings-collapsible-trigger settings-content-focusable focusable${expanded ? " is-open" : ""}"
                data-zone="content"
                ${this.registerAction(focusKey, this.actionMap.get(focusKey))}
                data-role="section-toggle">
          ${leadingIconSrc ? `<img class="settings-row-leading-image" src="${escapeHtml(leadingIconSrc)}" alt="" aria-hidden="true">` : ""}
          <span class="settings-row-copy">
            <span class="settings-row-title">${escapeHtml(title)}</span>
            ${subtitle ? `<span class="settings-row-subtitle">${escapeHtml(subtitle)}</span>` : ""}
          </span>
          <span class="settings-row-tail">
            <span class="settings-row-value">${expanded ? t("common.open") : t("common.closed")}</span>
            ${iconSvg(expanded ? ROW_ICONS.expand : ROW_ICONS.chevron, "settings-row-icon")}
          </span>
        </button>
        ${
          expanded
            ? `
          <div class="settings-collapsible-body">
            <div class="settings-group-card settings-subsection-card">
              ${bodyHtml}
            </div>
          </div>
        `
            : ""
        }
      </div>
    `;
  },

  renderAccountSection(model) {
    const signedIn = model.authState === "authenticated";
    const loading = model.authState === "loading";
    const isDesktopBrowser = Platform.isBrowser();
    this.actionMap.set("account:signin", () =>
      Router.navigate(isDesktopBrowser ? "authSignIn" : "authQrSignIn")
    );
    if (isDesktopBrowser) {
      this.actionMap.set("account:signinQr", () => Router.navigate("authQrSignIn"));
    }
    this.actionMap.set("account:signout", async () => {
      await AuthManager.signOut();
      this.accountSyncOverview = null;
      this.accountSyncOverviewPromise = null;
      this.accountSyncOverviewLoaded = false;
      await this.render();
    });

    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "account"))}
      <div class="settings-group-card settings-group-card-fill settings-account-card">
        <div class="settings-account-list">
          ${
            loading
              ? `
            <div class="settings-account-loading" role="status">
              ${renderLoadingIndicator()}
              <span>${escapeHtml(t("account_loading", {}, "Loading..."))}</span>
            </div>
          `
              : ""
          }
          ${
            !loading && !signedIn
              ? `
            <p class="settings-account-description">${escapeHtml(t("account_sync_description", {}, "Sync your library, watch progress, addons, and plugins across devices."))}</p>
            <p class="settings-account-inline-note">${escapeHtml(
              isDesktopBrowser
                ? "Reload or restart the app to pick up changes."
                : t(
                    "account_sync_restart_note",
                    {},
                    "Sync is not real-time across active devices. Restart this device after signing in or to pick up changes made elsewhere."
                  )
            )}</p>
            ${this.renderAccountActionButton({
              focusKey: "account:signin",
              icon: "vpn_key",
              title: isDesktopBrowser
                ? t("account_signin_title", {}, "Sign In")
                : t("account_signin_qr_title", {}, "Sign In with QR"),
              subtitle: t(
                isDesktopBrowser ? "account_signin_subtitle" : "account_signin_qr_subtitle",
                {},
                isDesktopBrowser
                  ? "Sign in with your email and password"
                  : "Scan a QR code and complete email login on your phone"
              )
            })}
            ${
              isDesktopBrowser
                ? this.renderAccountActionButton({
                    focusKey: "account:signinQr",
                    icon: "qr_code_2",
                    title: t("account_signin_qr_title", {}, "Sign In with QR"),
                    subtitle: t(
                      "account_signin_qr_subtitle_desktop",
                      {},
                      "Use another device to approve sign-in"
                    )
                  })
                : ""
            }
          `
              : ""
          }
          ${
            signedIn
              ? `
            ${this.renderAccountStatusCard(model.accountEmail || t("settings.status.linkedFallback", {}, "Linked account"))}
            <p class="settings-account-inline-note">${escapeHtml(
              isDesktopBrowser
                ? "Reload or restart the app to pick up changes."
                : t(
                    "account_sync_restart_note",
                    {},
                    "Sync is not real-time across active devices. Restart this device after signing in or to pick up changes made elsewhere."
                  )
            )}</p>
            ${
              model.accountSyncOverview
                ? this.renderAccountSyncOverview(model.accountSyncOverview)
                : model.accountSyncOverviewLoading
                  ? this.renderAccountSyncOverviewLoading()
                  : ""
            }
            ${this.renderAccountSignOutButton()}
          `
              : ""
          }
        </div>
      </div>
    `;
  },

  renderAccountStatusCard(value) {
    const paused = LibrarySyncService.getLastPullStatus().state === "error";
    return `
      <div class="settings-account-status-card">
        <span class="settings-account-status-icon material-icons" aria-hidden="true">${paused ? "sync_problem" : "check_circle"}</span>
        <span class="settings-account-status-label">${escapeHtml(
          paused
            ? t("account_sync_paused", {}, "Sync paused")
            : t("account_signed_in_label", {}, "Signed in")
        )}</span>
        <strong class="settings-account-status-value">${escapeHtml(value)}</strong>
      </div>
    `;
  },

  renderAccountActionButton({ focusKey, icon, title, subtitle }) {
    return `
      <button class="settings-account-action-button settings-content-focusable focusable"
              data-zone="content"
              ${this.registerAction(focusKey, this.actionMap.get(focusKey))}
              data-role="action">
        <span class="settings-account-button-icon material-icons" aria-hidden="true">${escapeHtml(icon)}</span>
        <span class="settings-account-button-copy">
          <span class="settings-account-button-title">${escapeHtml(title)}</span>
          <span class="settings-account-button-subtitle">${escapeHtml(subtitle)}</span>
        </span>
      </button>
    `;
  },

  renderAccountSignOutButton() {
    return `
      <button class="settings-account-signout-button settings-content-focusable focusable"
              data-zone="content"
              ${this.registerAction("account:signout", this.actionMap.get("account:signout"))}
              data-role="action">
        <span class="settings-account-signout-icon material-icons" aria-hidden="true">logout</span>
        <span class="settings-account-signout-label">${escapeHtml(t("account_sign_out", {}, "Sign Out"))}</span>
      </button>
    `;
  },

  renderAccountSyncOverviewLoading() {
    return `
      <div class="settings-account-sync-overview settings-account-sync-loading" role="status">
        ${renderLoadingIndicator()}
        <span>${escapeHtml(t("account_loading_sync", {}, "Loading sync data..."))}</span>
      </div>
    `;
  },

  renderAccountSyncOverview(overview) {
    const statLabels = [
      t("account_stat_addons", {}, "addons"),
      t("account_stat_plugins", {}, "plugins"),
      t("account_stat_library", {}, "library"),
      t("account_stat_progress", {}, "progress"),
      t("account_stat_watched", {}, "watched")
    ];
    const renderStats = (values) =>
      values
        .map(
          (value, index) => `
      <span class="settings-account-stat">
        <strong>${escapeHtml(value)}</strong>
        <small>${escapeHtml(statLabels[index])}</small>
      </span>
    `
        )
        .join("");
    const rows = Array.isArray(overview?.perProfile) ? overview.perProfile : [];
    return `
      <div class="settings-account-sync-overview">
        <div class="settings-account-sync-row settings-account-sync-total-row">
          <span class="settings-account-sync-total-label">${escapeHtml(t("account_total_label", {}, "Total"))}</span>
          <span class="settings-account-sync-stats">
            ${renderStats([
              overview.totalAddons || 0,
              overview.totalPlugins || 0,
              overview.totalLibrary || 0,
              overview.totalWatchProgress || 0,
              overview.totalWatchedItems || 0
            ])}
          </span>
        </div>
        ${rows
          .map(
            (profile) => `
          <div class="settings-account-sync-row">
            ${
              profile.avatarUrl
                ? `<img class="settings-account-profile-avatar" src="${escapeHtml(profile.avatarUrl)}" alt="" loading="lazy" decoding="async" />`
                : `<span class="settings-account-profile-badge" style="background:${escapeHtml(profile.avatarColorHex || "#1E88E5")};">${escapeHtml(
                    String(profile.profileName || "?")
                      .charAt(0)
                      .toUpperCase() || "?"
                  )}</span>`
            }
            <span class="settings-account-profile-name">${escapeHtml(profile.profileName || t("profile_default_name", { index: profile.profileId || "" }, `Profile ${profile.profileId || ""}`))}</span>
            <span class="settings-account-sync-stats">
              ${renderStats([
                profile.addons || 0,
                profile.plugins || 0,
                profile.library || 0,
                profile.watchProgress || 0,
                profile.watchedItems || 0
              ])}
            </span>
          </div>
        `
          )
          .join("")}
      </div>
    `;
  },

  renderProfilesSection(model) {
    const isPrimaryProfileActive = String(model?.activeProfileId || "1") === "1";
    if (isPrimaryProfileActive) {
      this.actionMap.set("profiles:manage", () =>
        Router.navigate("profileSelection", {
          mode: "management",
          returnRoute: "settings"
        })
      );
    }
    this.actionMap.set("profiles:rememberLast", () => {
      ProfileManager.setRememberLastProfileEnabled(!ProfileManager.isRememberLastProfileEnabled());
    });
    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "profiles"))}
      <div class="settings-group-card settings-profile-card">
        <div class="settings-stack">
          ${
            isPrimaryProfileActive
              ? this.renderActionRow({
                  focusKey: "profiles:manage",
                  title: t("profile_manage_button", {}, "Manage Profiles"),
                  subtitle: "",
                  icon: null,
                  classes: "settings-profile-manage-row"
                })
              : ""
          }
          ${this.renderToggleRow({
            focusKey: "profiles:rememberLast",
            title: t("settings.profiles.rememberLast.title", {}, "Remember Last Profile"),
            subtitle: t(
              "settings.profiles.rememberLast.subtitle",
              {},
              "Skip the profile picker at startup and use the last selected profile. Profiles with a PIN are always asked."
            ),
            checked: ProfileManager.isRememberLastProfileEnabled()
          })}
        </div>
      </div>
    `;
  },

  renderAdvancedSection(model) {
    const isDesktopBrowser = isDesktopSettingsBrowser();
    this.actionMap.set("advanced:fastHorizontalNavigation", () => {
      LayoutPreferences.set({
        fastHorizontalNavigationEnabled: !isFastHorizontalNavigationEnabled()
      });
    });
    this.actionMap.set("advanced:startupSplash", () => {
      ProfileManager.setStartupSplashEnabled(!ProfileManager.isStartupSplashEnabled());
    });
    this.actionMap.set("advanced:openQuickSetup", () => QuickSetupDialog.open());
    const quickSetupGroup = `
      <div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("advanced_quick_setup_group", {}, "Quick Setup"))}</div></div>
      <div class="settings-group-card"><div class="settings-stack">
        ${this.renderActionRow({
          focusKey: "advanced:openQuickSetup",
          title: t("advanced_open_quick_setup", {}, "Open Quick Setup"),
          subtitle: t(
            "advanced_open_quick_setup_subtitle",
            {},
            "Review playback, subtitles, labels, and offline sync."
          )
        })}
      </div></div>`;
    const isEssential = model.experience?.mode === "ESSENTIAL";
    this.actionMap.set("advanced:switchExperience", () => {
      const targetMode = isEssential ? "ADVANCED" : "ESSENTIAL";
      this.openOptionDialog({
        title: t(
          targetMode === "ADVANCED"
            ? "experience_mode_confirm_advanced_title"
            : "experience_mode_confirm_essential_title",
          {},
          targetMode === "ADVANCED" ? "Switch to Advanced?" : "Switch to Essential?"
        ),
        message: t(
          targetMode === "ADVANCED"
            ? "experience_mode_confirm_advanced_subtitle"
            : "experience_mode_confirm_essential_subtitle",
          {},
          "Your saved settings stay unchanged and you can switch back anytime."
        ),
        options: [
          { id: "cancel", labelKey: "action_cancel" },
          { id: "confirm", labelKey: "profile_confirm" }
        ],
        selectedId: "confirm",
        returnFocusKey: "advanced:switchExperience",
        onSelect: (option) => {
          if (option.id === "confirm") ExperienceModeStore.set({ mode: targetMode });
        }
      });
    });
    this.actionMap.set("advanced:clearContinueWatchingCache", () => {
      LocalStore.remove(CW_ENRICHMENT_CACHE_KEY);
      LocalStore.remove(CW_DISPLAY_SNAPSHOT_KEY);
      this.advancedCacheCleared = true;
    });
    this.actionMap.set("advanced:clearHeroArtworkCache", () => {
      clearHeroArtworkCache();
      this.advancedHeroArtworkCacheCleared = true;
    });
    this.actionMap.set("advanced:clearProbeCache", async () => {
      const cleared = await probeMetadataCache.clear();
      this.advancedProbeCacheCleared = cleared === true;
    });

    if (isEssential) {
      return `
        ${this.renderSectionHeader({
          ...SECTION_META.find((item) => item.id === "advanced"),
          subtitleKey: "experience_mode_switch_to_advanced_header_subtitle"
        })}
        <div class="settings-group-card"><div class="settings-stack">
          ${this.renderActionRow({
            focusKey: "advanced:switchExperience",
            title: t("experience_mode_switch_to_advanced", {}, "Switch to Advanced"),
            subtitle: t(
              "experience_mode_switch_to_advanced_subtitle",
              {},
              "Show full layout, plug-in, integration, catalog, collection, and tuning settings."
            ),
            value: t("experience_mode_essential", {}, "Essential")
          })}
        </div></div>
        ${quickSetupGroup}`;
    }

    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "advanced"))}
      <div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("experience_mode_group_title", {}, "Experience mode"))}</div></div>
      <div class="settings-group-card"><div class="settings-stack">
        ${this.renderActionRow({
          focusKey: "advanced:switchExperience",
          title: t("experience_mode_switch_to_essential", {}, "Switch to Essential"),
          subtitle: t(
            "experience_mode_switch_to_essential_subtitle",
            {},
            "Hide advanced setup surfaces without changing your saved values."
          ),
          value: t("experience_mode_advanced", {}, "Advanced")
        })}
      </div></div>
      ${quickSetupGroup}
      ${
        isDesktopBrowser
          ? ""
          : `
      <div class="settings-group-heading">
        <div class="settings-group-title">${escapeHtml(t("advanced_section_performance", {}, "Performance & navigation"))}</div>
      </div>
      <div class="settings-group-card">
        <div class="settings-stack">
          ${this.renderToggleRow({
            focusKey: "advanced:fastHorizontalNavigation",
            title: t("advanced_fast_horizontal_navigation", {}, "Fast Horizontal Navigation"),
            subtitle: t(
              "advanced_fast_horizontal_navigation_subtitle",
              {},
              "Increase D-pad repeat speed in rows while keeping repeat throttling enabled."
            ),
            checked: Boolean(model.fastHorizontalNavigation)
          })}
        </div>
      </div>`
      }
      <div class="settings-group-heading">
        <div class="settings-group-title">${escapeHtml(t("advanced_section_startup", {}, "Startup"))}</div>
      </div>
      <div class="settings-group-card">
        <div class="settings-stack">
          ${this.renderToggleRow({
            focusKey: "advanced:startupSplash",
            title: t("appearance_startup_splash", {}, "Startup Splash"),
            subtitle: t(
              "appearance_startup_splash_subtitle",
              {},
              "Show the Nuvio launch animation while the app starts"
            ),
            checked: ProfileManager.isStartupSplashEnabled()
          })}
        </div>
      </div>
      <div class="settings-group-heading">
        <div class="settings-group-title">${escapeHtml(t("advanced_section_cache", {}, "Cache"))}</div>
      </div>
      <div class="settings-group-card">
        <div class="settings-stack">
          ${this.renderActionRow({
            focusKey: "advanced:clearContinueWatchingCache",
            title: t("advanced_clear_cw_cache", {}, "Clear Continue Watching Cache"),
            subtitle: this.advancedCacheCleared
              ? t("advanced_clear_cw_cache_done", {}, "Cache cleared")
              : t(
                  "advanced_clear_cw_cache_subtitle",
                  {},
                  "Remove cached thumbnails, titles, and enrichment data for Continue Watching"
                ),
            icon: null,
            disabled: Boolean(this.advancedCacheCleared)
          })}
          ${this.renderHeroArtworkCacheRow()}
          ${this.renderActionRow({
            focusKey: "advanced:clearProbeCache",
            title: t("advanced_clear_probe_cache", {}, "Clear Probe Cache"),
            subtitle: this.advancedProbeCacheCleared
              ? t(
                  "advanced_clear_probe_cache_done",
                  {},
                  "Cache cleared. Media information will be read again when needed."
                )
              : t(
                  "advanced_clear_probe_cache_subtitle",
                  {},
                  "Remove saved metadata used when opening a stream"
                ),
            icon: null,
            disabled: Boolean(this.advancedProbeCacheCleared)
          })}
        </div>
      </div>
    `;
  },

  // The artwork cache holds what TMDB answered about each title's textless
  // poster, so Home and the detail page open with the right picture instead
  // of swapping one in. It expires on its own and is capped, but it is still
  // the person's storage, so they can empty it.
  renderHeroArtworkCacheRow() {
    const { entries, bytes } = describeHeroArtworkCache();
    const kilobytes = Math.max(1, Math.round(bytes / 1024));
    const subtitle = this.advancedHeroArtworkCacheCleared
      ? t("advanced_clear_artwork_cache_done", {}, "Cache cleared")
      : entries
        ? t(
            "advanced_clear_artwork_cache_subtitle",
            { count: entries, size: kilobytes },
            `Remembered artwork for ${entries} titles · ${kilobytes} KB`
          )
        : t("advanced_clear_artwork_cache_empty", {}, "Nothing remembered yet");
    return this.renderActionRow({
      focusKey: "advanced:clearHeroArtworkCache",
      title: t("advanced_clear_artwork_cache", {}, "Clear Artwork Cache"),
      subtitle,
      icon: null,
      disabled: Boolean(this.advancedHeroArtworkCacheCleared) || !entries
    });
  },

  applyCustomAccent(value) {
    const color = normalizeAccentColor(value);
    if (!color) return false;
    ThemeStore.set({ themeName: "CUSTOM", accentColor: color, customAccentColor: color });
    ThemeManager.apply();
    return true;
  },

  async handleCustomAccentChange(event) {
    const input = event?.target;
    if (
      !input?.matches?.("[data-appearance-color]") ||
      !this.container?.contains(input) ||
      this.container.id !== Router.getCurrent?.()
    )
      return;
    if (!this.applyCustomAccent(input.value)) return;
    this.contentFocusKey = "appearance:customColor";
    this.focusZone = "content";
    await this.render();
  },

  renderBrowserAppearance(model) {
    const custom = normalizeAccentColor(model.theme.customAccentColor) || "#1e88e5";
    const surfaces =
      this.renderToggleRow({
        focusKey: "appearance:amoled",
        title: t("appearance_amoled_mode"),
        subtitle: t("appearance_amoled_mode_subtitle"),
        checked: Boolean(model.theme.amoledMode)
      }) +
      (model.theme.amoledMode
        ? this.renderToggleRow({
            focusKey: "appearance:amoledSurfaces",
            title: t("appearance_amoled_surfaces_mode"),
            subtitle: t("appearance_amoled_surfaces_mode_subtitle"),
            checked: Boolean(model.theme.amoledSurfacesMode)
          })
        : "");
    return (
      this.renderSectionHeader(SECTION_META.find((item) => item.id === "appearance")) +
      `<div class="settings-appearance-content"><div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("appearance_color_theme"))}</div></div><section class="settings-design-card settings-appearance-colors"><div class="settings-appearance-swatches">${[...THEME_OPTIONS, { id: "CUSTOM", label: t("settings_custom_color"), color: custom, onColor: accentTextColor(custom) }].map((theme) => this.renderThemeCard(theme, String(model.theme.themeName).toUpperCase() === theme.id, `appearance:theme:${theme.id}`)).join("")}</div><div class="settings-custom-color-row"><label><span>${escapeHtml(t("settings_custom_color_picker"))}</span><input type="color" value="${custom}" data-appearance-color data-focus-key="appearance:customColor" data-zone="content" class="settings-content-focusable focusable" aria-label="${escapeHtml(t("settings_custom_color_picker"))}"></label><button type="button" class="settings-custom-hex settings-content-focusable focusable" data-zone="content" ${this.registerAction("appearance:customHex", this.actionMap.get("appearance:customHex"))} aria-label="${escapeHtml(t("settings_custom_color_hex"))}">${custom.toUpperCase()}</button></div></section><div class="settings-appearance-details"><section class="settings-design-card"><h2>${escapeHtml(t("settings_appearance_surfaces"))}</h2><div class="settings-stack">${surfaces}</div></section><section class="settings-design-card"><h2>${escapeHtml(t("appearance_font_and_language"))}</h2><div class="settings-stack">${this.renderActionRow({ focusKey: "appearance:font", title: t("appearance_font"), subtitle: t("appearance_font_subtitle"), value: labelForFont(model.theme.fontFamily) })}${this.renderActionRow({ focusKey: "appearance:language", title: t("appearance_language"), subtitle: t("appearance_language_subtitle"), value: labelForLanguage(model.theme.language) })}</div></section></div></div>`
    );
  },

  renderAppearanceSection(model) {
    const isDesktopBrowser = isDesktopSettingsBrowser();
    THEME_OPTIONS.forEach((theme) => {
      this.actionMap.set(`appearance:theme:${theme.id}`, () => {
        ThemeStore.set({ themeName: theme.id, accentColor: theme.color });
        ThemeManager.apply();
      });
    });

    this.actionMap.set("appearance:theme:CUSTOM", () =>
      this.applyCustomAccent(ThemeStore.get().customAccentColor)
    );
    this.actionMap.set("appearance:customHex", () => {
      this.openTextDialog({
        title: t("settings_custom_color_hex"),
        value: ThemeStore.get().customAccentColor,
        placeholder: "#1E88E5",
        returnFocusKey: "appearance:customHex",
        onSubmit: (value) => {
          if (this.applyCustomAccent(value)) return true;
          this.textDialog.statusMessage = t("settings_custom_color_invalid");
          this.textDialog.statusKind = "error";
          return false;
        }
      });
    });
    this.actionMap.set("appearance:font", () => {
      this.openOptionDialog({
        title: t("appearance_font_dialog_title", {}, "Choose Font"),
        options: FONT_OPTIONS,
        selectedId: model.theme.fontFamily,
        returnFocusKey: "appearance:font",
        dialogClassName: "settings-appearance-dialog",
        onSelect: (option) => {
          ThemeStore.set({ fontFamily: option.id });
          ThemeManager.apply();
        }
      });
    });

    this.actionMap.set("appearance:language", () => {
      this.openOptionDialog({
        title: t("appearance_language_dialog_title", {}, "Choose Language"),
        options: LANGUAGE_OPTIONS,
        selectedId: model.theme.language,
        returnFocusKey: "appearance:language",
        dialogClassName: "settings-appearance-dialog",
        onSelect: async (option) => {
          ThemeStore.set({ language: option.id });
          await I18n.init();
          ThemeManager.apply();
          I18n.apply();
        }
      });
    });
    this.actionMap.set("appearance:amoled", () => {
      const nextAmoled = !ThemeStore.get().amoledMode;
      ThemeStore.set({
        amoledMode: nextAmoled,
        amoledSurfacesMode: nextAmoled ? Boolean(ThemeStore.get().amoledSurfacesMode) : false
      });
      ThemeManager.apply();
    });
    this.actionMap.set("appearance:amoledSurfaces", () => {
      ThemeStore.set({ amoledSurfacesMode: !ThemeStore.get().amoledSurfacesMode });
      ThemeManager.apply();
    });
    this.actionMap.set("appearance:settingsUiStyle", () => {
      const options = ["CLASSIC", "HORIZON", "ZEN"].map((id) => ({
        id,
        labelKey: `settings_style_${id.toLowerCase()}`
      }));
      this.openOptionDialog({
        title: t("appearance_settings_style", {}, "Settings style"),
        options,
        selectedId: model.theme.settingsUiStyle || "CLASSIC",
        returnFocusKey: "appearance:settingsUiStyle",
        onSelect: (option) => ThemeStore.set({ settingsUiStyle: option.id })
      });
    });

    if (isDesktopBrowser) return this.renderBrowserAppearance(model);
    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "appearance"))}
      <div class="settings-group-card settings-appearance-group-card settings-theme-grid-card">
        <div class="settings-group-heading">
          <div class="settings-group-title">${escapeHtml(t("appearance_color_theme", {}, "Color Theme"))}</div>
        </div>
        <div class="settings-horizontal-scroll-frame">
          <div class="settings-theme-row">
            ${THEME_OPTIONS.map((theme) =>
              this.renderThemeCard(
                theme,
                String(model.theme.themeName).toUpperCase() === theme.id,
                `appearance:theme:${theme.id}`
              )
            ).join("")}
          </div>
          ${settingsScrollIndicatorMarkup("horizontal")}
        </div>
        ${this.renderToggleRow({
          focusKey: "appearance:amoled",
          title: t("appearance_amoled_mode", {}, "AMOLED Mode"),
          subtitle: t("appearance_amoled_mode_subtitle", {}, "Use pure black for app backgrounds"),
          checked: Boolean(model.theme.amoledMode)
        })}
        ${
          model.theme.amoledMode
            ? this.renderToggleRow({
                focusKey: "appearance:amoledSurfaces",
                title: t("appearance_amoled_surfaces_mode", {}, "Pure Black Surfaces"),
                subtitle: t(
                  "appearance_amoled_surfaces_mode_subtitle",
                  {},
                  "Also make cards, panels, and containers pure black"
                ),
                checked: Boolean(model.theme.amoledSurfacesMode)
              })
            : ""
        }
      </div>
      <div class="settings-group-card settings-appearance-group-card">
        <div class="settings-group-heading">
          <div class="settings-group-title">${escapeHtml(t("appearance_font_and_language", {}, "Font and Language"))}</div>
          <div class="settings-group-subtitle">${escapeHtml(t("appearance_font_and_language_subtitle", {}, "Choose the typeface and locale used throughout the app"))}</div>
        </div>
        <div class="settings-stack">
          ${
            isDesktopBrowser
              ? ""
              : this.renderActionRow({
                  focusKey: "appearance:settingsUiStyle",
                  title: t("appearance_settings_style", {}, "Settings style"),
                  subtitle: t(
                    "appearance_settings_style_subtitle",
                    {},
                    "Choose the layout used by Settings"
                  ),
                  value: t(
                    `settings_style_${String(model.theme.settingsUiStyle || "CLASSIC").toLowerCase()}`,
                    {},
                    String(model.theme.settingsUiStyle || "CLASSIC")
                  )
                })
          }
          ${this.renderActionRow({
            focusKey: "appearance:font",
            title: t("appearance_font", {}, "App Font"),
            subtitle: t("appearance_font_subtitle", {}, "Choose your preferred font"),
            value: labelForFont(model.theme.fontFamily)
          })}
          ${this.renderActionRow({
            focusKey: "appearance:language",
            title: t("appearance_language", {}, "App Language"),
            subtitle: t("appearance_language_subtitle", {}, "Override system language"),
            value: labelForLanguage(model.theme.language)
          })}
        </div>
      </div>
    `;
  },

  renderLayoutRange(field, layout) {
    const config = LAYOUT_DEPTH_FIELDS[field];
    const value = layoutDepthValue(field, layout[field]);
    this.layoutSettingsContentId ||= `settings-layout-${++settingsPlaybackContentSequence}`;
    const id = `${this.layoutSettingsContentId}-${field}`;
    return `<div class="settings-layout-range"><label for="${id}"><span>${escapeHtml(t(config.labelKey))}</span><output data-layout-range-output="${field}">${value}%</output></label><input id="${id}" type="range" min="0" max="100" step="1" value="${value}" data-layout-range="${field}" data-focus-key="${config.focusKey}" data-zone="content" class="settings-content-focusable focusable"></div>`;
  },

  handleLayoutRangeInput(event) {
    const input = event?.target;
    if (
      !input?.matches?.("[data-layout-range]") ||
      !this.container?.contains(input) ||
      this.container.id !== Router.getCurrent?.()
    )
      return;
    const field = input.dataset.layoutRange;
    const value = layoutDepthValue(field, input.value);
    if (value === null) return;
    this.layoutRangeInteraction = true;
    const output = this.container.querySelector(`[data-layout-range-output="${field}"]`);
    if (output) output.textContent = `${value}%`;
    const style = layoutPreviewDepth({ ...this.model.layout, [field]: value });
    this.container.querySelectorAll(".settings-layout-live-preview").forEach((preview) => {
      preview.style.setProperty("--preview-edge", style.edge);
      preview.style.setProperty("--preview-sheen", style.sheen);
      preview.style.setProperty("--preview-coverage", `${style.coverage}px`);
    });
  },

  async handleLayoutRangeChange(event) {
    const input = event?.target;
    if (
      !input?.matches?.("[data-layout-range]") ||
      !this.container?.contains(input) ||
      this.container.id !== Router.getCurrent?.()
    )
      return;
    const field = input.dataset.layoutRange;
    const value = layoutDepthValue(field, input.value);
    if (value === null) return;
    this.layoutRangeInteraction = false;
    LayoutPreferences.set({ [field]: value });
    this.contentFocusKey = input.dataset.focusKey;
    this.focusZone = "content";
    await this.render();
  },

  handleLayoutRangeCancel(event) {
    if (!event?.target?.matches?.("[data-layout-range]") || !this.layoutRangeInteraction) return;
    this.layoutRangeInteraction = false;
    void this.render({ refreshModel: false });
  },

  renderLayoutLivePreview(group, layout) {
    if (group === "navStyle") return "";
    const depth = layoutPreviewDepth(layout);
    const orientation = normalizeCatalogCardOrientation(layout.catalogCardOrientation);
    const example = t("settings_layout_example_title", {}, "Example title");
    const posters = `<div class="settings-layout-example-posters" data-orientation="${orientation}">${[1, 2, 3].map((i) => `<div class="settings-layout-example-poster" data-example-depth="${depth.enabled}"><span>${escapeHtml(example)} ${i}</span></div>`).join("")}</div>`;
    let content = posters;
    if (group === "homeContent")
      content = `${layout.heroSectionEnabled ? `<div class="settings-layout-example-hero">${escapeHtml(t("settings_layout_example_featured", {}, "Featured title"))}</div>` : ""}<div class="settings-layout-example-caption">${escapeHtml(t("settings_layout_example_catalog", {}, "Example catalog"))}${layout.catalogTypeSuffixEnabled ? ` · ${escapeHtml(t("type_movies"))}` : ""}</div>${posters}`;
    if (group === "continueWatching") {
      const artwork = layout.useEpisodeThumbnailsInCw !== false;
      content = `<div class="settings-layout-example-caption">${escapeHtml(t("settings_layout_example_artwork", {}, "Artwork preview"))}</div><div class="settings-layout-example-continue"><div class="settings-layout-example-art ${artwork ? "is-episode" : "is-poster"}"></div><div class="settings-layout-example-card-copy">${escapeHtml(example)} · S1 E3<div class="settings-layout-example-progress"><span></span></div></div></div>${layout.showUnairedNextUp !== false ? `<div class="settings-layout-example-continue"><div class="settings-layout-example-art${artwork && layout.blurContinueWatchingNextUp ? " is-blurred" : ""}"></div><div class="settings-layout-example-card-copy">${escapeHtml(t("cw_upcoming"))} · S1 E4</div></div>` : ""}`;
    }
    if (group === "detailPage")
      content = `<div class="settings-layout-example-hero">${escapeHtml(example)}</div><div class="settings-layout-example-caption">${layout.showFullReleaseDate !== false ? "2 November 2026" : "2026"} · Series</div>${layout.detailPageTrailerButtonEnabled ? `<span class="settings-layout-example-trailer">${escapeHtml(t("settings.layout.showTrailerButton.title", {}, "Trailer"))}</span>` : ""}<div class="settings-layout-example-episode"><span class="settings-layout-example-episode-art"></span><span>E1 · ${escapeHtml(t("settings_layout_example_watched", {}, "Watched"))}</span></div><div class="settings-layout-example-episode"><span class="settings-layout-example-episode-art${layout.blurUnwatchedEpisodes ? " is-blurred" : ""}"></span><span>E2 · ${escapeHtml(t("settings_layout_example_unwatched", {}, "Unwatched"))}</span></div>`;
    return `<aside class="settings-layout-live-preview" data-layout-preview="${group}" style="--preview-edge:${depth.edge};--preview-sheen:${depth.sheen};--preview-coverage:${depth.coverage}px"><div class="settings-layout-live-caption">${escapeHtml(t("settings_layout_preview", {}, "Appearance preview · example"))}</div>${content}</aside>`;
  },

  renderBrowserLayoutSections(model, bodies) {
    const wide = this.usesSettingsPanels();
    const active = activeLayoutSettingsGroup(this.expandedSections.layout, wide);
    this.layoutSettingsContentId ||= `settings-layout-${++settingsPlaybackContentSequence}`;
    const prefix = this.layoutSettingsContentId;
    const titles = {
      navStyle: t("settings_nav_placement_title", {}, "Navigation"),
      homeContent: t("settings_layout_home_title", {}, "Home & Discovery"),
      continueWatching: t("settings.layout.groups.continueWatching.title", {}, "Continue Watching"),
      detailPage: t("settings.layout.groups.detailPage.title"),
      cardAppearance: t("settings_card_customization_title", {}, "Card appearance")
    };
    const icons = {
      navStyle: "navigation",
      homeContent: "home",
      continueWatching: "history",
      detailPage: "movie",
      cardAppearance: "view_carousel"
    };
    const onOff = (value) =>
      value ? t("settings_state_on", {}, "On") : t("settings_state_off", {}, "Off");
    const layout = model.layout;
    const nav = resolveBrowserNavigationStyle(layout);
    const summaries = {
      navStyle: labelForOptionId(BROWSER_NAV_STYLE_OPTIONS, nav),
      homeContent: `Hero ${onOff(layout.heroSectionEnabled)}`,
      continueWatching:
        layout.useEpisodeThumbnailsInCw !== false
          ? t("settings_layout_episode_artwork", {}, "Episode artwork")
          : t("settings_layout_poster_artwork", {}, "Poster artwork"),
      detailPage: t("settings_layout_detail_summary", {}, "Metadata, trailers and episode artwork"),
      cardAppearance: `${labelForOptionId(CARD_ORIENTATION_OPTIONS, normalizeCatalogCardOrientation(layout.catalogCardOrientation))} · ${t("settings_layout_depth", {}, "Depth")} ${onOff(layout.cardDepthEnabled)}`
    };
    const tabs = LAYOUT_SETTINGS_GROUPS.map((id) => {
      const key = `layout:tab:${id}`;
      this.actionMap.set(key, () => this.toggleExpandedSection("layout", id));
      return `<button type="button" id="${prefix}-tab-${id}" role="tab" aria-controls="${prefix}-panel-${id}" aria-selected="${active === id}" tabindex="${active === id ? 0 : -1}" class="settings-layout-topic-tab settings-content-focusable focusable" data-zone="content" data-role="section-toggle" ${this.registerAction(key, this.actionMap.get(key))}>${escapeHtml(titles[id])}</button>`;
    }).join("");
    const panels = LAYOUT_SETTINGS_GROUPS.map((id) => {
      const key = `layout:toggle:${id}`;
      return `<section class="settings-layout-topic${active === id ? " is-open" : ""}" data-layout-topic="${id}"><button type="button" id="${prefix}-heading-${id}" class="settings-layout-topic-heading settings-content-focusable focusable" aria-expanded="${active === id}" aria-controls="${prefix}-panel-${id}" data-zone="content" data-role="section-toggle" ${this.registerAction(key, this.actionMap.get(key))}><span class="settings-layout-topic-icon material-icons" aria-hidden="true">${icons[id]}</span><span class="settings-layout-topic-copy"><span class="settings-layout-topic-title">${escapeHtml(titles[id])}</span><span class="settings-layout-topic-summary">${escapeHtml(summaries[id])}</span></span><span class="settings-layout-topic-chevron" aria-hidden="true">${iconSvg(ROW_ICONS.expand, "settings-row-icon")}</span></button><div class="settings-layout-topic-body" id="${prefix}-panel-${id}" role="${wide ? "tabpanel" : "region"}" aria-labelledby="${prefix}-${wide ? "tab" : "heading"}-${id}"${active === id ? "" : " hidden"}>${active === id ? `${this.renderLayoutLivePreview(id, layout)}<div class="settings-layout-topic-controls">${bodies[id]}</div>` : ""}</div></section>`;
    }).join("");
    return `<div class="settings-layout-content" data-layout-content-mode="${wide ? "tabs" : "accordion"}"><div class="settings-layout-topic-tabs" role="tablist" aria-label="${escapeHtml(t("settings_layout_topics", {}, "Layout sections"))}">${tabs}</div>${panels}</div>`;
  },

  renderLayoutSection(model) {
    const isDesktopBrowser = isDesktopSettingsBrowser();
    this.ensureExpandedState("layout");
    const expanded = this.expandedSections.layout;

    this.actionMap.set("layout:toggle:homeLayout", () => {
      this.toggleExpandedSection("layout", "homeLayout");
    });
    this.actionMap.set("layout:toggle:navStyle", () => {
      this.toggleExpandedSection("layout", "navStyle");
    });
    this.actionMap.set("layout:toggle:homeContent", () => {
      this.toggleExpandedSection("layout", "homeContent");
    });
    this.actionMap.set("layout:toggle:homeCatalogs", async () => {
      this.toggleExpandedSection("layout", "homeCatalogs");
      if (this.expandedSections.layout.homeCatalogs) {
        await this.desktopHomeCatalogManager?.load();
      }
    });
    this.actionMap.set("layout:toggle:continueWatching", () => {
      this.toggleExpandedSection("layout", "continueWatching");
    });
    this.actionMap.set("layout:toggle:detailPage", () => {
      this.toggleExpandedSection("layout", "detailPage");
    });
    this.actionMap.set("layout:toggle:focusedPoster", () => {
      this.toggleExpandedSection("layout", "focusedPoster");
    });
    this.actionMap.set("layout:toggle:cardAppearance", () => {
      this.toggleExpandedSection("layout", "cardAppearance");
    });

    HOME_LAYOUT_OPTIONS.forEach((option) => {
      this.actionMap.set(`layout:layout:${option.id}`, () => {
        LayoutPreferences.set({ homeLayout: option.id });
      });
    });

    BROWSER_NAV_STYLE_OPTIONS.forEach((option) => {
      this.actionMap.set(`layout:navStyle:${option.id}`, () => {
        LayoutPreferences.set({ browserNavigationStyle: option.id });
      });
    });

    BROWSER_NAV_RAIL_CORNER_OPTIONS.forEach((option) => {
      this.actionMap.set(`layout:navRailCorner:${option.id}`, () => {
        LayoutPreferences.set({ browserNavigationRailCorner: option.id });
      });
    });

    BROWSER_NAV_SIDEPANEL_SIDE_OPTIONS.forEach((option) => {
      this.actionMap.set(`layout:navSidebarSide:${option.id}`, () => {
        LayoutPreferences.set({ browserNavigationSidebarSide: option.id });
      });
    });

    CARD_ORIENTATION_OPTIONS.forEach((option) => {
      this.actionMap.set(`layout:cardOrientation:${option.id}`, () => {
        LayoutPreferences.set({ catalogCardOrientation: option.id });
      });
    });

    this.actionMap.set("layout:collapseSidebar", () => {
      LayoutPreferences.set({ collapseSidebar: !LayoutPreferences.get().collapseSidebar });
    });
    this.actionMap.set("layout:modernSidebar", () => {
      LayoutPreferences.set({ modernSidebar: !LayoutPreferences.get().modernSidebar });
    });
    this.actionMap.set("layout:modernSidebarBlur", () => {
      LayoutPreferences.set({ modernSidebarBlur: !LayoutPreferences.get().modernSidebarBlur });
    });
    this.actionMap.set("layout:heroSection", () => {
      LayoutPreferences.set({ heroSectionEnabled: !LayoutPreferences.get().heroSectionEnabled });
    });
    this.actionMap.set("layout:heroCatalogs", async () => {
      const catalogSettings = model.homeCatalog || HomeCatalogStore.get();
      const addons = await addonRepository.getInstalledAddons().catch(() => []);
      const catalogDetails = new Map();
      addons.forEach((addon) => {
        (addon.catalogs || []).forEach((catalog) => {
          const key = buildCatalogOrderKey(addon.id, catalog.apiType, catalog.id);
          const catalogName = String(catalog.name || "").trim();
          const addonName = String(addon.displayName || addon.name || "").trim();
          if (catalogName) {
            catalogDetails.set(key, {
              label: catalogName,
              typeLabel: catalogMediaTypeLabel(catalog.apiType),
              addonName
            });
          }
        });
      });
      const collectionKeys = new Set(CollectionsStore.get().map(buildCollectionHomeKey));
      // The saved order only ever grows -- ensureOrderKeys adds what Home finds
      // and never removes what it stops finding -- so a profile keeps the
      // catalogs of every add-on it has ever had. Offering those here listed
      // raw keys belonging to add-ons this profile does not have. Only what is
      // installed now is offered; the stored order is left alone, because it is
      // what puts the rows back in place if the add-on returns.
      const knownKeys = catalogDetails.size ? catalogDetails : null;
      const options = (catalogSettings.order || [])
        .filter((key) => !catalogSettings.disabled?.includes(key))
        .filter((key) => !knownKeys || knownKeys.has(key) || collectionKeys.has(key))
        .filter(
          (key) =>
            !isDesktopBrowser ||
            (!collectionKeys.has(key) && !String(key).startsWith("collection_"))
        )
        .map((key) => {
          if (!isDesktopBrowser) {
            return {
              id: key,
              label: catalogSettings.customTitles?.[key] || key.split("::").pop() || key
            };
          }
          const details = catalogDetails.get(key);
          const label = catalogSettings.customTitles?.[key] || details?.label || key;
          const secondary = [details?.typeLabel, details?.addonName].filter(Boolean).join(" · ");
          return {
            id: key,
            label,
            secondary
          };
        });
      this.openMultiChoiceDialog({
        title: t("layout_hero_catalog", {}, "Hero catalogs"),
        options,
        selectedIds: model.layout.heroCatalogKeys || [],
        returnFocusKey: "layout:heroCatalogs",
        onToggle: (selectedIds) => LayoutPreferences.set({ heroCatalogKeys: selectedIds }),
        dialogClassName: isDesktopBrowser ? "settings-hero-catalog-dialog" : "",
        optionRenderer: isDesktopBrowser ? "hero-catalog" : "multi"
      });
    });
    this.actionMap.set("layout:searchDiscover", () => {
      const options = [
        { id: "in_search", labelKey: "layout_discover_location_in_search" },
        ...(!isDesktopBrowser
          ? [{ id: "in_sidebar", labelKey: "layout_discover_location_in_sidebar" }]
          : []),
        { id: "off", labelKey: "common_off" }
      ];
      this.openOptionDialog({
        title: t("layout_discover_location_dialog_title", {}, "Discover location"),
        options,
        selectedId: model.layout.discoverLocation || "in_search",
        returnFocusKey: "layout:searchDiscover",
        onSelect: (option) => LayoutPreferences.set({ discoverLocation: option.id })
      });
    });
    this.actionMap.set("layout:classicFocusGradient", () =>
      LayoutPreferences.set({
        classicFocusGradientEnabled: !LayoutPreferences.get().classicFocusGradientEnabled
      })
    );
    this.actionMap.set("layout:showFullReleaseDate", () =>
      LayoutPreferences.set({ showFullReleaseDate: !LayoutPreferences.get().showFullReleaseDate })
    );
    this.actionMap.set("layout:detail:preferExternalMeta", () =>
      LayoutPreferences.set({
        preferExternalMetaAddonDetail: !LayoutPreferences.get().preferExternalMetaAddonDetail
      })
    );
    this.actionMap.set("layout:continueWatchingCardStyle", () =>
      this.openOptionDialog({
        title: t("layout_cw_card_style", {}, "Continue Watching card style"),
        options: ["card", "wide", "poster"].map((id) => ({
          id,
          labelKey: `layout_cw_card_style_${id}`
        })),
        selectedId: model.layout.continueWatchingCardStyle || "card",
        returnFocusKey: "layout:continueWatchingCardStyle",
        onSelect: (option) => LayoutPreferences.set({ continueWatchingCardStyle: option.id })
      })
    );
    const openNumberSetting = (focusKey, titleKey, field, values, fallback) =>
      this.actionMap.set(focusKey, () =>
        this.openOptionDialog({
          title: t(titleKey, {}, titleKey),
          options: values.map((value) => ({ id: String(value), label: String(value) })),
          selectedId: String(model.layout[field] ?? fallback),
          returnFocusKey: focusKey,
          onSelect: (option) => LayoutPreferences.set({ [field]: Number(option.id) })
        })
      );
    openNumberSetting(
      "layout:posterWidth",
      "layout_card_width",
      "posterCardWidthDp",
      [96, 108, 116, 126, 136, 146, 156, 168],
      126
    );
    openNumberSetting(
      "layout:posterRadius",
      "layout_card_radius",
      "posterCardCornerRadiusDp",
      [0, 4, 8, 12, 16, 20, 24],
      12
    );
    openNumberSetting(
      "layout:cardDepthEdge",
      "settings_card_depth_edge_value",
      "cardDepthEdgeStrength",
      [0, 10, 20, 28, 40, 60, 80, 100],
      28
    );
    openNumberSetting(
      "layout:cardDepthSheen",
      "settings_card_depth_sheen_value",
      "cardDepthSheenStrength",
      [0, 10, 20, 40, 60, 80, 100],
      10
    );
    openNumberSetting(
      "layout:cardDepthCoverage",
      "settings_card_depth_coverage_value",
      "cardDepthEdgeCoverage",
      [0, 25, 50, 75, 100],
      0
    );
    [
      "Enabled",
      "PostersEnabled",
      "ContinueWatchingEnabled",
      "EpisodeCardsEnabled",
      "CastEnabled",
      "TrailersEnabled"
    ].forEach((suffix) => {
      const field = `cardDepth${suffix}`;
      this.actionMap.set(`layout:${field}`, () =>
        LayoutPreferences.set({ [field]: !LayoutPreferences.get()[field] })
      );
    });
    this.actionMap.set("layout:hideUnreleased", () => {
      LayoutPreferences.set({
        hideUnreleasedContent: !LayoutPreferences.get().hideUnreleasedContent
      });
    });
    this.actionMap.set("layout:hideCalendar", () => {
      LayoutPreferences.set({
        hideCalendar: !LayoutPreferences.get().hideCalendar
      });
    });
    this.actionMap.set("layout:useEpisodeThumbnailsInCw", () => {
      LayoutPreferences.set({
        useEpisodeThumbnailsInCw: !LayoutPreferences.get().useEpisodeThumbnailsInCw
      });
    });
    this.actionMap.set("layout:blurContinueWatchingNextUp", () => {
      LayoutPreferences.set({
        blurContinueWatchingNextUp: !LayoutPreferences.get().blurContinueWatchingNextUp
      });
    });
    this.actionMap.set("layout:nextUpFromFurthest", () => {
      LayoutPreferences.set({
        nextUpFromFurthestEpisode: !LayoutPreferences.get().nextUpFromFurthestEpisode
      });
    });
    this.actionMap.set("layout:showUnairedNextUp", () => {
      LayoutPreferences.set({ showUnairedNextUp: !LayoutPreferences.get().showUnairedNextUp });
    });
    this.actionMap.set("layout:continueWatchingSortMode", () => {
      const options = [
        {
          id: "default",
          labelKey: "settings.layout.continueWatchingSort.default",
          label: "Default"
        },
        {
          id: "streaming_style",
          labelKey: "settings.layout.continueWatchingSort.streamingStyle",
          label: "Streaming Style"
        },
        {
          id: "split_upcoming",
          labelKey: "layout_cw_sort_split_upcoming",
          label: "Separate Upcoming Row"
        }
      ];
      this.openOptionDialog({
        title: t("settings.dialogs.continueWatchingSortMode", {}, "Continue Watching Sort"),
        options,
        selectedId: String(model.layout.continueWatchingSortMode || "default"),
        returnFocusKey: "layout:continueWatchingSortMode",
        onSelect: (option) => {
          LayoutPreferences.set({ continueWatchingSortMode: String(option.id || "default") });
        }
      });
    });
    this.actionMap.set("layout:posterLabels", () => {
      LayoutPreferences.set({ posterLabelsEnabled: !LayoutPreferences.get().posterLabelsEnabled });
    });
    this.actionMap.set("layout:addonName", () => {
      LayoutPreferences.set({
        catalogAddonNameEnabled: !LayoutPreferences.get().catalogAddonNameEnabled
      });
    });
    this.actionMap.set("layout:catalogType", () => {
      LayoutPreferences.set({
        catalogTypeSuffixEnabled: !LayoutPreferences.get().catalogTypeSuffixEnabled
      });
    });
    this.actionMap.set("layout:modernLandscapePosters", () => {
      LayoutPreferences.set({
        modernLandscapePostersEnabled: !LayoutPreferences.get().modernLandscapePostersEnabled
      });
    });
    this.actionMap.set("layout:modernHeroFullScreenBackdrop", () => {
      LayoutPreferences.set({
        modernHeroFullScreenBackdropEnabled:
          !LayoutPreferences.get().modernHeroFullScreenBackdropEnabled
      });
    });
    this.actionMap.set("layout:focusedPosterExpand", () => {
      LayoutPreferences.set({
        focusedPosterBackdropExpandEnabled:
          !LayoutPreferences.get().focusedPosterBackdropExpandEnabled
      });
    });
    this.actionMap.set("layout:focusedPosterExpandDelay", () => {
      const options = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((value) => ({
        id: String(value),
        label: `${value}s`
      }));
      this.openOptionDialog({
        title: t("settings.dialogs.backdropExpandDelay"),
        options,
        selectedId: String(model.layout.focusedPosterBackdropExpandDelaySeconds ?? 3),
        returnFocusKey: "layout:focusedPosterExpandDelay",
        onSelect: (option) => {
          LayoutPreferences.set({
            focusedPosterBackdropExpandDelaySeconds: Number(option.id || 0) || 0
          });
        }
      });
    });
    this.actionMap.set("layout:focusedPosterTrailer", () => {
      LayoutPreferences.set({
        focusedPosterBackdropTrailerEnabled:
          !LayoutPreferences.get().focusedPosterBackdropTrailerEnabled
      });
    });
    this.actionMap.set("layout:focusedPosterTrailerMuted", () => {
      LayoutPreferences.set({
        focusedPosterBackdropTrailerMuted:
          !LayoutPreferences.get().focusedPosterBackdropTrailerMuted
      });
    });
    this.actionMap.set("layout:focusedPosterTrailerTarget", () => {
      const options = [
        { id: "hero_media", labelKey: "settings.layout.trailerTargets.heroMedia" },
        { id: "expanded_card", labelKey: "settings.layout.trailerTargets.expandedCard" }
      ];
      this.openOptionDialog({
        title: t("settings.dialogs.modernTrailerPlaybackLocation"),
        options,
        selectedId: String(model.layout.focusedPosterBackdropTrailerPlaybackTarget || "hero_media"),
        returnFocusKey: "layout:focusedPosterTrailerTarget",
        onSelect: (option) => {
          LayoutPreferences.set({
            focusedPosterBackdropTrailerPlaybackTarget: String(option.id || "hero_media")
          });
        }
      });
    });
    this.actionMap.set("layout:detail:trailerButton", () => {
      LayoutPreferences.set({
        detailPageTrailerButtonEnabled: !LayoutPreferences.get().detailPageTrailerButtonEnabled
      });
    });
    this.actionMap.set("layout:detail:blurUnwatched", () => {
      LayoutPreferences.set({
        blurUnwatchedEpisodes: !LayoutPreferences.get().blurUnwatchedEpisodes
      });
    });

    const selectedLayout = String(model.layout.homeLayout || "").toLowerCase();
    const isModernLayout = selectedLayout === "modern";
    const isModernLandscape = isModernLayout && Boolean(model.layout.modernLandscapePostersEnabled);
    const cardExpansionEnabled = Boolean(model.layout.focusedPosterBackdropExpandEnabled);
    const showAutoplayRow = cardExpansionEnabled || isModernLandscape;
    const continueWatchingSortMode = String(model.layout.continueWatchingSortMode || "default");
    const continueWatchingSortLabel =
      continueWatchingSortMode === "split_upcoming"
        ? t("layout_cw_sort_split_upcoming", {}, "Separate Upcoming Row")
        : continueWatchingSortMode === "streaming_style"
          ? t("settings.layout.continueWatchingSort.streamingStyle", {}, "Streaming Style")
          : t("settings.layout.continueWatchingSort.default", {}, "Default");

    const deviceClass = String(globalThis?.document?.documentElement?.dataset?.device || "");
    const wideDevice = deviceClass === "desktop";
    // Phones leave the persistent Sidebar out; tablets may use it as well.
    const allowSidebarNavigation = deviceClass !== "phone";
    const selectedNavStyle = resolveBrowserNavigationStyle(model.layout);
    const navStyleOptions = wideDevice
      ? BROWSER_NAV_STYLE_OPTIONS.filter((option) => option.id !== "bottom")
      : BROWSER_NAV_STYLE_OPTIONS.filter(
          (option) => option.id !== "sidepanel" || allowSidebarNavigation
        );
    // Browser only: the television has its own navigation and none of these
    // four describe it.
    const selectedCardOrientation = normalizeCatalogCardOrientation(
      model.layout.catalogCardOrientation
    );
    // Boxed like the other groups inside a section, so it reads as one of
    // them rather than as loose cards sitting on the section body.
    const cardOrientationBody = isDesktopBrowser
      ? `
        <div class="settings-group-card settings-subsection-card">
          <div class="settings-stack">
            <div class="settings-group-heading settings-inline-group-heading">
              <div class="settings-group-title">${escapeHtml(t("settings_card_orientation_title", {}, "Poster orientation"))}</div>
              <div class="settings-group-subtitle">${escapeHtml(t("settings_card_orientation_subtitle", {}, "Which way round catalog cards are drawn. Following the addon uses the shape each catalog asks for."))}</div>
            </div>
            <div class="settings-layout-grid settings-nav-placement-grid">
              ${CARD_ORIENTATION_OPTIONS.map((option) =>
                this.renderCardOrientationCard(
                  option,
                  selectedCardOrientation === option.id,
                  `layout:cardOrientation:${option.id}`
                )
              ).join("")}
            </div>
          </div>
        </div>`
      : "";

    const selectedNavRailCorner = normalizeBrowserNavigationRailCorner(
      model.layout.browserNavigationRailCorner
    );
    const selectedNavSidebarSide = normalizeBrowserNavigationSidebarSide(
      model.layout.browserNavigationSidebarSide
    );
    // The floating side rail keeps its three trigger corners. The persistent
    // Sidebar style instead docks left or right and has no trigger to place.
    const navRailCornerBody =
      isDesktopBrowser && selectedNavStyle === "rail"
        ? `
        <div class="settings-group-card settings-subsection-card">
          <div class="settings-stack">
            <div class="settings-group-heading settings-inline-group-heading">
              <div class="settings-group-title">${escapeHtml(t("settings_nav_rail_corner_title", {}, "Rail corner"))}</div>
              <div class="settings-group-subtitle">${escapeHtml(t("settings_nav_rail_corner_subtitle", {}, "Where the button that opens the rail sits. Top left is left free for Back."))}</div>
            </div>
            <div class="settings-layout-grid settings-nav-placement-grid">
              ${BROWSER_NAV_RAIL_CORNER_OPTIONS.map((option) =>
                this.renderNavPlacementCard(
                  option,
                  selectedNavRailCorner === option.id,
                  `layout:navRailCorner:${option.id}`,
                  renderNavPlacementPreviewMarkup("sidebar", option.id)
                )
              ).join("")}
            </div>
          </div>
        </div>`
        : "";

    const navSidebarSideBody =
      isDesktopBrowser && allowSidebarNavigation && selectedNavStyle === "sidepanel"
        ? `
        <div class="settings-group-card settings-subsection-card">
          <div class="settings-stack">
            <div class="settings-group-heading settings-inline-group-heading">
              <div class="settings-group-title">${escapeHtml(t("settings_nav_sidepanel_side_title", {}, "Sidebar position"))}</div>
              <div class="settings-group-subtitle">${escapeHtml(t("settings_nav_sidepanel_side_subtitle", {}, "Which side the sidebar sits on. It expands when you hover it and collapses to icons when the pointer leaves it."))}</div>
            </div>
            <div class="settings-layout-grid settings-nav-placement-grid">
              ${BROWSER_NAV_SIDEPANEL_SIDE_OPTIONS.map((option) =>
                this.renderNavPlacementCard(
                  option,
                  selectedNavSidebarSide === option.id,
                  `layout:navSidebarSide:${option.id}`,
                  renderNavPlacementPreviewMarkup("sidepanel", option.id)
                )
              ).join("")}
            </div>
          </div>
        </div>`
        : "";

    const navStyleBody = isDesktopBrowser
      ? `
        <div class="settings-stack">
          <div class="settings-layout-grid settings-nav-placement-grid">
            ${navStyleOptions
              .map((option) =>
                this.renderNavPlacementCard(
                  option,
                  selectedNavStyle === option.id,
                  `layout:navStyle:${option.id}`,
                  option.id === "rail"
                    ? renderNavPlacementPreviewMarkup("sidebar", selectedNavRailCorner)
                    : option.id === "sidepanel"
                      ? renderNavPlacementPreviewMarkup("sidepanel", selectedNavSidebarSide)
                      : renderNavPlacementPreviewMarkup(option.id)
                )
              )
              .join("")}
          </div>
          ${navRailCornerBody}
          ${navSidebarSideBody}
        </div>`
      : "";

    const homeLayoutBody = `
      <div class="settings-stack">
        <div class="settings-layout-grid">
          ${HOME_LAYOUT_OPTIONS.map((option) =>
            this.renderLayoutCard(
              option,
              selectedLayout === option.id,
              `layout:layout:${option.id}`
            )
          ).join("")}
        </div>
        ${
          isModernLayout
            ? this.renderToggleRow({
                focusKey: "layout:modernLandscapePosters",
                title: t("settings.layout.landscapePosters.title"),
                subtitle: t("settings.layout.landscapePosters.subtitle"),
                checked: Boolean(model.layout.modernLandscapePostersEnabled)
              })
            : ""
        }
        ${
          isModernLayout
            ? this.renderToggleRow({
                focusKey: "layout:modernHeroFullScreenBackdrop",
                title: t("settings.layout.fullscreenHeroBackdrop.title"),
                subtitle: t("settings.layout.fullscreenHeroBackdrop.subtitle"),
                checked: Boolean(model.layout.modernHeroFullScreenBackdropEnabled)
              })
            : ""
        }
      </div>
    `;

    if (model.experience?.mode === "ESSENTIAL" && !isDesktopBrowser) {
      return `
        ${this.renderSectionHeader({
          ...SECTION_META.find((item) => item.id === "layout"),
          subtitleKey: "layout_selection_subtitle"
        })}
        <div class="settings-group-card"><div class="settings-stack">
          ${homeLayoutBody}
          ${
            selectedLayout === "classic"
              ? this.renderToggleRow({
                  focusKey: "layout:classicFocusGradient",
                  title: t("layout_classic_focus_gradient", {}, "Classic focus gradient"),
                  subtitle: t(
                    "layout_classic_focus_gradient_sub",
                    {},
                    "Show the focus gradient in Classic layout."
                  ),
                  checked: Boolean(model.layout.classicFocusGradientEnabled)
                })
              : ""
          }
          ${
            !isModernLayout && model.layout.heroSectionEnabled
              ? this.renderActionRow({
                  focusKey: "layout:heroCatalogs",
                  title: t("layout_hero_catalog", {}, "Hero catalogs"),
                  subtitle: t(
                    "layout_hero_catalog_sub",
                    {},
                    "Choose catalogs used by the Hero section."
                  ),
                  value: String(model.layout.heroCatalogKeys?.length || 0)
                })
              : ""
          }
        </div></div>`;
    }

    const homeContentBody = `
      <div class="settings-stack">
        ${
          !isDesktopBrowser && !model.layout.modernSidebar
            ? this.renderToggleRow({
                focusKey: "layout:collapseSidebar",
                title: t("settings.layout.collapseSidebar.title"),
                subtitle: t("settings.layout.collapseSidebar.subtitle"),
                checked: Boolean(model.layout.collapseSidebar)
              })
            : ""
        }
        ${
          !isDesktopBrowser
            ? this.renderToggleRow({
                focusKey: "layout:modernSidebar",
                title: t("settings.layout.modernSidebar.title"),
                subtitle: t("settings.layout.modernSidebar.subtitle"),
                checked: Boolean(model.layout.modernSidebar)
              })
            : ""
        }
        ${
          !isDesktopBrowser && model.layout.modernSidebar && isModernSidebarBlurAvailable()
            ? this.renderToggleRow({
                focusKey: "layout:modernSidebarBlur",
                title: t("settings.layout.modernSidebarBlur.title"),
                subtitle: t("settings.layout.modernSidebarBlur.subtitle"),
                checked: Boolean(model.layout.modernSidebarBlur)
              })
            : ""
        }
        ${this.renderToggleRow({
          focusKey: "layout:heroSection",
          title: t("settings.layout.heroSection.title"),
          subtitle: t("settings.layout.heroSection.subtitle"),
          checked: Boolean(model.layout.heroSectionEnabled)
        })}
        ${model.layout.heroSectionEnabled ? this.renderActionRow({ focusKey: "layout:heroCatalogs", title: t("layout_hero_catalog", {}, "Hero catalogs"), subtitle: t("layout_hero_catalog_sub", {}, "Choose catalogs used by the Hero section"), value: model.layout.heroCatalogKeys?.length ? String(model.layout.heroCatalogKeys.length) : t("common_all", {}, "All") }) : ""}
        ${this.renderActionRow({
          focusKey: "layout:searchDiscover",
          title: t("layout_discover_location_action", {}, "Discover location"),
          subtitle: t("settings.layout.searchDiscover.subtitle"),
          value:
            model.layout.discoverLocation === "in_sidebar"
              ? t("layout_discover_location_in_sidebar")
              : model.layout.discoverLocation === "off"
                ? t("common.off", {}, "Off")
                : t("layout_discover_location_in_search")
        })}
        ${
          !isDesktopBrowser && !isModernLayout
            ? this.renderToggleRow({
                focusKey: "layout:classicFocusGradient",
                title: t("layout_classic_focus_gradient"),
                subtitle: t("layout_classic_focus_gradient_sub"),
                checked: Boolean(model.layout.classicFocusGradientEnabled)
              })
            : ""
        }
        ${
          !isDesktopBrowser && !isModernLayout
            ? this.renderToggleRow({
                focusKey: "layout:posterLabels",
                title: t("settings.layout.posterLabels.title"),
                subtitle: t("settings.layout.posterLabels.subtitle"),
                checked: Boolean(model.layout.posterLabelsEnabled)
              })
            : ""
        }
        ${
          !isDesktopBrowser && !isModernLayout
            ? this.renderToggleRow({
                focusKey: "layout:addonName",
                title: t("settings.layout.addonName.title"),
                subtitle: t("settings.layout.addonName.subtitle"),
                checked: Boolean(model.layout.catalogAddonNameEnabled)
              })
            : ""
        }
        ${this.renderToggleRow({
          focusKey: "layout:catalogType",
          title: t("settings.layout.catalogType.title"),
          subtitle: t("settings.layout.catalogType.subtitle"),
          checked: Boolean(model.layout.catalogTypeSuffixEnabled)
        })}
        ${this.renderToggleRow({
          focusKey: "layout:hideUnreleased",
          title: t("settings.layout.hideUnreleased.title"),
          subtitle: t("settings.layout.hideUnreleased.subtitle"),
          checked: Boolean(model.layout.hideUnreleasedContent)
        })}
        ${this.renderToggleRow({
          focusKey: "layout:hideCalendar",
          title: t("layout_hide_calendar", {}, "Hide Calendar"),
          subtitle: t("layout_hide_calendar_sub", {}, "Hide the Calendar button in Library Saved."),
          checked: Boolean(model.layout.hideCalendar)
        })}
        ${
          isDesktopBrowser
            ? this.renderCollapsibleRow({
                focusKey: "layout:toggle:homeCatalogs",
                title: "Catalogs & Collections",
                subtitle: "Reorder Home catalog and collection rows.",
                expanded: Boolean(expanded.homeCatalogs),
                bodyHtml: expanded.homeCatalogs
                  ? this.desktopHomeCatalogManager?.render() || ""
                  : "",
                classes: "settings-collapsible-home-catalogs"
              })
            : ""
        }
      </div>
    `;

    const episodeThumbnailsApply =
      String(model.layout.continueWatchingCardStyle || "card") !== "poster";
    const continueWatchingBody = `
      <div class="settings-stack">
        ${
          !isDesktopBrowser
            ? this.renderActionRow({
                focusKey: "layout:continueWatchingCardStyle",
                title: t("layout_cw_card_style", {}, "Card style"),
                subtitle: t(
                  "layout_section_continue_watching_desc",
                  {},
                  "Choose the Continue Watching card shape"
                ),
                value: t(
                  `layout_cw_card_style_${model.layout.continueWatchingCardStyle || "card"}`,
                  {},
                  model.layout.continueWatchingCardStyle || "card"
                )
              })
            : ""
        }
        ${this.renderToggleRow({
          focusKey: "layout:useEpisodeThumbnailsInCw",
          title: t(
            episodeThumbnailsApply
              ? "settings.layout.useEpisodeThumbnailsInCw.title"
              : "layout_use_episode_thumbnails_calendar",
            {},
            episodeThumbnailsApply ? "Use Episode Thumbnails" : "Use Episode Thumbnails in Calendar"
          ),
          subtitle: t(
            episodeThumbnailsApply
              ? "settings.layout.useEpisodeThumbnailsInCw.subtitle"
              : "layout_use_episode_thumbnails_calendar_sub",
            {},
            episodeThumbnailsApply
              ? "Show episode artwork in Continue Watching cards."
              : "Poster cards do not show episode thumbnails, so this applies only to the episode calendar. When disabled, uses backdrop."
          ),
          checked: model.layout.useEpisodeThumbnailsInCw !== false
        })}
        ${
          model.layout.useEpisodeThumbnailsInCw !== false
            ? this.renderToggleRow({
                focusKey: "layout:blurContinueWatchingNextUp",
                title: t(
                  episodeThumbnailsApply
                    ? "settings.layout.blurContinueWatchingNextUp.title"
                    : "layout_blur_calendar",
                  {},
                  episodeThumbnailsApply ? "Blur Next Up Artwork" : "Blur Unwatched in Calendar"
                ),
                subtitle: t(
                  episodeThumbnailsApply
                    ? "settings.layout.blurContinueWatchingNextUp.subtitle"
                    : "layout_blur_calendar_sub",
                  {},
                  episodeThumbnailsApply
                    ? "Blur upcoming episode artwork in Continue Watching."
                    : "Poster cards do not show episode thumbnails, so this applies only to the episode calendar."
                ),
                checked: Boolean(model.layout.blurContinueWatchingNextUp)
              })
            : ""
        }
        ${this.renderToggleRow({
          focusKey: "layout:nextUpFromFurthest",
          title: t("settings.layout.nextUpFromFurthest.title", {}, "Up Next From Furthest Episode"),
          subtitle: t(
            "settings.layout.nextUpFromFurthest.subtitle",
            {},
            "Use the highest watched episode as the seed for the next episode."
          ),
          checked: model.layout.nextUpFromFurthestEpisode !== false
        })}
        ${this.renderToggleRow({
          focusKey: "layout:showUnairedNextUp",
          title: t("settings.layout.showUnairedNextUp.title", {}, "Show Unaired Next Up Episodes"),
          subtitle: t(
            "settings.layout.showUnairedNextUp.subtitle",
            {},
            "Allow upcoming episodes to appear in Continue Watching."
          ),
          checked: model.layout.showUnairedNextUp !== false
        })}
        ${this.renderActionRow({
          focusKey: "layout:continueWatchingSortMode",
          title: t("settings.layout.continueWatchingSort.title", {}, "Sort Order"),
          subtitle: t(
            "settings.layout.continueWatchingSort.subtitle",
            {},
            isDesktopBrowser
              ? "Choose how Continue Watching is ordered."
              : "Choose the same Continue Watching ordering used on Android TV."
          ),
          value: continueWatchingSortLabel
        })}
      </div>
    `;

    const detailPageBody = `
      <div class="settings-stack">
        ${this.renderToggleRow({
          focusKey: "layout:detail:blurUnwatched",
          title: t("settings.layout.blurUnwatched.title"),
          subtitle: t("settings.layout.blurUnwatched.subtitle"),
          checked: Boolean(model.layout.blurUnwatchedEpisodes)
        })}
        ${this.renderToggleRow({
          focusKey: "layout:detail:trailerButton",
          title: t("settings.layout.showTrailerButton.title"),
          subtitle: t("settings.layout.showTrailerButton.subtitle"),
          checked: Boolean(model.layout.detailPageTrailerButtonEnabled)
        })}
        ${this.renderToggleRow({
          focusKey: "layout:detail:preferExternalMeta",
          title: t("settings.layout.preferExternalMeta.title"),
          subtitle: t("settings.layout.preferExternalMeta.subtitle"),
          checked: model.layout.preferExternalMetaAddonDetail !== false
        })}
        ${this.renderToggleRow({ focusKey: "layout:showFullReleaseDate", title: t("layout_show_full_release_date"), subtitle: t("layout_show_full_release_date_sub"), checked: model.layout.showFullReleaseDate !== false })}
      </div>
    `;

    const focusedPosterBody = `
      <div class="settings-stack">
        ${
          !isModernLandscape
            ? this.renderToggleRow({
                focusKey: "layout:focusedPosterExpand",
                title: t("settings.layout.focusedPosterExpand.title"),
                subtitle: t("settings.layout.focusedPosterExpand.subtitle"),
                checked: Boolean(model.layout.focusedPosterBackdropExpandEnabled)
              })
            : ""
        }
        ${
          !isModernLandscape && Boolean(model.layout.focusedPosterBackdropExpandEnabled)
            ? this.renderActionRow({
                focusKey: "layout:focusedPosterExpandDelay",
                title: t("settings.layout.focusedPosterExpandDelay.title"),
                subtitle: t("settings.layout.focusedPosterExpandDelay.subtitle"),
                value: `${Number(model.layout.focusedPosterBackdropExpandDelaySeconds ?? 3)}s`
              })
            : ""
        }
        ${
          showAutoplayRow
            ? this.renderToggleRow({
                focusKey: "layout:focusedPosterTrailer",
                title: isModernLayout
                  ? t("settings.layout.autoplayTrailer.title")
                  : t("settings.layout.autoplayTrailerExpandedCard.title"),
                subtitle: isModernLayout
                  ? t("settings.layout.autoplayTrailer.subtitle")
                  : t("settings.layout.autoplayTrailerExpandedCard.subtitle"),
                checked: Boolean(model.layout.focusedPosterBackdropTrailerEnabled)
              })
            : ""
        }
        ${
          showAutoplayRow && Boolean(model.layout.focusedPosterBackdropTrailerEnabled)
            ? this.renderToggleRow({
                focusKey: "layout:focusedPosterTrailerMuted",
                title: isModernLayout
                  ? t("settings.layout.trailerMuted.title")
                  : t("settings.layout.trailerMutedExpandedCard.title"),
                subtitle: isModernLayout
                  ? t("settings.layout.trailerMuted.subtitle")
                  : t("settings.layout.trailerMutedExpandedCard.subtitle"),
                checked: Boolean(model.layout.focusedPosterBackdropTrailerMuted)
              })
            : ""
        }
        ${
          isModernLayout &&
          showAutoplayRow &&
          Boolean(model.layout.focusedPosterBackdropTrailerEnabled)
            ? this.renderActionRow({
                focusKey: "layout:focusedPosterTrailerTarget",
                title: t("settings.layout.trailerTarget.title"),
                subtitle: t("settings.layout.trailerTarget.subtitle"),
                value:
                  String(
                    model.layout.focusedPosterBackdropTrailerPlaybackTarget || "hero_media"
                  ) === "expanded_card"
                    ? t("settings.layout.trailerTargets.expandedCard")
                    : t("settings.layout.trailerTargets.heroMedia")
              })
            : ""
        }
      </div>
    `;

    const cardAppearanceBody = `
      <div class="settings-stack">
        ${cardOrientationBody}
        ${
          !isDesktopBrowser
            ? this.renderActionRow({
                focusKey: "layout:posterWidth",
                title: t("layout_card_width", {}, "Card width"),
                subtitle: t("layout_section_card_style_desc", {}, "Adjust poster card width"),
                value: String(model.layout.posterCardWidthDp)
              })
            : ""
        }
        ${
          !isDesktopBrowser
            ? this.renderActionRow({
                focusKey: "layout:posterRadius",
                title: t("layout_card_radius", {}, "Card corner radius"),
                subtitle: t(
                  "layout_section_card_style_desc",
                  {},
                  "Adjust poster card corner radius"
                ),
                value: String(model.layout.posterCardCornerRadiusDp)
              })
            : ""
        }
        ${this.renderToggleRow({ focusKey: "layout:cardDepthEnabled", title: t("settings_card_depth_enabled", {}, "Enable depth effect"), subtitle: t("settings_card_depth_description", {}, "Add edge light and sheen to image cards"), checked: Boolean(model.layout.cardDepthEnabled) })}
        ${
          model.layout.cardDepthEnabled
            ? `
          ${
            isDesktopBrowser
              ? Object.keys(LAYOUT_DEPTH_FIELDS)
                  .map((field) => this.renderLayoutRange(field, model.layout))
                  .join("")
              : `
          ${this.renderActionRow({ focusKey: "layout:cardDepthEdge", title: t("settings_card_depth_edge_value", {}, "Edge glow"), value: `${model.layout.cardDepthEdgeStrength}%` })}
          ${this.renderActionRow({ focusKey: "layout:cardDepthSheen", title: t("settings_card_depth_sheen_value", {}, "Sheen"), value: `${model.layout.cardDepthSheenStrength}%` })}
          ${this.renderActionRow({ focusKey: "layout:cardDepthCoverage", title: t("settings_card_depth_coverage_value", {}, "Edge coverage"), value: `${model.layout.cardDepthEdgeCoverage}%` })}
          `
          }
          ${[
            ["PostersEnabled", "settings_card_depth_surface_posters"],
            ["ContinueWatchingEnabled", "settings_card_depth_surface_continue_watching"],
            ["EpisodeCardsEnabled", "settings_card_depth_surface_episodes"],
            ["CastEnabled", "settings_card_depth_surface_cast"],
            ["TrailersEnabled", "settings_card_depth_surface_trailers"]
          ]
            .map(([suffix, key]) =>
              this.renderToggleRow({
                focusKey: `layout:cardDepth${suffix}`,
                title: t(key, {}, key),
                checked: model.layout[`cardDepth${suffix}`] !== false
              })
            )
            .join("")}
        `
            : ""
        }
      </div>`;

    const desktopLayoutGroups = isDesktopBrowser
      ? this.renderBrowserLayoutSections(model, {
          navStyle: navStyleBody,
          homeContent: homeContentBody,
          continueWatching: continueWatchingBody,
          detailPage: detailPageBody,
          cardAppearance: cardAppearanceBody
        })
      : "";

    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "layout"))}
      ${
        isDesktopBrowser
          ? desktopLayoutGroups
          : `<div class="settings-group-card settings-group-card-fill">
        <div class="settings-stack">
          ${this.renderCollapsibleRow({
            focusKey: "layout:toggle:homeLayout",
            title: t("settings.layout.groups.homeLayout.title"),
            subtitle: t("settings.layout.groups.homeLayout.subtitle"),
            expanded: Boolean(expanded.homeLayout),
            bodyHtml: homeLayoutBody
          })}
          ${this.renderCollapsibleRow({
            focusKey: "layout:toggle:homeContent",
            title: t("settings.layout.groups.homeContent.title"),
            subtitle: t("settings.layout.groups.homeContent.subtitle"),
            expanded: Boolean(expanded.homeContent),
            bodyHtml: homeContentBody
          })}
          ${this.renderCollapsibleRow({
            focusKey: "layout:toggle:continueWatching",
            title: t("settings.layout.groups.continueWatching.title", {}, "Continue Watching"),
            subtitle: t(
              "settings.layout.groups.continueWatching.subtitle",
              {},
              "Configure next episodes and ordering"
            ),
            expanded: Boolean(expanded.continueWatching),
            bodyHtml: continueWatchingBody
          })}
          ${this.renderCollapsibleRow({
            focusKey: "layout:toggle:detailPage",
            title: t("settings.layout.groups.detailPage.title"),
            subtitle: t("settings.layout.groups.detailPage.subtitle"),
            expanded: Boolean(expanded.detailPage),
            bodyHtml: detailPageBody
          })}
          ${this.renderCollapsibleRow({
            focusKey: "layout:toggle:focusedPoster",
            title: t("settings.layout.groups.focusedPoster.title"),
            subtitle: t("settings.layout.groups.focusedPoster.subtitle"),
            expanded: Boolean(expanded.focusedPoster),
            bodyHtml: focusedPosterBody
          })}
          ${this.renderCollapsibleRow({ focusKey: "layout:toggle:cardAppearance", title: t("settings_card_depth_title", {}, "Card appearance"), subtitle: t("settings_card_depth_description", {}, "Size, corners and depth surfaces"), expanded: Boolean(expanded.cardAppearance), bodyHtml: cardAppearanceBody })}
        </div>
      </div>`
      }
    `;
  },

  renderPluginsSection() {
    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "plugins"))}
      ${this.desktopPluginManager.render()}
    `;
  },

  async selectContentDiscoveryTopic(id) {
    const wide = this.usesSettingsPanels();
    const essential = ExperienceModeStore.isEssential();
    if (!visibleContentDiscoveryTopics(essential).includes(id)) return;
    const current = activeContentDiscoveryTopic(this.contentDiscoveryTopic, { wide, essential });
    this.contentDiscoveryTopic = !wide && current === id ? null : id;
    if (this.contentDiscoveryTopic) {
      this.contentDiscoveryLoaded ||= new Set();
      const refresh = !this.contentDiscoveryLoaded.has(id);
      this.contentDiscoveryLoaded.add(id);
      await this.contentDiscoveryManager(id)?.load({ refresh });
    }
  },

  onRouteRevealed() {
    // Back from the collection editor reveals an already-mounted Settings page.
    // Refresh its local manager view without reloading addons or changing routes.
    if (
      !Platform.isBrowser() ||
      this.container?.id !== Router.getCurrent?.() ||
      this.presentedSectionId !== "contentDiscovery"
    )
      return;
    void this.render({ refreshModel: false });
  },

  contentDiscoveryManager(id) {
    return id === "addons"
      ? this.desktopAddonManager
      : id === "plugins"
        ? this.desktopPluginManager
        : id === "collections"
          ? this.desktopCollectionManager
          : null;
  },

  renderBrowserContentDiscovery() {
    const wide = this.usesSettingsPanels();
    const topics = visibleContentDiscoveryTopics(ExperienceModeStore.isEssential());
    const active = activeContentDiscoveryTopic(this.contentDiscoveryTopic, {
      wide,
      essential: ExperienceModeStore.isEssential()
    });
    this.contentDiscoveryActiveTopic = active;
    this.desktopAddonExpanded = active === "addons";
    this.desktopPluginExpanded = active === "plugins";
    this.desktopCollectionExpanded = active === "collections";
    this.contentDiscoveryContentId ||= `settings-discovery-${++settingsPlaybackContentSequence}`;
    const prefix = this.contentDiscoveryContentId;
    const titles = {
      addons: t("addon_title", {}, "Addons"),
      plugins: t("plugin_title", {}, "Plugins"),
      collections: t("settings_discovery_collections", {}, "Collections"),
      mediaConnections: t("media_connections_title", {}, "Servers")
    };
    const icons = {
      addons: "view_module",
      plugins: "extension",
      collections: "folder",
      mediaConnections: "dns"
    };
    const { servers, seerr } = MediaConnectionsStore.get();
    const counts = Object.fromEntries(
      topics.map((id) => [
        id,
        id === "mediaConnections"
          ? servers.length + Number(Boolean(seerr))
          : this.contentDiscoveryManager(id)?.count || 0
      ])
    );
    const summary = (id) =>
      t(
        `settings_discovery_count_${id}${counts[id] === 1 && id !== "addons" ? "_one" : ""}`,
        { count: counts[id] },
        "{{count}}"
      );
    const tabs = topics
      .map((id) => {
        const key = `contentDiscovery:tab:${id}`;
        this.actionMap.set(key, () => this.selectContentDiscoveryTopic(id));
        return `<button type="button" role="tab" id="${prefix}-tab-${id}" aria-controls="${prefix}-body-${id}" aria-selected="${active === id}" tabindex="${active === id ? 0 : -1}" class="settings-discovery-tab settings-content-focusable focusable" data-zone="content" data-role="section-toggle" ${this.registerAction(key, this.actionMap.get(key))}>${escapeHtml(titles[id])}<span class="settings-discovery-count">${counts[id]}</span></button>`;
      })
      .join("");
    const panels = topics
      .map((id) => {
        const key = `contentDiscovery:${id}`;
        this.actionMap.set(key, () => this.selectContentDiscoveryTopic(id));
        const body =
          id === "mediaConnections"
            ? this.desktopMediaServersManager.render()
            : this.contentDiscoveryManager(id)?.render() || "";
        return `<section class="settings-discovery-topic${active === id ? " is-open" : ""}" data-discovery-topic="${id}">
        <button type="button" class="settings-discovery-heading settings-content-focusable focusable" id="${prefix}-heading-${id}" aria-controls="${prefix}-body-${id}" aria-expanded="${active === id}" data-zone="content" data-role="section-toggle" ${this.registerAction(key, this.actionMap.get(key))}>
          <span class="settings-discovery-icon material-icons" aria-hidden="true">${icons[id]}</span><span class="settings-discovery-copy"><span class="settings-discovery-title">${escapeHtml(titles[id])}</span><span class="settings-discovery-summary">${escapeHtml(summary(id))}</span></span><span class="settings-discovery-chevron" aria-hidden="true">${iconSvg(ROW_ICONS.expand, "settings-row-icon")}</span>
        </button>
        <div class="settings-discovery-body" id="${prefix}-body-${id}" role="${wide ? "tabpanel" : "region"}" aria-labelledby="${prefix}-${wide ? "tab" : "heading"}-${id}"${active === id ? "" : " hidden"}>${active === id ? body : ""}</div>
      </section>`;
      })
      .join("");
    return (
      this.renderSectionHeader(SECTION_META.find((item) => item.id === "contentDiscovery")) +
      `<div class="settings-discovery-content" data-discovery-layout="${wide ? "tabs" : "accordion"}"><div class="settings-discovery-tabs" role="tablist" aria-label="${escapeHtml(t("settings_discovery_topics", {}, "Content groups"))}">${tabs}</div>${panels}</div>`
    );
  },

  renderContentDiscoverySection() {
    if (Platform.isBrowser()) return this.renderBrowserContentDiscovery();
    this.actionMap.set("contentDiscovery:addons", () => Router.navigate("plugin"));
    this.actionMap.set("contentDiscovery:plugins", () => Router.navigate("plugins"));
    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "contentDiscovery"))}
      <div class="settings-group-card"><div class="settings-stack">
        ${this.renderActionRow({
          focusKey: "contentDiscovery:addons",
          title: t("addon_title", {}, "Addons"),
          subtitle: t(
            "settings.contentDiscovery.addonsSubtitle",
            {},
            "Manage add-ons, catalog order, and collections"
          ),
          leadingIcon: "grid_view"
        })}
        ${
          ExperienceModeStore.isEssential()
            ? ""
            : this.renderActionRow({
                focusKey: "contentDiscovery:plugins",
                title: t("plugin_title", {}, "Plugins"),
                subtitle: t(
                  "settings.contentDiscovery.pluginsSubtitle",
                  {},
                  "Manage repositories and stream providers"
                ),
                leadingIcon: "build"
              })
        }
      </div></div>`;
  },

  renderWatchPartySection() {
    const party = PartyRepository.getState().party;
    const self = party?.memberId || "";
    const host = Boolean(party && party.hostMemberId === self);
    const tab = this.watchPartyTab === "chat" ? "chat" : "party";
    this.watchPartyDraft = String(this.watchPartyDraft || "");
    if (this.watchPartySeenCount == null) {
      this.watchPartySeenCount = PartyRepository.getMessages().length;
    }
    if (this.watchPartyLastReadKey == null) {
      const existingMessages = PartyRepository.getMessages();
      const latest = existingMessages[existingMessages.length - 1];
      this.watchPartyLastReadKey = latest ? String(latest.id || latest.client_id || "") : null;
    }
    if (tab === "chat") this.watchPartyUnread = 0;
    const register = (key, handler) => {
      this.actionMap.set(key, handler);
      return this.registerAction(key, handler);
    };
    register("watchParty:tabParty", () => this.selectWatchPartyTab("party"));
    register("watchParty:tabChat", () => this.selectWatchPartyTab("chat"));
    register("watchParty:join", () => this.joinWatchParty());
    register("watchParty:copyCode", () => this.copyWatchParty("code"));
    register("watchParty:copyLink", () => this.copyWatchParty("link"));
    register("watchParty:chatSend", () => this.sendWatchPartyChat());
    register("watchParty:leave", async () => {
      await PartyRepository.leave();
      this.watchPartyTab = "party";
      await this.render({ refreshModel: false });
    });
    register("watchParty:end", async () => {
      const accepted = await openPartyConfirm({
        title: t("party_end_title", {}, "End the watch party?"),
        message: t("party_end_message", {}, "Everyone will be disconnected from the party."),
        confirmLabel: t("party_end", {}, "End for everyone"),
        danger: true
      });
      if (!accepted) return;
      await PartyRepository.end();
      this.watchPartyTab = "party";
      await this.render({ refreshModel: false });
    });
    register("watchParty:hostOnly", async () => {
      const current = PartyRepository.getState().party;
      await PartyRepository.setHostOnly(!current?.hostOnly);
      await this.render({ refreshModel: false });
    });
    register("watchParty:sharing", async () => {
      const current = PartyRepository.getState().party;
      PartyRepository.setSharing(!current?.sharing);
      await this.render({ refreshModel: false });
    });
    register("watchParty:open", () => {
      const current = PartyRepository.getState().party;
      if (!current) return;
      const playback = PartyRepository.getPlayback();
      const resumePositionMs = playback
        ? PartySync.expectedPositionMs(playback, Number(PartyRepository.nowMs?.() || Date.now()), 0)
        : 0;
      void openPartyMedia(current.media, PartyRepository.getSharedStream(), resumePositionMs);
    });
    for (const member of party?.members || []) {
      if (member.id === self) continue;
      this.actionMap.set(`watchParty:remove:${member.id}`, () =>
        this.removeWatchPartyMember(member)
      );
    }
    const sectionMeta = SECTION_META.find((item) => item.id === "watchParty");
    const header = this.renderSectionHeader(sectionMeta);
    const message = this.watchPartyMessage
      ? `<p class="settings-party-alert">${escapeHtml(this.watchPartyMessage)}</p>`
      : "";
    if (!party) {
      const slots = Array.from({ length: 6 }, (_, index) => {
        const value = this.watchPartyDraft[index] || "";
        return `<input class="settings-party-code-slot" data-watchparty-code-slot type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="1" aria-label="${escapeAttribute(`${t("party_code_label", {}, "Party code")} ${index + 1}`)}" value="${escapeAttribute(value)}" />`;
      }).join("");
      const profiles = Array.isArray(this.model?.profiles) ? this.model.profiles : [];
      const activeProfile = profiles.find(
        (item) => String(item?.id) === String(this.model?.activeProfileId)
      );
      const avatarUrl =
        String(activeProfile?.avatarUrl || "").trim() ||
        AvatarRepository.getAvatarImageUrl(activeProfile?.avatarId) ||
        "";
      const initial =
        String(activeProfile?.name || "?")
          .trim()
          .charAt(0)
          .toUpperCase() || "?";
      const avatar = avatarUrl
        ? `<img class="settings-party-join-avatar" src="${escapeAttribute(avatarUrl)}" alt="" loading="lazy" />`
        : `<span class="settings-party-join-avatar is-initial" aria-hidden="true">${escapeHtml(initial)}</span>`;
      return `${header}
        <div class="settings-party-join">
          <div class="settings-party-join-avatars" aria-hidden="true">
            ${avatar}
            <span class="settings-party-join-avatar is-empty">+</span>
            <span class="settings-party-join-avatar is-empty">+</span>
          </div>
          <h2 class="settings-party-join-title">${escapeHtml(t("party_join_title", {}, "Join a watch party"))}</h2>
          <p class="settings-party-join-hint">${escapeHtml(t("party_join_description", {}, "Enter the 6-character watch party code."))}</p>
          <div class="settings-party-code-slots" data-watchparty-code>${slots}</div>
          <button type="button" class="settings-party-join-button settings-content-focusable focusable" data-zone="content" data-watchparty-action="join" ${this.registerAction("watchParty:join", this.actionMap.get("watchParty:join"))}>${escapeHtml(t("party_join_action", {}, "Join"))}</button>
          ${message}
          <p class="settings-party-join-note">${escapeHtml(t("party_experimental", {}, "Watch parties are experimental and may not work as expected."))}</p>
          <p class="settings-party-join-note">${escapeHtml(t("party_settings_host_hint", {}, "To host, open a title in the player and choose More → Watch party."))}</p>
        </div>`;
    }
    const title = String(party.media?.title || party.media?.name || "").trim();
    const titleLogo = String(party.media?.logo || "").trim();
    const poster = String(party.media?.poster || "").trim();
    const season = Number(party.media?.season);
    const episode = Number(party.media?.episode);
    const episodeTitle = String(party.media?.episode_title || "").trim();
    const synopsis = String(party.media?.description || "").trim();
    const hasEpisode =
      Number.isFinite(season) && season > 0 && Number.isFinite(episode) && episode > 0;
    const episodeLabel = hasEpisode
      ? `S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`
      : "";
    const playback = PartyRepository.getPlayback();
    const durationMs = this.watchPartyDurationMs(party, playback);
    const positionMs = playback
      ? PartySync.expectedPositionMs(playback, Number(PartyRepository.nowMs?.() || Date.now()), 0)
      : 0;
    const progressPercent =
      durationMs > 0 ? Math.min(100, Math.max(0, Math.round((positionMs / durationMs) * 100))) : 0;
    const formatClock = (ms) => this.watchPartyClock(ms);
    const seats = t(
      "party_seats",
      [party.members.length, party.maxMembers || party.members.length],
      `${party.members.length} of ${party.maxMembers || party.members.length} seats`
    );
    const statusOf = (member) => this.watchPartyMemberStatus(member);
    const members = party.members
      .map((member) => {
        const isYou = member.id === self;
        const isHost = member.id === party.hostMemberId;
        const name = String(member.display_name || "Nuvio");
        const initial = name.trim().charAt(0).toUpperCase() || "?";
        const avatarUrl = /^https:\/\//i.test(String(member.avatar_url || ""))
          ? String(member.avatar_url)
          : "";
        const avatar = avatarUrl
          ? `<img class="settings-party-avatar${isHost ? " is-host" : ""}" src="${escapeAttribute(avatarUrl)}" alt="" loading="lazy" />`
          : `<span class="settings-party-avatar${isHost ? " is-host" : ""}" aria-hidden="true">${escapeHtml(initial)}</span>`;
        return `<div class="settings-party-member" data-watchparty-member-id="${escapeAttribute(member.id)}">
          ${avatar}
          <div class="settings-party-member-copy">
            ${isHost ? `<span class="settings-party-member-tag">${escapeHtml(t("party_host", {}, "Host"))}</span>` : ""}
            <span class="settings-party-member-name">${escapeHtml(name)}${isYou ? ` <span class="settings-party-member-you">(${escapeHtml(t("party_you", {}, "You"))})</span>` : ""}</span>
            <span class="settings-party-member-status">${escapeHtml(statusOf(member))}</span>
          </div>
          ${host && !isYou ? `<button type="button" class="settings-party-remove settings-content-focusable focusable" data-zone="content" ${this.registerAction(`watchParty:remove:${member.id}`, this.actionMap.get(`watchParty:remove:${member.id}`))}>${escapeHtml(t("party_remove", {}, "Remove"))}</button>` : ""}
        </div>`;
      })
      .join("");
    const tabs = `<div class="settings-party-tabs" role="tablist" aria-label="${escapeAttribute(t("party_title", {}, "Watch party"))}">
      <button type="button" class="settings-party-tab settings-content-focusable focusable${tab === "party" ? " is-active" : ""}" role="tab" aria-selected="${tab === "party"}" data-zone="content" data-watchparty-action="partyTab" ${this.registerAction("watchParty:tabParty", this.actionMap.get("watchParty:tabParty"))}>${escapeHtml(t("party_tab_party", {}, "Party"))}</button>
      <button type="button" class="settings-party-tab settings-content-focusable focusable${tab === "chat" ? " is-active" : ""}" role="tab" aria-selected="${tab === "chat"}" data-zone="content" data-watchparty-action="chatTab" ${this.registerAction("watchParty:tabChat", this.actionMap.get("watchParty:tabChat"))}>${escapeHtml(t("party_tab_chat", {}, "Chat"))}${this.watchPartyUnread > 0 ? `<span class="settings-party-tab-badge">${this.watchPartyUnread}</span>` : ""}</button>
    </div>`;
    const settingsRows = host
      ? `${this.renderToggleRow({
          focusKey: "watchParty:hostOnly",
          title: t("party_host_only_title", {}, "Only I can control playback"),
          checked: party.hostOnly
        })}${this.renderToggleRow({
          focusKey: "watchParty:sharing",
          title: t("party_share_title", {}, "Share my stream"),
          checked: party.sharing
        })}`
      : "";
    return `${header}${tabs}
      <div class="settings-party-panel settings-party-party${tab === "party" ? "" : " is-hidden"}">
        <div class="settings-party-grid">
          <div class="settings-party-col">
            <section class="settings-group-card settings-party-media-card settings-content-focusable focusable" role="button" data-zone="content" data-watchparty-action="open" aria-label="${escapeAttribute(t("party_watch_with_party", {}, "Watch with the party"))}" ${this.registerAction("watchParty:open", this.actionMap.get("watchParty:open"))}>
              <div class="settings-party-media">
                ${poster ? `<img class="settings-party-poster" src="${escapeAttribute(poster)}" alt="" loading="lazy" />` : ""}
                <div class="settings-party-media-copy">
                  <h2>${titleLogo ? `<img class="settings-party-media-logo" src="${escapeAttribute(titleLogo)}" alt="${escapeAttribute(title || t("party_title", {}, "Watch party"))}" loading="lazy" />` : escapeHtml(title || t("party_title", {}, "Watch party"))}</h2>
                  ${episodeLabel ? `<p class="settings-party-media-episode">${escapeHtml(episodeLabel)}${episodeTitle ? ` - ${escapeHtml(episodeTitle)}` : ""}</p>` : ""}
                  ${synopsis ? `<p class="settings-party-media-synopsis">${escapeHtml(synopsis)}</p>` : ""}
                  ${
                    durationMs > 0
                      ? `<div class="settings-party-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progressPercent}">
                          <div class="settings-party-progress-track"><div class="settings-party-progress-fill" style="width:${progressPercent}%"></div></div>
                          <div class="settings-party-progress-meta"><span>${formatClock(positionMs)}</span><span>${progressPercent}%</span><span>${formatClock(durationMs)}</span></div>
                        </div>`
                      : ""
                  }
                </div>
              </div>
              ${message}
            </section>
            <section class="settings-group-card settings-party-members-card">
              <div class="settings-party-members-head">
                <h2>${escapeHtml(t("party_members_title", {}, "Members"))}</h2>
                <span class="settings-party-seats">${escapeHtml(seats)}</span>
              </div>
              <div class="settings-party-members">${members}</div>
            </section>
            ${host ? `<section class="settings-group-card settings-party-settings-card"><div class="settings-stack">${settingsRows}</div></section>` : ""}
          </div>
          <div class="settings-party-col">
            <section class="settings-group-card settings-party-invite-card">
              <div class="settings-party-invite">
                <canvas class="settings-party-qr" data-watchparty-qr aria-label="${escapeAttribute(t("party_invite_qr", {}, "Watch party invite QR code"))}"></canvas>
                <span class="settings-party-code-label">${escapeHtml(t("party_code_label", {}, "Party code"))}</span>
                <span class="settings-party-code">${escapeHtml(formatPartyCode(party.code))}</span>
                <div class="settings-party-invite-actions">
                  <button type="button" class="settings-party-button is-primary settings-content-focusable focusable" data-zone="content" data-watchparty-action="copyCode" ${this.registerAction("watchParty:copyCode", this.actionMap.get("watchParty:copyCode"))}>${escapeHtml(t("party_copy_code", {}, "Copy code"))}</button>
                  <button type="button" class="settings-party-button settings-content-focusable focusable" data-zone="content" data-watchparty-action="copyLink" ${this.registerAction("watchParty:copyLink", this.actionMap.get("watchParty:copyLink"))}>${escapeHtml(t("party_copy_link", {}, "Copy link"))}</button>
                </div>
                <p class="settings-integration-hint">${escapeHtml(t("party_invite_scan", {}, "Scan with the Nuvio app to join"))}</p>
              </div>
            </section>
            <section class="settings-group-card settings-party-actions-card">
              <button type="button" class="settings-party-button is-primary settings-party-action-button settings-content-focusable focusable" data-zone="content" data-watchparty-action="open" ${this.registerAction("watchParty:open", this.actionMap.get("watchParty:open"))}>${escapeHtml(t("party_watch_with_party", {}, "Watch with the party"))}</button>
              <button type="button" class="settings-party-button settings-party-action-button settings-content-focusable focusable" data-zone="content" data-watchparty-action="leave" ${this.registerAction("watchParty:leave", this.actionMap.get("watchParty:leave"))}>${escapeHtml(t("party_leave", {}, "Leave party"))}</button>
              ${host ? `<button type="button" class="settings-party-button is-danger settings-party-action-button settings-content-focusable focusable" data-zone="content" data-watchparty-action="end" ${this.registerAction("watchParty:end", this.actionMap.get("watchParty:end"))}>${escapeHtml(t("party_end", {}, "End for everyone"))}</button>` : ""}
            </section>
          </div>
        </div>
      </div>
      <div class="settings-party-panel settings-party-chat${tab === "chat" ? "" : " is-hidden"}">
        <section class="settings-group-card settings-party-chat-card">
          <div class="settings-party-chat-list">${this.renderWatchPartyChatMessages(party)}</div>
          <div class="settings-party-compose">
            <input class="settings-party-chat-input" data-watchparty-chat-input type="text" maxlength="500" autocomplete="off" enterkeyhint="send" placeholder="${escapeAttribute(t("party_chat_placeholder", {}, "Message"))}" aria-label="${escapeAttribute(t("party_chat_title", {}, "Chat"))}" value="${escapeAttribute(this.watchPartyChatDraft || "")}" />
            <button type="button" class="settings-party-send settings-content-focusable focusable" data-zone="content" data-watchparty-action="chatSend" ${this.registerAction("watchParty:chatSend", this.actionMap.get("watchParty:chatSend"))} aria-label="${escapeAttribute(t("party_chat_send", {}, "Send"))}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          </div>
        </section>
      </div>`;
  },

  async selectWatchPartyTab(tab) {
    const openingChat = tab === "chat";
    const boundaryKey = openingChat ? this.watchPartyLastReadKey || null : null;
    this.watchPartyTab = openingChat ? "chat" : "party";
    this.watchPartyUnread = 0;
    this.watchPartySeenCount = PartyRepository.getMessages().length;
    this.focusZone = "content";
    this.contentFocusKey =
      this.watchPartyTab === "chat" ? "watchParty:tabChat" : "watchParty:tabParty";
    await this.render({ refreshModel: false });
    if (openingChat) {
      this.scrollWatchPartyChat(boundaryKey);
      const messages = PartyRepository.getMessages();
      const last = messages[messages.length - 1];
      this.watchPartyLastReadKey = last ? String(last.id || last.client_id || "") : null;
    }
  },

  scrollWatchPartyChat(boundaryKey) {
    const list = this.container?.querySelector?.(".settings-party-chat-list");
    if (!list) return;
    if (!boundaryKey) {
      list.scrollTop = list.scrollHeight;
      return;
    }
    const target = Array.from(list.querySelectorAll("[data-chat-key]")).find(
      (node) => node.dataset.chatKey === boundaryKey
    );
    if (!target) {
      list.scrollTop = list.scrollHeight;
      return;
    }
    const listRect = list.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    list.scrollTop = Math.max(0, targetRect.top - listRect.top + list.scrollTop - 4);
  },

  handleWatchPartyWindowKeydown(event) {
    const target = event.target;
    if (!target || !this.container?.contains?.(target)) return;
    if (event.key === "Enter" && target.matches?.("[data-watchparty-chat-input]")) {
      event.preventDefault();
      event.stopPropagation();
      void this.sendWatchPartyChat();
      return;
    }
    const slot = target.closest?.("[data-watchparty-code-slot]");
    if (!slot) return;
    const slots = Array.from(this.container?.querySelectorAll("[data-watchparty-code-slot]") || []);
    const index = slots.indexOf(slot);
    if (event.key === "Backspace" && !slot.value && index > 0) {
      event.preventDefault();
      event.stopPropagation();
      slots[index - 1].focus();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      void this.joinWatchParty();
    }
  },

  async joinWatchParty() {
    const slots = Array.from(this.container?.querySelectorAll("[data-watchparty-code-slot]") || []);
    const code = normalizePartyCode(
      slots.length ? slots.map((node) => node.value || "").join("") : this.watchPartyDraft || ""
    );
    this.watchPartyDraft = code;
    if (!isValidPartyCode(code)) {
      this.watchPartyMessage = t("party_code_required", {}, "Enter the 6-character party code.");
      await this.render({ refreshModel: false });
      return;
    }
    this.watchPartyMessage = t("party_joining", {}, "Joining…");
    await this.render({ refreshModel: false });
    try {
      await PartyRepository.refreshAvailability?.().catch?.(() => {});
      const error = await PartyRepository.join(code);
      this.watchPartyMessage = error
        ? partyErrorText(error)
        : t("party_joined_title", {}, "You're in");
      if (!error) {
        this.watchPartyUnread = 0;
        this.watchPartySeenCount = PartyRepository.getMessages().length;
        const latest = PartyRepository.getMessages().slice(-1)[0];
        this.watchPartyLastReadKey = latest ? String(latest.id || latest.client_id || "") : null;
      }
    } catch {
      this.watchPartyMessage = t(
        "party_error_network",
        {},
        "Couldn't reach the watch party. Check your connection."
      );
    }
    await this.render({ refreshModel: false });
  },

  async copyWatchParty(kind) {
    const party = PartyRepository.getState().party;
    if (!party) return;
    const value = kind === "link" ? partyWebJoinLink(party.code) : formatPartyCode(party.code);
    try {
      await navigator.clipboard?.writeText(value);
      this.watchPartyMessage = t(
        kind === "link" ? "party_link_copied" : "party_code_copied",
        {},
        ""
      );
    } catch {
      this.watchPartyMessage = value;
    }
    await this.render({ refreshModel: false });
  },

  async sendWatchPartyChat() {
    const input = this.container?.querySelector("[data-watchparty-chat-input]");
    const text = String(input?.value ?? this.watchPartyChatDraft ?? "");
    if (!text.trim()) return;
    this.watchPartyChatDraft = "";
    const error = await PartyRepository.sendMessage(text);
    if (error) this.watchPartyMessage = partyErrorText(error);
    await this.render({ refreshModel: false });
    this.scrollWatchPartyChat(null);
  },

  async removeWatchPartyMember(member) {
    const name = String(member?.display_name || "Nuvio");
    const accepted = await openPartyConfirm({
      title: t("party_remove_title", [name], "Remove %1$s?"),
      message: t("party_remove_message", {}, "They won't be able to join this party again."),
      confirmLabel: t("party_remove", {}, "Remove"),
      danger: true
    });
    if (!accepted) return;
    await PartyRepository.removeMember(member.id);
    await this.render({ refreshModel: false });
  },

  handleWatchPartyMessagesChanged() {
    const messages = PartyRepository.getMessages();
    if (this.watchPartySeenCount == null || this.watchPartySeenCount > messages.length) {
      this.watchPartySeenCount = messages.length;
    }
    if (this.watchPartyTab !== "chat") {
      const unseen = messages
        .slice(this.watchPartySeenCount)
        .filter((message) => message.mine !== true).length;
      if (unseen > 0) this.watchPartyUnread = (this.watchPartyUnread || 0) + unseen;
      this.watchPartySeenCount = messages.length;
    } else {
      this.watchPartyUnread = 0;
      this.watchPartySeenCount = messages.length;
      const last = messages[messages.length - 1];
      this.watchPartyLastReadKey = last ? String(last.id || last.client_id || "") : null;
    }
    this.refreshWatchPartyChat();
    this.updateWatchPartyChatBadge();
  },

  updateWatchPartyChatBadge() {
    const chatTab = [...(this.container?.querySelectorAll?.(".settings-party-tab") || [])].find(
      (node) => node.dataset.watchpartyAction === "chatTab"
    );
    if (!chatTab) return;
    let badge = chatTab.querySelector(".settings-party-tab-badge");
    if (this.watchPartyUnread > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "settings-party-tab-badge";
        chatTab.appendChild(badge);
      }
      badge.textContent = String(this.watchPartyUnread);
    } else if (badge) {
      badge.remove();
    }
  },

  refreshWatchPartyChat() {
    const list = this.container?.querySelector?.(".settings-party-chat-list");
    if (!list) return;
    list.innerHTML = this.renderWatchPartyChatMessages(PartyRepository.getState().party);
    list.scrollTop = list.scrollHeight;
  },

  renderWatchPartyChatMessages(party) {
    const messages = PartyRepository.getMessages();
    const members = new Map((party?.members || []).map((member) => [member.id, member]));
    if (!messages.length) {
      return `<p class="settings-party-chat-empty">${escapeHtml(t("party_chat_empty", {}, "No messages yet"))}</p>`;
    }
    const groups = [];
    for (const message of messages) {
      const mine = message.mine === true;
      const sender = mine ? "__self__" : String(message.member_id || message.name || "member");
      const last = groups[groups.length - 1];
      if (last && last.sender === sender) {
        last.messages.push(message);
        continue;
      }
      const member = members.get(message.member_id);
      const name = String(message.name || member?.display_name || "Nuvio");
      groups.push({ sender, mine, member, name, messages: [message] });
    }
    let lastTime = "";
    return groups
      .map((group) => {
        const lastMessage = group.messages[group.messages.length - 1];
        const groupKey = String(lastMessage?.id || lastMessage?.client_id || "");
        let time = "";
        const sentAt = Number(group.messages[0]?.sent_at) || Date.parse(group.messages[0]?.sent_at);
        if (Number.isFinite(sentAt) && sentAt > 0) {
          const label = new Date(sentAt).toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit"
          });
          if (label !== lastTime) {
            lastTime = label;
            time = `<div class="settings-party-chat-time">${escapeHtml(label)}</div>`;
          }
        }
        const bubbles = group.messages
          .map(
            (message) =>
              `<span class="settings-party-chat-bubble">${escapeHtml(message.body || "")}</span>`
          )
          .join("");
        if (group.mine) {
          return `${time}<div class="settings-party-chat-group is-mine" data-chat-key="${escapeAttribute(groupKey)}"><div class="settings-party-chat-messages is-mine">${bubbles}</div></div>`;
        }
        const avatarUrl = /^https:\/\//i.test(String(group.member?.avatar_url || ""))
          ? String(group.member.avatar_url)
          : "";
        const initial = group.name.trim().charAt(0).toUpperCase() || "?";
        const avatar = avatarUrl
          ? `<img class="settings-party-chat-avatar" src="${escapeAttribute(avatarUrl)}" alt="" loading="lazy" />`
          : `<span class="settings-party-chat-avatar" aria-hidden="true">${escapeHtml(initial)}</span>`;
        return `${time}<div class="settings-party-chat-group" data-chat-key="${escapeAttribute(groupKey)}">${avatar}<div class="settings-party-chat-messages"><span class="settings-party-chat-name">${escapeHtml(group.name)}</span>${bubbles}</div></div>`;
      })
      .join("");
  },

  watchPartyDurationMs(party, playback = PartyRepository.getPlayback()) {
    const direct =
      Number(
        playback?.duration_ms ||
          party?.media?.duration_ms ||
          (Number(party?.media?.runtime) > 0 ? Number(party.media.runtime) * 60000 : 0)
      ) || 0;
    if (direct > 0) return direct;
    const media = party?.media || {};
    const contentId = String(media.meta_id || "").trim();
    if (!contentId) return 0;
    const videoId = String(media.video_id || "").trim();
    const season = Number(media.season);
    const episode = Number(media.episode);
    // Runtime is media metadata, not personal data: any profile's recorded
    // duration for the same episode is valid here.
    const match = WatchProgressStore.listAll().find((item) => {
      if (!(Number(item.durationMs) > 0)) return false;
      if (videoId && String(item.videoId || "") === videoId) return true;
      return (
        String(item.contentId || "") === contentId &&
        Number(item.season) === season &&
        Number(item.episode) === episode
      );
    });
    return Number(match?.durationMs) || 0;
  },

  watchPartyClock(ms) {
    const total = Math.max(0, Math.floor(Number(ms) / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return hours > 0
      ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
      : `${minutes}:${String(seconds).padStart(2, "0")}`;
  },

  refreshWatchPartyProgress() {
    const fill = this.container?.querySelector?.(".settings-party-progress-fill");
    if (!fill) return;
    const party = PartyRepository.getState().party;
    const playback = PartyRepository.getPlayback();
    if (!party || !playback) return;
    const durationMs = this.watchPartyDurationMs(party, playback);
    if (!(durationMs > 0)) return;
    const positionMs = PartySync.expectedPositionMs(playback, Number(PartyRepository.nowMs()), 0);
    const percent = Math.min(100, Math.max(0, Math.round((positionMs / durationMs) * 100)));
    fill.style.width = `${percent}%`;
    const progress = fill.closest(".settings-party-progress");
    progress?.setAttribute("aria-valuenow", String(percent));
    const meta = progress?.querySelector(".settings-party-progress-meta");
    if (meta && meta.children.length >= 3) {
      meta.children[0].textContent = this.watchPartyClock(positionMs);
      meta.children[1].textContent = `${percent}%`;
      meta.children[2].textContent = this.watchPartyClock(durationMs);
    }
  },

  watchPartyMemberStatus(member) {
    const party = PartyRepository.getState().party;
    const status = party?.presence?.[member.id]?.status || "browsing";
    switch (status) {
      case "buffering":
        return t("party_status_buffering", {}, "Buffering");
      case "loading":
        return t("party_status_loading", {}, "Loading");
      case "behind":
        return t("party_status_elsewhere", {}, "Watching something else");
      case "browsing":
        return t("party_status_choosing", {}, "Choosing a source");
      default:
        return t("party_status_ready", {}, "Watching");
    }
  },

  refreshWatchPartyMembers() {
    const list = this.container?.querySelector?.(".settings-party-members");
    if (!list) return;
    const party = PartyRepository.getState().party;
    if (!party) return;
    list.querySelectorAll("[data-watchparty-member-id]").forEach((node) => {
      const member = party.members.find((item) => item.id === node.dataset.watchpartyMemberId);
      if (!member) return;
      const status = node.querySelector(".settings-party-member-status");
      if (status) status.textContent = this.watchPartyMemberStatus(member);
    });
  },

  handleWatchPartyAction(name) {
    if (name === "join") return void this.joinWatchParty();
    if (name === "partyTab") return void this.selectWatchPartyTab("party");
    if (name === "chatTab") return void this.selectWatchPartyTab("chat");
    if (name === "copyCode") return void this.copyWatchParty("code");
    if (name === "copyLink") return void this.copyWatchParty("link");
    if (name === "chatSend") return void this.sendWatchPartyChat();
    if (name === "open") return void this.actionMap.get("watchParty:open")?.();
    if (name === "leave") return void this.actionMap.get("watchParty:leave")?.();
    if (name === "end") return void this.actionMap.get("watchParty:end")?.();
  },

  handleWatchPartyDelegatedClick(event) {
    const node = event.target?.closest?.("[data-watchparty-action]");
    if (!node || !this.container?.contains?.(node)) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    this.handleWatchPartyAction(String(node.dataset.watchpartyAction || ""));
  },

  handleWatchPartyInput(event) {
    const slot = event.target?.closest?.("[data-watchparty-code-slot]");
    if (slot) {
      slot.value = String(slot.value || "")
        .replace(/[^a-zA-Z0-9]/g, "")
        .toUpperCase()
        .slice(0, 1);
      const slots = Array.from(
        this.container?.querySelectorAll("[data-watchparty-code-slot]") || []
      );
      const index = slots.indexOf(slot);
      if (slot.value && index >= 0 && index < slots.length - 1) slots[index + 1].focus();
      this.watchPartyDraft = slots.map((node) => node.value || "").join("");
      return;
    }
    const chatInput = event.target?.closest?.("[data-watchparty-chat-input]");
    if (chatInput) this.watchPartyChatDraft = String(chatInput.value || "");
  },

  handleWatchPartyKeydown(event) {
    const slot = event.target?.closest?.("[data-watchparty-code-slot]");
    if (slot) {
      const slots = Array.from(
        this.container?.querySelectorAll("[data-watchparty-code-slot]") || []
      );
      const index = slots.indexOf(slot);
      if (event.key === "Backspace" && !slot.value && index > 0) {
        event.preventDefault();
        slots[index - 1].focus();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        void this.joinWatchParty();
      }
      return;
    }
    if (event.key === "Enter" && event.target?.matches?.("[data-watchparty-chat-input]")) {
      event.preventDefault();
      event.stopPropagation();
      void this.sendWatchPartyChat();
    }
  },

  handleWatchPartyPaste(event) {
    const slot = event.target?.closest?.("[data-watchparty-code-slot]");
    if (!slot) return;
    const text = String(event.clipboardData?.getData("text") || "")
      .replace(/[^a-zA-Z0-9]/g, "")
      .toUpperCase()
      .slice(0, 6);
    if (!text) return;
    event.preventDefault();
    const slots = Array.from(this.container?.querySelectorAll("[data-watchparty-code-slot]") || []);
    text.split("").forEach((char, index) => {
      if (slots[index]) slots[index].value = char;
    });
    this.watchPartyDraft = slots.map((node) => node.value || "").join("");
    slots[Math.min(text.length, slots.length - 1)]?.focus();
  },

  renderWatchPartyQr(root) {
    const canvas = root?.querySelector?.("[data-watchparty-qr]");
    const party = PartyRepository.getState().party;
    if (!canvas || !party) return;
    const inviteLink = String(party.inviteLink || "").trim();
    if (!inviteLink) {
      canvas.hidden = true;
      return;
    }
    try {
      QrCodeGenerator.generate(canvas, inviteLink, 320);
      canvas.hidden = false;
    } catch {
      canvas.hidden = true;
    }
  },

  renderIntegrationHub() {
    this.actionMap.set("integration:hub:debrid", () => {
      this.integrationView = "debrid";
      this.contentFocusKey = "integration:back";
    });
    this.actionMap.set("integration:hub:tmdb", () => {
      this.integrationView = "tmdb";
      this.contentFocusKey = "integration:back";
    });
    this.actionMap.set("integration:hub:mdblist", () => {
      this.integrationView = "mdblist";
      this.contentFocusKey = "integration:back";
    });
    this.actionMap.set("integration:hub:animeskip", () => {
      this.integrationView = "animeskip";
      this.contentFocusKey = "integration:back";
    });

    return `
        ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "integration"))}
        <div class="settings-group-card settings-group-card-fill">
          <div class="settings-stack">
            ${this.renderActionRow({
              focusKey: "integration:hub:debrid",
              title: t("settings.integration.debrid.label", {}, "Debrid"),
              subtitle: t(
                "settings.integration.debrid.subtitle",
                {},
                "Connect accounts for links and library access"
              )
            })}
            ${this.renderActionRow({
              focusKey: "integration:hub:tmdb",
              title: t("settings.integration.tmdb.label"),
              subtitle: t("settings.integration.tmdb.subtitle")
            })}
            ${this.renderActionRow({
              focusKey: "integration:hub:mdblist",
              title: t("settings.integration.mdblist.label"),
              subtitle: t("settings.integration.mdblist.subtitle")
            })}
            ${this.renderActionRow({
              focusKey: "integration:hub:animeskip",
              title: t("settings.integration.animeskip.label"),
              subtitle: t("settings.integration.animeskip.subtitle")
            })}
          </div>
        </div>
    `;
  },

  renderIntegrationDetail(model, key) {
    const isDesktopBrowser = isDesktopSettingsBrowser();
    this.actionMap.set("integration:back", () => {
      this.integrationView = "hub";
      const focusByIntegration = {
        debrid: "integration:hub:debrid",
        tmdb: "integration:hub:tmdb",
        mdblist: "integration:hub:mdblist",
        animeskip: "integration:hub:animeskip"
      };
      this.contentFocusKey = focusByIntegration[key] || "integration:hub:tmdb";
    });

    if (key === "debrid") {
      const providers = DebridProviders.visible();
      const configuredProviders = providers.filter((provider) =>
        DebridProviders.apiKeyFor(model.debrid, provider.id)
      );
      const resolverProviders = DebridProviders.configuredResolverServices(model.debrid).map(
        (credential) => credential.provider
      );
      const activeResolverProvider =
        DebridProviders.preferredResolverService(model.debrid)?.provider || null;
      const hasResolverProvider = Boolean(activeResolverProvider);
      const canResolvePlayableLinks = Boolean(model.debrid.enabled && hasResolverProvider);
      const hasCloudLibraryProvider = configuredProviders.some((provider) =>
        provider.capabilities?.includes?.("cloudLibrary")
      );
      const canUseCloudLibrary = Boolean(
        model.debrid.cloudLibraryEnabled && hasCloudLibraryProvider
      );
      const streamPreferences = normalizeDebridStreamPreferences(model.debrid.streamPreferences);
      const resolverOptions = resolverProviders.map((provider) => ({
        id: provider.id,
        label: provider.displayName
      }));
      const preferredProviderId = activeResolverProvider?.id || "";

      this.actionMap.set("integration:debrid:enabled", () => {
        if (!hasResolverProvider) return;
        DebridSettingsStore.set({ enabled: !DebridSettingsStore.get().enabled });
      });
      this.actionMap.set("integration:debrid:cloud", () => {
        if (!hasCloudLibraryProvider) return;
        DebridSettingsStore.set({
          cloudLibraryEnabled: !DebridSettingsStore.get().cloudLibraryEnabled
        });
      });
      this.actionMap.set("integration:debrid:provider", () => {
        this.openOptionDialog({
          title: t("settings.integration.debrid.resolveWith.title", {}, "Resolve with"),
          options: resolverOptions,
          selectedId: preferredProviderId,
          returnFocusKey: "integration:debrid:provider",
          onSelect: (option) => {
            DebridSettingsStore.set({ preferredResolverProviderId: String(option.id || "") });
          }
        });
      });
      providers.forEach((provider) => {
        this.actionMap.set(`integration:debrid:key:${provider.id}`, () => {
          if (provider.authMethod === DEBRID_AUTH_METHODS.DEVICE_CODE) {
            this.openDebridDeviceAuthDialog(provider);
            return;
          }
          const current = DebridProviders.apiKeyFor(DebridSettingsStore.get(), provider.id);
          this.openTextDialog({
            title: t(
              "settings.integration.debrid.apiKey.prompt",
              { provider: provider.displayName },
              `${provider.displayName} API key`
            ),
            value: current,
            returnFocusKey: `integration:debrid:key:${provider.id}`,
            onSubmit: async (value) => {
              const trimmed = String(value || "").trim();
              if (trimmed && !(await validateDebridApiKey(provider.id, trimmed))) {
                window.alert?.(
                  t("settings.integration.debrid.apiKey.invalid", {}, "Invalid Debrid API key.")
                );
                return false;
              }
              DebridSettingsStore.setProviderApiKey(provider.id, trimmed);
              return true;
            }
          });
        });
      });
      this.actionMap.set("integration:debrid:prepareToggle", () => {
        const enabled = Number(DebridSettingsStore.get().instantPlaybackPreparationLimit || 0) > 0;
        DebridSettingsStore.set({ instantPlaybackPreparationLimit: enabled ? 0 : 2 });
      });
      this.actionMap.set("integration:debrid:prepareCount", () => {
        this.openOptionDialog({
          title: t("settings.integration.debrid.prepare.count.title", {}, "Links to prepare"),
          options: DEBRID_PREPARE_COUNT_OPTIONS,
          selectedId: model.debrid.instantPlaybackPreparationLimit,
          returnFocusKey: "integration:debrid:prepareCount",
          onSelect: (option) =>
            DebridSettingsStore.set({ instantPlaybackPreparationLimit: Number(option.id || 0) })
        });
      });
      this.actionMap.set("integration:debrid:maxResults", () => {
        this.openOptionDialog({
          title: t("settings.integration.debrid.maxResults.title", {}, "Max results"),
          options: DEBRID_MAX_RESULTS_OPTIONS,
          selectedId: streamPreferences.maxResults,
          returnFocusKey: "integration:debrid:maxResults",
          onSelect: (option) => DebridSettingsStore.setStreamMaxResults(Number(option.id || 0))
        });
      });
      this.actionMap.set("integration:debrid:sort", () => {
        this.openOptionDialog({
          title: t("settings.integration.debrid.sort.title", {}, "Sort streams"),
          options: DEBRID_SORT_PROFILE_OPTIONS,
          selectedId: debridSortProfileFor(streamPreferences.sortCriteria),
          returnFocusKey: "integration:debrid:sort",
          onSelect: (option) =>
            DebridSettingsStore.setStreamPreferences({
              ...DebridSettingsStore.get().streamPreferences,
              sortCriteria: DEBRID_SORT_PROFILES[option.id] || []
            })
        });
      });
      this.actionMap.set("integration:debrid:minQuality", () => {
        this.openOptionDialog({
          title: t("settings.integration.debrid.minQuality.title", {}, "Minimum quality"),
          options: DEBRID_MIN_QUALITY_OPTIONS,
          selectedId: model.debrid.streamMinimumQuality,
          returnFocusKey: "integration:debrid:minQuality",
          onSelect: (option) => DebridSettingsStore.setStreamMinimumQuality(option.id)
        });
      });
      this.actionMap.set("integration:debrid:dv", () => {
        this.openOptionDialog({
          title: t("settings.integration.debrid.dolbyVision.title", {}, "Dolby Vision"),
          options: DEBRID_FEATURE_FILTER_OPTIONS,
          selectedId: model.debrid.streamDolbyVisionFilter,
          returnFocusKey: "integration:debrid:dv",
          onSelect: (option) => DebridSettingsStore.setStreamDolbyVisionFilter(option.id)
        });
      });
      this.actionMap.set("integration:debrid:hdr", () => {
        this.openOptionDialog({
          title: t("settings.integration.debrid.hdr.title", {}, "HDR"),
          options: DEBRID_FEATURE_FILTER_OPTIONS,
          selectedId: model.debrid.streamHdrFilter,
          returnFocusKey: "integration:debrid:hdr",
          onSelect: (option) => DebridSettingsStore.setStreamHdrFilter(option.id)
        });
      });
      this.actionMap.set("integration:debrid:codec", () => {
        this.openOptionDialog({
          title: t("settings.integration.debrid.codec.title", {}, "Codec"),
          options: DEBRID_CODEC_OPTIONS,
          selectedId: model.debrid.streamCodecFilter,
          returnFocusKey: "integration:debrid:codec",
          onSelect: (option) => DebridSettingsStore.setStreamCodecFilter(option.id)
        });
      });
      this.actionMap.set("integration:debrid:maxPerResolution", () => {
        this.openOptionDialog({
          title: t("debrid_stream_per_resolution_limit_title", {}, "Per resolution limit"),
          options: DEBRID_MAX_RESULTS_OPTIONS,
          selectedId: streamPreferences.maxPerResolution,
          returnFocusKey: "integration:debrid:maxPerResolution",
          onSelect: (option) =>
            DebridSettingsStore.setStreamPreferences({
              ...DebridSettingsStore.get().streamPreferences,
              maxPerResolution: Number(option.id || 0)
            })
        });
      });
      this.actionMap.set("integration:debrid:maxPerQuality", () => {
        this.openOptionDialog({
          title: t("debrid_stream_per_quality_limit_title", {}, "Per quality limit"),
          options: DEBRID_MAX_RESULTS_OPTIONS,
          selectedId: streamPreferences.maxPerQuality,
          returnFocusKey: "integration:debrid:maxPerQuality",
          onSelect: (option) =>
            DebridSettingsStore.setStreamPreferences({
              ...DebridSettingsStore.get().streamPreferences,
              maxPerQuality: Number(option.id || 0)
            })
        });
      });
      this.actionMap.set("integration:debrid:sizeRange", () => {
        this.openOptionDialog({
          title: t("debrid_stream_size_range_title", {}, "Size range"),
          options: DEBRID_SIZE_RANGE_OPTIONS.map((option) => ({
            ...option,
            label: debridSizeRangeLabel(option.min, option.max)
          })),
          selectedId: debridSizeRangeId(streamPreferences),
          returnFocusKey: "integration:debrid:sizeRange",
          onSelect: (option) =>
            DebridSettingsStore.setStreamPreferences({
              ...DebridSettingsStore.get().streamPreferences,
              sizeMinGb: option.min,
              sizeMaxGb: option.max
            })
        });
      });
      debridRuleRows(streamPreferences).forEach((row) => {
        this.actionMap.set(`integration:debrid:pref:${row.field}`, () => {
          if (row.textList) {
            this.openTextDialog({
              title: t(row.dialogTitleKey, {}, row.field),
              value: row.selectedValues.join("\n"),
              multiline: true,
              returnFocusKey: `integration:debrid:pref:${row.field}`,
              onSubmit: (value) => {
                const values = String(value || "")
                  .split(/[\n,]/)
                  .map((entry) => entry.trim())
                  .filter(Boolean)
                  .filter((entry, index, array) => array.indexOf(entry) === index);
                DebridSettingsStore.setStreamPreferences({
                  ...DebridSettingsStore.get().streamPreferences,
                  [row.field]: values
                });
                return true;
              }
            });
            return;
          }
          this.openMultiChoiceDialog({
            title: t(row.dialogTitleKey, {}, row.field),
            options: row.options,
            selectedIds: row.selectedValues,
            returnFocusKey: `integration:debrid:pref:${row.field}`,
            onToggle: (selectedIds) => {
              DebridSettingsStore.setStreamPreferences({
                ...DebridSettingsStore.get().streamPreferences,
                [row.field]: selectedIds.length ? selectedIds : row.defaultWhenEmpty || []
              });
            }
          });
        });
      });
      this.actionMap.set("integration:debrid:nameTemplate", () => {
        this.openTextDialog({
          title: t("settings.integration.debrid.template.name.prompt", {}, "Stream name pattern"),
          value:
            DebridSettingsStore.get().streamNameTemplate ||
            DEBRID_SETTINGS_DEFAULTS.streamNameTemplate,
          returnFocusKey: "integration:debrid:nameTemplate",
          onSubmit: (value) => {
            DebridSettingsStore.set({ streamNameTemplate: String(value) });
            return true;
          }
        });
      });
      this.actionMap.set("integration:debrid:descriptionTemplate", () => {
        this.openTextDialog({
          title: t(
            "settings.integration.debrid.template.description.prompt",
            {},
            "Stream description pattern"
          ),
          value:
            DebridSettingsStore.get().streamDescriptionTemplate ??
            DEBRID_SETTINGS_DEFAULTS.streamDescriptionTemplate,
          multiline: true,
          returnFocusKey: "integration:debrid:descriptionTemplate",
          onSubmit: (value) => {
            DebridSettingsStore.set({ streamDescriptionTemplate: String(value) });
            return true;
          }
        });
      });
      this.actionMap.set("integration:debrid:resetTemplates", () => {
        DebridSettingsStore.set({
          streamNameTemplate: DEBRID_SETTINGS_DEFAULTS.streamNameTemplate,
          streamDescriptionTemplate: DEBRID_SETTINGS_DEFAULTS.streamDescriptionTemplate
        });
      });

      return `
        ${this.renderSectionHeader({ labelKey: "settings.integration.debrid.label", subtitleKey: "settings.integration.debrid.subtitle" })}
        <div class="settings-group-card settings-group-card-fill">
          <div class="settings-stack">
            ${this.renderActionRow({
              focusKey: "integration:back",
              title: t("settings.integration.backToIntegrations.title"),
              subtitle: t("settings.integration.backToIntegrations.subtitle"),
              icon: "back"
            })}
            <div class="settings-group-heading">
              <div class="settings-group-title">${escapeHtml(t("debrid_experimental_notice", {}, "Experimental Direct Debrid integration"))}</div>
            </div>
            ${this.renderToggleRow({
              focusKey: "integration:debrid:cloud",
              title: t("settings.integration.debrid.cloud.title", {}, "Cloud library"),
              subtitle: t(
                "settings.integration.debrid.cloud.subtitle",
                {},
                "Browse and play files already in your connected accounts."
              ),
              checked: canUseCloudLibrary,
              disabled: !hasCloudLibraryProvider
            })}
            ${this.renderToggleRow({
              focusKey: "integration:debrid:enabled",
              title: t("settings.integration.debrid.enable.title", {}, "Resolve playable links"),
              subtitle: t(
                "settings.integration.debrid.enable.subtitle",
                {},
                "Ask a connected service for playable links when a result needs it. This may add the item to that service."
              ),
              checked: canResolvePlayableLinks,
              disabled: !hasResolverProvider
            })}
            ${
              canResolvePlayableLinks && resolverProviders.length > 1 && activeResolverProvider
                ? this.renderActionRow({
                    focusKey: "integration:debrid:provider",
                    title: t("settings.integration.debrid.resolveWith.title", {}, "Resolve with"),
                    subtitle: t(
                      "settings.integration.debrid.resolveWith.subtitle",
                      {},
                      "Choose which connected account handles playable links."
                    ),
                    value: preferredProviderId
                      ? labelForDebridProvider(preferredProviderId)
                      : activeResolverProvider.displayName
                  })
                : ""
            }
            ${
              !hasResolverProvider
                ? `<div class="settings-group-heading"><div class="settings-group-subtitle">${escapeHtml(t("settings.integration.debrid.addKeyFirst", {}, "Connect an account first."))}</div></div>`
                : ""
            }
            <div class="settings-group-heading">
              <div class="settings-group-title">${escapeHtml(t("debrid_section_account", {}, "Account"))}</div>
            </div>
            ${providers
              .map((provider) =>
                this.renderActionRow({
                  focusKey: `integration:debrid:key:${provider.id}`,
                  title: provider.displayName,
                  subtitle:
                    provider.authMethod === DEBRID_AUTH_METHODS.DEVICE_CODE
                      ? t(
                          "debrid_provider_device_description",
                          { provider: provider.displayName },
                          `Link your ${provider.displayName} account in the browser.`
                        )
                      : t(
                          "settings.integration.debrid.providerDescription",
                          { provider: provider.displayName },
                          `Connect your ${provider.displayName} account.`
                        ),
                  value: maskValue(
                    provider.authMethod === DEBRID_AUTH_METHODS.DEVICE_CODE
                      ? ""
                      : DebridProviders.apiKeyFor(model.debrid, provider.id),
                    DebridProviders.apiKeyFor(model.debrid, provider.id)
                      ? t("debrid_connected", {}, "Connected")
                      : t("settings.integration.debrid.notSet", {}, "Not set")
                  ),
                  icon: "chevron"
                })
              )
              .join("")}
            ${
              canResolvePlayableLinks
                ? `
                  <div class="settings-group-heading">
                    <div class="settings-group-title">${escapeHtml(t("debrid_section_instant_playback", {}, "Instant Playback"))}</div>
                  </div>
                  ${this.renderToggleRow({
                    focusKey: "integration:debrid:prepareToggle",
                    title: t("settings.integration.debrid.prepare.title", {}, "Prepare links"),
                    subtitle: t(
                      "settings.integration.debrid.prepare.subtitle",
                      {},
                      "Resolve playable links before playback starts."
                    ),
                    checked: Number(model.debrid.instantPlaybackPreparationLimit || 0) > 0
                  })}
                  ${
                    Number(model.debrid.instantPlaybackPreparationLimit || 0) > 0
                      ? this.renderActionRow({
                          focusKey: "integration:debrid:prepareCount",
                          title: t(
                            "settings.integration.debrid.prepare.count.title",
                            {},
                            "Links to prepare"
                          ),
                          value: labelForOption(
                            DEBRID_PREPARE_COUNT_OPTIONS,
                            model.debrid.instantPlaybackPreparationLimit,
                            "2 links"
                          )
                        })
                      : ""
                  }
                `
                : ""
            }
            <div class="settings-group-heading">
              <div class="settings-group-title">${escapeHtml(t("debrid_section_formatting", {}, "Formatting"))}</div>
            </div>
            ${this.renderActionRow({
              focusKey: "integration:debrid:nameTemplate",
              title: t(
                "settings.integration.debrid.template.name.title",
                {},
                "Stream name pattern"
              ),
              subtitle: t(
                "settings.integration.debrid.template.name.subtitle",
                {},
                "Pattern used to generate Direct Debrid source names."
              ),
              value: t("common.edit", {}, "Edit"),
              disabled: !model.debrid.enabled
            })}
            ${this.renderActionRow({
              focusKey: "integration:debrid:descriptionTemplate",
              title: t(
                "settings.integration.debrid.template.description.title",
                {},
                "Stream description pattern"
              ),
              subtitle: t(
                "settings.integration.debrid.template.description.subtitle",
                {},
                "Pattern used to generate Direct Debrid source details."
              ),
              value: t("common.edit", {}, "Edit"),
              disabled: !model.debrid.enabled
            })}
            ${this.renderActionRow({
              focusKey: "integration:debrid:resetTemplates",
              title: t("settings.integration.debrid.template.reset.title", {}, "Reset formatting"),
              subtitle: t(
                "settings.integration.debrid.template.reset.subtitle",
                {},
                "Restore default source formatting."
              ),
              value: t("settings.integration.debrid.template.reset.value", {}, "Reset"),
              disabled: !model.debrid.enabled
            })}
            ${
              canResolvePlayableLinks
                ? `
                  <div class="settings-group-heading">
                    <div class="settings-group-title">${escapeHtml(t("debrid_section_filters", {}, "Filters"))}</div>
                  </div>
                  ${this.renderActionRow({
                    focusKey: "integration:debrid:maxResults",
                    title: t("settings.integration.debrid.maxResults.title", {}, "Max results"),
                    subtitle: t(
                      "settings.integration.debrid.maxResults.subtitle",
                      {},
                      "Limit how many Direct Debrid sources appear."
                    ),
                    value: labelForOption(
                      DEBRID_MAX_RESULTS_OPTIONS,
                      streamPreferences.maxResults,
                      "All streams"
                    )
                  })}
                  ${this.renderActionRow({
                    focusKey: "integration:debrid:sort",
                    title: t("settings.integration.debrid.sort.title", {}, "Sort streams"),
                    subtitle: t(
                      "settings.integration.debrid.sort.subtitle",
                      {},
                      "Choose how Direct Debrid sources are ordered."
                    ),
                    value: debridSortProfileLabel(streamPreferences.sortCriteria)
                  })}
                  ${this.renderActionRow({
                    focusKey: "integration:debrid:maxPerResolution",
                    title: t(
                      "debrid_stream_per_resolution_limit_title",
                      {},
                      "Per resolution limit"
                    ),
                    subtitle: t(
                      "debrid_stream_per_resolution_limit_subtitle",
                      {},
                      "Cap repeated 2160p, 1080p, 720p results after sorting."
                    ),
                    value: labelForOption(
                      DEBRID_MAX_RESULTS_OPTIONS,
                      streamPreferences.maxPerResolution,
                      "All streams"
                    )
                  })}
                  ${this.renderActionRow({
                    focusKey: "integration:debrid:maxPerQuality",
                    title: t("debrid_stream_per_quality_limit_title", {}, "Per quality limit"),
                    subtitle: t(
                      "debrid_stream_per_quality_limit_subtitle",
                      {},
                      "Cap repeated BluRay, WEB-DL, REMUX results after sorting."
                    ),
                    value: labelForOption(
                      DEBRID_MAX_RESULTS_OPTIONS,
                      streamPreferences.maxPerQuality,
                      "All streams"
                    )
                  })}
                  ${this.renderActionRow({
                    focusKey: "integration:debrid:sizeRange",
                    title: t("debrid_stream_size_range_title", {}, "Size range"),
                    subtitle: t(
                      "debrid_stream_size_range_subtitle",
                      {},
                      "Filter streams by file size."
                    ),
                    value: debridSizeRangeLabel(
                      streamPreferences.sizeMinGb,
                      streamPreferences.sizeMaxGb
                    )
                  })}
                  ${debridRuleRows(streamPreferences)
                    .map((row) =>
                      this.renderActionRow({
                        focusKey: `integration:debrid:pref:${row.field}`,
                        title: t(row.titleKey, {}, row.field),
                        subtitle: t(row.subtitleKey, {}, ""),
                        value: debridSelectionCountLabel(row.selectedValues)
                      })
                    )
                    .join("")}
                `
                : ""
            }
          </div>
        </div>
      `;
    }

    if (key === "tmdb") {
      const toggleTmdbSetting = (field) => {
        TmdbSettingsStore.set({ [field]: !TmdbSettingsStore.get()[field] });
      };
      this.actionMap.set("integration:tmdb:enabled", () => {
        TmdbSettingsStore.set({ enabled: !TmdbSettingsStore.get().enabled });
      });
      this.actionMap.set("integration:tmdb:key", () => {
        this.openTextDialog({
          title: "TMDB API Key",
          value: TmdbSettingsStore.get().apiKey || "",
          sensitive: true,
          placeholder: "Enter your TMDB API key",
          returnFocusKey: "integration:tmdb:key",
          clearLabel: t("common.clear", {}, "Clear"),
          onClear: () => {
            TmdbSettingsStore.clearApiKey();
            return true;
          },
          onSubmit: (value) => {
            const apiKey = String(value || "").trim();
            if (!apiKey) {
              if (this.textDialog) {
                this.textDialog.statusMessage = "Enter a TMDB API key or choose Clear.";
                this.textDialog.statusKind = "error";
              }
              return false;
            }
            TmdbSettingsStore.setApiKey(apiKey);
            if (!TmdbSettingsStore.get().enabled) TmdbSettingsStore.set({ enabled: true });
            return true;
          }
        });
      });
      this.actionMap.set("integration:tmdb:modernHome", () => {
        toggleTmdbSetting("modernHomeEnabled");
      });
      this.actionMap.set("integration:tmdb:continueWatching", () => {
        toggleTmdbSetting("enrichContinueWatching");
      });
      this.actionMap.set("integration:tmdb:searchSuggestions", () => {
        toggleTmdbSetting("searchSuggestions");
      });
      this.actionMap.set("integration:tmdb:artwork", () => {
        toggleTmdbSetting("useArtwork");
      });
      this.actionMap.set("integration:tmdb:basic", () => {
        toggleTmdbSetting("useBasicInfo");
      });
      this.actionMap.set("integration:tmdb:details", () => {
        toggleTmdbSetting("useDetails");
      });
      this.actionMap.set("integration:tmdb:releaseDates", () => {
        toggleTmdbSetting("useReleaseDates");
      });
      this.actionMap.set("integration:tmdb:credits", () => {
        toggleTmdbSetting("useCredits");
      });
      this.actionMap.set("integration:tmdb:productions", () => {
        toggleTmdbSetting("useProductions");
      });
      this.actionMap.set("integration:tmdb:networks", () => {
        toggleTmdbSetting("useNetworks");
      });
      this.actionMap.set("integration:tmdb:episodes", () => {
        toggleTmdbSetting("useEpisodes");
      });
      this.actionMap.set("integration:tmdb:trailers", () => {
        toggleTmdbSetting("useTrailers");
      });
      this.actionMap.set("integration:tmdb:moreLikeThis", () => {
        toggleTmdbSetting("useMoreLikeThis");
      });
      this.actionMap.set("integration:tmdb:collections", () => {
        toggleTmdbSetting("useCollections");
      });
      this.actionMap.set("integration:tmdb:language", () => {
        this.openOptionDialog({
          title: t("settings.dialogs.selectTmdbLanguage"),
          options: TMDB_LANGUAGE_OPTIONS,
          selectedId: normalizeTmdbLanguageCode(TmdbSettingsStore.get().language),
          returnFocusKey: "integration:tmdb:language",
          onSelect: (option) => {
            TmdbSettingsStore.set({ language: option.id });
          }
        });
      });
      return `
        ${this.renderSectionHeader({ labelKey: "settings.integration.tmdb.label", subtitleKey: "settings.integration.tmdb.subtitle" })}
        <div class="settings-group-card settings-group-card-fill">
          <div class="settings-stack">
            ${this.renderActionRow({
              focusKey: "integration:back",
              title: t("settings.integration.backToIntegrations.title"),
              subtitle: t("settings.integration.backToIntegrations.subtitle"),
              icon: "back"
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:enabled",
              title: t("settings.integration.tmdb.enable.title"),
              subtitle: t("settings.integration.tmdb.enable.subtitle"),
              checked: Boolean(model.tmdb.enabled)
            })}
            ${this.renderActionRow({
              focusKey: "integration:tmdb:key",
              title: "TMDB API Key",
              subtitle: "Used for TMDB metadata, cast photos, credits, and metadata fallback.",
              value: model.tmdb.apiKey ? "Configured" : "Not configured",
              icon: "vpn_key"
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:modernHome",
              title: isDesktopBrowser
                ? "Enable Home enrichment"
                : t("tmdb_modern_home_title", {}, "Enable on Modern Home"),
              subtitle: isDesktopBrowser
                ? "Apply TMDB enrichment to Home hero and cards."
                : t(
                    "tmdb_modern_home_subtitle",
                    {},
                    "Also apply TMDB enrichment to Modern Home hero and focused cards"
                  ),
              checked: Boolean(model.tmdb.modernHomeEnabled),
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:continueWatching",
              title: t("tmdb_enrich_continue_watching_title", {}, "Enrich Continue Watching"),
              subtitle: t(
                "tmdb_enrich_continue_watching_subtitle",
                {},
                "Apply TMDB enrichment to Continue Watching items"
              ),
              checked: model.tmdb.enrichContinueWatching !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:searchSuggestions",
              title: "Search suggestions",
              subtitle: "Show TMDB title suggestions while typing in the search bar.",
              checked: model.tmdb.searchSuggestions !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderActionRow({
              focusKey: "integration:tmdb:language",
              title: t("settings.integration.tmdb.language.title"),
              subtitle: t("settings.integration.tmdb.language.subtitle"),
              value: labelForTmdbLanguage(model.tmdb.language),
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:artwork",
              title: t("settings.integration.tmdb.artwork.title"),
              subtitle: t("settings.integration.tmdb.artwork.subtitle"),
              checked: Boolean(model.tmdb.useArtwork),
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:basic",
              title: t("settings.integration.tmdb.basicInfo.title"),
              subtitle: t("settings.integration.tmdb.basicInfo.subtitle"),
              checked: Boolean(model.tmdb.useBasicInfo),
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:details",
              title: t("settings.integration.tmdb.details.title"),
              subtitle: t("settings.integration.tmdb.details.subtitle"),
              checked: Boolean(model.tmdb.useDetails),
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:releaseDates",
              title: t("tmdb_release_dates_title", {}, "Release Dates"),
              subtitle: t("tmdb_release_dates_subtitle", {}, "Release and air dates from TMDB"),
              checked: model.tmdb.useReleaseDates !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:credits",
              title: t("tmdb_credits_title", {}, "Credits"),
              subtitle: t(
                "tmdb_credits_subtitle",
                {},
                "Cast with photos, director, and writer from TMDB"
              ),
              checked: model.tmdb.useCredits !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:productions",
              title: t("tmdb_productions_title", {}, "Productions"),
              subtitle: t("tmdb_productions_subtitle", {}, "Production companies from TMDB"),
              checked: model.tmdb.useProductions !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:networks",
              title: t("tmdb_networks_title", {}, "Networks"),
              subtitle: t("tmdb_networks_subtitle", {}, "Networks with logos from TMDB"),
              checked: model.tmdb.useNetworks !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:episodes",
              title: t("tmdb_episodes_title", {}, "Episodes"),
              subtitle: t(
                "tmdb_episodes_subtitle",
                {},
                "Episode titles, overviews, thumbnails, and runtime from TMDB"
              ),
              checked: model.tmdb.useEpisodes !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:trailers",
              title: t("tmdb_trailers_title", {}, "Trailers"),
              subtitle: t(
                "tmdb_trailers_subtitle",
                {},
                "Trailer candidates from TMDB videos for the detail trailer section"
              ),
              checked: model.tmdb.useTrailers !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:moreLikeThis",
              title: t("tmdb_more_like_this_title", {}, "More Like This"),
              subtitle: t(
                "tmdb_more_like_this_subtitle",
                {},
                "TMDB recommendation backdrops on detail page"
              ),
              checked: model.tmdb.useMoreLikeThis !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:collections",
              title: t("tmdb_collections_title", {}, "Collections"),
              subtitle: t(
                "tmdb_collections_subtitle",
                {},
                "TMDB movie collections in release order"
              ),
              checked: model.tmdb.useCollections !== false,
              disabled: !model.tmdb.enabled
            })}
          </div>
        </div>
      `;
    }

    if (key === "mdblist") {
      const toggleMdbListSetting = (field) => {
        MdbListSettingsStore.set({ [field]: !MdbListSettingsStore.get()[field] });
      };
      this.actionMap.set("integration:mdblist:enabled", () => {
        MdbListSettingsStore.set({ enabled: !MdbListSettingsStore.get().enabled });
      });
      this.actionMap.set("integration:mdblist:key", () => {
        this.openTextDialog({
          title: t("settings.integration.mdblist.dialog.title"),
          value: MdbListSettingsStore.get().apiKey || "",
          placeholder: t("settings.integration.mdblist.dialog.placeholder"),
          returnFocusKey: "integration:mdblist:key",
          clearLabel: t("common.clear", {}, t("action_clear", {}, "Clear")),
          onClear: () => {
            MdbListSettingsStore.set({ apiKey: "" });
            return true;
          },
          onSubmit: async (value) => {
            const trimmed = String(value || "").trim();
            if (trimmed) {
              if (this.textDialog) {
                this.textDialog.statusMessage = t("action_saving", {}, "Saving...");
                this.textDialog.statusKind = "info";
                await this.render({ refreshModel: false });
              }
              const valid = await mdbListRepository.validateApiKey(trimmed);
              if (!valid) {
                if (this.textDialog) {
                  this.textDialog.statusMessage = t("settings.integration.mdblist.invalidApiKey");
                  this.textDialog.statusKind = "error";
                }
                return false;
              }
            }
            MdbListSettingsStore.set({ apiKey: trimmed });
            return true;
          }
        });
      });
      [
        ["trakt", "showTrakt"],
        ["imdb", "showImdb"],
        ["tmdb", "showTmdb"],
        ["letterboxd", "showLetterboxd"],
        ["tomatoes", "showTomatoes"],
        ["audience", "showAudience"],
        ["metacritic", "showMetacritic"],
        ["mal", "showMal"]
      ].forEach(([provider, field]) => {
        this.actionMap.set(`integration:mdblist:${provider}`, () => toggleMdbListSetting(field));
      });

      return `
        ${this.renderSectionHeader({ labelKey: "settings.integration.mdblist.label", subtitleKey: "settings.integration.mdblist.subtitle" })}
        <div class="settings-group-card settings-group-card-fill">
          <div class="settings-stack">
            ${this.renderActionRow({
              focusKey: "integration:back",
              title: t("settings.integration.backToIntegrations.title"),
              subtitle: t("settings.integration.backToIntegrations.subtitle"),
              icon: "back"
            })}
            ${this.renderToggleRow({
              focusKey: "integration:mdblist:enabled",
              title: t("settings.integration.mdblist.enable.title"),
              subtitle: t("settings.integration.mdblist.enable.subtitle"),
              checked: Boolean(model.mdbList.enabled)
            })}
            ${this.renderActionRow({
              focusKey: "integration:mdblist:key",
              title: t("settings.integration.mdblist.apiKey.title"),
              subtitle: t("settings.integration.mdblist.apiKey.subtitle"),
              value: maskValue(model.mdbList.apiKey, t("common.notSet")),
              disabled: !model.mdbList.enabled
            })}
            ${[
              ["trakt", "showTrakt"],
              ["imdb", "showImdb"],
              ["tmdb", "showTmdb"],
              ["letterboxd", "showLetterboxd"],
              ["tomatoes", "showTomatoes"],
              ["audience", "showAudience"],
              ["metacritic", "showMetacritic"],
              ["mal", "showMal"]
            ]
              .map(([provider, field]) =>
                this.renderToggleRow({
                  focusKey: `integration:mdblist:${provider}`,
                  title: t(`settings.integration.mdblist.${provider}.title`),
                  subtitle: t(`settings.integration.mdblist.${provider}.subtitle`),
                  checked: model.mdbList[field] !== false,
                  disabled: !model.mdbList.enabled
                })
              )
              .join("")}
          </div>
        </div>
      `;
    }

    this.actionMap.set("integration:animeskip:enabled", () => {
      AnimeSkipSettingsStore.set({ enabled: !AnimeSkipSettingsStore.get().enabled });
    });
    this.actionMap.set("integration:animeskip:id", () => {
      this.openTextDialog({
        title: t("settings.integration.animeskip.clientId.prompt"),
        value: AnimeSkipSettingsStore.get().clientId || "",
        // The client id is a credential: the editor masks it like a password, and the
        // saved value is shown as dots everywhere it is only being referenced.
        sensitive: true,
        returnFocusKey: "integration:animeskip:id",
        onSubmit: (value) => {
          AnimeSkipSettingsStore.set({ clientId: String(value).trim() });
          return true;
        }
      });
    });

    return `
      ${this.renderSectionHeader({ labelKey: "settings.integration.animeskip.label", subtitleKey: "settings.integration.animeskip.subtitle" })}
      <div class="settings-group-card settings-group-card-fill">
        <div class="settings-stack">
          ${this.renderActionRow({
            focusKey: "integration:back",
            title: t("settings.integration.backToIntegrations.title"),
            subtitle: t("settings.integration.backToIntegrations.subtitle"),
            icon: "back"
          })}
          ${this.renderToggleRow({
            focusKey: "integration:animeskip:enabled",
            title: t("settings.integration.animeskip.enable.title"),
            subtitle: t("settings.integration.animeskip.enable.subtitle"),
            checked: Boolean(model.animeSkip.enabled)
          })}
          ${this.renderActionRow({
            focusKey: "integration:animeskip:id",
            title: t("settings.integration.animeskip.clientId.title"),
            subtitle: t("settings.integration.animeskip.clientId.subtitle"),
            value: maskSecret(model.animeSkip.clientId, t("common.notSet")),
            disabled: !model.animeSkip.enabled
          })}
        </div>
      </div>
    `;
  },

  renderBrowserIntegrationDetail(model, service) {
    // Reuse native rows and their original handlers, credential/capability gates,
    // masking, and dialogs. Only their grouping changes in the browser.
    const template = document.createElement("template");
    template.innerHTML = this.renderIntegrationDetail(model, service);
    const rows = new Map(
      Array.from(
        template.content.querySelectorAll(".settings-action-row[data-focus-key]"),
        (row) => [row.dataset.focusKey, row.outerHTML]
      )
    );
    const groups = integrationControlGroups([...rows.keys()], service);
    const titleKeys = {
      accounts: "settings_integrations_accounts",
      playback: "settings_integrations_playback",
      preferences: "settings_integrations_preferences",
      formatting: "settings_integrations_formatting",
      connection: "settings_integrations_connection",
      usage: "settings_integrations_usage",
      information: "settings_integrations_information",
      more: "settings_integrations_more",
      ratings: "settings_integrations_ratings",
      additional: "settings_integrations_additional"
    };
    const hints = {
      accounts: t("settings_integrations_accounts_hint"),
      preferences: t("settings_integrations_preferences_hint"),
      ratings: t("settings_integrations_ratings_hint")
    };
    const groupById = new Map(groups.map((group) => [group.id, group]));
    const cardsFor = (keys, extraClass = "") =>
      `<div class="settings-setting-card-grid${extraClass ? ` ${extraClass}` : ""}">${keys
        .map((key) => rows.get(key) || "")
        .filter(Boolean)
        .join("")}</div>`;
    const section = (id, content, { hint = "" } = {}) => {
      if (!groupById.has(id)) return "";
      const heading = titleKeys[id] ? t(titleKeys[id]) : id;
      return `<section class="settings-integration-section" data-integration-group="${id}"><div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(heading)}</div></div>${hint ? `<p class="settings-integration-hint">${escapeHtml(hint)}</p>` : ""}${content}</section>`;
    };
    if (service === "debrid") {
      const accounts = groupById.get("accounts");
      const playback = groupById.get("playback");
      const preferences = groupById.get("preferences");
      const formatting = groupById.get("formatting");
      const additional = groupById.get("additional");
      const preferenceRows = preferences
        ? preferences.keys.filter((key) => !key.includes(":pref:"))
        : [];
      const preferenceRuleKeys = preferences
        ? preferences.keys.filter((key) => key.includes(":pref:"))
        : [];
      const preferencesBody = [
        preferenceRows.length ? cardsFor(preferenceRows) : "",
        ...debridRuleGroups(preferenceRuleKeys).map(
          (rule) =>
            `<section class="settings-integration-rule"><div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t(`settings_integrations_rule_${rule.attribute}`))}</div></div>${cardsFor(rule.keys, "settings-integration-rule-choices")}</section>`
        )
      ].join("");
      return [
        accounts
          ? `<div class="settings-integration-section" data-integration-group="accounts">${cardsFor(accounts.keys, "settings-integration-provider-cards")}</div>`
          : "",
        section("playback", playback ? cardsFor(playback.keys) : ""),
        section("preferences", preferencesBody, { hint: hints.preferences || "" }),
        section("formatting", formatting ? cardsFor(formatting.keys) : ""),
        section("additional", additional ? cardsFor(additional.keys) : "")
      ].join("");
    }
    return groups
      .map((group) => section(group.id, cardsFor(group.keys), { hint: hints[group.id] || "" }))
      .join("");
  },

  renderBrowserIntegrations(model) {
    this.ensureExpandedState("integration");
    this.integrationSettingsContentId ||= `settings-integrations-${++settingsPlaybackContentSequence}`;
    const wide = this.usesSettingsPanels();
    const active = activeIntegrationService(this.integrationView, wide);
    const titles = {
      debrid: t("settings.integration.debrid.label"),
      tmdb: "TMDB",
      mdblist: "MDBList",
      animeskip: "AnimeSkip"
    };
    const descriptions = {
      debrid: t("settings.integration.debrid.subtitle"),
      tmdb: t("settings.integration.tmdb.subtitle"),
      mdblist: t("settings.integration.mdblist.subtitle"),
      animeskip: t("settings.integration.animeskip.subtitle")
    };
    const serviceLogos = {
      debrid: "assets/icons/connected_services.svg",
      tmdb: "assets/icons/tmdb_logo.svg",
      mdblist: "assets/icons/mdblist_logo.svg",
      animeskip: "assets/icons/anime_skip_logo.svg"
    };
    const onOff = (value) =>
      t(value ? "settings_state_on" : "settings_state_off", {}, value ? "On" : "Off");
    const credential = (value) =>
      t(value ? "settings_integrations_key_set" : "settings_integrations_key_not_set");
    const count = DebridProviders.configuredServices(model.debrid).length;
    const summaries = {
      debrid: t(
        count === 1 ? "settings_integrations_account_one" : "settings_integrations_accounts_count",
        { count }
      ),
      tmdb: `${onOff(model.tmdb.enabled)} · ${credential(model.tmdb.apiKey)}`,
      mdblist: `${onOff(model.mdbList.enabled)} · ${credential(model.mdbList.apiKey)}`,
      animeskip: `${onOff(model.animeSkip.enabled)} · ${
        model.animeSkip.clientId
          ? t("settings_animeskip_client_id_set", {}, "Client ID set")
          : t("settings_animeskip_client_id_not_set", {}, "Client ID not set")
      }`
    };
    INTEGRATION_SERVICES.forEach((id) => {
      const key = `integration:service:${id}`;
      this.actionMap.set(key, () => {
        this.integrationView =
          !this.usesSettingsPanels() && activeIntegrationService(this.integrationView, false) === id
            ? "hub"
            : id;
        this.contentFocusKey = key;
      });
    });
    const card = (id, mobile) => {
      const key = `integration:service:${id}`;
      const bodyId = `${this.integrationSettingsContentId}-${id}`;
      return `<button type="button" class="settings-integration-service settings-integration-service-${id}${mobile ? " settings-integration-service-mobile" : ""} settings-content-focusable focusable" data-integration-card="${id}" data-zone="content" data-role="section-toggle" ${mobile ? `aria-expanded="${active === id}"` : `aria-pressed="${active === id}"`} aria-controls="${bodyId}" ${this.registerAction(key, this.actionMap.get(key))}><span class="settings-integration-icon" aria-hidden="true"><img src="${escapeHtml(serviceLogos[id])}" alt="" /></span><span class="settings-integration-copy"><span class="settings-integration-name">${escapeHtml(titles[id])}</span><span class="settings-integration-summary">${escapeHtml(summaries[id])}</span></span>${mobile ? `<span class="settings-integration-chevron" aria-hidden="true">${iconSvg(ROW_ICONS.expand, "settings-row-icon")}</span>` : ""}</button>`;
    };
    const panels = INTEGRATION_SERVICES.map(
      (id) =>
        `<section class="settings-integration-topic${active === id ? " is-open" : ""}" data-integration-service="${id}">${card(id, true)}<div class="settings-integration-service-body" role="region" aria-label="${escapeHtml(titles[id])}" id="${this.integrationSettingsContentId}-${id}"${active === id ? "" : " hidden"}>${active === id ? `<div class="settings-integration-detail-heading"><div><h2>${escapeHtml(titles[id])}</h2><p>${escapeHtml(descriptions[id])}</p></div>${id === "debrid" ? `<span class="settings-integration-status">${escapeHtml(t("debrid_experimental_notice"))}</span>` : ""}</div>${id === "debrid" ? `<p class="settings-integration-mobile-notice">${escapeHtml(t("debrid_experimental_notice"))}</p>` : ""}${this.renderBrowserIntegrationDetail(model, id)}` : ""}</div></section>`
    ).join("");
    return (
      this.renderSectionHeader(SECTION_META.find((item) => item.id === "integration")) +
      `<div class="settings-integration-content"><div class="settings-integration-services" aria-label="${escapeHtml(t("settings_integrations_services"))}">${INTEGRATION_SERVICES.map((id) => card(id, false)).join("")}</div>${panels}</div>`
    );
  },

  renderIntegrationSection(model) {
    if (isDesktopSettingsBrowser()) return this.renderBrowserIntegrations(model);
    if (this.integrationView && this.integrationView !== "hub") {
      return this.renderIntegrationDetail(model, this.integrationView);
    }
    return this.renderIntegrationHub();
  },

  renderBrowserFusion(model, sourcesHtml) {
    const badges = model.streamBadgeSettings || StreamBadgeSettingsStore.get();
    const placement = String(badges.badgePlacement).toUpperCase() === "TOP" ? "top" : "bottom";
    const controls =
      this.renderToggleRow({
        focusKey: "streams:toggle:filenameLabels",
        title: t("settings_fusion_filename_labels"),
        subtitle: FILENAME_ESTIMATE_NOTICE + " " + t("settings_fusion_labels_first"),
        checked: badges.showPlaybackLabels !== false
      }) +
      this.renderToggleRow({
        focusKey: "streams:toggle:sizeBadges",
        title: t("settings_stream_size_badges_title"),
        subtitle: t("settings_stream_size_badges_description"),
        checked: badges.showFileSizeBadges !== false
      }) +
      this.renderToggleRow({
        focusKey: "streams:toggle:addonLogo",
        title: t("settings_stream_addon_logo_title"),
        subtitle: t("settings_stream_addon_logo_description"),
        checked: badges.showAddonLogo === true
      }) +
      this.renderActionRow({
        focusKey: "streams:badgePlacement",
        title: t("settings_stream_badge_position_title"),
        subtitle: t("settings_stream_badge_position_description"),
        value: t(`settings_stream_badge_position_${placement}`)
      });
    return (
      this.renderSectionHeader(SECTION_META.find((item) => item.id === "streams")) +
      `<div class="settings-fusion-workspace">
        <div class="settings-fusion-settings">
          <section class="settings-design-card settings-fusion-display">
            <h2>${escapeHtml(t("settings_stream_appearance_group"))}</h2>
            <p class="settings-design-hint">${escapeHtml(t("settings_fusion_display_hint"))}</p>
            <div class="settings-stack">${controls}</div>
          </section>
          <section class="settings-design-card settings-fusion-sources">${sourcesHtml}</section>
        </div>
        <div class="settings-fusion-live-example">${this.renderSettingsStreamPreview(model)}</div>
      </div>`
    );
  },

  renderStreamsSection(model) {
    this.actionMap.set("streams:toggle:filenameLabels", () => {
      const current = StreamBadgeSettingsStore.get();
      StreamBadgeSettingsStore.set({ showPlaybackLabels: current.showPlaybackLabels === false });
    });
    // A section that throws leaves the shell mounted and the page blank, which is
    // indistinguishable from a dead app. Say what broke instead, and keep the message in
    // the console where it can be copied.
    try {
      return this.buildStreamsSection(model);
    } catch (error) {
      console.error("[Settings] streams section failed", error);
      return `<p class="settings-row-subtitle">${escapeHtml(
        t("settings_stream_section_failed", {}, "This section could not be shown.")
      )}<br><code>${escapeHtml(String(error?.message || error || "unknown error"))}</code></p>`;
    }
  },

  buildStreamsSection(model) {
    const isDesktopBrowser = isDesktopSettingsBrowser();
    const badgeSettings = model.streamBadgeSettings || StreamBadgeSettingsStore.get();
    const rules = badgeSettings.rules || { imports: [] };
    const imports = Array.isArray(rules.imports) ? rules.imports : [];
    const previewSourceUrl = String(this.streamBadgePreviewSourceUrl || "").trim();
    const previewImport = previewSourceUrl
      ? imports.find(
          (importItem) =>
            String(importItem?.sourceUrl || "")
              .trim()
              .toLowerCase() === previewSourceUrl.toLowerCase()
        )
      : null;

    this.actionMap.set("streams:add", () => {
      this.openTextDialog({
        title: t("settings_stream_badge_urls_title", {}, "Fusion badge URLs"),
        value: "",
        placeholder: "https://...",
        returnFocusKey: "streams:add",
        onSubmit: async (value) => {
          const result = await StreamBadgeSettingsStore.importStreamBadgeRulesFromUrl(value);
          if (result.status !== "success") {
            if (this.textDialog) {
              this.textDialog.statusMessage =
                result.message ||
                t("settings_fusion_badges_empty", {}, "No Fusion badge URLs imported.");
              this.textDialog.statusKind = "error";
            }
            return false;
          }
          this.streamBadgePreviewSourceUrl =
            result.rules?.imports?.[0]?.sourceUrl || this.streamBadgePreviewSourceUrl || null;
          return true;
        }
      });
    });

    this.actionMap.set("streams:toggle:sizeBadges", () => {
      StreamBadgeSettingsStore.setShowFileSizeBadges(!badgeSettings.showFileSizeBadges);
    });

    this.actionMap.set("streams:toggle:addonLogo", () => {
      StreamBadgeSettingsStore.setShowAddonLogo(!badgeSettings.showAddonLogo);
    });

    const badgePlacement =
      String(badgeSettings.badgePlacement || "BOTTOM")
        .trim()
        .toUpperCase() === "TOP"
        ? "TOP"
        : "BOTTOM";
    const badgePlacementOptions = [
      { id: "BOTTOM", label: t("settings_stream_badge_position_bottom", {}, "Bottom") },
      { id: "TOP", label: t("settings_stream_badge_position_top", {}, "Top") }
    ];
    this.actionMap.set("streams:badgePlacement", () => {
      this.openOptionDialog({
        title: t("settings_stream_badge_position_dialog_title", {}, "Badge position"),
        subtitle: t(
          "settings_stream_badge_position_dialog_description",
          {},
          "Select where stream badges appear on stream cards."
        ),
        options: badgePlacementOptions,
        selectedId: badgePlacement,
        returnFocusKey: "streams:badgePlacement",
        onSelect: (option) => StreamBadgeSettingsStore.setBadgePlacement(option.id)
      });
    });

    this.actionMap.set("streams:preview:close", () => {
      this.streamBadgePreviewSourceUrl = null;
    });

    this.actionMap.set("streams:sources:toggle", () => {
      this.streamBadgeSourcesExpanded = !this.streamBadgeSourcesExpanded;
      if (!this.streamBadgeSourcesExpanded) {
        this.streamBadgePreviewSourceUrl = null;
      }
    });

    const openFusionSourceEditor = (sourceUrl, returnFocusKey) => {
      this.openTextDialog({
        title: t("settings_fusion_badge_url_label", {}, "Fusion badge JSON URL"),
        value: sourceUrl,
        placeholder: "https://...",
        returnFocusKey,
        onSubmit: async (nextValue) => {
          const trimmed = String(nextValue || "").trim();
          if (!trimmed) {
            if (this.textDialog) {
              this.textDialog.statusMessage = "Enter a badge JSON URL.";
              this.textDialog.statusKind = "error";
            }
            return false;
          }
          if (trimmed.toLowerCase() === sourceUrl.toLowerCase()) {
            return true;
          }
          const result = await StreamBadgeSettingsStore.importStreamBadgeRulesFromUrl(trimmed);
          if (result.status !== "success") {
            if (this.textDialog) {
              this.textDialog.statusMessage =
                result.message ||
                t("settings_fusion_badges_empty", {}, "No Fusion badge URLs imported.");
              this.textDialog.statusKind = "error";
            }
            return false;
          }
          StreamBadgeSettingsStore.deleteStreamBadgeRulesSource(sourceUrl);
          this.streamBadgePreviewSourceUrl = result.rules?.imports?.[0]?.sourceUrl || trimmed;
          return true;
        }
      });
    };

    if (!isDesktopBrowser) {
      imports.forEach((importItem, index) => {
        const focusKey = `streams:import:${index}`;
        this.actionMap.set(focusKey, () => {
          const sourceUrl = String(importItem?.sourceUrl || "").trim();
          const sourceDisplay = getFusionSourceDisplay(sourceUrl, index);
          const options = [];
          if (imports.length > 1 && !importItem.isActive) {
            options.push({ id: "activate", label: "Activate" });
          }
          options.push({ id: "edit", label: "Edit URL" });
          options.push({ id: "preview", label: "Preview" });
          options.push({ id: "delete", label: "Delete" });
          options.push({ id: "cancel", labelKey: "action_cancel", label: "Cancel" });
          this.openOptionDialog({
            title: isDesktopBrowser
              ? sourceDisplay.title
              : sourceUrl || t("settings_stream_badge_urls_title", {}, "Fusion badge URLs"),
            subtitle: isDesktopBrowser ? sourceDisplay.subtitle : "",
            options,
            selectedId: "preview",
            returnFocusKey: focusKey,
            onSelect: async (option) => {
              if (option.id === "activate") {
                StreamBadgeSettingsStore.setActiveStreamBadgeRulesSource(sourceUrl);
                this.streamBadgePreviewSourceUrl = sourceUrl;
                return true;
              }
              if (option.id === "preview") {
                this.streamBadgePreviewSourceUrl = sourceUrl;
                return true;
              }
              if (option.id === "delete") {
                StreamBadgeSettingsStore.deleteStreamBadgeRulesSource(sourceUrl);
                if (
                  previewSourceUrl &&
                  previewSourceUrl.toLowerCase() === sourceUrl.toLowerCase()
                ) {
                  this.streamBadgePreviewSourceUrl = null;
                }
                return true;
              }
              if (option.id === "edit") {
                openFusionSourceEditor(sourceUrl, focusKey);
                return true;
              }
              return true;
            }
          });
        });
      });
    }

    const sourceRowsHtml = imports
      .map((importItem, index) => {
        const sourceUrl = String(importItem?.sourceUrl || "").trim();
        const sourceDisplay = getFusionSourceDisplay(sourceUrl, index);
        const enabledCount = Array.isArray(importItem?.filters)
          ? importItem.filters.filter((filter) => filter?.isEnabled !== false).length
          : 0;
        const groupCount = Array.isArray(importItem?.groups) ? importItem.groups.length : 0;
        const statusLabel =
          importItem?.isActive === false
            ? t("settings_fusion_badge_url_inactive", {}, "Inactive")
            : t("settings_fusion_badge_url_active", {}, "Active");
        const summary = t(
          "settings_fusion_badge_url_status_summary",
          [statusLabel, enabledCount, groupCount],
          `${statusLabel}, ${enabledCount} enabled badges, ${groupCount} groups`
        );
        if (isDesktopBrowser) {
          const actionPrefix = `streams:import:${index}`;
          const isActive = importItem?.isActive !== false;
          this.actionMap.set(`${actionPrefix}:preview`, () => {
            this.streamBadgePreviewSourceUrl = sourceUrl;
          });
          this.actionMap.set(`${actionPrefix}:edit`, () => {
            openFusionSourceEditor(sourceUrl, `${actionPrefix}:edit`);
          });
          this.actionMap.set(`${actionPrefix}:delete`, () => {
            StreamBadgeSettingsStore.deleteStreamBadgeRulesSource(sourceUrl);
            if (previewSourceUrl && previewSourceUrl.toLowerCase() === sourceUrl.toLowerCase()) {
              this.streamBadgePreviewSourceUrl = null;
            }
          });
          if (!isActive) {
            this.actionMap.set(`${actionPrefix}:activate`, () => {
              StreamBadgeSettingsStore.setActiveStreamBadgeRulesSource(sourceUrl);
              this.streamBadgePreviewSourceUrl = sourceUrl;
            });
          }
          return `
            <article class="settings-fusion-source-card${isActive ? " is-active" : ""}">
              <div class="settings-fusion-source-copy">
                <div class="settings-row-title">${escapeHtml(sourceDisplay.title)}</div>
                <div class="settings-row-subtitle">${escapeHtml(sourceDisplay.subtitle)}</div>
                <div class="settings-row-subtitle settings-fusion-source-meta">${escapeHtml(summary)}</div>
              </div>
              <div class="settings-fusion-source-actions" aria-label="${escapeHtml(sourceDisplay.title)} actions">
                <button class="settings-fusion-source-action settings-content-focusable focusable"
                        data-zone="content"
                        ${this.registerAction(`${actionPrefix}:preview`, this.actionMap.get(`${actionPrefix}:preview`))}>
                  Preview
                </button>
                <button class="settings-fusion-source-action settings-content-focusable focusable"
                        data-zone="content"
                        ${this.registerAction(`${actionPrefix}:edit`, this.actionMap.get(`${actionPrefix}:edit`))}>
                  Edit
                </button>
                <button class="settings-fusion-source-action settings-fusion-source-action-danger settings-content-focusable focusable"
                        data-zone="content"
                        ${this.registerAction(`${actionPrefix}:delete`, this.actionMap.get(`${actionPrefix}:delete`))}>
                  Delete
                </button>
                ${
                  isActive
                    ? `<button class="settings-fusion-source-action is-disabled" disabled title="One Fusion source must remain active.">
                         Deactivate
                       </button>`
                    : `<button class="settings-fusion-source-action settings-content-focusable focusable"
                               data-zone="content"
                               ${this.registerAction(`${actionPrefix}:activate`, this.actionMap.get(`${actionPrefix}:activate`))}>
                         Activate
                       </button>`
                }
              </div>
            </article>
          `;
        }
        return this.renderActionRow({
          focusKey: `streams:import:${index}`,
          title: sourceUrl || `Badge URL ${index + 1}`,
          subtitle: summary,
          value: statusLabel,
          classes: ""
        });
      })
      .join("");
    const previewHtml = previewImport
      ? this.renderStreamBadgePreviewCard(previewImport, imports.indexOf(previewImport))
      : "";
    const emptyHtml = imports.length
      ? ""
      : `<p class="settings-row-subtitle">${escapeHtml(t("settings_fusion_badges_empty", {}, "No Fusion badge URLs imported."))}</p>`;
    const importLimitReached = imports.length >= STREAM_BADGE_IMPORT_LIMIT;
    const desktopSourcesBodyHtml = this.streamBadgeSourcesExpanded
      ? `
          <div class="settings-fusion-sources-actions">
            <button class="settings-fusion-sources-import settings-content-focusable focusable${importLimitReached ? " is-disabled" : ""}"
                    data-zone="content"
                    ${this.registerAction("streams:add", importLimitReached ? () => {} : this.actionMap.get("streams:add"))}
                    ${importLimitReached ? 'disabled aria-disabled="true"' : ""}>
              ${escapeHtml(t("action_import", {}, "Import"))}
            </button>
          </div>
          ${sourceRowsHtml || emptyHtml}
          ${previewHtml}
        `
      : "";
    const desktopSourcesHtml = this.renderCollapsibleRow({
      focusKey: "streams:sources:toggle",
      title: "Fusion Badge Sources",
      subtitle: `Save up to ${STREAM_BADGE_IMPORT_LIMIT} sources. One source is active at a time.`,
      expanded: this.streamBadgeSourcesExpanded,
      bodyHtml: desktopSourcesBodyHtml,
      classes: "settings-collapsible-fusion"
    });

    if (isDesktopBrowser) return this.renderBrowserFusion(model, desktopSourcesHtml);
    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "streams"))}
      ${this.renderSettingsStreamPreview(model)}
      <div class="settings-group-card settings-group-card-fill settings-fusion-content">
        <div class="settings-stack">
          <div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("settings_stream_appearance_group", {}, "Card appearance"))}</div></div>
          ${this.renderToggleRow({ focusKey: "streams:toggle:filenameLabels", title: "Filename playback labels", subtitle: FILENAME_ESTIMATE_NOTICE + " Labels appear first in the badge row.", checked: badgeSettings.showPlaybackLabels !== false })}
        ${this.renderToggleRow({
          focusKey: "streams:toggle:sizeBadges",
          title: t("settings_stream_size_badges_title", {}, "Size badges"),
          subtitle: t(
            "settings_stream_size_badges_description",
            {},
            "Show file size badges in stream results and player source panels."
          ),
          checked: badgeSettings.showFileSizeBadges !== false
        })}
          ${this.renderToggleRow({
            focusKey: "streams:toggle:addonLogo",
            title: t("settings_stream_addon_logo_title", {}, "Addon logo"),
            subtitle: t(
              "settings_stream_addon_logo_description",
              {},
              "Show addon logo and name next to stream sources."
            ),
            checked: badgeSettings.showAddonLogo === true
          })}
          ${this.renderActionRow({
            focusKey: "streams:badgePlacement",
            title: t("settings_stream_badge_position_title", {}, "Badge position"),
            subtitle: t(
              "settings_stream_badge_position_description",
              {},
              "Choose whether Fusion and size badges appear above or below stream cards."
            ),
            value:
              badgePlacementOptions.find((option) => option.id === badgePlacement)?.label ||
              badgePlacementOptions[0].label
          })}
          ${
            isDesktopBrowser
              ? desktopSourcesHtml
              : `${this.renderActionRow({
                  focusKey: "streams:add",
                  title: t("settings_stream_badge_urls_title", {}, "Fusion badge URLs"),
                  subtitle: t(
                    "settings_stream_badge_urls_description",
                    [STREAM_BADGE_IMPORT_LIMIT],
                    `Import up to ${STREAM_BADGE_IMPORT_LIMIT} Fusion-style stream badge JSON URLs.`
                  ),
                  value: t("action_import", {}, "Import")
                })}${sourceRowsHtml}${emptyHtml}`
          }
        </div>
      </div>
      ${isDesktopBrowser ? "" : previewHtml}
    `;
  },

  renderStreamBadgePreviewCard(importItem, sourceIndex = 0) {
    const sections = getStreamBadgePreviewSections(importItem);
    const badgeCount = sections.reduce(
      (total, section) => total + (Array.isArray(section.filters) ? section.filters.length : 0),
      0
    );
    const sourceUrl = String(importItem?.sourceUrl || "").trim();
    const sourceDisplay = getFusionSourceDisplay(sourceUrl, Math.max(0, sourceIndex));
    const bodyHtml = sections.length
      ? sections
          .map(
            (section) => `
          <div class="settings-stream-badge-preview-section">
            <div class="settings-row-title">${escapeHtml(
              section.id === "other"
                ? t("settings_fusion_badge_other_group_title", {}, "Other Fusion badges")
                : section.title
            )}</div>
            <div class="stream-route-card-badges">
              ${(section.filters || [])
                .filter((filter) => String(filter?.imageURL || "").trim())
                .map((filter) => {
                  const filled =
                    String(filter?.tagStyle || "")
                      .trim()
                      .toLowerCase() === "filled";
                  const background = filled ? normalizeStreamBadgeChipColor(filter?.tagColor) : "";
                  const border = normalizeStreamBadgeChipColor(filter?.borderColor);
                  const textColor = normalizeStreamBadgeChipColor(filter?.textColor);
                  const style = [
                    background ? `background:${background};` : "",
                    border ? `border-color:${border};` : "",
                    textColor ? `color:${textColor};` : ""
                  ].join("");
                  return `
        <span class="stream-route-stream-badge image${filled ? " filled" : ""}"${style ? ` style="${escapeHtml(style)}"` : ""}>
          <img src="${escapeHtml(filter?.imageURL || "")}" alt="${escapeHtml(filter?.name || "")}" loading="lazy" />
        </span>
      `;
                })
                .join("")}
            </div>
          </div>
        `
          )
          .join("")
      : `<p class="settings-row-subtitle">${escapeHtml(t("settings_fusion_badge_preview_empty", {}, "No Fusion-style badge images in this URL."))}</p>`;

    this.actionMap.set("streams:preview:close", () => {
      this.streamBadgePreviewSourceUrl = null;
    });

    return `
      <div class="settings-group-card settings-group-card-fill">
        <div class="settings-stack">
          <div class="settings-row-title">${escapeHtml(t("settings_fusion_badge_preview_title", {}, "Fusion badge preview"))}</div>
          <div class="settings-row-subtitle">${escapeHtml(
            isDesktopSettingsBrowser() ? sourceDisplay.subtitle : sourceUrl
          )}</div>
          <div class="settings-row-subtitle">${escapeHtml(t("settings_fusion_badge_preview_count", [badgeCount], `${badgeCount} Fusion-style badges from this URL`))}</div>
          ${bodyHtml}
          ${
            isDesktopSettingsBrowser()
              ? `<button class="settings-fusion-preview-close settings-content-focusable focusable"
                         data-zone="content"
                         ${this.registerAction("streams:preview:close", this.actionMap.get("streams:preview:close"))}>
                   Close Preview
                 </button>`
              : this.renderActionRow({
                  focusKey: "streams:preview:close",
                  title: t("common.close", {}, "Close"),
                  subtitle: "",
                  value: ""
                })
          }
        </div>
      </div>
    `;
  },

  isWidePlaybackSettings() {
    return Boolean(globalThis.matchMedia?.("(min-width: 960px)").matches);
  },

  bindPlaybackSettingsLayout() {
    if (!Platform.isBrowser() || this.playbackSettingsLayoutQuery || !globalThis.matchMedia) return;
    this.playbackSettingsLayoutQuery = globalThis.matchMedia("(min-width: 960px)");
    this.playbackSettingsLayoutChanged = () => {
      if (
        this.container?.getClientRects().length &&
        this.activeSection === "playback" &&
        isSettingsPageCurrent()
      ) {
        this.contentFocusKey = null;
        void this.render({ refreshModel: false });
      }
    };
    this.playbackSettingsLayoutQuery.addEventListener?.(
      "change",
      this.playbackSettingsLayoutChanged
    );
  },

  renderBrowserPlaybackSections(model, bodies) {
    this.bindPlaybackSettingsLayout();
    const wide = this.isWidePlaybackSettings();
    const active = activePlaybackSettingsGroup(this.expandedSections.playback, wide);
    this.playbackSettingsContentId ||= `settings-playback-${++settingsPlaybackContentSequence}`;
    const id = this.playbackSettingsContentId;
    const onOff = (value) =>
      value ? t("settings_state_on", {}, "On") : t("settings_state_off", {}, "Off");
    const player = model.player;
    const titles = {
      general: t("settings.playback.groups.general.title"),
      autoplay: t("settings_playback_topic_autoplay", {}, "Autoplay"),
      audio: t("settings.playback.groups.audio.title"),
      subtitles: t("settings.playback.groups.subtitles.title"),
      skipping: t("settings_playback_topic_skipping", {}, "Skip segments"),
      external: t("settings_playback_topic_external", {}, "Player"),
      p2p: t("settings_p2p_title")
    };
    const topicIcons = {
      general: "tune",
      autoplay: "playlist_play",
      audio: "graphic_eq",
      subtitles: "closed_caption",
      skipping: "fast_forward",
      external: "open_in_new",
      p2p: "device_hub"
    };

    const summaries = {
      general: t(
        "settings_summary_player",
        {
          loading: onOff(player.loadingOverlayEnabled !== false),
          clock: onOff(player.osdClockEnabled)
        },
        "Loading {{loading}} · Clock {{clock}}"
      ),
      autoplay:
        labelForOptionId(STREAM_AUTOPLAY_MODE_OPTIONS, player.streamAutoPlayMode, "Manual") +
        " · " +
        t(
          "settings_summary_next",
          { state: onOff(player.autoplayNextEpisode) },
          "Next episode {{state}}"
        ),
      audio:
        labelForPlaybackLanguage(player.preferredAudioLanguage) +
        " · " +
        filenameStreamFilterSummary(player, t),
      subtitles:
        labelForSubtitlePlaybackLanguage(player.subtitleLanguage) +
        ` · ${clampSubtitleSize(player.subtitleStyle?.fontSize ?? 120)}%`,
      skipping:
        ["intro", "recap", "outro"]
          .filter((type) => player.autoSkipSegmentTypes?.includes(type))
          .map((type) => t(`auto_skip_${type}`, {}, type))
          .join(" · ") || t("settings_summary_no_skip", {}, "Auto-skip off"),
      external: this.playWithUsesExternal(model)
        ? String(normalizeBrowserExternalPlayer(player.browserExternalPlayer))
        : t("settings_internal_player", {}, "Internal player"),
      p2p: onOff((model.torrent || TorrentSettingsStore.get()).p2pEnabled)
    };
    const tabs = PLAYBACK_SETTINGS_GROUPS.map((group) => {
      const key = `playback:tab:${group}`;
      this.actionMap.set(key, () => this.toggleExpandedSection("playback", group));
      return `<button type="button" id="${id}-tab-${group}" role="tab" tabindex="${active === group ? "0" : "-1"}" aria-selected="${active === group}" aria-controls="${id}-panel-${group}" class="settings-playback-tab settings-content-focusable focusable" data-zone="content" data-role="section-toggle" ${this.registerAction(key, this.actionMap.get(key))}>${escapeHtml(titles[group])}</button>`;
    }).join("");
    const panels = PLAYBACK_SETTINGS_GROUPS.map((group) => {
      const open = active === group;
      const key = `playback:toggle:${group}`;
      return `<section class="settings-playback-topic${open ? " is-open" : ""}" data-playback-group="${group}">
        <button type="button" id="${id}-heading-${group}" class="settings-playback-topic-heading settings-content-focusable focusable" data-zone="content" data-role="section-toggle" aria-expanded="${open}" aria-controls="${id}-panel-${group}" ${this.registerAction(key, this.actionMap.get(key))}>
          <span class="settings-playback-topic-icon material-icons" aria-hidden="true">${topicIcons[group]}</span>
          <span class="settings-playback-topic-copy"><span class="settings-playback-topic-title">${escapeHtml(titles[group])}</span><span class="settings-playback-topic-summary">${escapeHtml(summaries[group])}</span></span>
          <span class="settings-playback-topic-chevron" aria-hidden="true">${iconSvg(ROW_ICONS.expand, "settings-row-icon")}</span>
        </button>
        <div id="${id}-panel-${group}" class="settings-playback-topic-panel" role="${wide ? "tabpanel" : "region"}" aria-labelledby="${id}-${wide ? "tab" : "heading"}-${group}"${open ? "" : " hidden"}>${open ? bodies[group] : ""}</div>
      </section>`;
    }).join("");
    return `<div class="settings-playback-content" data-playback-layout="${wide ? "tabs" : "accordion"}"><div class="settings-playback-tabs" role="tablist" aria-label="${escapeHtml(t("settings_playback_topics", {}, "Playback sections"))}">${tabs}</div><div class="settings-playback-topics">${panels}</div></div>`;
  },

  renderSettingsSubtitlePreview(style) {
    if (!Platform.isBrowser()) return "";
    const preview = subtitleSettingsPreviewStyle(style);
    return `<div class="settings-subtitle-live-preview" aria-label="${escapeHtml(t("settings_preview_subtitles", {}, "Subtitle appearance preview"))}" style="--preview-size:${preview.size}px;--preview-bottom:${preview.bottom}%;--preview-weight:${preview.weight};--preview-text:${preview.color};--preview-background:${preview.background};--preview-outline:${preview.outline}">
      <span class="settings-live-preview-caption">${escapeHtml(t("settings_preview_subtitles", {}, "Subtitle appearance preview"))}</span>
      <span class="settings-subtitle-live-sample">${escapeHtml(t("settings_preview_subtitle_sample", {}, "This is how your subtitles will look."))}</span>
      <span class="settings-live-preview-progress" aria-hidden="true"></span>
    </div>`;
  },

  renderSettingsStreamPreview(model, applyFilter = false) {
    if (!Platform.isBrowser()) return "";
    const examples = settingsStreamPreviewSources(
      applyFilter
        ? model.player
        : {
            ...model.player,
            filenameStreamFilter: ["all"],
            decodeStreamFilter: ["all"]
          }
    );
    const previewBadgeSettings = StreamBadgeSettingsStore.snapshot();
    const badgeSettings = { ...previewBadgeSettings, showPlaybackLabels: false };
    // Preview cards borrow the real add-on identity (name and logo asset) from
    // the installed manifests; a letter placeholder made them look unlike the
    // cards on the Stream page.
    const renderExample = (source) => {
      const cardSource = {
        ...source,
        addonName: "Sample Addon",
        addonLogo: "assets/brand/app_logo_mark.png"
      };
      return renderBrowserStreamCard(cardSource, {
        badgeSettings,
        streamBadgesEnabled: DebridSettingsStore.get().streamBadgesEnabled !== false,
        playbackMethod: source.previewMethod,
        methodBadgeSettings: previewBadgeSettings,
        rowAttributes: `data-preview-source="${source.id}"`,
        // The stream card.s last line pairs the source with its download
        // control; the preview draws the same round asset, inert.
        afterContent: `<div class="stream-route-offline-actions"><span class="stream-route-offline-action download" aria-hidden="true">\u2193</span></div>`
      });
    };
    return `<section class="settings-source-live-preview" aria-label="${escapeHtml(t("settings_preview_streams", {}, "Stream card preview"))}"><div class="settings-live-preview-caption">${escapeHtml(t("settings_preview_streams", {}, "Stream card preview"))}</div><p class="settings-live-preview-note">${escapeHtml(t("settings_preview_all_labels"))}</p>${examples.map(renderExample).join("") || `<p>${escapeHtml(t("settings_preview_no_matches", {}, "No examples match this device and filter."))}</p>`}</section>`;
  },

  renderPlaybackSection(model) {
    const hdrSupport = getHdrPlaybackSupport();
    const isDesktopBrowser = isDesktopSettingsBrowser();
    this.ensureExpandedState("playback");
    const expanded = this.expandedSections.playback;
    const torrentSettings = model.torrent || TorrentSettingsStore.get();

    this.actionMap.set("playback:toggle:general", () => {
      this.toggleExpandedSection("playback", "general");
    });
    this.actionMap.set("playback:toggle:audio", () => {
      this.toggleExpandedSection("playback", "audio");
    });
    this.actionMap.set("playback:toggle:subtitles", () => {
      this.toggleExpandedSection("playback", "subtitles");
    });
    this.actionMap.set("playback:toggle:p2p", () => {
      this.toggleExpandedSection("playback", "p2p");
    });
    for (const group of ["autoplay", "skipping", "external"]) {
      this.actionMap.set(`playback:toggle:${group}`, () =>
        this.toggleExpandedSection("playback", group)
      );
    }

    this.actionMap.set("playback:autoplay", () => {
      PlayerSettingsStore.set({
        autoplayNextEpisode: !PlayerSettingsStore.get().autoplayNextEpisode
      });
    });
    this.actionMap.set("playback:preferBingeGroup", () => {
      PlayerSettingsStore.set({
        streamAutoPlayPreferBingeGroupForNextEpisode:
          !PlayerSettingsStore.get().streamAutoPlayPreferBingeGroupForNextEpisode
      });
    });
    this.actionMap.set("playback:reuseBingeGroup", () => {
      PlayerSettingsStore.set({
        streamAutoPlayReuseBingeGroup: !PlayerSettingsStore.get().streamAutoPlayReuseBingeGroup
      });
    });
    this.actionMap.set("playback:reuseLastLink", () => {
      PlayerSettingsStore.set({
        streamReuseLastLinkEnabled: !PlayerSettingsStore.get().streamReuseLastLinkEnabled
      });
    });
    this.actionMap.set("playback:reuseLastLinkCache", () => {
      this.openOptionDialog({
        title: t("autoplay_last_link_cache", {}, "Last Link Cache Duration"),
        options: STREAM_REUSE_CACHE_HOURS_OPTIONS.map((option) => ({
          ...option,
          label: formatReuseCacheDuration(option.id)
        })),
        selectedId: PlayerSettingsStore.get().streamReuseLastLinkCacheHours,
        returnFocusKey: "playback:reuseLastLinkCache",
        onSelect: (option) => {
          PlayerSettingsStore.set({ streamReuseLastLinkCacheHours: Number(option.id) });
        }
      });
    });
    this.actionMap.set("playback:trailer", () => {
      PlayerSettingsStore.set({ trailerAutoplay: !PlayerSettingsStore.get().trailerAutoplay });
    });
    this.actionMap.set("playback:trailerDelay", () =>
      this.openOptionDialog({
        title: t("audio_trailer_delay", {}, "Trailer delay"),
        options: Array.from({ length: 16 }, (_, value) => ({
          id: String(value),
          label: `${value}s`
        })),
        selectedId: String(model.player.trailerDelaySeconds ?? 7),
        returnFocusKey: "playback:trailerDelay",
        onSelect: (option) => PlayerSettingsStore.set({ trailerDelaySeconds: Number(option.id) })
      })
    );
    this.actionMap.set("playback:skipIntro", () => {
      PlayerSettingsStore.set({ skipIntroEnabled: !PlayerSettingsStore.get().skipIntroEnabled });
    });
    const togglePlayerSetting = (focusKey, field) =>
      this.actionMap.set(focusKey, () =>
        PlayerSettingsStore.set({ [field]: !PlayerSettingsStore.get()[field] })
      );
    togglePlayerSetting("playback:loadingOverlay", "loadingOverlayEnabled");
    togglePlayerSetting("playback:loadingStatus", "showPlayerLoadingStatus");
    togglePlayerSetting("playback:pauseOverlay", "pauseOverlayEnabled");
    togglePlayerSetting("playback:parentalGuide", "parentalGuideEnabled");
    // The one relay that spends the deployment's CPU rather than its bandwidth, so
    // a deployment in `token` mode asks for its secret before anything may call it.
    // Per profile, and never synced: it unlocks a server, not an account.
    this.actionMap.set("playback:transcodeToken", () => {
      this.openTextDialog({
        title: t("playback_transcode_token", {}, "Transcode token"),
        value: TranscodeSettingsStore.get().token || "",
        sensitive: true,
        placeholder: t(
          "playback_transcode_token_placeholder",
          {},
          "Paste the token this deployment gave you"
        ),
        returnFocusKey: "playback:transcodeToken",
        clearLabel: t("common.clear", {}, "Clear"),
        onClear: () => {
          TranscodeSettingsStore.clearToken();
          return true;
        },
        onSubmit: (value) => {
          TranscodeSettingsStore.setToken(value);
          return true;
        }
      });
    });
    ["intro", "recap", "outro"].forEach((type) =>
      this.actionMap.set(`playback:autoSkip:${type}`, () => {
        const current = PlayerSettingsStore.get().autoSkipSegmentTypes || [];
        PlayerSettingsStore.set({
          autoSkipSegmentTypes: current.includes(type)
            ? current.filter((entry) => entry !== type)
            : [...current, type]
        });
      })
    );
    this.actionMap.set("playback:osdClock", () => {
      PlayerSettingsStore.set({
        osdClockEnabled: !PlayerSettingsStore.get().osdClockEnabled
      });
    });
    if (isDesktopBrowser) {
      this.actionMap.set("playback:playWith", () => {
        const externalIds = getBrowserExternalPlayerOptions().filter((id) => id !== "disabled");
        const current = normalizeBrowserExternalPlayer(
          PlayerSettingsStore.get().browserExternalPlayer
        );
        this.openOptionDialog({
          title: "Play with",
          message:
            "Internal playback keeps Nuvio's own player. An external player opens the stream in another app and reports the position back when you return.",
          options: [
            { id: "internal", label: "Internal player" },
            ...(externalIds.length ? [{ id: "external", label: "External player" }] : [])
          ],
          selectedId: current === "disabled" ? "internal" : "external",
          returnFocusKey: "playback:playWith",
          onSelect: (option) => {
            if (option.id === "internal") {
              PlayerSettingsStore.set({ browserExternalPlayer: "disabled" });
              return;
            }
            // "External" has to name an app: keep the one already chosen, or fall
            // back to the first the platform offers.
            const next = current === "disabled" ? externalIds[0] : current;
            if (!next) return;
            PlayerSettingsStore.set({ browserExternalPlayer: next });
          }
        });
      });
      this.actionMap.set("playback:externalPlayer", () => {
        const options = getBrowserExternalPlayerOptions()
          .filter((id) => id !== "disabled")
          .map((id) => ({
            id,
            label:
              id === "outplayer"
                ? "Outplayer"
                : id === "lenna"
                  ? "Lenna"
                  : id === "infuse"
                    ? "Infuse"
                    : id === "vlc"
                      ? "VLC"
                      : t("common.disabled", {}, "Disabled"),
            subtitle: id === "lenna" ? "Recommended" : ""
          }));
        this.openOptionDialog({
          title: "Play with external player",
          options,
          selectedId: normalizeBrowserExternalPlayer(
            PlayerSettingsStore.get().browserExternalPlayer
          ),
          returnFocusKey: "playback:externalPlayer",
          onSelect: (option) => PlayerSettingsStore.set({ browserExternalPlayer: option.id })
        });
      });
      getBrowserExternalPlayerOptions()
        .filter((id) => id !== "disabled")
        .forEach((player) => {
          this.actionMap.set(`playback:getExternalPlayer:${player}`, () => {
            const storeUrl = getBrowserExternalPlayerStoreUrl({
              player,
              platform: getBrowserExternalPlayerPlatform()
            });
            if (storeUrl) window.open(storeUrl, "_blank", "noopener,noreferrer");
          });
        });
      this.actionMap.set("playback:externalPlayerProgress", () => {
        this.openOptionDialog({
          title: "External Player Progress",
          options: [
            { id: "automatic", label: "Automatic when supported" },
            { id: "manual", label: "Always ask manually" }
          ],
          selectedId: PlayerSettingsStore.get().externalPlayerProgress || "automatic",
          returnFocusKey: "playback:externalPlayerProgress",
          onSelect: (option) => {
            PlayerSettingsStore.set({ externalPlayerProgress: option.id });
            // Manual reporting sends no callback, so a recorded notification
            // could never fire again. Leaving it on the row would be a setting
            // that reads as working.
            if (
              option.id === "manual" &&
              PlayerSettingsStore.get().externalReturnMethod === "notification"
            ) {
              PlayerSettingsStore.set({ externalReturnMethod: "" });
              this.showToast?.(
                "Return notifications need automatic reporting, so that choice was cleared."
              );
            }
          }
        });
      });
      this.actionMap.set("playback:returnMethod", () => {
        const offered = selectReturnMethodsOffered({
          pushState: this.pushReturnState,
          automationAvailability: getAutomationReturnAvailability(),
          progressMode: PlayerSettingsStore.get().externalPlayerProgress
        });
        const options = [
          ...(offered.includes("automation")
            ? [{ id: "automation", label: "A Shortcut automation" }]
            : []),
          ...(offered.includes("notification")
            ? [{ id: "notification", label: "A notification" }]
            : []),
          { id: "", label: "Neither" }
        ];
        this.openOptionDialog({
          title: "Return to NuvioWeb",
          message:
            "An Automation needs no notification, so Nuvio stops asking for one. Your notifications stay switched on either way.\n\nEither way, closing the player opens a page in your default browser confirming your progress arrived. It closes itself a moment later, and only stays open if something went wrong.",
          options,
          selectedId: PlayerSettingsStore.get().externalReturnMethod,
          returnFocusKey: "playback:returnMethod",
          // Returning false keeps this dialog's own close from running, which
          // would take the guidance dialog down with it the moment it opened.
          onSelect: async (option) => {
            PlayerSettingsStore.set({ externalReturnMethod: option.id });
            if (option.id !== "notification") return undefined;
            // Picking the notification is also asking for it: leaving the
            // person to find a second row to turn it on would record a way
            // back that does not work yet.
            if (this.pushReturnState === "blocked") {
              this.showReturnNotificationsBlocked();
              return false;
            }
            if (this.pushReturnState === "not-enabled") {
              try {
                const result = await enableBrowserPushReturn();
                this.pushReturnState = (await getBrowserPushReturnState()).state;
                // A refusal lands here as "blocked", and the browser will not
                // ask again for this origin, so the only thing left to say is
                // where to undo it.
                if (this.pushReturnState === "blocked") {
                  this.showReturnNotificationsBlocked();
                  return false;
                }
                if (result.diagnostic) {
                  this.showToast?.("Could not enable return notifications.");
                }
              } catch {
                this.showToast?.("Could not enable return notifications.");
              }
            }
            return undefined;
          }
        });
      });
      this.actionMap.set("playback:returnNotificationsBlocked", () => {
        this.showReturnNotificationsBlocked();
      });
      this.actionMap.set("playback:automationSetup", () => {
        this.openOptionDialog({
          title: "Shortcut automation",
          messageHtml: renderAutomationReturnGuide(),
          options: [{ id: "close", label: t("common_close", {}, "Close") }],
          returnFocusKey: "playback:automationSetup",
          dialogClassName: "settings-automation-return-dialog",
          onRender: (dialogSlot) => {
            // The guide is markup only, so the dialog wires its own buttons.
            dialogSlot.querySelectorAll?.("[data-action]")?.forEach?.((node) => {
              node.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                const action = node.dataset.action;
                if (action === "addReturnShortcut") openAutomationShortcut();
                if (action === "openReturnTutorial") openAutomationTutorial();
                if (action === "copyReturnShortcutTarget") {
                  void copyAutomationShortcutTarget().then((copied) => {
                    node.textContent = copied ? "Copied" : "Copy";
                  });
                }
              });
            });
          }
        });
      });
    }
    this.actionMap.set("playback:nextEpisodeThresholdMode", () => {
      this.openOptionDialog({
        title: t("settings.playback.nextEpisodeThresholdMode.title", {}, "Next episode threshold"),
        options: NEXT_EPISODE_THRESHOLD_MODE_OPTIONS,
        selectedId: PlayerSettingsStore.get().nextEpisodeThresholdMode,
        returnFocusKey: "playback:nextEpisodeThresholdMode",
        onSelect: (option) => {
          PlayerSettingsStore.set({ nextEpisodeThresholdMode: String(option.id) });
        }
      });
    });
    this.actionMap.set("playback:nextEpisodeThresholdValue", () => {
      const mode = String(
        PlayerSettingsStore.get().nextEpisodeThresholdMode || "PERCENTAGE"
      ).toUpperCase();
      const options =
        mode === "MINUTES_BEFORE_END"
          ? NEXT_EPISODE_THRESHOLD_MINUTE_OPTIONS
          : NEXT_EPISODE_THRESHOLD_PERCENT_OPTIONS;
      const selectedId =
        mode === "MINUTES_BEFORE_END"
          ? PlayerSettingsStore.get().nextEpisodeThresholdMinutesBeforeEnd
          : PlayerSettingsStore.get().nextEpisodeThresholdPercent;
      this.openOptionDialog({
        title:
          mode === "MINUTES_BEFORE_END"
            ? t(
                "settings.playback.nextEpisodeThresholdMinutes.title",
                {},
                "Next episode minutes before end"
              )
            : t(
                "settings.playback.nextEpisodeThresholdPercent.title",
                {},
                "Next episode percentage"
              ),
        options,
        selectedId,
        returnFocusKey: "playback:nextEpisodeThresholdValue",
        onSelect: (option) => {
          const value = Number(option.id);
          if (mode === "MINUTES_BEFORE_END") {
            PlayerSettingsStore.set({ nextEpisodeThresholdMinutesBeforeEnd: value });
          } else {
            PlayerSettingsStore.set({ nextEpisodeThresholdPercent: value });
          }
        }
      });
    });
    this.actionMap.set("playback:stillWatching", () => {
      PlayerSettingsStore.set({
        stillWatchingEnabled: !PlayerSettingsStore.get().stillWatchingEnabled
      });
    });
    this.actionMap.set("playback:stillWatchingThreshold", () => {
      this.openOptionDialog({
        title: t("settings.playback.stillWatchingThreshold.title", {}, "Still watching threshold"),
        options: STILL_WATCHING_THRESHOLD_OPTIONS,
        selectedId: PlayerSettingsStore.get().stillWatchingEpisodeThreshold,
        returnFocusKey: "playback:stillWatchingThreshold",
        onSelect: (option) => {
          PlayerSettingsStore.set({ stillWatchingEpisodeThreshold: Number(option.id) });
        }
      });
    });
    this.actionMap.set("playback:autoStreamMode", () => {
      this.openOptionDialog({
        title: t("autoplay_stream_selection", {}, "Auto Stream Selection"),
        options: STREAM_AUTOPLAY_MODE_OPTIONS,
        selectedId: PlayerSettingsStore.get().streamAutoPlayMode,
        returnFocusKey: "playback:autoStreamMode",
        onSelect: (option) => {
          PlayerSettingsStore.set({ streamAutoPlayMode: option.id });
        }
      });
    });
    this.actionMap.set("playback:autoStreamHdr", () => {
      const settings = PlayerSettingsStore.get();
      const support = getHdrPlaybackSupport();
      const target = support === false ? "AVOID" : "PREFER";
      const next = resolveHdrPreference(settings, support) === target ? "ANY" : target;
      const automatic = resolveHdrPreference(
        { ...settings, streamAutoPlayHdrPreference: "AUTO" },
        support
      );
      PlayerSettingsStore.set({ streamAutoPlayHdrPreference: next === automatic ? "AUTO" : next });
    });
    this.actionMap.set("playback:autoStreamTimeout", () => {
      this.openOptionDialog({
        title: t("autoplay_timeout_title", {}, "Stream Selection Timeout"),
        options: STREAM_AUTOPLAY_TIMEOUT_OPTIONS,
        selectedId: PlayerSettingsStore.get().streamAutoPlayTimeoutSeconds,
        returnFocusKey: "playback:autoStreamTimeout",
        onSelect: (option) => {
          PlayerSettingsStore.set({ streamAutoPlayTimeoutSeconds: Number(option.id) });
        }
      });
    });
    this.actionMap.set("playback:autoStreamSource", () => {
      this.openOptionDialog({
        title: t("autoplay_strategy_title", {}, "Automatic source selection order"),
        options: STREAM_AUTOPLAY_STRATEGY_OPTIONS.map((option) => ({
          ...option,
          label: t(option.labelKey, {}, option.label)
        })),
        selectedId: PlayerSettingsStore.get().streamAutoPlaySourcePolicy?.strategy || "PRIORITY",
        returnFocusKey: "playback:autoStreamSource",
        onSelect: (option) => {
          const policy = PlayerSettingsStore.get().streamAutoPlaySourcePolicy;
          PlayerSettingsStore.set({
            streamAutoPlaySourcePolicy: { ...policy, strategy: option.id }
          });
        }
      });
    });
    this.actionMap.set("playback:autoStreamRegex", () => {
      this.openTextDialog({
        title: t("autoplay_regex_title", {}, "Regex Pattern"),
        value: PlayerSettingsStore.get().streamAutoPlayRegex || "",
        returnFocusKey: "playback:autoStreamRegex",
        onSubmit: (value) => {
          PlayerSettingsStore.set({ streamAutoPlayRegex: String(value || "").trim() });
          return true;
        }
      });
    });
    this.actionMap.set("playback:autoStreamSources", () => {
      const scope = ProfileManager.getActiveProfileId();
      const sources = collectSourcePriorityChoices();
      const settings = PlayerSettingsStore.get();
      this.openOptionDialog({
        title: t("autoplay_allowed_sources", {}, "Allowed Sources"),
        messageHtml: renderAutoplaySources(sources, settings, t),
        dialogClassName: "settings-autoplay-sources-dialog",
        options: [{ id: "done", label: t("collections_editor_done", {}, "Done") }],
        returnFocusKey: "playback:autoStreamSources",
        onRender: (slot) =>
          bindAutoplaySources(slot, {
            read: () => PlayerSettingsStore.get(),
            save: (changes) => {
              if (scope === ProfileManager.getActiveProfileId()) PlayerSettingsStore.set(changes);
            }
          })
      });
    });
    this.actionMap.set("playback:audioLanguage", () => {
      this.openOptionDialog({
        title: t("settings.dialogs.preferredAudioLanguage"),
        options: PREFERRED_PLAYBACK_LANGUAGE_OPTIONS,
        selectedId: PlayerSettingsStore.get().preferredAudioLanguage,
        returnFocusKey: "playback:audioLanguage",
        onSelect: (option) => {
          PlayerSettingsStore.set({ preferredAudioLanguage: option.id });
        }
      });
    });
    this.actionMap.set("playback:secondaryAudioLanguage", () => {
      this.openOptionDialog({
        title: t("sub_secondary_lang", {}, "Secondary Preferred Language"),
        options: SECONDARY_PLAYBACK_LANGUAGE_OPTIONS,
        selectedId: PlayerSettingsStore.get().secondaryPreferredAudioLanguage,
        returnFocusKey: "playback:secondaryAudioLanguage",
        onSelect: (option) => {
          PlayerSettingsStore.set({ secondaryPreferredAudioLanguage: option.id });
        }
      });
    });
    this.actionMap.set("playback:useForcedSubtitles", () => {
      const currentSettings = PlayerSettingsStore.get();
      PlayerSettingsStore.set({
        subtitleStyle: {
          ...currentSettings.subtitleStyle,
          useForcedSubtitles: !currentSettings.subtitleStyle?.useForcedSubtitles
        }
      });
    });
    this.actionMap.set("playback:showOnlyPreferredSubtitleLanguages", () => {
      const currentSettings = PlayerSettingsStore.get();
      const enabled = !currentSettings.subtitleStyle?.showOnlyPreferredLanguages;
      const currentStartupMode = currentSettings.addonSubtitleStartupMode || "ALL_SUBTITLES";
      const autoPreferred = Boolean(currentSettings.addonSubtitleStartupModeAutoPreferred);
      PlayerSettingsStore.set({
        addonSubtitleStartupMode:
          enabled && currentStartupMode === "ALL_SUBTITLES"
            ? "PREFERRED_ONLY"
            : !enabled && autoPreferred && currentStartupMode === "PREFERRED_ONLY"
              ? "ALL_SUBTITLES"
              : currentStartupMode,
        addonSubtitleStartupModeAutoPreferred: enabled && currentStartupMode === "ALL_SUBTITLES",
        subtitleStyle: {
          ...currentSettings.subtitleStyle,
          showOnlyPreferredLanguages: enabled
        }
      });
    });
    this.actionMap.set("playback:subtitleLanguage", () => {
      const currentSettings = PlayerSettingsStore.get();
      const currentLanguage = normalizeSelectableSubtitleLanguageCode(
        currentSettings.subtitleStyle?.preferredLanguage || currentSettings.subtitleLanguage
      );
      this.openOptionDialog({
        title: t("settings.dialogs.preferredSubtitleLanguage"),
        options: PREFERRED_SUBTITLE_LANGUAGE_OPTIONS,
        selectedId: currentLanguage === "system" ? "off" : currentLanguage,
        returnFocusKey: "playback:subtitleLanguage",
        dialogClassName: "settings-language-dialog",
        optionRenderer: "subtitle-language",
        onSelect: (option) => {
          const normalized = normalizeSelectableSubtitleLanguageCode(option.id);
          PlayerSettingsStore.set({
            subtitlesEnabled: true,
            subtitleLanguage: normalized,
            subtitleStyle: {
              ...currentSettings.subtitleStyle,
              preferredLanguage: normalized
            }
          });
        }
      });
    });
    this.actionMap.set("playback:secondarySubtitleLanguage", () => {
      const currentSettings = PlayerSettingsStore.get();
      this.openOptionDialog({
        title: t("sub_secondary_lang", {}, "Secondary subtitle language"),
        options: PREFERRED_SUBTITLE_LANGUAGE_OPTIONS,
        selectedId: currentSettings.secondarySubtitleLanguage || "off",
        returnFocusKey: "playback:secondarySubtitleLanguage",
        dialogClassName: "settings-language-dialog",
        optionRenderer: "subtitle-language",
        onSelect: (option) =>
          PlayerSettingsStore.set({
            secondarySubtitleLanguage: option.id,
            subtitleStyle: {
              ...currentSettings.subtitleStyle,
              secondaryPreferredLanguage: option.id
            }
          })
      });
    });
    this.actionMap.set("playback:subtitleStartupMode", () =>
      this.openOptionDialog({
        title: t("sub_startup_mode_title", {}, "Subtitle startup mode"),
        options: [
          { id: "FAST_STARTUP", labelKey: "sub_startup_mode_fast" },
          { id: "PREFERRED_ONLY", labelKey: "sub_startup_mode_preferred" },
          { id: "ALL_SUBTITLES", labelKey: "sub_startup_mode_all" }
        ],
        selectedId: model.player.addonSubtitleStartupMode || "ALL_SUBTITLES",
        returnFocusKey: "playback:subtitleStartupMode",
        onSelect: (option) =>
          PlayerSettingsStore.set({
            addonSubtitleStartupMode: option.id,
            addonSubtitleStartupModeAutoPreferred: false
          })
      })
    );
    this.actionMap.set("playback:subtitleAutoSyncTolerance", () =>
      this.openOptionDialog({
        title: t("subtitle_auto_sync_tolerance_title", {}, "AutoSync tolerance"),
        message: t(
          "subtitle_auto_sync_tolerance_description",
          {},
          "Leave a subtitle alone when its timing is already this close to the embedded track."
        ),
        options: SUBTITLE_AUTO_SYNC_TOLERANCE_OPTIONS_MS.map((value) => ({
          id: String(value),
          label: `${value} ms`
        })),
        selectedId: String(
          normalizeSubtitleAutoSyncToleranceMs(model.player.subtitleStyle?.autoSyncToleranceMs)
        ),
        returnFocusKey: "playback:subtitleAutoSyncTolerance",
        onSelect: (option) =>
          PlayerSettingsStore.set({
            subtitleStyle: { autoSyncToleranceMs: normalizeSubtitleAutoSyncToleranceMs(option.id) }
          })
      })
    );
    togglePlayerSetting("playback:assSubtitleRendering", "assSubtitleRenderingEnabled");
    this.actionMap.set("playback:renderMode", () => {
      this.openOptionDialog({
        title: t("settings.dialogs.subtitleRenderMode"),
        options: [
          { id: "native", labelKey: "common.native" },
          { id: "html", labelKey: "common.htmlOverlay" }
        ],
        selectedId: String(PlayerSettingsStore.get().subtitleRenderMode || "native").toLowerCase(),
        returnFocusKey: "playback:renderMode",
        onSelect: (option) => {
          PlayerSettingsStore.set({ subtitleRenderMode: option.id });
        }
      });
    });
    const updateSubtitleStyle = (partial) => {
      const current = PlayerSettingsStore.get();
      PlayerSettingsStore.set({
        subtitleStyle: { ...current.subtitleStyle, ...partial }
      });
    };
    this.actionMap.set("playback:subtitleAutoSync", () =>
      updateSubtitleStyle({
        autoSyncEnabled: PlayerSettingsStore.get().subtitleStyle?.autoSyncEnabled !== true
      })
    );
    this.actionMap.set("playback:subtitleSize", () => {
      this.openOptionDialog({
        title: t("settings.playback.subtitleSize.title", {}, "Subtitle size"),
        options: SUBTITLE_SIZE_OPTIONS,
        selectedId: clampSubtitleSize(PlayerSettingsStore.get().subtitleStyle?.fontSize ?? 120),
        returnFocusKey: "playback:subtitleSize",
        onSelect: (option) => {
          updateSubtitleStyle({ fontSize: clampSubtitleSize(option.id) });
        }
      });
    });
    this.actionMap.set("playback:subtitleOffset", () => {
      this.openOptionDialog({
        title: t("settings.playback.subtitleOffset.title", {}, "Subtitle position"),
        options: SUBTITLE_OFFSET_OPTIONS,
        selectedId: clampSubtitleOffset(
          PlayerSettingsStore.get().subtitleStyle?.verticalOffset ??
            SUBTITLE_VERTICAL_OFFSET_DEFAULT
        ),
        returnFocusKey: "playback:subtitleOffset",
        onSelect: (option) => {
          updateSubtitleStyle({ verticalOffset: clampSubtitleOffset(option.id) });
        }
      });
    });
    this.actionMap.set("playback:subtitleBold", () => {
      updateSubtitleStyle({ bold: !PlayerSettingsStore.get().subtitleStyle?.bold });
    });
    this.actionMap.set("playback:subtitleTextColor", () => {
      this.openOptionDialog({
        title: t("settings.playback.subtitleTextColor.title", {}, "Subtitle color"),
        options: SUBTITLE_TEXT_COLOR_OPTIONS,
        selectedId: normalizeSubtitleStyleHex(
          PlayerSettingsStore.get().subtitleStyle?.textColor,
          "#FFFFFF"
        ),
        returnFocusKey: "playback:subtitleTextColor",
        onSelect: (option) => {
          updateSubtitleStyle({ textColor: normalizeSubtitleStyleHex(option.id, "#FFFFFF") });
        }
      });
    });
    this.actionMap.set("playback:subtitleBackgroundColor", () =>
      this.openOptionDialog({
        title: t("sub_bg_color", {}, "Subtitle background color"),
        options: [
          { id: "#00000000", labelKey: "common_off" },
          { id: "#00000080", label: "50%" },
          { id: "#000000CC", label: "80%" },
          { id: "#000000", label: "100%" }
        ],
        selectedId: PlayerSettingsStore.get().subtitleStyle?.backgroundColor || "#00000000",
        returnFocusKey: "playback:subtitleBackgroundColor",
        onSelect: (option) => updateSubtitleStyle({ backgroundColor: option.id })
      })
    );
    this.actionMap.set("playback:subtitleOutline", () => {
      updateSubtitleStyle({
        outlineEnabled: !PlayerSettingsStore.get().subtitleStyle?.outlineEnabled
      });
    });
    this.actionMap.set("playback:subtitleOutlineColor", () => {
      this.openOptionDialog({
        title: t("settings.playback.subtitleOutlineColor.title", {}, "Outline color"),
        options: SUBTITLE_OUTLINE_COLOR_OPTIONS,
        selectedId: normalizeSubtitleStyleHex(
          PlayerSettingsStore.get().subtitleStyle?.outlineColor,
          "#000000"
        ),
        returnFocusKey: "playback:subtitleOutlineColor",
        onSelect: (option) => {
          updateSubtitleStyle({ outlineColor: normalizeSubtitleStyleHex(option.id, "#000000") });
        }
      });
    });
    this.actionMap.set("playback:p2pEnabled", () => {
      const current = TorrentSettingsStore.get();
      if (current.p2pEnabled) {
        TorrentSettingsStore.setP2pEnabled(false);
        return;
      }
      this.openOptionDialog({
        title: t("settings_p2p_title"),
        message: t("p2p_consent_body"),
        options: [
          { id: "cancel", labelKey: "p2p_consent_cancel" },
          { id: "enable", labelKey: "p2p_consent_enable" }
        ],
        selectedId: "enable",
        returnFocusKey: "playback:p2pEnabled",
        dialogClassName: "settings-p2p-consent-dialog",
        optionColumns: 2,
        onSelect: (option) => {
          if (String(option.id) === "enable") {
            TorrentSettingsStore.setP2pEnabled(true);
          }
        }
      });
    });
    this.actionMap.set("playback:hideTorrentStats", () => {
      TorrentSettingsStore.setHideTorrentStats(!TorrentSettingsStore.get().hideTorrentStats);
    });

    if (model.experience?.mode === "ESSENTIAL") {
      this.actionMap.set("playback:autoStreamMode", () => {
        const current = String(PlayerSettingsStore.get().streamAutoPlayMode || "MANUAL");
        PlayerSettingsStore.set({
          streamAutoPlayMode: current === "MANUAL" ? "FIRST_STREAM" : "MANUAL"
        });
      });
      const preferredSubtitle =
        model.player.subtitleStyle?.preferredLanguage || model.player.subtitleLanguage || "off";
      return `
        ${this.renderSectionHeader({
          ...SECTION_META.find((item) => item.id === "playback"),
          labelKey: "essential_playback_header_title",
          subtitleKey: "essential_playback_header_subtitle"
        })}
        <div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("essential_playback_basics", {}, "Playback basics"))}</div></div>
        <div class="settings-group-card"><div class="settings-stack">
          ${this.renderActionRow({
            focusKey: "playback:autoStreamMode",
            title: t("essential_stream_selection", {}, "Stream selection"),
            subtitle: t(
              "essential_stream_selection_subtitle",
              {},
              "Choose streams manually or play the first available stream."
            ),
            value:
              String(model.player.streamAutoPlayMode || "MANUAL") === "FIRST_STREAM"
                ? t("stream_auto_play_first_stream", {}, "First stream")
                : t("stream_auto_play_manual_short", {}, "Manual")
          })}
          ${this.renderToggleRow({
            focusKey: "playback:autoplay",
            title: t("essential_autoplay_next_episode", {}, "Autoplay next episode"),
            subtitle: t(
              "essential_autoplay_next_episode_subtitle",
              {},
              "Automatically continue to the next episode."
            ),
            checked: Boolean(model.player.autoplayNextEpisode)
          })}
          ${this.renderToggleRow({
            focusKey: "playback:p2pEnabled",
            title: t("essential_p2p_streams", {}, "P2P streams"),
            subtitle: t(
              "essential_p2p_streams_subtitle",
              {},
              "Allow peer-to-peer stream playback."
            ),
            checked: Boolean(torrentSettings.p2pEnabled)
          })}
        </div></div>
        <div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("essential_subtitles_and_audio", {}, "Subtitles & audio"))}</div></div>
        <div class="settings-group-card"><div class="settings-stack">
          ${this.renderActionRow({
            focusKey: "playback:subtitleLanguage",
            title: t("essential_subtitle_language", {}, "Subtitle language"),
            subtitle: t(
              "essential_subtitle_language_subtitle",
              {},
              "Choose your preferred subtitle language."
            ),
            value: preferredSubtitle
          })}
          ${this.renderToggleRow({
            focusKey: "playback:useForcedSubtitles",
            title: t("sub_use_forced_subtitles", {}, "Use forced subtitles"),
            subtitle: t(
              "sub_use_forced_subtitles_desc",
              {},
              "Prefer forced subtitles when available."
            ),
            checked: Boolean(model.player.subtitleStyle?.useForcedSubtitles)
          })}
          ${this.renderActionRow({
            focusKey: "playback:audioLanguage",
            title: t("essential_audio_language", {}, "Audio language"),
            subtitle: t(
              "essential_audio_language_subtitle",
              {},
              "Choose your preferred audio language."
            ),
            value: String(model.player.preferredAudioLanguage || "")
          })}
        </div></div>`;
    }

    const externalRows = `
        ${
          isDesktopBrowser
            ? this.renderActionRow({
                focusKey: "playback:playWith",
                title: "Play with",
                subtitle:
                  "Play inside Nuvio, or hand the stream to another app when the built-in player cannot take it.",
                value: this.playWithUsesExternal(model) ? "External player" : "Internal player",
                classes: "settings-playback-play-with-row"
              })
            : ""
        }
        ${
          isDesktopBrowser && this.playWithUsesExternal(model)
            ? this.renderActionRow({
                focusKey: "playback:externalPlayer",
                title: "Play with external player",
                subtitle: "Choose the default player used after selecting a compatible stream.",
                value:
                  normalizeBrowserExternalPlayer(model.player.browserExternalPlayer) === "lenna"
                    ? "Lenna"
                    : normalizeBrowserExternalPlayer(model.player.browserExternalPlayer) ===
                        "outplayer"
                      ? "Outplayer"
                      : normalizeBrowserExternalPlayer(model.player.browserExternalPlayer) ===
                          "infuse"
                        ? "Infuse"
                        : normalizeBrowserExternalPlayer(model.player.browserExternalPlayer) ===
                            "vlc"
                          ? "VLC"
                          : t("common.disabled", {}, "Disabled"),
                classes: "settings-playback-external-player-row"
              })
            : ""
        }
        ${
          isDesktopBrowser &&
          (() => {
            const player = normalizeBrowserExternalPlayer(model.player.browserExternalPlayer);
            return (
              player !== "disabled" &&
              Boolean(
                getBrowserExternalPlayerStoreUrl({
                  player,
                  platform: getBrowserExternalPlayerPlatform()
                })
              )
            );
          })()
            ? (() => {
                const player = normalizeBrowserExternalPlayer(model.player.browserExternalPlayer);
                const playerName =
                  player === "outplayer"
                    ? "Outplayer"
                    : player === "lenna"
                      ? "Lenna"
                      : player === "infuse"
                        ? "Infuse"
                        : "VLC";
                return this.renderActionRow({
                  focusKey: `playback:getExternalPlayer:${player}`,
                  title: `Get ${playerName}`,
                  subtitle: `Open the official ${playerName} store listing.`,
                  external: true,
                  classes: "settings-external-player-store-row"
                });
              })()
            : ""
        }
        ${
          isDesktopBrowser && this.playWithUsesExternal(model)
            ? this.renderActionRow({
                focusKey: "playback:externalPlayerProgress",
                title: "External Player Progress",
                subtitle:
                  "Choose automatic callbacks where supported or always report playback manually.",
                value:
                  model.player.externalPlayerProgress === "manual"
                    ? "Always ask manually"
                    : "Automatic when supported",
                classes: "settings-playback-external-player-row"
              })
            : ""
        }
        ${
          isDesktopBrowser && this.playWithUsesExternal(model)
            ? this.renderActionRow({
                focusKey: "playback:returnMethod",
                title: "Return to NuvioWeb",
                subtitle:
                  "Choose whether a notification or an iOS Shortcut automation brings you back after external playback.",
                value:
                  {
                    notification: "A notification",
                    automation: "A Shortcut automation"
                  }[model.player.externalReturnMethod] || "Not chosen",
                classes: "settings-playback-external-player-row"
              })
            : ""
        }
        ${
          isDesktopBrowser &&
          this.playWithUsesExternal(model) &&
          model.player.externalReturnMethod === "automation" &&
          getAutomationReturnAvailability() !== "unsupported"
            ? this.renderActionRow({
                focusKey: "playback:automationSetup",
                title: "Shortcut automation",
                subtitle:
                  "Add the Shortcut, set the automation to run when your player closes, and watch the walkthrough.",
                classes: "settings-playback-external-player-row"
              })
            : ""
        }
`;

    const nextEpisodeRows = `        ${this.renderToggleRow({
      focusKey: "playback:autoplay",
      title: t("settings.playback.autoplayNextEpisode.title"),
      subtitle: t("settings.playback.autoplayNextEpisode.subtitle"),
      checked: Boolean(model.player.autoplayNextEpisode)
    })}
        ${this.renderToggleRow({
          focusKey: "playback:preferBingeGroup",
          title: t("autoplay_prefer_binge_group", {}, "Prefer Binge Group (Next Episode)"),
          subtitle: t(
            "autoplay_prefer_binge_group_sub",
            {},
            "Try the same source profile first before normal auto-play rules."
          ),
          checked: Boolean(model.player.streamAutoPlayPreferBingeGroupForNextEpisode)
        })}
        ${
          model.player.streamAutoPlayPreferBingeGroupForNextEpisode
            ? this.renderToggleRow({
                focusKey: "playback:reuseBingeGroup",
                title: t("autoplay_reuse_binge_group", {}, "Reuse Binge Group"),
                subtitle: t(
                  "autoplay_reuse_binge_group_sub",
                  {},
                  "Remember and reuse the last binge group across sessions."
                ),
                checked: Boolean(model.player.streamAutoPlayReuseBingeGroup)
              })
            : ""
        }

`;

    const skipIntroRows = `        ${this.renderToggleRow({
      focusKey: "playback:skipIntro",
      title: t("settings.playback.skipIntro.title", {}, "Skip Intro"),
      subtitle: t(
        "settings.playback.skipIntro.subtitle",
        {},
        "Use IntroDB to detect intro, recap and outro segments when available."
      ),
      checked: Boolean(model.player.skipIntroEnabled)
    })}
`;

    const playerInformationRows = `        ${this.renderToggleRow({ focusKey: "playback:loadingOverlay", title: t("playback_loading_overlay"), subtitle: t("playback_loading_overlay_sub"), checked: model.player.loadingOverlayEnabled !== false })}
        ${this.renderToggleRow({ focusKey: "playback:loadingStatus", title: t("playback_show_loading_status", {}, "Detailed loading status"), subtitle: t("playback_show_loading_status_sub", {}, "Show detailed player loading progress"), checked: model.player.showPlayerLoadingStatus !== false })}
        ${this.renderToggleRow({ focusKey: "playback:pauseOverlay", title: t("playback_pause_overlay"), subtitle: t("playback_pause_overlay_sub"), checked: model.player.pauseOverlayEnabled !== false })}
        ${this.renderToggleRow({ focusKey: "playback:parentalGuide", title: t("playback_parental_guide"), subtitle: t("playback_parental_guide_sub"), checked: model.player.parentalGuideEnabled !== false })}
`;

    const autoSkipRows = `        ${["intro", "recap", "outro"].map((type) => this.renderToggleRow({ focusKey: `playback:autoSkip:${type}`, title: t(`auto_skip_${type}`, {}, `Auto-skip ${type}`), subtitle: t(`auto_skip_${type}_sub`, {}, `Skip ${type} segments automatically`), checked: model.player.autoSkipSegmentTypes?.includes(type) })).join("")}
`;

    const clockRows = `        ${this.renderToggleRow({
      focusKey: "playback:osdClock",
      title: isDesktopBrowser
        ? "Show clock in player controls"
        : t("playback_osd_clock", {}, "OSD Clock"),
      subtitle: t(
        "playback_show_clock_sub",
        {},
        "Show current time and end time while controls are visible."
      ),
      checked: Boolean(model.player.osdClockEnabled)
    })}
`;

    const nextEpisodeDetailsRows = `        ${this.renderActionRow({
      focusKey: "playback:nextEpisodeThresholdMode",
      title: t("settings.playback.nextEpisodeThresholdMode.title", {}, "Next episode threshold"),
      subtitle: t(
        "settings.playback.nextEpisodeThresholdMode.subtitle",
        {},
        "Choose percentage or minutes before the end."
      ),
      value:
        String(model.player.nextEpisodeThresholdMode || "PERCENTAGE").toUpperCase() ===
        "MINUTES_BEFORE_END"
          ? t("settings.playback.nextEpisodeThresholdMode.minutes", {}, "Minutes before end")
          : t("settings.playback.nextEpisodeThresholdMode.percentage", {}, "Percentage")
    })}
        ${this.renderActionRow({
          focusKey: "playback:nextEpisodeThresholdValue",
          title:
            String(model.player.nextEpisodeThresholdMode || "PERCENTAGE").toUpperCase() ===
            "MINUTES_BEFORE_END"
              ? t(
                  "settings.playback.nextEpisodeThresholdMinutes.title",
                  {},
                  "Next episode minutes before end"
                )
              : t(
                  "settings.playback.nextEpisodeThresholdPercent.title",
                  {},
                  "Next episode percentage"
                ),
          subtitle:
            String(model.player.nextEpisodeThresholdMode || "PERCENTAGE").toUpperCase() ===
            "MINUTES_BEFORE_END"
              ? t(
                  "settings.playback.nextEpisodeThresholdMinutes.subtitle",
                  {},
                  "Start the next episode this many minutes before the end."
                )
              : t(
                  "settings.playback.nextEpisodeThresholdPercent.subtitle",
                  {},
                  "Start the next episode at this percentage."
                ),
          value:
            String(model.player.nextEpisodeThresholdMode || "PERCENTAGE").toUpperCase() ===
            "MINUTES_BEFORE_END"
              ? formatHalfStepSettingValue(
                  model.player.nextEpisodeThresholdMinutesBeforeEnd ?? 2,
                  " min"
                )
              : `${formatHalfStepSettingValue(model.player.nextEpisodeThresholdPercent ?? 99, "")}%`
        })}
        ${
          model.player.autoplayNextEpisode
            ? `
        ${this.renderToggleRow({
          focusKey: "playback:stillWatching",
          title: t("settings.playback.stillWatching.title", {}, "Still watching"),
          subtitle: t(
            "settings.playback.stillWatching.subtitle",
            {},
            "Show a prompt after repeated autoplay episodes."
          ),
          checked: Boolean(model.player.stillWatchingEnabled)
        })}
        ${
          model.player.stillWatchingEnabled
            ? this.renderActionRow({
                focusKey: "playback:stillWatchingThreshold",
                title: t(
                  "settings.playback.stillWatchingThreshold.title",
                  {},
                  "Still watching threshold"
                ),
                subtitle: t(
                  "settings.playback.stillWatchingThreshold.subtitle",
                  {},
                  "How many autoplayed episodes before prompting."
                ),
                value: String(model.player.stillWatchingEpisodeThreshold ?? 3)
              })
            : ""
        }
        `
            : ""
        }
`;

    const autoSelectionRows = `        ${this.renderToggleRow({
      focusKey: "playback:reuseLastLink",
      title: t("autoplay_reuse_last_link", {}, "Reuse Last Link"),
      subtitle: t(
        "autoplay_reuse_last_link_sub",
        {},
        "Auto-play your last working stream for this same movie or episode while the cache is valid."
      ),
      checked: Boolean(model.player.streamReuseLastLinkEnabled)
    })}
        ${
          model.player.streamReuseLastLinkEnabled
            ? this.renderActionRow({
                focusKey: "playback:reuseLastLinkCache",
                title: t("autoplay_last_link_cache", {}, "Last Link Cache Duration"),
                subtitle: t(
                  "autoplay_reuse_last_link_sub",
                  {},
                  "Auto-play your last working stream while the cache is valid."
                ),
                value: formatReuseCacheDuration(model.player.streamReuseLastLinkCacheHours)
              })
            : ""
        }
        ${this.renderActionRow({
          focusKey: "playback:autoStreamMode",
          title: t("autoplay_stream_selection", {}, "Auto Stream Selection"),
          subtitle: translateOptionCaption(
            STREAM_AUTOPLAY_MODE_OPTIONS.find(
              (option) => String(option.id) === String(model.player.streamAutoPlayMode)
            ),
            t("autoplay_mode_manual_desc", {}, "Always show the source list and let me choose.")
          ),
          value: labelForOptionId(
            STREAM_AUTOPLAY_MODE_OPTIONS,
            model.player.streamAutoPlayMode,
            "Manual (choose stream)"
          )
        })}
        ${
          String(model.player.streamAutoPlayMode) === "FIRST_STREAM"
            ? this.renderToggleRow({
                focusKey: "playback:autoStreamHdr",
                title:
                  hdrSupport === false
                    ? "Don’t select HDR streams"
                    : hdrSupport === true
                      ? "Select HDR when available"
                      : "Prefer HDR streams",
                subtitle:
                  hdrSupport === true
                    ? "Your device supports HDR playback."
                    : hdrSupport === false
                      ? "Your browser reports SDR video output."
                      : "HDR support couldn’t be verified.",
                checked:
                  resolveHdrPreference(model.player, hdrSupport) ===
                  (hdrSupport === false ? "AVOID" : "PREFER")
              })
            : ""
        }
        ${this.renderActionRow({
          focusKey: "playback:autoStreamTimeout",
          title: t("autoplay_timeout_title", {}, "Stream Selection Timeout"),
          subtitle: t(
            "autoplay_selection_deadline_sub",
            {},
            "Maximum time to select a source before returning to the stream list."
          ),
          value: labelForOptionId(
            STREAM_AUTOPLAY_TIMEOUT_OPTIONS,
            model.player.streamAutoPlayTimeoutSeconds,
            `${model.player.streamAutoPlayTimeoutSeconds}s`
          )
        })}
        ${
          String(model.player.streamAutoPlayMode || "MANUAL") !== "MANUAL" ||
          model.player.autoplayNextEpisode
            ? `
        ${this.renderActionRow({
          focusKey: "playback:autoStreamSource",
          title: t("autoplay_strategy_title", {}, "Automatic source selection order"),
          subtitle: t(
            "autoplay_strategy_help",
            {},
            "Follow the source order or try the first eligible result."
          ),
          value: labelForOptionId(
            STREAM_AUTOPLAY_STRATEGY_OPTIONS,
            model.player.streamAutoPlaySourcePolicy?.strategy,
            "Follow priority"
          )
        })}
        ${this.renderActionRow({
          focusKey: "playback:autoStreamSources",
          title: t("autoplay_allowed_sources", {}, "Allowed Sources"),
          subtitle: t(
            "autoplay_source_priority_hint",
            {},
            "Drag groups and sources to set priority. Switch groups or individual sources on or off."
          )
        })}`
            : ""
        }
        ${
          String(model.player.streamAutoPlayMode || "MANUAL") === "REGEX_MATCH"
            ? `
        ${this.renderActionRow({
          focusKey: "playback:autoStreamRegex",
          title: t("autoplay_regex_title", {}, "Regex Pattern"),
          subtitle: t(
            "autoplay_regex_matches",
            {},
            "Matches stream name, title, description, addon and URL."
          ),
          value:
            String(model.player.streamAutoPlayRegex || "").trim() ||
            t("common.notSet", {}, "Not set")
        })}`
            : ""
        }
`;
    const autoplayBody = `
      <div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("essential_stream_selection", {}, "Stream selection"))}</div></div>
      ${autoSelectionRows}
      <div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("next_episode_label", {}, "Next Episode"))}</div></div>
      ${nextEpisodeRows}${nextEpisodeDetailsRows}
    `;
    const generalBody = `<div class="settings-stack">${externalRows}${nextEpisodeRows}${skipIntroRows}${playerInformationRows}${autoSkipRows}${clockRows}${nextEpisodeDetailsRows}${autoSelectionRows}</div>`;

    this.actionMap.set("playback:filenameRouting", () =>
      PlayerSettingsStore.set({
        filenamePlaybackRoutingEnabled:
          PlayerSettingsStore.get().filenamePlaybackRoutingEnabled === false
      })
    );
    const probeStreamTitle = t("settings_probe_stream_title", {}, "Probe Stream");
    const probeStreamOptions = [
      {
        id: "unknown-or-transcode",
        label: t("settings_probe_stream_transcoding", {}, "Unknown or Transcode")
      },
      { id: "always", label: t("settings_probe_stream_always", {}, "Always") }
    ];
    this.actionMap.set("playback:probeStream", () =>
      this.openOptionDialog({
        title: probeStreamTitle,
        options: probeStreamOptions,
        selectedId: PlayerSettingsStore.get().probeStream,
        returnFocusKey: "playback:probeStream",
        onSelect: (option) => PlayerSettingsStore.set({ probeStream: option.id })
      })
    );
    const probeStreamRow = shouldOfferProbeStream(model.player)
      ? this.renderActionRow({
          focusKey: "playback:probeStream",
          title: probeStreamTitle,
          subtitle: t(
            "settings_probe_stream_subtitle",
            {},
            "Read stream metadata to choose how to play it. Check Unknown streams and filename estimates that indicate transcoding, or check every stream with Always."
          ),
          value:
            probeStreamOptions.find((option) => option.id === model.player.probeStream)?.label ||
            probeStreamOptions[0].label
        })
      : "";
    const filenameFilterTitle = t("quick_setup_filter", {}, "Stream filter");
    this.actionMap.set("playback:filenameStreamFilter", () => {
      const settings = PlayerSettingsStore.get();
      this.openMultiChoiceDialog({
        title: filenameFilterTitle,
        options: filenameStreamFilterOptions(t, settings),
        selectedIds: filenameStreamFilter(settings),
        returnFocusKey: "playback:filenameStreamFilter",
        onToggle: (_selectedIds, option) => {
          const currentSettings = PlayerSettingsStore.get();
          const current = filenameStreamFilter(currentSettings);
          const selection = toggleFilenameStreamFilter(current, option.id, currentSettings);
          if (selection.join() !== current.join())
            PlayerSettingsStore.set({ [filenameStreamFilterKey(currentSettings)]: selection });
          this.optionDialog.selectedIds = new Set(selection);
        }
      });
    });
    const mediabunnyModes = [
      {
        id: "decode",
        label: t("player_decode_only", {}, "Decode Only"),
        secondary: t("settings_decode_only_subtitle", {}, "Lighter · Audio may drift"),
        disabled: !canUseDecodePlayback()
      },
      {
        id: "process",
        label: t("player_remux_transcode", {}, "Remux & Transcode"),
        secondary: t("settings_remux_transcode_subtitle", {}, "More processing · Better sync")
      }
    ];
    const activeMediabunnyMode = mediabunnyModes.find(
      ({ id }) => id === model.player.mediabunnyMode
    );
    this.actionMap.set("playback:mediabunnyEnabled", () =>
      PlayerSettingsStore.set({
        mediabunnyEnabled: PlayerSettingsStore.get().mediabunnyEnabled === false
      })
    );
    this.actionMap.set("playback:playbackFallback", () =>
      PlayerSettingsStore.set({
        playbackFallbackEnabled: PlayerSettingsStore.get().playbackFallbackEnabled === false
      })
    );
    this.actionMap.set("playback:adaptiveStreamingPlayer", () =>
      PlayerSettingsStore.set({
        useStreamingPlayerForAdaptive: !PlayerSettingsStore.get().useStreamingPlayerForAdaptive
      })
    );
    this.actionMap.set("playback:mediabunnyMode", () =>
      this.openOptionDialog({
        title: "Mediabunny",
        options: mediabunnyModes,
        optionRenderer: "single-choice",
        selectedId: PlayerSettingsStore.get().mediabunnyMode,
        returnFocusKey: "playback:mediabunnyMode",
        onSelect: (option) => {
          if (!option.disabled) PlayerSettingsStore.set({ mediabunnyMode: option.id });
        }
      })
    );
    const mediabunnyRows = Platform.isBrowser()
      ? `
      ${this.renderToggleRow({ focusKey: "playback:mediabunnyEnabled", title: "Mediabunny", subtitle: "Process compatible streams on this device.", checked: model.player.mediabunnyEnabled !== false })}
      ${
        model.player.mediabunnyEnabled !== false
          ? this.renderActionRow({
              focusKey: "playback:mediabunnyMode",
              title: "Playback mode",
              subtitle: activeMediabunnyMode?.secondary,
              value: activeMediabunnyMode?.label
            })
          : ""
      }
      ${
        model.player.mediabunnyEnabled !== false
          ? this.renderToggleRow({
              focusKey: "playback:adaptiveStreamingPlayer",
              title: t(
                "settings_adaptive_streaming_player_title",
                {},
                "Use streaming player for HLS & DASH"
              ),
              subtitle: t(
                "settings_adaptive_streaming_player_sub",
                {},
                "Use the browser’s streaming support, hls.js or dash.js. Turn off to follow Playback mode for HLS and DASH."
              ),
              checked: model.player.useStreamingPlayerForAdaptive === true
            })
          : ""
      }
      ${this.renderToggleRow({
        focusKey: "playback:playbackFallback",
        title: t("settings_playback_fallback_title", {}, "Fallback to another playback mode"),
        subtitle: t(
          "settings_playback_fallback_sub",
          {},
          "When a playback mode fails, try the next compatible one automatically instead of stopping."
        ),
        checked: model.player.playbackFallbackEnabled !== false
      })}
    `
      : "";
    const filenameRoutingRow = this.renderToggleRow({
      focusKey: "playback:filenameRouting",
      title: t(
        "settings_filename_route_title",
        {},
        "Determine stream processing based on filename"
      ),
      subtitle: isDesktopBrowser
        ? t(
            "settings_filename_route_short",
            {},
            "Use the filename to choose the initial playback mode."
          )
        : "Use the filename to choose a first playback route when metadata has not been verified.",
      checked: model.player.filenamePlaybackRoutingEnabled !== false
    });
    const streamFilterRows = `
      <div class="settings-group-heading"><div class="settings-group-title">Stream filter</div></div>
      ${this.renderActionRow({ focusKey: "playback:filenameStreamFilter", title: t("settings_filter_streams_to_show", {}, "Streams to show"), subtitle: isDesktopBrowser ? t("settings_filename_filter_short", {}, "Filename estimates. Also applies to autoplay and next episodes.") : FILENAME_FILTER_NOTICE, value: filenameStreamFilterSummary(model.player, t) })}
    `;
    const audioBody = `
      ${isDesktopBrowser ? "" : mediabunnyRows}
      <div class="settings-audio-language-group">${isDesktopBrowser ? `<div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("settings_audio_languages", {}, "Audio languages"))}</div></div>` : ""}
        ${this.renderActionRow({
          focusKey: "playback:audioLanguage",
          title: isDesktopBrowser
            ? t("settings_audio_primary", {}, "Primary language")
            : t("settings.playback.preferredAudio.title"),
          subtitle: isDesktopBrowser ? "" : t("settings.playback.preferredAudio.subtitle"),
          value: labelForPlaybackLanguage(model.player.preferredAudioLanguage)
        })}
        ${this.renderActionRow({
          focusKey: "playback:secondaryAudioLanguage",
          title: isDesktopBrowser
            ? t("settings_audio_fallback", {}, "Fallback language")
            : t("sub_secondary_lang", {}, "Secondary Preferred Language"),
          subtitle: isDesktopBrowser
            ? ""
            : t(
                "settings.playback.preferredAudio.subtitle",
                {},
                "Choose the audio language to prefer when it is available."
              ),
          value: labelForPlaybackLanguage(model.player.secondaryPreferredAudioLanguage)
        })}
</div>

      ${isDesktopBrowser ? "" : filenameRoutingRow}
      ${isDesktopBrowser ? "" : probeStreamRow}
      ${isDesktopBrowser ? "" : streamFilterRows}
      <div class="settings-stack">
        ${
          // Only offered where the deployment runs the endpoint: a field that
          // cannot do anything is worse than no field.
          TRANSCODE_ENDPOINT
            ? `<div class="settings-group-heading"><div class="settings-group-title">Server access</div></div>
              <div class="settings-group-card settings-subsection-card">${this.renderActionRow({
                focusKey: "playback:transcodeToken",
                title: t("playback_transcode_token", {}, "Transcode token"),
                subtitle: t(
                  "playback_transcode_token_sub",
                  {},
                  "The secret this deployment's audio transcode endpoint asks for. Without it, a stream whose audio track cannot be decoded is not transcoded."
                ),
                value: TranscodeSettingsStore.get().token
                  ? t("playback_transcode_token_set", {}, "Configured")
                  : t(
                      "playback_transcode_token_unset",
                      {},
                      "Not configured - every relay request will be refused until a token is set"
                    ),
                icon: "vpn_key"
              })}</div>`
            : ""
        }
        ${
          !isDesktopBrowser
            ? this.renderToggleRow({
                focusKey: "playback:trailer",
                title: t("settings.playback.autoplayTrailer.title"),
                subtitle: t("settings.playback.autoplayTrailer.subtitle"),
                checked: Boolean(model.player.trailerAutoplay)
              })
            : ""
        }
        ${
          !isDesktopBrowser && model.player.trailerAutoplay
            ? this.renderActionRow({
                focusKey: "playback:trailerDelay",
                title: t("audio_trailer_delay"),
                subtitle: t("audio_trailer_delay_sub", {}, "Delay before trailer playback starts"),
                value: `${model.player.trailerDelaySeconds ?? 7}s`
              })
            : ""
        }

      </div>
    `;

    const subtitleBody = `
      <div class="settings-stack">
        ${this.renderActionRow({
          focusKey: "playback:subtitleLanguage",
          title: t("settings.playback.subtitleLanguage.title"),
          subtitle: t("settings.playback.subtitleLanguage.subtitle"),
          value: labelForSubtitlePlaybackLanguage(model.player.subtitleLanguage)
        })}
        ${this.renderActionRow({ focusKey: "playback:secondarySubtitleLanguage", title: t("sub_secondary_lang", {}, "Secondary subtitle language"), subtitle: t("sub_secondary_lang_sub", {}, "Fallback language when the preferred language is unavailable"), value: labelForSubtitlePlaybackLanguage(model.player.secondarySubtitleLanguage) })}
        ${this.renderToggleRow({
          focusKey: "playback:useForcedSubtitles",
          title: t("settings.playback.useForcedSubtitles.title", {}, "Use forced subtitles"),
          subtitle: t(
            "settings.playback.useForcedSubtitles.subtitle",
            {},
            "Prefer forced subtitles when the audio matches the selected subtitle language."
          ),
          checked: Boolean(model.player.subtitleStyle?.useForcedSubtitles)
        })}
        ${this.renderToggleRow({
          focusKey: "playback:showOnlyPreferredSubtitleLanguages",
          title: t("sub_show_only_preferred_languages", {}, "Show Only Preferred Languages"),
          subtitle: t(
            "sub_show_only_preferred_languages_desc",
            {},
            "Hide all other subtitles languages from selection list"
          ),
          checked: Boolean(model.player.subtitleStyle?.showOnlyPreferredLanguages)
        })}
        ${this.renderActionRow({ focusKey: "playback:subtitleStartupMode", title: t("sub_startup_mode_title", {}, "Subtitle startup mode"), subtitle: t("sub_startup_mode_all_desc", {}, "Choose how addon subtitles are loaded at startup"), value: t(model.player.addonSubtitleStartupMode === "FAST_STARTUP" ? "sub_startup_mode_fast" : model.player.addonSubtitleStartupMode === "PREFERRED_ONLY" ? "sub_startup_mode_preferred" : "sub_startup_mode_all") })}
        <div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("subtitle_style_group_timing", {}, "Timing"))}</div></div>
        ${this.renderToggleRow({
          focusKey: "playback:subtitleAutoSync",
          title: t("subtitle_auto_sync_title", {}, "Subtitle AutoSync"),
          subtitle: t(
            "subtitle_auto_sync_description",
            {},
            "Align add-on subtitles with embedded text subtitles when available."
          ),
          checked: model.player.subtitleStyle?.autoSyncEnabled === true
        })}
        ${
          model.player.subtitleStyle?.autoSyncEnabled === true
            ? this.renderActionRow({
                focusKey: "playback:subtitleAutoSyncTolerance",
                title: t("subtitle_auto_sync_tolerance_title", {}, "AutoSync tolerance"),
                subtitle: t(
                  "subtitle_auto_sync_tolerance_description",
                  {},
                  "Leave a subtitle alone when its timing is already this close to the embedded track."
                ),
                value: `${normalizeSubtitleAutoSyncToleranceMs(model.player.subtitleStyle?.autoSyncToleranceMs)} ms`
              })
            : ""
        }
        <div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("subtitle_tab_style", {}, "Style"))}</div></div>
        ${this.renderActionRow({
          focusKey: "playback:subtitleSize",
          title: t("settings.playback.subtitleSize.title", {}, "Subtitle size"),
          subtitle: t(
            "settings.playback.subtitleSize.subtitle",
            {},
            "Text size used for subtitles during playback."
          ),
          value: labelForOptionId(
            SUBTITLE_SIZE_OPTIONS,
            clampSubtitleSize(model.player.subtitleStyle?.fontSize ?? 120),
            `${clampSubtitleSize(model.player.subtitleStyle?.fontSize ?? 120)}%`
          )
        })}
        ${this.renderActionRow({
          focusKey: "playback:subtitleOffset",
          title: t("settings.playback.subtitleOffset.title", {}, "Subtitle position"),
          subtitle: t(
            "settings.playback.subtitleOffset.subtitle",
            {},
            "Move subtitles up or down on the screen."
          ),
          value: labelForOptionId(
            SUBTITLE_OFFSET_OPTIONS,
            clampSubtitleOffset(
              model.player.subtitleStyle?.verticalOffset ?? SUBTITLE_VERTICAL_OFFSET_DEFAULT
            ),
            `${SUBTITLE_VERTICAL_OFFSET_DEFAULT}%`
          )
        })}
        ${this.renderToggleRow({
          focusKey: "playback:subtitleBold",
          title: t("settings.playback.subtitleBold.title", {}, "Bold subtitles"),
          subtitle: t("settings.playback.subtitleBold.subtitle", {}, "Show subtitle text in bold."),
          checked: Boolean(model.player.subtitleStyle?.bold)
        })}
        ${this.renderActionRow({
          focusKey: "playback:subtitleTextColor",
          title: t("settings.playback.subtitleTextColor.title", {}, "Subtitle color"),
          subtitle: t(
            "settings.playback.subtitleTextColor.subtitle",
            {},
            "Color of the subtitle text."
          ),
          value: labelForOptionId(
            SUBTITLE_TEXT_COLOR_OPTIONS,
            normalizeSubtitleStyleHex(model.player.subtitleStyle?.textColor, "#FFFFFF"),
            normalizeSubtitleStyleHex(model.player.subtitleStyle?.textColor, "#FFFFFF")
          )
        })}
        ${this.renderActionRow({ focusKey: "playback:subtitleBackgroundColor", title: t("sub_bg_color", {}, "Subtitle background color"), subtitle: t("sub_bg_color", {}, "Background behind subtitle text"), value: String(model.player.subtitleStyle?.backgroundColor || "#00000000") })}
        ${this.renderToggleRow({
          focusKey: "playback:subtitleOutline",
          title: t("settings.playback.subtitleOutline.title", {}, "Subtitle outline"),
          subtitle: t(
            "settings.playback.subtitleOutline.subtitle",
            {},
            "Draw an outline around subtitle text for readability."
          ),
          checked: Boolean(model.player.subtitleStyle?.outlineEnabled)
        })}
        ${
          model.player.subtitleStyle?.outlineEnabled
            ? this.renderActionRow({
                focusKey: "playback:subtitleOutlineColor",
                title: t("settings.playback.subtitleOutlineColor.title", {}, "Outline color"),
                subtitle: t(
                  "settings.playback.subtitleOutlineColor.subtitle",
                  {},
                  "Color of the subtitle outline."
                ),
                value: labelForOptionId(
                  SUBTITLE_OUTLINE_COLOR_OPTIONS,
                  normalizeSubtitleStyleHex(model.player.subtitleStyle?.outlineColor, "#000000"),
                  normalizeSubtitleStyleHex(model.player.subtitleStyle?.outlineColor, "#000000")
                )
              })
            : ""
        }
        <div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(t("sub_advanced_section", {}, "Advanced Subtitle Rendering"))}</div></div>
        ${this.renderToggleRow({
          focusKey: "playback:assSubtitleRendering",
          title: t("sub_libass", {}, "Use libass for ASS/SSA subtitles"),
          subtitle: t(
            "sub_libass_sub",
            {},
            "Experimental: advanced ASS/SSA rendering (styles, positioning, animations)"
          ),
          checked: model.player.assSubtitleRenderingEnabled !== false
        })}
        ${this.renderActionRow({
          focusKey: "playback:renderMode",
          title: t("settings.playback.renderMode.title"),
          subtitle: t("settings.playback.renderMode.subtitle"),
          value: renderModeLabel(model.player.subtitleRenderMode)
        })}
      </div>
    `;

    const p2pBody = `
      <div class="settings-stack">
        ${this.renderToggleRow({
          focusKey: "playback:p2pEnabled",
          title: t("settings_p2p_title"),
          subtitle: t("settings_p2p_subtitle"),
          checked: Boolean(torrentSettings.p2pEnabled)
        })}
        ${this.renderToggleRow({
          focusKey: "playback:hideTorrentStats",
          title: t("settings_p2p_hide_stats_title"),
          subtitle: t("settings_p2p_hide_stats_subtitle"),
          checked: Boolean(torrentSettings.hideTorrentStats)
        })}
      </div>
    `;

    if (isDesktopBrowser) {
      const stack = (body) => `<div class="settings-stack">${body}</div>`;
      const streamFilterHelp = `
        <details class="settings-field-help">
          <summary>${escapeHtml(t("settings_filename_help_title", {}, "About estimates and fallback"))}</summary>
          <p>${escapeHtml(FILENAME_FILTER_NOTICE)}</p>
          <p>${escapeHtml(t("settings_filename_route_help", {}, "When there is no verified route and filename routing is off, try Direct first. Transcoding uses verified stream metadata."))}</p>
        </details>
        ${!filenameStreamFilter(model.player).includes("all") ? `<p class="settings-filename-filter-warning" role="note">${escapeHtml(t("settings_filename_filter_warning", {}, "Incorrect filenames can hide playable streams, including Unknown results."))}</p>` : ""}
      `;
      const generalRows = playerInformationRows + clockRows + streamFilterRows;
      const preview = this.renderSettingsStreamPreview(model, true);
      const general = stack(generalRows + streamFilterHelp) + preview;
      return (
        this.renderSectionHeader(SECTION_META.find((item) => item.id === "playback")) +
        this.renderBrowserPlaybackSections(model, {
          general,
          autoplay: stack(autoplayBody),
          audio: `<div class="settings-playback-audio-controls">${audioBody}</div>`,
          subtitles: this.renderSettingsSubtitlePreview(model.player.subtitleStyle) + subtitleBody,
          skipping: stack(skipIntroRows + autoSkipRows),
          external: stack(externalRows + mediabunnyRows + filenameRoutingRow + probeStreamRow),
          p2p: p2pBody
        })
      );
    }
    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "playback"))}
      <div class="settings-group-card settings-group-card-fill">
        <div class="settings-stack">
          ${this.renderCollapsibleRow({
            focusKey: "playback:toggle:general",
            title: t("settings.playback.groups.general.title"),
            subtitle: t("settings.playback.groups.general.subtitle"),
            expanded: Boolean(expanded.general),
            bodyHtml: generalBody
          })}
          ${this.renderCollapsibleRow({
            focusKey: "playback:toggle:audio",
            title: t("settings.playback.groups.audio.title"),
            subtitle: t("settings.playback.groups.audio.subtitle"),
            expanded: Boolean(expanded.audio),
            bodyHtml: audioBody
          })}
          ${this.renderCollapsibleRow({
            focusKey: "playback:toggle:subtitles",
            title: t("settings.playback.groups.subtitles.title"),
            subtitle: t("settings.playback.groups.subtitles.subtitle"),
            expanded: Boolean(expanded.subtitles),
            bodyHtml: subtitleBody
          })}
          ${this.renderCollapsibleRow({
            focusKey: "playback:toggle:p2p",
            title: t("settings_p2p_title"),
            subtitle: t("settings_p2p_subtitle"),
            expanded: Boolean(expanded.p2p),
            bodyHtml: p2pBody
          })}
        </div>
      </div>
    `;
  },

  async startTraktDeviceAuth() {
    this.traktLoading = true;
    this.traktErrorMessage = null;
    this.traktStatusMessage = null;
    this.contentFocusKey = "trakt:back";
    await this.render();
    try {
      await TraktAuthService.startDeviceAuth();
      this.traktStatusMessage = "Enter code on trakt.tv/activate";
      this.startTraktPolling();
    } catch (error) {
      this.traktErrorMessage = String(
        error?.message || error || t("qr_login_start_failed", {}, "Failed to start QR login")
      );
    } finally {
      this.traktLoading = false;
      await this.render();
    }
  },

  startTraktPolling(force = false) {
    if (this.traktPollTimer && !force) {
      return;
    }
    this.stopTraktPolling();
    const poll = async () => {
      const state = TraktAuthService.getCurrentAuthState();
      if (!state.deviceCode || !isSettingsPageCurrent() || this.activeSection !== "trakt") {
        this.stopTraktPolling();
        return;
      }
      const result = await TraktAuthService.pollDeviceToken().catch((error) => ({
        type: "failed",
        message: String(error?.message || error || "Network error, will retry")
      }));
      if (result.type === "approved") {
        this.stopTraktPolling();
        this.traktStatusMessage = `Connected as ${result.username || "Trakt user"}`;
        this.traktErrorMessage = null;
        await this.loadTraktStats(true);
        await this.render();
        return;
      }
      if (result.type === "pending") {
        this.traktStatusMessage = t("trakt_waiting_approval", {}, "Waiting for approval...");
        this.traktErrorMessage = null;
      } else if (result.type === "slow_down") {
        this.traktStatusMessage = "Rate limited, slowing down polling...";
        this.traktErrorMessage = null;
      } else if (result.type === "expired") {
        this.stopTraktPolling();
        this.traktStatusMessage = null;
        this.traktErrorMessage = t(
          "trakt_error_code_expired",
          {},
          "Code expired. Generate a new code."
        );
      } else if (result.type === "denied") {
        this.stopTraktPolling();
        this.traktStatusMessage = null;
        this.traktErrorMessage = t("trakt_error_denied", {}, "Trakt authorization was denied.");
      } else if (result.type === "already_used") {
        this.stopTraktPolling();
        this.traktStatusMessage = null;
        this.traktErrorMessage = t(
          "trakt_error_code_used",
          {},
          "This Trakt code was already used."
        );
      } else if (result.type === "failed") {
        this.traktStatusMessage = null;
        this.traktErrorMessage = result.message || "Token polling failed";
      }
      await this.render();
      const nextState = TraktAuthService.getCurrentAuthState();
      if (nextState.deviceCode && !this.traktPollTimer) {
        this.traktPollTimer = setTimeout(
          () => {
            this.traktPollTimer = null;
            void poll();
          },
          Math.max(1, Number(nextState.pollInterval || 5)) * 1000
        );
      }
    };
    void poll();
  },

  stopTraktPolling() {
    if (this.traktPollTimer) {
      clearTimeout(this.traktPollTimer);
      this.traktPollTimer = null;
    }
  },

  async loadTraktStats(forceRefresh = false) {
    if (!TraktAuthService.isAuthenticated()) {
      this.traktStats = null;
      this.traktStatsLoading = false;
      return;
    }
    this.traktStatsLoading = true;
    try {
      this.traktStats = await TraktAuthService.fetchStats(forceRefresh);
    } catch (error) {
      console.warn("Failed to load Trakt stats", error);
    } finally {
      this.traktStatsLoading = false;
    }
  },

  openTraktDisconnectDialog() {
    this.openOptionDialog({
      title: t("trakt_disconnect_title", {}, "Disconnect Trakt?"),
      options: [
        { id: "disconnect", labelKey: "trakt_disconnect" },
        { id: "cancel", labelKey: "action_cancel", label: "Cancel" }
      ],
      selectedId: "cancel",
      returnFocusKey: "trakt:disconnect",
      dialogClassName: "settings-trakt-confirm-dialog",
      onSelect: async (option) => {
        if (option.id !== "disconnect") {
          return;
        }
        this.stopTraktPolling();
        this.traktLoading = true;
        await TraktAuthService.disconnect();
        this.traktStats = null;
        this.traktLoading = false;
        this.traktStatusMessage = "Disconnected from Trakt";
      }
    });
  },

  renderTraktSection(model) {
    const trakt = model.trakt || this.collectTraktModel();
    const auth = trakt.auth || {};
    const settings = trakt.settings || TraktSettingsStore.get();
    const mode = trakt.mode || "disconnected";
    const isConnected = mode === "connected";
    const isAwaitingApproval = mode === "awaiting_approval";
    const userCode = auth.userCode || "";
    const remaining = auth.expiresAt ? Math.max(0, Number(auth.expiresAt) - Date.now()) : 0;
    const tokenRemaining =
      auth.createdAt && auth.expiresIn
        ? Math.max(0, (Number(auth.createdAt) + Number(auth.expiresIn)) * 1000 - Date.now())
        : 0;

    if (isAwaitingApproval) {
      if (!this.deferTraktAutoWork?.("polling")) {
        this.startTraktPolling();
      }
    }
    if (isConnected && !this.traktStats && !this.traktStatsLoading) {
      if (!this.deferTraktAutoWork?.("stats")) {
        void this.loadTraktStats(false).then(() => {
          if (this.container && this.activeSection === "trakt") {
            void this.render();
          }
        });
      }
    }

    this.actionMap.set("trakt:back", () => {
      this.syncNavFocusToActive();
      this.focusZone = "nav";
    });
    this.actionMap.set("trakt:login", () => this.startTraktDeviceAuth());
    this.actionMap.set("trakt:cancel", async () => {
      this.stopTraktPolling();
      await TraktAuthService.disconnect();
      this.traktStatusMessage = null;
      this.traktErrorMessage = null;
    });
    this.actionMap.set("trakt:retry", () => this.startTraktPolling(true));
    this.actionMap.set("trakt:disconnect", () => this.openTraktDisconnectDialog());
    this.actionMap.set("trakt:librarySource", () => {
      this.openOptionDialog({
        title: t("trakt_library_source_dialog_title", {}, "Library Source"),
        options: TRAKT_LIBRARY_SOURCE_OPTIONS,
        selectedId: settings.librarySourceMode,
        returnFocusKey: "trakt:librarySource",
        dialogClassName: "settings-trakt-dialog",
        onSelect: (option) => {
          TraktSettingsStore.setLibrarySourceMode(option.id);
          this.traktStatusMessage =
            option.id === TraktLibrarySourceMode.TRAKT
              ? t("trakt_library_source_trakt_selected", {}, "Trakt library selected")
              : t("trakt_library_source_nuvio_selected", {}, "Nuvio library selected");
        }
      });
    });
    this.actionMap.set("trakt:watchProgress", () => {
      this.openOptionDialog({
        title: t("trakt_watch_progress_dialog_title", {}, "Watch Progress"),
        options: TRAKT_WATCH_PROGRESS_OPTIONS.filter(
          (item) => item.id !== WatchProgressSource.MDBLIST || MdbListAuthService.isAuthenticated()
        ),
        selectedId: settings.watchProgressSource,
        returnFocusKey: "trakt:watchProgress",
        dialogClassName: "settings-trakt-dialog",
        onSelect: (option) => {
          TraktSettingsStore.setWatchProgressSource(option.id);
          this.traktStatusMessage =
            option.id === WatchProgressSource.TRAKT
              ? t("trakt_watch_progress_trakt_selected", {}, "Watch progress source set to Trakt")
              : t(
                  "trakt_watch_progress_nuvio_selected",
                  {},
                  "Watch progress source set to Nuvio Sync"
                );
        }
      });
    });
    this.actionMap.set("trakt:cwWindow", () => {
      this.openOptionDialog({
        title: t("trakt_cw_window_title", {}, "Continue Watching Window"),
        message: t(
          "trakt_cw_window_subtitle",
          {},
          "Choose how much Trakt activity should appear in continue watching."
        ),
        options: TRAKT_CONTINUE_WATCHING_DAY_OPTIONS.map((days) => ({
          id: String(days),
          label: labelForTraktContinueWatchingDays(days)
        })),
        selectedId: String(settings.continueWatchingDaysCap),
        returnFocusKey: "trakt:cwWindow",
        dialogClassName: "settings-trakt-dialog",
        optionRenderer: "single-choice",
        onSelect: (option) => {
          TraktSettingsStore.setContinueWatchingDaysCap(Number(option.id));
          this.traktStatusMessage = t(
            "trakt_status_cw_window_updated",
            {},
            "Continue watching window updated"
          );
        }
      });
    });
    this.actionMap.set("trakt:comments", () => {
      this.openOptionDialog({
        title: t("trakt_comments_dialog_title", {}, "Comments"),
        options: TRAKT_COMMENTS_OPTIONS,
        selectedId: settings.showMetaComments ? "on" : "off",
        returnFocusKey: "trakt:comments",
        dialogClassName: "settings-trakt-dialog",
        onSelect: (option) => {
          const enabled = option.id === "on";
          TraktSettingsStore.setShowMetaComments(enabled);
          this.traktStatusMessage = enabled
            ? t("trakt_comments_now_shown", {}, "Trakt reviews on metadata pages are now shown")
            : t("trakt_comments_now_hidden", {}, "Trakt reviews on metadata pages are now hidden");
        }
      });
    });

    return `
      <div class="settings-slide-panel settings-trakt-panel">
        <div class="settings-trakt-hero">
          <img class="settings-trakt-logo" src="assets/icons/trakt_tv_favicon.svg" alt="" aria-hidden="true" />
          <div class="settings-trakt-title">Trakt</div>
          <p class="settings-trakt-description">${escapeHtml(t("trakt_description", {}, "Sync your watchlist, watch progress, continue watching, scrobbles, and personal lists with Trakt."))}</p>
          ${isConnected ? `<p class="settings-trakt-connected">${escapeHtml(t("trakt_connected_as", [auth.username || "Trakt user"], `Connected as ${auth.username || "Trakt user"}`))}</p>` : ""}
        </div>
        <div class="settings-trakt-card">
          <div class="settings-trakt-scroll-frame settings-content-frame">
            <div class="settings-trakt-scroll-area">
              <div class="settings-trakt-header-row">
                <div class="settings-trakt-card-title">${escapeHtml(t("trakt_account_login", {}, "Account Login"))}</div>
                ${isAwaitingApproval ? `<button class="settings-trakt-small-button settings-content-focusable focusable" data-zone="content" ${this.registerAction("trakt:cancel", this.actionMap.get("trakt:cancel"))}>${escapeHtml(t("action_cancel", {}, "Cancel"))}</button>` : ""}
              </div>
              ${isAwaitingApproval ? this.renderTraktAwaitingApproval(userCode, remaining) : ""}
              ${isConnected ? this.renderTraktConnected(auth, tokenRemaining, trakt) : ""}
              ${!isAwaitingApproval && !isConnected ? this.renderTraktDisconnected(trakt) : ""}
              ${isConnected ? this.renderTraktOptions(settings) : ""}
              ${!isConnected && trakt.statusMessage ? `<p class="settings-trakt-message">${escapeHtml(trakt.statusMessage)}</p>` : ""}
              ${trakt.errorMessage ? `<p class="settings-trakt-error">${escapeHtml(trakt.errorMessage)}</p>` : ""}
            </div>
            ${settingsScrollIndicatorMarkup("vertical")}
          </div>
          <div class="settings-trakt-footer-row">
            ${isAwaitingApproval ? `<button class="settings-trakt-button settings-content-focusable focusable" data-zone="content" ${this.registerAction("trakt:retry", this.actionMap.get("trakt:retry"))}>${escapeHtml(t("trakt_retry", {}, "Retry"))}</button>` : ""}
            <button class="settings-trakt-button settings-content-focusable focusable" data-zone="content" ${this.registerAction("trakt:back", this.actionMap.get("trakt:back"))}>${escapeHtml(t("trakt_back", {}, "Back"))}</button>
          </div>
        </div>
      </div>
    `;
  },

  renderTraktAwaitingApproval(userCode, remainingMs) {
    const qrDataUrl = createTraktQrDataUrl(userCode);
    return `
      <p class="settings-trakt-body-copy">${escapeHtml(t("trakt_awaiting_instruction", {}, "Go to trakt.tv/activate and enter this code:"))}</p>
      <div class="settings-trakt-code">${escapeHtml(userCode || "-")}</div>
      ${qrDataUrl ? `<img class="settings-trakt-qr" src="${escapeHtml(qrDataUrl)}" alt="${escapeHtml(t("cd_trakt_qr", {}, "Trakt QR code"))}" />` : ""}
      <p class="settings-trakt-meta-copy">${renderTraktCountdownText("trakt_code_expires", remainingMs, "Code expires in", "data-trakt-device-countdown")}</p>
    `;
  },

  renderTraktDisconnected(trakt) {
    return `
      <p class="settings-trakt-body-copy">${escapeHtml(t("trakt_login_instruction", {}, "Press Login to start Trakt device authentication. A QR code will appear here."))}</p>
      <button class="settings-trakt-button settings-trakt-login-button settings-content-focusable focusable${!trakt.credentialsConfigured || trakt.isLoading ? " is-disabled" : ""}"
              data-zone="content"
              ${this.registerAction("trakt:login", !trakt.credentialsConfigured || trakt.isLoading ? () => {} : this.actionMap.get("trakt:login"))}>
        ${escapeHtml(t("trakt_login", {}, "Login"))}
      </button>
      ${!trakt.credentialsConfigured ? `<p class="settings-trakt-warning">${escapeHtml("Trakt browser authentication is unavailable on this server.")}</p>` : ""}
    `;
  },

  renderTraktConnected(auth, tokenRemainingMs, trakt) {
    return `
      ${tokenRemainingMs ? `<p class="settings-trakt-meta-copy">${renderTraktCountdownText("trakt_token_refreshes", tokenRemainingMs, "Trakt access token refreshes in", "data-trakt-token-countdown")}</p>` : ""}
      <button class="settings-trakt-button settings-content-focusable focusable" data-zone="content" ${this.registerAction("trakt:disconnect", this.actionMap.get("trakt:disconnect"))}>${escapeHtml(t("trakt_disconnect", {}, "Disconnect"))}</button>
      ${this.renderTraktStatsStrip(trakt.stats, trakt.isStatsLoading)}
    `;
  },

  renderTraktStatsStrip(stats, isLoading) {
    const values = isLoading
      ? ["...", "...", "...", "..."]
      : [
          stats?.moviesWatched ?? "-",
          stats?.showsWatched ?? "-",
          stats?.episodesWatched ?? "-",
          stats?.totalWatchedHours == null ? "-" : `${stats.totalWatchedHours}h`
        ];
    const labels = [
      t("trakt_stat_movies", {}, "Movies"),
      t("trakt_stat_shows", {}, "Shows"),
      t("trakt_stat_episodes", {}, "Episodes"),
      t("trakt_stat_watched_hours", {}, "Watched Hours")
    ];
    return `
      <div class="settings-trakt-stats">
        <div class="settings-trakt-stats-label">${escapeHtml(t("trakt_cached_label", {}, "Cached"))}</div>
        <div class="settings-trakt-stats-line" aria-hidden="true"></div>
        <div class="settings-trakt-stats-row">
          ${values
            .map(
              (value, index) => `
            <div class="settings-trakt-stat">
              <strong>${escapeHtml(value)}</strong>
              <span>${escapeHtml(labels[index])}</span>
            </div>
          `
            )
            .join("")}
        </div>
        <div class="settings-trakt-stats-line" aria-hidden="true"></div>
      </div>
    `;
  },

  renderTraktOptions(settings) {
    return `
      <div class="settings-stack settings-trakt-options-stack">
        ${this.renderActionRow({
          focusKey: "trakt:librarySource",
          title: t("trakt_library_source_title", {}, "Library Source"),
          subtitle: t(
            "trakt_library_source_subtitle",
            {},
            "Choose which library to use for saving and viewing your collection"
          ),
          value: labelForTraktLibrarySource(settings.librarySourceMode)
        })}
        ${this.renderActionRow({
          focusKey: "trakt:watchProgress",
          title: t("trakt_watch_progress_title", {}, "Watch Progress"),
          subtitle: t(
            "trakt_watch_progress_subtitle",
            {},
            "Choose which progress source powers resume and continue watching"
          ),
          value: labelForTraktWatchProgressSource(settings.watchProgressSource)
        })}
        ${this.renderActionRow({
          focusKey: "trakt:cwWindow",
          title: t("trakt_continue_watching_window", {}, "Continue Watching Window"),
          subtitle: t(
            "trakt_continue_watching_subtitle",
            {},
            "Trakt history considered for continue watching"
          ),
          value: labelForTraktContinueWatchingDays(settings.continueWatchingDaysCap)
        })}
        ${this.renderActionRow({
          focusKey: "trakt:comments",
          title: t("trakt_comments_title", {}, "Comments"),
          subtitle: t("trakt_comments_subtitle", {}, "Show Trakt reviews on metadata pages"),
          value: labelForTraktComments(settings.showMetaComments)
        })}
      </div>
    `;
  },

  toggleDesktopTrackingSection(sectionId) {
    const current = this.desktopTrackingExpanded || {};
    this.desktopTrackingExpanded = {
      ...current,
      [sectionId]: !current[sectionId]
    };
  },

  stopDesktopSimklPolling() {
    if (this.desktopSimklPollTimer) {
      clearTimeout(this.desktopSimklPollTimer);
      this.desktopSimklPollTimer = null;
    }
  },

  startDesktopSimklPolling() {
    if (this.desktopSimklPollTimer) return;
    const poll = async () => {
      const auth = SimklAuthService.getCurrentAuthState();
      if (!auth.userCode || !isSettingsPageCurrent() || this.activeSection !== "trakt") {
        this.stopDesktopSimklPolling();
        return;
      }
      const result = await SimklAuthService.pollPin().catch((error) => ({
        type: "failed",
        message: String(error?.message || error || "Unable to reach Simkl. Try again.")
      }));
      if (result.type === "approved") {
        this.stopDesktopSimklPolling();
        this.desktopSimklStatusMessage = `Connected as ${result.username || "Simkl user"}`;
        this.desktopSimklErrorMessage = null;
        await SimklSyncService.refresh({ force: true }).catch(() => false);
        await this.render();
        return;
      }
      if (result.type === "pending") {
        this.desktopSimklStatusMessage = "Waiting for Simkl approval...";
        this.desktopSimklErrorMessage = null;
      } else if (result.type === "expired" || result.type === "invalidated") {
        this.stopDesktopSimklPolling();
        this.desktopSimklStatusMessage = null;
        this.desktopSimklErrorMessage = "Simkl code expired. Start again.";
      } else if (result.type === "failed") {
        this.stopDesktopSimklPolling();
        this.desktopSimklStatusMessage = null;
        this.desktopSimklErrorMessage = result.message;
      }
      await this.render();
      const next = SimklAuthService.getCurrentAuthState();
      if (next.userCode && !this.desktopSimklPollTimer) {
        this.desktopSimklPollTimer = setTimeout(
          () => {
            this.desktopSimklPollTimer = null;
            void poll();
          },
          Math.max(1, Number(next.pollInterval || 5)) * 1000
        );
      }
    };
    void poll();
  },

  stopDesktopTraktPolling() {
    if (this.desktopTraktPollTimer) {
      clearTimeout(this.desktopTraktPollTimer);
      this.desktopTraktPollTimer = null;
    }
  },

  startDesktopTraktPolling() {
    if (this.desktopTraktPollTimer) return;
    const poll = async () => {
      const auth = TraktAuthService.getCurrentAuthState();
      if (!auth.deviceCode || !isSettingsPageCurrent() || this.activeSection !== "trakt") {
        this.stopDesktopTraktPolling();
        return;
      }
      const result = await TraktAuthService.pollDeviceToken().catch((error) => ({
        type: "failed",
        message: String(error?.message || error || "Unable to reach Trakt. Try again.")
      }));
      if (result.type === "approved") {
        this.stopDesktopTraktPolling();
        this.desktopTraktStatusMessage = `Connected as ${result.username || "Trakt user"}`;
        this.desktopTraktErrorMessage = null;
        await this.render();
        return;
      }
      if (result.type === "pending") {
        this.desktopTraktStatusMessage = "Waiting for Trakt approval...";
        this.desktopTraktErrorMessage = null;
      } else if (["expired", "already_used", "denied"].includes(result.type)) {
        this.stopDesktopTraktPolling();
        this.desktopTraktStatusMessage = null;
        this.desktopTraktErrorMessage =
          result.type === "denied"
            ? "Trakt authorization was denied."
            : "Trakt code expired. Start again.";
      } else if (result.type === "slow_down") {
        this.desktopTraktStatusMessage =
          "Trakt is rate limiting requests. Waiting before retrying...";
      } else if (result.type === "failed") {
        this.stopDesktopTraktPolling();
        this.desktopTraktStatusMessage = null;
        this.desktopTraktErrorMessage = result.message;
      }
      await this.render();
      const next = TraktAuthService.getCurrentAuthState();
      if (next.deviceCode && !this.desktopTraktPollTimer) {
        this.desktopTraktPollTimer = setTimeout(
          () => {
            this.desktopTraktPollTimer = null;
            void poll();
          },
          Math.max(1, Number(next.pollInterval || 5)) * 1000
        );
      }
    };
    void poll();
  },

  stopDesktopMdbListPolling() {
    if (this.desktopMdbListPollTimer) {
      clearTimeout(this.desktopMdbListPollTimer);
      this.desktopMdbListPollTimer = null;
    }
  },

  startDesktopMdbListPolling() {
    if (this.desktopMdbListPollTimer) return;
    const poll = async () => {
      const auth = MdbListAuthService.getCurrentAuthState();
      if (!auth.deviceCode || !isSettingsPageCurrent() || this.activeSection !== "trakt") {
        this.stopDesktopMdbListPolling();
        return;
      }
      const result = await MdbListAuthService.pollDeviceAuth().catch((error) => ({
        type: "failed",
        message: String(error?.message || error || "Unable to reach MDBList. Try again.")
      }));
      if (result.type === "approved") {
        this.stopDesktopMdbListPolling();
        this.desktopMdbListStatusMessage = `Connected as ${result.username || "MDBList user"}`;
        this.desktopMdbListErrorMessage = null;
        await this.render();
        return;
      }
      if (result.type === "pending") {
        this.desktopMdbListStatusMessage = "Waiting for MDBList approval...";
        this.desktopMdbListErrorMessage = null;
      } else if (result.type === "slow_down") {
        this.desktopMdbListStatusMessage = "MDBList is rate limiting requests. Waiting...";
        this.desktopMdbListErrorMessage = null;
      } else if (result.type === "expired" || result.type === "denied") {
        this.stopDesktopMdbListPolling();
        this.desktopMdbListStatusMessage = null;
        this.desktopMdbListErrorMessage =
          result.type === "denied"
            ? "MDBList authorization was denied."
            : "MDBList code expired. Start again.";
      } else if (result.type === "failed") {
        this.stopDesktopMdbListPolling();
        this.desktopMdbListStatusMessage = null;
        this.desktopMdbListErrorMessage = result.message;
      }
      await this.render();
      const next = MdbListAuthService.getCurrentAuthState();
      if (next.deviceCode && !this.desktopMdbListPollTimer) {
        this.desktopMdbListPollTimer = setTimeout(
          () => {
            this.desktopMdbListPollTimer = null;
            void poll();
          },
          Math.max(1, Number(next.pollInterval || 5)) * 1000
        );
      }
    };
    void poll();
  },

  async copyTrackingDeviceCode(provider) {
    const target = {
      trakt: { service: TraktAuthService, prefix: "desktopTrakt" },
      simkl: { service: SimklAuthService, prefix: "desktopSimkl" },
      mdblist: { service: MdbListAuthService, prefix: "desktopMdbList" }
    }[provider];
    const code = String(target?.service.getCurrentAuthState().userCode || "").trim();
    if (!code) return false;
    const copied = await copyDeviceAuthorizationCode(code);
    // Approval/polling may replace the code while the clipboard resolves.
    if (String(target.service.getCurrentAuthState().userCode || "").trim() !== code) return copied;
    this[`${target.prefix}StatusMessage`] = copied ? t("common.copied", {}, "Copied!") : null;
    this[`${target.prefix}ErrorMessage`] = copied
      ? null
      : t("debug_console_copy_failed", {}, "Copy failed");
    return copied;
  },

  renderDesktopTrackingSection() {
    const settings = TraktSettingsStore.get();
    const trakt = TraktAuthService.getCurrentAuthState();
    const simkl = SimklAuthService.getCurrentAuthState();
    const mdbList = MdbListAuthService.getCurrentAuthState();
    const traktConnected = TraktAuthService.isAuthenticated();
    const simklConnected = SimklAuthService.isAuthenticated();
    const mdbListConnected = MdbListAuthService.isAuthenticated();
    const traktBridgeStatus = TraktAuthService.getBrowserBridgeStatus();
    const mdbListBridgeStatus = MdbListAuthService.getBrowserBridgeStatus();
    const traktWaiting = Boolean(trakt.deviceCode && Number(trakt.expiresAt || 0) > Date.now());
    const simklWaiting = Boolean(simkl.userCode && Number(simkl.expiresAt || 0) > Date.now());
    const mdbListWaiting = Boolean(
      mdbList.deviceCode && Number(mdbList.deviceExpiresAt || 0) > Date.now()
    );
    const expanded = this.desktopTrackingExpanded || {};
    if (simklWaiting) {
      this.startDesktopSimklPolling();
    }
    if (traktWaiting) {
      this.startDesktopTraktPolling();
    }
    if (mdbListWaiting) {
      this.startDesktopMdbListPolling();
    }
    const librarySources = [
      { id: TraktLibrarySourceMode.LOCAL, label: "Nuvio" },
      ...(traktConnected ? [{ id: TraktLibrarySourceMode.TRAKT, label: "Trakt" }] : []),
      ...(simklConnected ? [{ id: TraktLibrarySourceMode.SIMKL, label: "Simkl" }] : []),
      ...(mdbListConnected ? [{ id: TraktLibrarySourceMode.MDBLIST, label: "MDBList" }] : [])
    ];
    const progressSources = [
      { id: WatchProgressSource.NUVIO_SYNC, label: "Nuvio Sync" },
      ...(traktConnected ? [{ id: WatchProgressSource.TRAKT, label: "Trakt" }] : []),
      ...(simklConnected ? [{ id: WatchProgressSource.SIMKL, label: "Simkl" }] : []),
      ...(mdbListConnected ? [{ id: WatchProgressSource.MDBLIST, label: "MDBList" }] : [])
    ];
    const ratingSources = TrackingRatings.availableSources();

    this.actionMap.set("tracking:desktop:trakt", () => this.toggleDesktopTrackingSection("trakt"));
    this.actionMap.set("tracking:desktop:simkl", () => this.toggleDesktopTrackingSection("simkl"));
    this.actionMap.set("tracking:desktop:mdblist", () =>
      this.toggleDesktopTrackingSection("mdblist")
    );
    for (const provider of ["trakt", "simkl", "mdblist"]) {
      this.actionMap.set(`tracking:desktop:${provider}:copy`, () =>
        this.copyTrackingDeviceCode(provider)
      );
    }
    this.actionMap.set("tracking:desktop:trakt:connect", async () => {
      this.desktopTraktErrorMessage = null;
      try {
        await TraktAuthService.startDeviceAuth();
        this.desktopTraktStatusMessage = "Enter the code on Trakt to approve Nuvio.";
        this.desktopTrackingExpanded = { ...this.desktopTrackingExpanded, trakt: true };
        this.startDesktopTraktPolling();
      } catch (error) {
        this.desktopTraktStatusMessage = null;
        this.desktopTraktErrorMessage = String(
          error?.message || error || "Unable to start Trakt sign-in."
        );
      }
      await this.render();
    });
    this.actionMap.set("tracking:desktop:trakt:open", () => {
      const url = String(TraktAuthService.getCurrentAuthState().verificationUrl || "").trim();
      if (url) window.open?.(url, "_blank", "noopener,noreferrer");
    });
    this.actionMap.set("tracking:desktop:trakt:cancel", async () => {
      this.stopDesktopTraktPolling();
      await TraktAuthService.disconnect();
      this.desktopTraktStatusMessage = null;
      this.desktopTraktErrorMessage = null;
      await this.render();
    });
    this.actionMap.set("tracking:desktop:simkl:connect", async () => {
      this.desktopSimklErrorMessage = null;
      try {
        await SimklAuthService.startPinAuth();
        this.desktopSimklStatusMessage = "Waiting for Simkl approval...";
        this.desktopTrackingExpanded = { ...this.desktopTrackingExpanded, simkl: true };
        this.startDesktopSimklPolling();
      } catch (error) {
        this.desktopSimklStatusMessage = null;
        this.desktopSimklErrorMessage = String(
          error?.message || error || "Unable to start Simkl sign-in."
        );
      }
    });
    this.actionMap.set("tracking:desktop:simkl:open", () => {
      const url = String(SimklAuthService.getCurrentAuthState().verificationUrl || "").trim();
      if (url) window.open?.(url, "_blank", "noopener,noreferrer");
    });
    this.actionMap.set("tracking:desktop:simkl:cancel", () => {
      this.stopDesktopSimklPolling();
      SimklAuthService.cancelPinAuth();
      this.desktopSimklStatusMessage = null;
      this.desktopSimklErrorMessage = null;
    });
    this.actionMap.set("tracking:desktop:simkl:refresh", async () => {
      this.desktopSimklStatusMessage = "Syncing Simkl...";
      this.desktopSimklErrorMessage = null;
      try {
        await SimklSyncService.refresh({ force: true });
        this.desktopSimklStatusMessage = "Simkl sync completed.";
      } catch (error) {
        this.desktopSimklStatusMessage = null;
        this.desktopSimklErrorMessage = String(
          error?.message || error || "Unable to reach Simkl. Try again."
        );
      }
    });
    this.actionMap.set("tracking:desktop:mdblist:connect", async () => {
      this.desktopMdbListErrorMessage = null;
      try {
        await MdbListAuthService.startDeviceAuth();
        this.desktopMdbListStatusMessage = "Enter the code on MDBList to approve Nuvio.";
        this.desktopTrackingExpanded = { ...this.desktopTrackingExpanded, mdblist: true };
        this.startDesktopMdbListPolling();
      } catch (error) {
        this.desktopMdbListStatusMessage = null;
        this.desktopMdbListErrorMessage = String(
          error?.message || error || "Unable to start MDBList sign-in."
        );
      }
      await this.render();
    });
    this.actionMap.set("tracking:desktop:mdblist:open", () => {
      const state = MdbListAuthService.getCurrentAuthState();
      const url = String(state.verificationUriComplete || state.verificationUri || "").trim();
      if (url) window.open?.(url, "_blank", "noopener,noreferrer");
    });
    this.actionMap.set("tracking:desktop:mdblist:cancel", async () => {
      this.stopDesktopMdbListPolling();
      MdbListAuthService.cancelDeviceAuth();
      this.desktopMdbListStatusMessage = null;
      this.desktopMdbListErrorMessage = null;
      await this.render();
    });
    this.actionMap.set("tracking:desktop:mdblist:disconnect", () => {
      this.openOptionDialog({
        title: "Disconnect MDBList?",
        options: [
          { id: "disconnect", label: "Disconnect" },
          { id: "cancel", label: "Cancel" }
        ],
        selectedId: "cancel",
        returnFocusKey: "tracking:desktop:mdblist",
        onSelect: async (option) => {
          if (option.id !== "disconnect") return;
          await MdbListAuthService.disconnect();
          MdbListSyncService.clearCache();
          MdbListLibraryService.clearCache();
          if (settings.watchProgressSource === WatchProgressSource.MDBLIST) {
            TraktSettingsStore.setWatchProgressSource(WatchProgressSource.NUVIO_SYNC);
          }
          if (settings.librarySourceMode === TraktLibrarySourceMode.MDBLIST) {
            TraktSettingsStore.setLibrarySourceMode(TraktLibrarySourceMode.LOCAL);
          }
        }
      });
    });
    this.actionMap.set("tracking:desktop:simkl:disconnect", () => {
      this.openOptionDialog({
        title: "Disconnect Simkl?",
        options: [
          { id: "disconnect", label: "Disconnect" },
          { id: "cancel", label: "Cancel" }
        ],
        selectedId: "cancel",
        returnFocusKey: "tracking:desktop:simkl",
        onSelect: async (option) => {
          if (option.id !== "disconnect") return;
          await SimklAuthService.disconnect();
          SimklSyncService.clearCurrentProfile();
          if (settings.watchProgressSource === WatchProgressSource.SIMKL) {
            TraktSettingsStore.setWatchProgressSource(WatchProgressSource.NUVIO_SYNC);
          }
          if (settings.librarySourceMode === TraktLibrarySourceMode.SIMKL) {
            TraktSettingsStore.setLibrarySourceMode(TraktLibrarySourceMode.LOCAL);
          }
          if (settings.librarySourceMode === TraktLibrarySourceMode.MDBLIST) {
            TraktSettingsStore.setLibrarySourceMode(TraktLibrarySourceMode.LOCAL);
          }
        }
      });
    });
    this.actionMap.set("tracking:desktop:trakt:disconnect", () => this.openTraktDisconnectDialog());
    this.actionMap.set("tracking:desktop:library", () => {
      this.openOptionDialog({
        title: "Library source",
        options: librarySources,
        selectedId: settings.librarySourceMode,
        returnFocusKey: "tracking:desktop:library",
        onSelect: (option) => TraktSettingsStore.setLibrarySourceMode(option.id)
      });
    });
    this.actionMap.set("tracking:desktop:progress", () => {
      this.openOptionDialog({
        title: "Watch progress source",
        options: progressSources,
        selectedId: settings.watchProgressSource,
        returnFocusKey: "tracking:desktop:progress",
        onSelect: (option) => TraktSettingsStore.setWatchProgressSource(option.id)
      });
    });
    this.actionMap.set("tracking:desktop:ratings", () => {
      if (!ratingSources.length) return;
      this.openOptionDialog({
        title: t("tracking_ratings_title", {}, "Ratings"),
        message: t(
          "tracking_ratings_dialog_subtitle",
          {},
          "Pick the service ratings are read from. Saving a rating writes it to every connected tracker."
        ),
        options: [
          {
            id: "off",
            label: t("trakt_setting_off", {}, "Off"),
            secondary: ratingSourceDescription(null)
          },
          ...ratingSources.map((source) => ({
            id: source,
            label: ratingSourceLabel(source),
            secondary: ratingSourceDescription(source)
          }))
        ],
        selectedId: TrackingRatings.source() || "off",
        returnFocusKey: "tracking:desktop:ratings",
        optionRenderer: "single-choice",
        onSelect: (option) => TrackingRatings.setSource(option.id === "off" ? null : option.id)
      });
    });
    this.actionMap.set("tracking:desktop:cw", () => {
      this.openOptionDialog({
        title: "Continue Watching window",
        options: [14, 30, 60, 90, 180, 365, 0].map((days) => ({
          id: String(days),
          label: days === 0 ? "All history" : `${days} days`
        })),
        selectedId: String(settings.continueWatchingDaysCap),
        returnFocusKey: "tracking:desktop:cw",
        onSelect: (option) => TraktSettingsStore.setContinueWatchingDaysCap(Number(option.id))
      });
    });
    this.actionMap.set("tracking:desktop:comments", () => {
      TraktSettingsStore.setShowMetaComments(!settings.showMetaComments);
    });
    this.actionMap.set("tracking:desktop:related", () => {
      this.openOptionDialog({
        title: "More Like This source",
        options: [
          { id: MoreLikeThisSourcePreference.TRAKT, label: "Trakt" },
          { id: MoreLikeThisSourcePreference.TMDB, label: "TMDB" }
        ],
        selectedId: settings.moreLikeThisSource,
        returnFocusKey: "tracking:desktop:related",
        onSelect: (option) => TraktSettingsStore.setMoreLikeThisSource(option.id)
      });
    });
    this.actionMap.set("tracking:desktop:anime", () => {
      this.openOptionDialog({
        title: "Simkl anime ID",
        options: [
          { id: SimklAnimeIdPreference.IMDB, label: "IMDb / TMDB" },
          { id: SimklAnimeIdPreference.MAL, label: "MyAnimeList" },
          { id: SimklAnimeIdPreference.KITSU, label: "Kitsu" }
        ],
        selectedId: settings.simklAnimeIdPreference,
        returnFocusKey: "tracking:desktop:anime",
        onSelect: (option) => {
          TraktSettingsStore.setSimklAnimeIdPreference(option.id);
          SimklSyncService.clearCurrentProfile();
          void SimklSyncService.refresh({ force: true });
        }
      });
    });

    const inlineButton = (focusKey, label, classes = "") => `
      <button class="settings-tracking-inline-button settings-content-focusable focusable${classes ? ` ${classes}` : ""}"
              data-zone="content"
              ${this.registerAction(focusKey, this.actionMap.get(focusKey))}>${escapeHtml(label)}</button>`;
    const activationUrl = String(simkl.verificationUrl || "").trim();
    const simklBody = simklConnected
      ? `<p class="settings-tracking-provider-status">Connected as ${escapeHtml(simkl.username || "Simkl user")}</p>
         <div class="settings-tracking-inline-actions">
           ${inlineButton("tracking:desktop:simkl:refresh", "Refresh")}
           ${inlineButton("tracking:desktop:simkl:disconnect", "Disconnect", "is-danger")}
         </div>`
      : simklWaiting
        ? `<div class="settings-tracking-activation">
             <div class="settings-row-title">Enter this code on Simkl</div>
             <p class="settings-row-subtitle">Open Simkl PIN and enter this code to approve Nuvio. This section updates automatically.</p>
             <code class="settings-tracking-activation-code">${escapeHtml(simkl.userCode || "-")}</code>
             <div class="settings-tracking-activation-url">${escapeHtml(activationUrl)}</div>
             <div class="settings-tracking-inline-actions">
               ${inlineButton("tracking:desktop:simkl:copy", t("debrid_device_auth_copy_code", {}, "Copy Code"))}
               ${inlineButton("tracking:desktop:simkl:open", "Open Simkl PIN")}
               ${inlineButton("tracking:desktop:simkl:cancel", "Cancel", "is-secondary")}
             </div>
             <p class="settings-tracking-provider-status">${escapeHtml(this.desktopSimklStatusMessage || "Waiting for Simkl approval...")}</p>
           </div>`
        : `<p class="settings-row-subtitle">Connect Simkl to sync lists, watched history, playback progress, and scrobbles.</p>
           ${inlineButton("tracking:desktop:simkl:connect", "Connect Simkl")}`;
    const mdbListActivationUrl = String(
      mdbList.verificationUriComplete || mdbList.verificationUri || ""
    ).trim();
    const mdbListBody = mdbListConnected
      ? `<p class="settings-tracking-provider-status">Connected as ${escapeHtml(mdbList.username || "MDBList user")}</p>
         <div class="settings-tracking-inline-actions">
           ${inlineButton("tracking:desktop:mdblist:disconnect", "Disconnect", "is-danger")}
         </div>`
      : mdbListWaiting
        ? `<div class="settings-tracking-activation">
             <div class="settings-row-title">Enter this code on MDBList</div>
             <p class="settings-row-subtitle">Open MDBList and enter this code to approve Nuvio. This section updates automatically.</p>
             <code class="settings-tracking-activation-code">${escapeHtml(mdbList.userCode || "-")}</code>
             <div class="settings-tracking-activation-url">${escapeHtml(mdbListActivationUrl)}</div>
             <div class="settings-tracking-inline-actions">
               ${inlineButton("tracking:desktop:mdblist:copy", t("debrid_device_auth_copy_code", {}, "Copy Code"))}
               ${inlineButton("tracking:desktop:mdblist:open", "Open MDBList")}
               ${inlineButton("tracking:desktop:mdblist:cancel", "Cancel", "is-secondary")}
             </div>
             <p class="settings-tracking-provider-status">${escapeHtml(this.desktopMdbListStatusMessage || "Waiting for MDBList approval...")}</p>
           </div>`
        : mdbListBridgeStatus === "unavailable"
          ? `<p class="settings-row-subtitle">MDBList browser authentication is unavailable on this server.</p>`
          : `<p class="settings-row-subtitle">Connect MDBList to sync watched history and playback scrobbles.</p>
             ${inlineButton("tracking:desktop:mdblist:connect", "Connect MDBList")}`;
    const traktBody = traktConnected
      ? `<p class="settings-tracking-provider-status">Connected as ${escapeHtml(trakt.username || "Trakt user")}</p>
         ${inlineButton("tracking:desktop:trakt:disconnect", "Disconnect", "is-danger")}`
      : traktWaiting
        ? `<div class="settings-tracking-activation">
             <div class="settings-row-title">Enter this code on Trakt</div>
             <p class="settings-row-subtitle">Open Trakt activation and enter this code to approve Nuvio.</p>
             <code class="settings-tracking-activation-code">${escapeHtml(trakt.userCode || "-")}</code>
             <div class="settings-tracking-activation-url">${escapeHtml(trakt.verificationUrl || "https://trakt.tv/activate")}</div>
             <div class="settings-tracking-inline-actions">
               ${inlineButton("tracking:desktop:trakt:copy", t("debrid_device_auth_copy_code", {}, "Copy Code"))}
               ${inlineButton("tracking:desktop:trakt:open", "Open Trakt")}
               ${inlineButton("tracking:desktop:trakt:cancel", "Cancel", "is-secondary")}
             </div>
             <p class="settings-tracking-provider-status">${escapeHtml(this.desktopTraktStatusMessage || "Waiting for Trakt approval...")}</p>
           </div>`
        : traktBridgeStatus === "unavailable" || !TraktAuthService.hasRequiredCredentials()
          ? `<p class="settings-row-subtitle">Trakt browser authentication is unavailable on this server.</p>`
          : `<p class="settings-row-subtitle">Connect Trakt to sync lists, watched history, playback progress, and scrobbles.</p>
             ${inlineButton("tracking:desktop:trakt:connect", "Connect Trakt")}`;
    const behaviorSourceRows = [
      this.renderActionRow({
        focusKey: "tracking:desktop:library",
        title: "Library source",
        subtitle: "Choose the service Nuvio reads for your Library.",
        value:
          librarySources.find((item) => item.id === settings.librarySourceMode)?.label || "Nuvio"
      }),
      this.renderActionRow({
        focusKey: "tracking:desktop:progress",
        title: "Watch progress source",
        subtitle: "Choose the service Nuvio reads for resume and Continue Watching.",
        value:
          progressSources.find((item) => item.id === settings.watchProgressSource)?.label ||
          "Nuvio Sync"
      }),
      ratingSources.length
        ? this.renderActionRow({
            focusKey: "tracking:desktop:ratings",
            title: t("tracking_ratings_title", {}, "Ratings"),
            subtitle: t(
              "tracking_ratings_subtitle",
              {},
              "Pick the service ratings are read from; saving writes to every connected tracker."
            ),
            value: ratingSourceLabel(TrackingRatings.source())
          })
        : ""
    ].filter(Boolean);
    const behaviorRows = [
      traktConnected
        ? this.renderActionRow({
            focusKey: "tracking:desktop:cw",
            title: "Continue Watching window",
            subtitle: "Trakt history considered for Continue Watching.",
            value:
              settings.continueWatchingDaysCap === 0
                ? "All history"
                : `${settings.continueWatchingDaysCap} days`
          })
        : "",
      traktConnected
        ? this.renderToggleRow({
            focusKey: "tracking:desktop:comments",
            title: "Trakt comments",
            subtitle: "Show Trakt reviews on metadata pages.",
            checked: Boolean(settings.showMetaComments)
          })
        : "",
      traktConnected
        ? this.renderActionRow({
            focusKey: "tracking:desktop:related",
            title: "More Like This source",
            subtitle: "Choose related titles from Trakt or TMDB.",
            value:
              settings.moreLikeThisSource === MoreLikeThisSourcePreference.TMDB ? "TMDB" : "Trakt"
          })
        : "",
      simklConnected
        ? this.renderActionRow({
            focusKey: "tracking:desktop:anime",
            title: "Simkl anime ID",
            subtitle: "Preferred catalog identity for anime matching.",
            value:
              settings.simklAnimeIdPreference === SimklAnimeIdPreference.MAL
                ? "MyAnimeList"
                : settings.simklAnimeIdPreference === SimklAnimeIdPreference.KITSU
                  ? "Kitsu"
                  : "IMDb / TMDB"
          })
        : ""
    ].filter(Boolean);
    const behaviorBody = [
      {
        title: t("tracking_sources_title", {}, "Sources"),
        rows: behaviorSourceRows
      },
      {
        title: "Behavior",
        rows: behaviorRows
      }
    ]
      .filter((group) => group.rows.length)
      .map(
        (group) => `
          <section class="settings-tracking-behavior-group">
            <div class="settings-group-heading"><div class="settings-group-title">${escapeHtml(group.title)}</div></div>
            <div class="settings-setting-card-grid">${group.rows.join("")}</div>
          </section>
        `
      )
      .join("");

    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "trakt"))}
      <div class="settings-stack settings-desktop-tracking-stack">
        ${this.renderCollapsibleRow({ focusKey: "tracking:desktop:trakt", title: "Trakt", subtitle: traktConnected ? `Connected as ${trakt.username || "Trakt user"}` : traktWaiting ? "Waiting for approval" : traktBridgeStatus === "unavailable" ? "Unavailable on this server" : "Not connected", expanded: Boolean(expanded.trakt), bodyHtml: expanded.trakt ? `${traktBody}${this.desktopTraktErrorMessage ? `<p class="settings-tracking-error">${escapeHtml(this.desktopTraktErrorMessage)}</p>` : ""}` : "", classes: "settings-collapsible-tracking tracking-provider-card tracking-provider-card-trakt", leadingIconSrc: "assets/icons/trakt_tv_glyph.svg" })}
        ${this.renderCollapsibleRow({ focusKey: "tracking:desktop:simkl", title: "Simkl", subtitle: simklConnected ? `Connected as ${simkl.username || "Simkl user"}` : simklWaiting ? "Waiting for approval" : "Not connected", expanded: Boolean(expanded.simkl), bodyHtml: expanded.simkl ? `${simklBody}${this.desktopSimklErrorMessage ? `<p class="settings-tracking-error">${escapeHtml(this.desktopSimklErrorMessage)}</p>` : ""}` : "", classes: "settings-collapsible-tracking tracking-provider-card tracking-provider-card-simkl", leadingIconSrc: "assets/icons/simkl_tv_glyph.svg" })}
        ${this.renderCollapsibleRow({ focusKey: "tracking:desktop:mdblist", title: "MDBList", subtitle: mdbListConnected ? `Connected as ${mdbList.username || "MDBList user"}` : mdbListWaiting ? "Waiting for approval" : mdbListBridgeStatus === "unavailable" ? "Unavailable on this server" : "Not connected", expanded: Boolean(expanded.mdblist), bodyHtml: expanded.mdblist ? `${mdbListBody}${this.desktopMdbListErrorMessage ? `<p class="settings-tracking-error">${escapeHtml(this.desktopMdbListErrorMessage)}</p>` : ""}` : "", classes: "settings-collapsible-tracking tracking-provider-card tracking-provider-card-mdblist", leadingIconSrc: "assets/icons/mdblist_logo.svg" })}
        <section class="settings-tracking-behavior">
          <div class="settings-tracking-behavior-head">
            <div class="settings-row-copy">
              <span class="settings-row-title">Sources & Behavior</span>
              <span class="settings-row-subtitle">Choose the sources used for Library, progress, and related content.</span>
            </div>
          </div>
          <div class="settings-tracking-behavior-body">${behaviorBody}</div>
        </section>
      </div>
    `;
  },

  renderTraktLauncher() {
    if (isDesktopSettingsBrowser()) {
      return this.renderDesktopTrackingSection();
    }
    this.actionMap.set("trakt:open", () =>
      Router.navigate("settingsSection", { section: "trakt" })
    );
    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "trakt"))}
      <div class="settings-group-card settings-group-card-fill">
        <div class="settings-stack">
          ${this.renderActionRow({
            focusKey: "trakt:open",
            title: t("settings.tracking.openSettings", {}, "Tracking"),
            subtitle: t(
              "settings.tracking.openSettingsSubtitle",
              {},
              "Connect Trakt or Simkl and choose library and progress sources."
            )
          })}
        </div>
      </div>
    `;
  },

  async loadDesktopAboutCommunity(kind, force = false) {
    if (!isDesktopSettingsBrowser()) return;
    this.desktopAboutCommunityState =
      this.desktopAboutCommunityState || createDesktopAboutCommunityState();
    const state = this.desktopAboutCommunityState[kind];
    if (!state || state.loading || (!force && state.loaded)) return;

    state.loading = true;
    state.error = null;
    state.canRetry = false;
    await this.render({ refreshModel: false });

    try {
      if (kind === "supporters") {
        const baseUrl = normalizeDesktopAboutUrl(DONATIONS_BASE_URL);
        if (!baseUrl) {
          state.loaded = true;
          return;
        }
        const data = await requestDesktopAboutJson(
          `${baseUrl}/api/donations?view=recent`,
          t("supporters_error_api_http", {}, "Donations API error")
        );
        state.items = normalizeSupporterDonations(data?.donations);
        this.desktopAboutCommunityState.donationProgress = normalizeDonationProgress(
          data?.monthlyGoal?.progressPercent
        );
      } else {
        const url = desktopContributorsUrl();
        if (!url) {
          state.loaded = true;
          return;
        }
        const data = await requestDesktopAboutJson(
          url,
          t("contributors_error_api_http", {}, "Contributors API error")
        );
        state.items = normalizeContributors(data?.contributors);
      }
      state.loaded = true;
    } catch (_) {
      // Community endpoints are optional. Their absence must not become a user-facing error.
      state.error = kind === "supporters" ? "hidden" : "fallback";
      state.canRetry = false;
      state.loaded = true;
    } finally {
      state.loading = false;
      if (isSettingsPageCurrent()) {
        await this.render({ refreshModel: false });
      }
    }
  },

  renderDesktopAboutCommunityList(kind, title) {
    const state = this.desktopAboutCommunityState?.[kind] || {};
    if (kind === "supporters" && (!hasDesktopSupporterSource() || state.error === "hidden")) {
      return "";
    }
    if (state.loading) {
      return `<section class="settings-about-community-group"><h3>${escapeHtml(title)}</h3><p class="settings-about-inline-status">Loading…</p></section>`;
    }
    if (kind === "contributors" && (state.error === "fallback" || !state.items?.length)) {
      const fallbackKey = "about:contributors:github";
      this.actionMap.set(fallbackKey, () => openExternalUrl(APP_IDENTITY.contributorsUrl));
      return `
        <section class="settings-about-community-group">
          <h3>${escapeHtml(title)}</h3>
          <p class="settings-about-inline-status">People who have contributed to this NuvioWeb community fork.</p>
          ${this.renderActionRow({
            focusKey: fallbackKey,
            title: "View Contributors on GitHub",
            external: true,
            classes: "settings-about-inline-retry"
          })}
        </section>
      `;
    }
    if (!state.loaded || !state.items?.length) {
      const empty = "No supporters found yet.";
      return `<section class="settings-about-community-group"><h3>${escapeHtml(title)}</h3><p class="settings-about-inline-status">${escapeHtml(empty)}</p></section>`;
    }
    const items = state.items
      .slice(0, 12)
      .map((item) => {
        const detail =
          kind === "contributors"
            ? `${Number(item.totalContributions || 0)} contributions`
            : String(item.date || "");
        return `<li><strong>${escapeHtml(item.name || "")}</strong>${detail ? `<span>${escapeHtml(detail)}</span>` : ""}</li>`;
      })
      .join("");
    return `<section class="settings-about-community-group"><h3>${escapeHtml(title)}</h3><ul class="settings-about-community-list">${items}</ul></section>`;
  },

  renderDesktopAboutCommunity() {
    return `<div class="settings-about-inline-community">
      ${this.renderDesktopAboutCommunityList("contributors", "Contributors")}
      ${this.renderDesktopAboutCommunityList("supporters", "Supporters")}
    </div>`;
  },

  renderDesktopAboutLicenses() {
    return `<div class="settings-about-inline-licenses">
      ${LICENSES_ATTRIBUTION_SECTIONS.map(
        (section) => `
          <section class="settings-about-license-group">
            <h3>${escapeHtml(section.title || t(section.titleKey, {}, section.titleKey))}</h3>
            <div class="settings-about-license-list">
              ${section.items
                .map(([id, url, license]) => {
                  const label = license ? id : t(`licenses_attributions_${id}_title`, {}, id);
                  const detail = license || t(`licenses_attributions_${id}_body`, {}, "");
                  return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"><strong>${escapeHtml(label)}</strong>${detail ? `<span>${escapeHtml(detail)}</span>` : ""}</a>`;
                })
                .join("")}
            </div>
          </section>
        `
      ).join("")}
    </div>`;
  },

  renderAboutSection() {
    const isDesktopBrowser = isDesktopSettingsBrowser();
    const expanded = this.expandedSections.about || {};
    this.actionMap.set("about:source", () => openExternalUrl(APP_IDENTITY.sourceRepositoryUrl));
    this.actionMap.set("about:issues", () => openExternalUrl(APP_IDENTITY.issuesUrl));
    this.actionMap.set("about:upstream", () => openExternalUrl(APP_IDENTITY.upstreamRepositoryUrl));
    this.actionMap.set("about:license", () => openExternalUrl(APP_IDENTITY.licenseUrl));
    this.actionMap.set("about:privacy", () => {
      window.open?.(PRIVACY_URL, "_blank");
    });
    if (isDesktopBrowser) {
      this.actionMap.set("about:supporters:toggle", () => {
        const wasExpanded = Boolean(this.expandedSections.about?.supportersContributors);
        this.toggleExpandedSection("about", "supportersContributors");
        if (!wasExpanded) {
          if (hasDesktopSupporterSource()) void this.loadDesktopAboutCommunity("supporters");
          void this.loadDesktopAboutCommunity("contributors");
        }
      });
      this.actionMap.set("about:licenses:toggle", () => {
        this.toggleExpandedSection("about", "licensesAttribution");
      });
    } else {
      this.actionMap.set("about:supporters", () => Router.navigate("supportersContributors"));
      this.actionMap.set("about:licenses", () => Router.navigate("licensesAttributions"));
    }
    this.actionMap.set("about:checkUpdates", async () => {
      this.aboutUpdateStatus = t("update_checking", {}, "Checking for updates…");
      await this.render({ refreshModel: false });
      try {
        const update = await getLatestAppUpdate({ currentVersion: CURRENT_APP_VERSION });
        this.aboutUpdateStatus = update
          ? String(update.tag || "")
          : t("update_up_to_date", {}, "System is up to date.");
        if (update) showAppUpdatePrompt(update);
      } catch (_) {
        this.aboutUpdateStatus = t("update_error_check_failed", {}, "Update check failed");
      }
      await this.render({ refreshModel: false });
    });
    this.actionMap.set("about:debugConsole", () => Router.navigate("debugConsole"));

    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "about"))}
      <div class="settings-about-brand">
          <img class="settings-about-logo" src="assets/brand/app_logo_wordmark.png" alt="${escapeHtml(APP_IDENTITY.name)}" />
          <h2 class="settings-about-name">${escapeHtml(APP_IDENTITY.name)}</h2>
          ${
            APP_IDENTITY.channel === "nightly"
              ? `<p class="settings-about-copy">Nightly build</p>${
                  APP_IDENTITY.commit
                    ? `<p class="settings-about-copy">Build sha-${escapeHtml(APP_IDENTITY.commit)}</p>`
                    : ""
                }`
              : `<p class="settings-about-copy">Version ${escapeHtml(APP_IDENTITY.version)}</p>`
          }
          <p class="settings-about-copy">Based on Nuvio ${escapeHtml(APP_IDENTITY.upstreamVersion)}</p>
          <p class="settings-about-copy">Originally created by Tapframe and contributors.</p>
          <p class="settings-about-copy">Built upon web/community work by WhiteGiso, edoedac0, and other contributors.</p>
          <p class="settings-about-copy">Maintained by ${escapeHtml(APP_IDENTITY.maintainer)}.</p>
          <p class="settings-about-copy">Independent community fork. Not affiliated with or endorsed by NuvioMedia.</p>
        </div>
        <section class="settings-about-group">
          <div class="settings-group-heading"><div class="settings-group-title">Project</div></div>
          <div class="settings-stack">
          ${this.renderActionRow({ focusKey: "about:source", title: "Source Code", subtitle: "View this community fork on GitHub.", external: true })}
          ${this.renderActionRow({ focusKey: "about:issues", title: "Report an Issue", subtitle: "Open an issue for this community fork.", external: true })}
          ${this.renderActionRow({ focusKey: "about:upstream", title: "Upstream Project", subtitle: "View the original Nuvio project.", external: true })}
          ${this.renderActionRow({ focusKey: "about:license", title: "View License", subtitle: "NuvioWeb is licensed under the GNU General Public License v3.0.", external: true })}
          ${this.renderActionRow({
            focusKey: "about:checkUpdates",
            title: t("about_check_updates", {}, "Check for updates"),
            subtitle:
              this.aboutUpdateStatus ||
              t(
                "about_check_updates_subtitle",
                {},
                "Check the latest release for manual installation"
              )
          })}
          ${this.renderActionRow({
            focusKey: "about:privacy",
            title: t("settings.about.privacyPolicy.title"),
            subtitle: t("settings.about.privacyPolicy.subtitle"),
            external: true
          })}
          </div>
        </section>
        <section class="settings-about-group">
          <div class="settings-group-heading"><div class="settings-group-title">Community</div></div>
          <div class="settings-stack">
          ${
            isDesktopBrowser
              ? this.renderCollapsibleRow({
                  focusKey: "about:supporters:toggle",
                  title: "Contributors",
                  subtitle: "People who have contributed to this NuvioWeb community fork.",
                  expanded: Boolean(expanded.supportersContributors),
                  bodyHtml: expanded.supportersContributors
                    ? this.renderDesktopAboutCommunity()
                    : "",
                  classes: "settings-collapsible-about"
                })
              : this.renderActionRow({
                  focusKey: "about:supporters",
                  title: "Contributors",
                  subtitle: "People who have contributed to this NuvioWeb community fork."
                })
          }
          ${
            isDesktopBrowser
              ? this.renderCollapsibleRow({
                  focusKey: "about:licenses:toggle",
                  title: t("about_licenses_attributions", {}, "Licenses & Attribution"),
                  subtitle: t("licenses_attributions_section_data", {}, "Data & services"),
                  expanded: Boolean(expanded.licensesAttribution),
                  bodyHtml: expanded.licensesAttribution ? this.renderDesktopAboutLicenses() : "",
                  classes: "settings-collapsible-about"
                })
              : this.renderActionRow({
                  focusKey: "about:licenses",
                  title: t("about_licenses_attributions", {}, "Licenses & Attribution"),
                  subtitle: t("licenses_attributions_section_data", {}, "Data & services")
                })
          }
          </div>
        </section>
        <section class="settings-about-group">
          <div class="settings-group-heading"><div class="settings-group-title">Developer</div></div>
          <div class="settings-stack">
          ${this.renderActionRow({
            focusKey: "about:debugConsole",
            title: t("about_debug_console_title", {}, "Console debug"),
            subtitle: t("about_debug_console_subtitle", {}, "Show latest error/warning events"),
            leadingIcon: "terminal"
          })}
          </div>
        </section>
    `;
  },

  renderDownloadsSection(model) {
    const downloads = model.downloads || { supported: false };
    if (!downloads.supported) {
      return `${this.renderSectionHeader(SECTION_META.find((item) => item.id === "downloads"))}<div class="settings-group-card"><div class="settings-stack"><p class="settings-row-subtitle">Offline downloads are unavailable in this browser.</p></div></div>`;
    }
    const count = (status) => Number(downloads.statusCounts?.[status] || 0);
    const persistent =
      downloads.persistent === true
        ? "Enabled"
        : downloads.persistent === false
          ? "Not enabled"
          : "Unsupported";
    const queueTotal =
      count("downloading") +
      count("queued") +
      count("paused") +
      count("interrupted") +
      count("failed");
    this.actionMap.set("downloads:syncOfflineProgress", () => {
      PlayerSettingsStore.set({
        syncOfflineProgress: !PlayerSettingsStore.get().syncOfflineProgress
      });
    });
    this.actionMap.set("downloads:convertFormat", () => {
      PlayerSettingsStore.set({
        convertOfflineDownloads: !PlayerSettingsStore.get().convertOfflineDownloads
      });
    });
    this.actionMap.set("downloads:keepScreenAwake", () => {
      PlayerSettingsStore.set({
        keepScreenAwakeOnDownloads: PlayerSettingsStore.get().keepScreenAwakeOnDownloads === false
      });
    });
    this.actionMap.set("downloads:requestPersistent", async () => {
      await requestBrowserOfflinePersistentStorage();
    });
    this.actionMap.set("downloads:autoSourceOrder", () => {
      this.openOptionDialog({
        title: t("autoplay_strategy_title", {}, "Automatic source selection order"),
        options: STREAM_AUTOPLAY_STRATEGY_OPTIONS.map((option) => ({
          ...option,
          label: t(option.labelKey, {}, option.label)
        })),
        selectedId: getDownloadAutoSourcePolicy(PlayerSettingsStore.get()).strategy,
        returnFocusKey: "downloads:autoSourceOrder",
        onSelect: (option) => {
          const policy = getDownloadAutoSourcePolicy(PlayerSettingsStore.get());
          PlayerSettingsStore.set({
            downloadAutoSourcePolicy: { ...policy, strategy: option.id }
          });
        }
      });
    });
    this.actionMap.set("downloads:autoSources", () => {
      const scope = ProfileManager.getActiveProfileId();
      const sources = collectSourcePriorityChoices();
      this.openOptionDialog({
        title: t("autoplay_allowed_sources", {}, "Allowed Sources"),
        messageHtml: renderDownloadSources(sources, PlayerSettingsStore.get(), t),
        dialogClassName: "settings-autoplay-sources-dialog",
        options: [{ id: "done", label: t("collections_editor_done", {}, "Done") }],
        returnFocusKey: "downloads:autoSources",
        onRender: (slot) =>
          bindDownloadSources(slot, {
            read: () => PlayerSettingsStore.get(),
            save: (changes) => {
              if (scope === ProfileManager.getActiveProfileId()) PlayerSettingsStore.set(changes);
            }
          })
      });
    });
    this.actionMap.set("downloads:playbackTarget", () => {
      this.openOptionDialog({
        title: "Play downloaded media with",
        options: [
          { id: OFFLINE_PLAYBACK_TARGETS.ASK, label: "Ask every time", subtitle: "Recommended" },
          { id: OFFLINE_PLAYBACK_TARGETS.INTERNAL, label: "Nuvio player" },
          {
            id: OFFLINE_PLAYBACK_TARGETS.EXTERNAL,
            label: "Another app",
            subtitle: "The player keeps its own copy of the file."
          }
        ],
        selectedId: normalizeOfflinePlaybackTarget(PlayerSettingsStore.get().offlinePlaybackTarget),
        returnFocusKey: "downloads:playbackTarget",
        onSelect: (option) => PlayerSettingsStore.set({ offlinePlaybackTarget: option.id })
      });
    });
    this.actionMap.set("downloads:manage", async () => {
      await Router.navigate("library", { downloadManager: true });
    });
    this.actionMap.set("downloads:deleteIncomplete", () =>
      this.confirmOfflineCleanup({
        title: "Delete incomplete downloads?",
        message: "Paused, interrupted, and failed partial downloads will be removed.",
        action: deleteBrowserOfflineIncompleteDownloads,
        focusKey: "downloads:deleteIncomplete"
      })
    );
    this.actionMap.set("downloads:deleteSubtitles", () =>
      this.confirmOfflineCleanup({
        title: "Delete downloaded subtitles?",
        message: "Downloaded video files will be kept.",
        action: deleteAllBrowserOfflineSubtitles,
        focusKey: "downloads:deleteSubtitles"
      })
    );
    this.actionMap.set("downloads:deleteMedia", () =>
      this.confirmOfflineCleanup({
        title: "Delete all downloaded media?",
        message: "All offline videos and their downloaded subtitles will be removed.",
        action: deleteAllBrowserOfflineMedia,
        focusKey: "downloads:deleteMedia"
      })
    );
    this.actionMap.set("downloads:clearAll", () =>
      this.confirmOfflineCleanup({
        title: "Clear all offline data?",
        message:
          "All Nuvio offline downloads, partial files, queue entries, and subtitles will be removed.",
        action: async () => {
          await deleteAllBrowserOfflineMedia();
          await deleteAllBrowserOfflineSubtitles();
        },
        focusKey: "downloads:clearAll"
      })
    );
    return `
      ${this.renderSectionHeader(SECTION_META.find((item) => item.id === "downloads"))}
      ${this.downloadCleanupMessage ? `<div class="settings-text-dialog-message">${escapeHtml(this.downloadCleanupMessage)}</div>` : ""}
      <div class="settings-group-heading"><div class="settings-group-title">Source selection</div></div>
      <div class="settings-group-card"><div class="settings-stack">
        ${this.renderActionRow({
          focusKey: "downloads:autoSourceOrder",
          title: t("autoplay_strategy_title", {}, "Automatic source selection order"),
          subtitle: t(
            "autoplay_strategy_help",
            {},
            "Follow the source order or try the first eligible result."
          ),
          value: labelForOptionId(
            STREAM_AUTOPLAY_STRATEGY_OPTIONS,
            getDownloadAutoSourcePolicy(model.player || {}).strategy,
            "Follow priority"
          )
        })}
        ${this.renderActionRow({
          focusKey: "downloads:autoSources",
          title: t("autoplay_allowed_sources", {}, "Allowed Sources"),
          subtitle: t(
            "autoplay_source_priority_hint",
            {},
            "Drag groups and sources to set priority. Switch groups or individual sources on or off."
          )
        })}
      </div></div>
      <div class="settings-group-heading"><div class="settings-group-title">Playback</div></div>
      <div class="settings-group-card"><div class="settings-stack">
        ${this.renderActionRow({ focusKey: "downloads:playbackTarget", title: "Play downloaded media with", subtitle: "Handing a file to another app copies it; that app then keeps its own copy.", value: { ask: "Ask every time", internal: "Nuvio player", external: "Another app" }[normalizeOfflinePlaybackTarget(model.player?.offlinePlaybackTarget)], leadingIcon: "play_circle" })}
        ${this.renderToggleRow({
          focusKey: "downloads:syncOfflineProgress",
          title: "Sync offline progress (experimental)",
          subtitle: t("settings_offline_progress_description"),
          checked: Boolean(model.player?.syncOfflineProgress)
        })}
        ${this.renderToggleRow({
          focusKey: "downloads:convertFormat",
          title: "Convert downloads for this device",
          subtitle:
            "After a download finishes, use the configured client or server remux/transcode route to make the file playable here. The original file is kept if conversion fails; temporary extra storage is needed while converting.",
          checked: Boolean(model.player?.convertOfflineDownloads)
        })}
        ${this.renderToggleRow({
          focusKey: "downloads:keepScreenAwake",
          title: "Keep screen awake during downloads",
          subtitle:
            "Prevents the display from sleeping while a download or conversion is active. Browser downloads may still pause when the tab is hidden.",
          checked: model.player?.keepScreenAwakeOnDownloads !== false
        })}
      </div></div>
      <div class="settings-group-heading"><div class="settings-group-title">Storage</div></div>
      <div class="settings-group-card"><div class="settings-stack settings-download-summary">
        ${this.renderActionRow({ focusKey: "downloads:offlineMedia", title: "Offline media", value: formatOfflineStorageBytes(downloads.mediaBytes), icon: null, disabled: true })}
        ${this.renderActionRow({ focusKey: "downloads:subtitles", title: "Subtitles", value: formatOfflineStorageBytes(downloads.subtitleBytes), icon: null, disabled: true })}
        ${this.renderActionRow({ focusKey: "downloads:partial", title: "Partial downloads", value: formatOfflineStorageBytes(downloads.partialBytes), icon: null, disabled: true })}
        ${this.renderActionRow({ focusKey: "downloads:total", title: "Nuvio offline data", value: formatOfflineStorageBytes(downloads.totalOfflineBytes), icon: null, disabled: true })}
        ${this.renderActionRow({ focusKey: "downloads:quota", title: "Browser quota", value: downloads.quota ? `${formatOfflineStorageBytes(downloads.usage)} / ${formatOfflineStorageBytes(downloads.quota)}` : "Unavailable", icon: null, disabled: true })}
        ${this.renderActionRow({ focusKey: "downloads:persistent", title: "Persistent storage", value: persistent, icon: null, disabled: true })}
        ${downloads.persistent !== true && downloads.canRequestPersistent ? this.renderActionRow({ focusKey: "downloads:requestPersistent", title: "Request Persistent Storage", subtitle: "Ask this browser to retain offline downloads more reliably.", leadingIcon: "save" }) : ""}
      </div></div>
      <div class="settings-group-heading"><div class="settings-group-title">Library</div></div>
      <div class="settings-group-card"><div class="settings-stack settings-download-summary">
        ${this.renderActionRow({ focusKey: "downloads:library", title: "Downloaded library", value: `${downloads.movies} Movies · ${downloads.series} Series · ${downloads.episodes} Episodes`, icon: null, disabled: true })}
        ${this.renderActionRow({ focusKey: "downloads:subtitleCount", title: "Local subtitles", value: String(downloads.subtitles), icon: null, disabled: true })}
      </div></div>
      <div class="settings-group-heading"><div class="settings-group-title">Queue</div></div>
      <div class="settings-group-card"><div class="settings-stack settings-download-summary">
        ${this.renderActionRow({ focusKey: "downloads:queue", title: "Download queue", value: `${count("downloading")} Downloading · ${count("queued")} Queued · ${count("paused") + count("interrupted")} Paused · ${count("failed")} Failed`, icon: null, disabled: true })}
        ${this.renderActionRow({ focusKey: "downloads:manage", title: "Manage Downloads", subtitle: queueTotal ? "Open the Library Download Manager." : "No active downloads. Open Downloaded.", leadingIcon: "download" })}
      </div></div>
      <div class="settings-group-heading"><div class="settings-group-title">Cleanup</div></div>
      <div class="settings-group-card"><div class="settings-stack settings-download-cleanup">
        ${this.renderActionRow({ focusKey: "downloads:deleteIncomplete", title: "Delete incomplete downloads", subtitle: "Remove paused, interrupted, and failed partial files.", leadingIcon: "delete", classes: "settings-download-destructive" })}
        ${this.renderActionRow({ focusKey: "downloads:deleteSubtitles", title: "Delete downloaded subtitles", subtitle: "Keep offline video downloads.", leadingIcon: "delete", classes: "settings-download-destructive" })}
        ${this.renderActionRow({ focusKey: "downloads:deleteMedia", title: "Delete all downloaded media", subtitle: "Remove offline videos and associated subtitles.", leadingIcon: "delete", classes: "settings-download-destructive" })}
        ${this.renderActionRow({ focusKey: "downloads:clearAll", title: "Clear all offline data", subtitle: "Remove all Nuvio offline files and queue metadata.", leadingIcon: "delete", classes: "settings-download-destructive" })}
      </div></div>`;
  },

  confirmOfflineCleanup({ title, message, action, focusKey }) {
    this.openOptionDialog({
      title,
      message,
      options: [
        { id: "cancel", label: "Cancel" },
        { id: "confirm", label: "Delete" }
      ],
      selectedId: "cancel",
      returnFocusKey: focusKey,
      onSelect: async (option) => {
        if (option.id !== "confirm") return;
        try {
          await action();
          this.downloadCleanupMessage = "";
        } catch (error) {
          this.downloadCleanupMessage = String(
            error?.message || "Could not clean offline storage."
          );
        }
      }
    });
  },

  renderSection(section, model) {
    if (section.id === "account") return this.renderAccountSection(model);
    if (section.id === "profiles") return this.renderProfilesSection(model);
    if (section.id === "appearance") return this.renderAppearanceSection(model);
    if (section.id === "layout") return this.renderLayoutSection(model);
    if (section.id === "contentDiscovery") return this.renderContentDiscoverySection();
    if (section.id === "plugins") return this.renderPluginsSection();
    if (section.id === "integration") return this.renderIntegrationSection(model);
    if (section.id === "watchParty") return this.renderWatchPartySection();
    if (section.id === "streams") return this.renderStreamsSection(model);
    if (section.id === "playback") return this.renderPlaybackSection(model);
    if (section.id === "downloads") return this.renderDownloadsSection(model);
    if (section.id === "trakt") return this.renderTraktLauncher(model);
    if (section.id === "advanced") return this.renderAdvancedSection(model);
    return this.renderAboutSection(model);
  },

  async render({ refreshModel = true } = {}) {
    if (this.layoutRangeInteraction) return;
    // Settings writes its markup again from the top, so a redraw lands on the
    // row somebody is dragging and destroys it mid-gesture. The usual cause is
    // a sync from the previous reorder reporting back a second or two later.
    // The page already shows what the drag has done; the redraw waits for the
    // finger to lift.
    if (deferWhileReordering(() => void this.render({ refreshModel }))) return;
    if (refreshModel || !this.model) {
      this.model = await this.collectModel();
    }
    if (
      deferUntilNavigationSearchIdle(this.container, () => {
        if (this.container?.id === Router.getCurrent()) void this.render({ refreshModel: false });
      })
    )
      return;
    this.layoutPrefs = this.model.layout;
    this.sidebarExpanded = Boolean(this.layoutPrefs?.modernSidebar && this.sidebarExpanded);
    this.visibleSections = getVisibleSections(this.model);
    this.actionMap = new Map();
    if (!this.visibleSections.length) {
      this.visibleSections = [
        SECTION_META.find((item) => item.id === "appearance") || SECTION_META[0]
      ];
    }
    // The index page has a real "nothing chosen yet" state. Everywhere else a
    // section is always open, so an unknown one falls back to the first rather
    // than leaving the content blank.
    const usesRoutePages = settingsUsesRoutePages();
    const usesPanels = this.usesSettingsPanels();
    if (
      !this.visibleSections.some((section) => section.id === this.activeSection) &&
      !(usesRoutePages && !usesPanels && this.activeSection === null)
    ) {
      this.setActiveSection(this.visibleSections[0]?.id || "appearance");
    }
    if (usesPanels) this.panelSection = this.activeSection;
    this.navIndex = clamp(
      Number.isFinite(this.navIndex)
        ? this.navIndex
        : this.visibleSections.findIndex((item) => item.id === this.activeSection),
      0,
      this.visibleSections.length - 1
    );
    const section =
      getSettingsSectionById(this.activeSection) ||
      this.visibleSections.find((item) => item.id === this.activeSection) ||
      this.visibleSections[0];
    this.presentedSectionId = usesPanels || this.activeSection !== null ? section.id : null;
    this.ensureExpandedState(section.id);
    this.persistUiState();

    this.ensureShell();
    this.bindSettingsPanelLayout();

    const shell = this.container.querySelector(".settings-shell");
    const isDesktopBrowser = Platform.isBrowser();
    const showDesktopNavigation =
      isDesktopBrowser && (usesPanels || this.container.id !== SETTINGS_SECTION_ROUTE);
    if (shell) {
      shell.classList.toggle("desktop-navigation-enabled", showDesktopNavigation);
      if (isDesktopBrowser) {
        const theme = this.model.theme;
        const accent = ThemeColors.getPalette(theme.themeName, theme.customAccentColor)[
          "--secondary-color"
        ];
        shell.style.setProperty("--settings-accent-text", accentTextColor(accent));
      }
      shell.dataset.settingsLayout = usesPanels ? "panels" : "pages";
      shell.dataset.settingsStyle = String(
        this.model.theme.settingsUiStyle || "CLASSIC"
      ).toLowerCase();
      // The mode controls which half is visible in the single-column layout.
      if (usesRoutePages && !usesPanels) {
        shell.dataset.settingsNavMode = this.activeSection === null ? "index" : "section";
      } else {
        delete shell.dataset.settingsNavMode;
      }
      shell.classList.toggle("settings-route-enter", Boolean(this.settingsRouteEnterPending));
      if (this.settingsRouteEnterPending) {
        void shell.offsetWidth;
      }
    }

    const rootSidebarSlot = this.container.querySelector("[data-settings-root-sidebar]");
    const navSlot = this.container.querySelector("[data-settings-nav]");
    const contentSlot = this.container.querySelector("[data-settings-content]");
    const dialogSlot = this.container.querySelector("[data-settings-dialog]");

    // The index gets a second trigger inside its heading for the top-right
    // corner. The root slot keeps its own so the bottom corners never live
    // inside a heading whose glass would become their containing block.
    let rootSidebarHtml = "";
    if (showDesktopNavigation) {
      rootSidebarHtml = renderDesktopNavigation({
        selectedRoute: "settings",
        profile: this.sidebarProfile
      });
    } else if (!isDesktopBrowser) {
      rootSidebarHtml = renderRootSidebar({
        selectedRoute: "settings",
        profile: this.sidebarProfile,
        layout: this.layoutPrefs,
        expanded: Boolean(this.sidebarExpanded),
        pillIconOnly: Boolean(this.pillIconOnly)
      });
    }
    if (rootSidebarSlot && rootSidebarSlot.innerHTML !== rootSidebarHtml) {
      rootSidebarSlot.innerHTML = rootSidebarHtml;
    }

    const navHtml = this.renderNav();
    if (navSlot && navSlot.innerHTML !== navHtml) {
      navSlot.innerHTML = navHtml;
    }
    if (navSlot && this.railScrollNode !== navSlot) {
      if (this.railScrollNode && this.handleRailScrollBound) {
        this.railScrollNode.removeEventListener("scroll", this.handleRailScrollBound);
      }
      this.handleRailScrollBound = () => {
        this.railScrollTop = Number(navSlot.scrollTop || 0);
        updateSettingsRailIndicators(navSlot);
      };
      navSlot.addEventListener("scroll", this.handleRailScrollBound, { passive: true });
      this.railScrollNode = navSlot;
    }
    if (navSlot && Number.isFinite(this.restoreRailScrollTop)) {
      if (navSlot.settingsScrollAnimationFrame) {
        cancelAnimationFrame(navSlot.settingsScrollAnimationFrame);
        navSlot.settingsScrollAnimationFrame = null;
      }
      navSlot.scrollTop = clamp(
        this.restoreRailScrollTop,
        0,
        Math.max(0, navSlot.scrollHeight - navSlot.clientHeight)
      );
      this.railScrollTop = Number(navSlot.scrollTop || 0);
      this.restoreRailScrollTop = null;
    }
    updateSettingsRailIndicatorsSoon(navSlot);
    updateSettingsScrollIndicatorsSoon(navSlot);

    // On the index page nothing is open yet, so there is no section to build.
    // Rendering one anyway would cost a full section's markup on every visit
    // to a page that never shows it.
    const showsSection = usesPanels || !usesRoutePages || this.activeSection !== null;
    const renderedId = showsSection ? section.id : null;
    const sectionChanged = this.renderedSectionId !== renderedId;
    const previousScrollState = !sectionChanged ? captureSettingsScrollState(contentSlot) : null;
    this.renderedSectionId = renderedId;
    if (contentSlot) {
      contentSlot.innerHTML = showsSection ? this.renderSection(section, this.model) : "";
      if (showsSection && section?.id === "watchParty") {
        this.renderWatchPartyQr(contentSlot);
      }
      if (isDesktopBrowser && showsSection) {
        const body = document.createElement("div");
        body.className = "settings-panel-body";
        Array.from(contentSlot.childNodes).forEach((node) => {
          if (node.nodeType === 1 && node.classList.contains("settings-content-header")) return;
          body.appendChild(node);
        });
        contentSlot.appendChild(body);
      }
      if (previousScrollState) {
        restoreSettingsScrollState(contentSlot, previousScrollState);
      }
      if (sectionChanged) {
        contentSlot.classList.remove("is-section-transitioning");
        void contentSlot.offsetWidth;
        contentSlot.classList.add("is-section-transitioning");
      } else {
        contentSlot.classList.remove("is-section-transitioning");
      }
    }

    if (isDesktopBrowser && this.desktopAddonExpanded && section.id === "contentDiscovery") {
      this.desktopAddonManager.bind(contentSlot);
    }
    if (isDesktopBrowser && this.desktopPluginExpanded && section.id === "contentDiscovery") {
      this.desktopPluginManager.bind(contentSlot);
    }
    if (isDesktopBrowser && this.desktopCollectionExpanded && section.id === "contentDiscovery") {
      this.desktopCollectionManager.bind(contentSlot);
    }
    if (
      isDesktopBrowser &&
      section.id === "contentDiscovery" &&
      this.contentDiscoveryActiveTopic === "mediaConnections"
    ) {
      this.desktopMediaServersManager.bind(contentSlot);
    }
    if (
      isDesktopBrowser &&
      this.expandedSections?.layout?.homeCatalogs &&
      section.id === "layout"
    ) {
      this.desktopHomeCatalogManager.bind(contentSlot);
    }

    const dialogHtml = this.optionDialog ? this.renderOptionDialog() : this.renderTextDialog();
    if (dialogSlot && dialogSlot._settingsDialogMarkup !== dialogHtml) {
      dialogSlot.innerHTML = dialogHtml;
      dialogSlot._settingsDialogMarkup = dialogHtml;
    }
    if (isDesktopBrowser) {
      const modalOpen = Boolean(dialogHtml);
      if (rootSidebarSlot) rootSidebarSlot.inert = modalOpen;
      const workspace = shell?.querySelector(".settings-workspace");
      if (workspace) workspace.inert = modalOpen;
    }
    if (dialogSlot && typeof this.optionDialog?.onRender === "function") {
      this.optionDialog.onRender(dialogSlot);
    }
    this.bindTextDialogEvents();

    if (showDesktopNavigation) {
      bindDesktopNavigationEvents(this.container);
    } else if (!isDesktopBrowser) {
      bindRootSidebarEvents(this.container, {
        currentRoute: "settings",
        onSelectedAction: () => this.closeSidebarToNav(),
        onExpandSidebar: () => this.openSidebar()
      });
    }
    ScreenUtils.indexFocusables(this.container);
    bindSettingsScrollIndicators(this.container);
    this.settingsRouteEnterPending = false;
    this.applyFocus();
    syncLayoutPreviewMetricsSoon(this.container);
    updateSettingsRailIndicatorsSoon(navSlot);
    updateSettingsScrollIndicatorsSoon(contentSlot);
    if (
      isDesktopBrowser &&
      this.presentedSectionId === "contentDiscovery" &&
      this.contentDiscoveryActiveTopic
    ) {
      const topic = this.contentDiscoveryActiveTopic;
      this.contentDiscoveryLoaded ||= new Set();
      if (!this.contentDiscoveryLoaded.has(topic)) {
        this.contentDiscoveryLoaded.add(topic);
        void this.contentDiscoveryManager(topic)
          ?.load()
          .catch((error) => {
            console.warn("Content manager load failed", error);
          });
      }
    }
  },

  applyFocus() {
    const isDesktopBrowser = Platform.isBrowser();
    this.container
      .querySelectorAll(".focusable.focused")
      .forEach((node) => node.classList.remove("focused"));
    updateSettingsMarqueeTargets(this.container);
    void this.hydrateAccountCardAvatar();
    const selectedNode = this.container.querySelector(".settings-nav-item.selected");
    if (selectedNode && this.focusZone !== "nav") {
      scrollSettingsRailItem(selectedNode);
    }

    if (this.optionDialog) {
      const dialogNode =
        this.container.querySelector(
          `.settings-dialog-option[data-dialog-index="${this.dialogFocusIndex}"]`
        ) || this.container.querySelector(".settings-dialog-option");
      if (dialogNode) {
        dialogNode.classList.add("focused");
        focusSettingsNode(dialogNode);
        scrollSettingsContentItem(dialogNode);
      }
      return;
    }

    if (this.textDialog) {
      const dialogNode =
        this.dialogFocusIndex === 0
          ? this.container.querySelector("[data-text-dialog-role='field']")
          : this.container.querySelector(
              `.settings-text-dialog-button[data-dialog-index="${this.dialogFocusIndex}"]`
            );
      if (dialogNode) {
        dialogNode.classList.add("focused");
        focusSettingsNode(dialogNode);
        if (dialogNode.matches?.("[data-text-dialog-role='field']")) {
          try {
            const length = String(dialogNode.value || "").length;
            dialogNode.setSelectionRange?.(length, length);
          } catch (_) {
            // Ignore unsupported selection APIs on TV browsers.
          }
        }
        scrollSettingsContentItem(dialogNode);
      }
      return;
    }

    if (this.focusZone === "sidebar") {
      const sidebarNodes = getRootSidebarNodes(this.container, this.layoutPrefs);
      const sidebarNode =
        sidebarNodes[this.sidebarFocusIndex] ||
        getRootSidebarSelectedNode(this.container, this.layoutPrefs);
      if (sidebarNode) {
        sidebarNode.classList.add("focused");
        focusSettingsNode(sidebarNode);
        if (!this.layoutPrefs?.modernSidebar) {
          setLegacySidebarExpanded(this.container, true);
        }
        return;
      }
      this.focusZone = "nav";
    }

    if (!isDesktopBrowser && !this.layoutPrefs?.modernSidebar) {
      setLegacySidebarExpanded(this.container, false);
    }
    if (this.focusZone === "content") {
      const contentNode = this.contentFocusKey
        ? this.container.querySelector(
            focusKeySelector(".settings-content-focusable", this.contentFocusKey)
          )
        : null;
      const visiblePlaybackNode = (node) => Boolean(node?.getClientRects?.().length);
      const fallbackContent =
        Platform.isBrowser() &&
        ["playback", "contentDiscovery", "layout", "integration"].includes(this.activeSection)
          ? visiblePlaybackNode(contentNode)
            ? contentNode
            : Array.from(this.container.querySelectorAll(".settings-content-focusable")).find(
                visiblePlaybackNode
              )
          : contentNode || this.container.querySelector(".settings-content-focusable");
      if (fallbackContent) {
        fallbackContent.classList.add("focused");
        focusSettingsNode(fallbackContent);
        if (this.suppressNextContentFocusScroll) {
          this.suppressNextContentFocusScroll = false;
        } else {
          scrollSettingsContentItem(fallbackContent);
        }
        this.contentFocusKey = String(fallbackContent.dataset.focusKey || "");
        return;
      }
      this.focusZone = "nav";
    }

    const navNode =
      this.container.querySelector(`.settings-nav-item[data-nav-index="${this.navIndex}"]`) ||
      this.container.querySelector(".settings-nav-item");
    if (navNode) {
      navNode.classList.add("focused");
      focusSettingsNode(navNode);
      if (this.suppressNextRailFocusScroll) {
        this.suppressNextRailFocusScroll = false;
        updateSettingsRailIndicators(navNode.closest?.(".settings-sidebar"));
      } else {
        scrollSettingsRailItem(navNode);
      }
      updateSettingsMarqueeTargets(this.container);
      void this.hydrateAccountCardAvatar();
    }
  },

  async openSidebar() {
    if (Platform.isBrowser()) {
      this.syncNavFocusToActive();
      this.focusZone = "nav";
      this.applyFocus();
      return;
    }
    this.focusZone = "sidebar";
    const sidebarNodes = getRootSidebarNodes(this.container, this.layoutPrefs);
    const selectedSidebarNode = getRootSidebarSelectedNode(this.container, this.layoutPrefs);
    this.sidebarFocusIndex = Math.max(0, sidebarNodes.indexOf(selectedSidebarNode));
    if (this.layoutPrefs?.modernSidebar && !this.sidebarExpanded) {
      this.sidebarExpanded = true;
      setModernSidebarExpanded(this.container, true);
    }
    this.applyFocus();
  },

  async closeSidebarToNav() {
    this.syncNavFocusToActive();
    this.focusZone = "nav";
    if (this.layoutPrefs?.modernSidebar && this.sidebarExpanded) {
      this.sidebarExpanded = false;
      setModernSidebarExpanded(this.container, false);
    }
    this.applyFocus();
  },

  moveNavFocus(index) {
    this.navIndex = clamp(index, 0, this.visibleSections.length - 1);
    this.applyFocus();
    if (this.usesSettingsPanels()) {
      ensureSpatialFocusVisible(this.container.querySelector(".settings-nav-item.focused"));
    }
  },

  // Opening a section by name, not by position. The row that was clicked says
  // which section it is; asking the index instead meant a stale index (after a
  // Back, the index and the page being restored disagree for a moment) could
  // swallow the click and leave the page apparently unresponsive.
  async openSection(sectionId) {
    const id = String(sectionId || "").trim();
    if (!id) {
      return;
    }
    const section =
      this.visibleSections.find((item) => item.id === id) || getSettingsSectionById(id);
    if (!section) {
      return;
    }
    // On a narrow browser the section replaces the index. In panels the
    // section belongs to the current page, beside the rail.
    if (settingsUsesRoutePages() && !this.usesSettingsPanels()) {
      this.activeSection = id;
      this.integrationView = "hub";
      this.contentFocusKey = id === "appearance" ? this.getAppearanceThemeFocusKey() : null;
      this.persistUiState();
      await Router.navigate(SETTINGS_SECTION_ROUTE, { section: id });
      return;
    }
    if (id === "trakt" && !isDesktopSettingsBrowser()) {
      await Router.navigate("settingsSection", { section: "trakt" });
      return;
    }
    const resetPanelScroll = this.usesSettingsPanels() && this.activeSection !== id;
    this.setActiveSection(id);
    this.integrationView = "hub";
    this.contentFocusKey = id === "appearance" ? this.getAppearanceThemeFocusKey() : null;
    await this.render({ refreshModel: id === "trakt" });
    if (
      resetPanelScroll &&
      this.activeSection === id &&
      this.container?.id === Router.getCurrent()
    ) {
      this.container.scrollTop = 0;
      focusSettingsNode(this.container.querySelector(".settings-content-header .settings-title"));
    }
  },

  async activateNavSelection() {
    const section = this.visibleSections[this.navIndex];
    if (!section) {
      return;
    }
    await this.openSection(section.id);
  },

  syncNavFocusToActive() {
    const activeIndex = this.visibleSections.findIndex((item) => item.id === this.activeSection);
    if (activeIndex >= 0) {
      this.navIndex = activeIndex;
    }
  },

  updateFocusedContentKey() {
    const focused = this.container.querySelector(".settings-content-focusable.focused");
    if (focused) {
      this.contentFocusKey = String(focused.dataset.focusKey || "");
      this.rememberAppearanceThemeFocusKey(this.contentFocusKey);
    }
  },

  moveContent(direction) {
    const before = this.container.querySelector(".settings-content-focusable.focused");
    const beforeFocusKey = String(before?.dataset?.focusKey || "");

    if (
      this.activeSection === "appearance" &&
      direction === "up" &&
      beforeFocusKey === "appearance:font"
    ) {
      const rememberedTheme =
        this.container.querySelector(
          focusKeySelector(".settings-content-focusable", this.getAppearanceThemeFocusKey())
        ) || this.container.querySelector(".settings-theme-card.settings-content-focusable");
      if (rememberedTheme) {
        before?.classList?.remove("focused");
        rememberedTheme.classList.add("focused");
        focusSettingsNode(rememberedTheme);
        this.contentFocusKey = String(rememberedTheme.dataset.focusKey || "");
        this.rememberAppearanceThemeFocusKey(this.contentFocusKey);
        scrollSettingsContentItem(rememberedTheme);
        return before !== rememberedTheme;
      }
    }

    if (
      this.activeSection === "appearance" &&
      direction === "down" &&
      isAppearanceThemeFocusKey(beforeFocusKey)
    ) {
      const themeCards = Array.from(
        this.container.querySelectorAll(".settings-theme-card.settings-content-focusable")
      );
      const beforeRect = before?.getBoundingClientRect?.();
      const beforeCenterY = beforeRect ? beforeRect.top + beforeRect.height / 2 : 0;
      const beforeCenterX = beforeRect ? beforeRect.left + beforeRect.width / 2 : 0;
      const themeBelow = themeCards
        .filter((card) => card !== before)
        .map((card) => {
          const rect = card.getBoundingClientRect();
          const centerY = rect.top + rect.height / 2;
          const centerX = rect.left + rect.width / 2;
          return {
            card,
            verticalDistance: centerY - beforeCenterY,
            horizontalDistance: Math.abs(centerX - beforeCenterX)
          };
        })
        .filter((entry) => entry.verticalDistance > 2)
        .sort((left, right) => {
          if (left.verticalDistance !== right.verticalDistance) {
            return left.verticalDistance - right.verticalDistance;
          }
          return left.horizontalDistance - right.horizontalDistance;
        });

      const nextTheme = themeBelow[0]?.card || null;
      if (nextTheme) {
        before?.classList?.remove("focused");
        nextTheme.classList.add("focused");
        focusSettingsNode(nextTheme);
        this.contentFocusKey = String(nextTheme.dataset.focusKey || "");
        this.rememberAppearanceThemeFocusKey(this.contentFocusKey);
        scrollSettingsContentItem(nextTheme);
        return before !== nextTheme;
      }
    }

    ScreenUtils.moveFocusDirectional(this.container, direction, ".settings-content-focusable");
    const after = this.container.querySelector(".settings-content-focusable.focused");
    if (after) {
      this.contentFocusKey = String(after.dataset.focusKey || "");
      if (isAppearanceThemeFocusKey(beforeFocusKey)) {
        this.rememberAppearanceThemeFocusKey(beforeFocusKey);
      }
      this.rememberAppearanceThemeFocusKey(this.contentFocusKey);
      scrollSettingsContentItem(after);
    }
    return before !== after;
  },

  handleWheelEvent(event) {
    const themeGrid = event?.target?.closest?.(".settings-theme-grid");
    if (!themeGrid) {
      return;
    }

    const deltaY = Number(event.deltaY || 0);
    if (!deltaY) {
      return;
    }

    const direction = deltaY < 0 ? "up" : "down";
    if (!isScrollContainerAtBoundary(themeGrid, direction)) {
      return;
    }

    const content = themeGrid.closest(".settings-content");
    if (!content) {
      return;
    }

    event.preventDefault();
    if (typeof content.scrollBy === "function") {
      content.scrollBy({
        top: deltaY,
        behavior: "auto"
      });
      return;
    }

    content.scrollTop += deltaY;
  },

  async handleClickEvent(event) {
    if (event?.target?.matches?.("[data-appearance-color]")) return;
    const layoutRange = event?.target?.closest?.("[data-layout-range]");
    if (layoutRange && this.container?.contains(layoutRange)) {
      this.contentFocusKey = layoutRange.dataset.focusKey;
      this.focusZone = "content";
      return;
    }
    const backControl = event?.target?.closest?.("[data-settings-back]");
    if (backControl && this.container?.contains?.(backControl)) {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      // The same thing the browser's Back does, because the section is a route.
      Router.back();
      return;
    }

    const dialogBackdrop = event?.target?.closest?.(".settings-dialog-backdrop");
    if (
      isDesktopSettingsBrowser() &&
      dialogBackdrop &&
      event.target === dialogBackdrop &&
      (this.optionDialog || this.textDialog)
    ) {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      if (this.textDialog) {
        this.closeTextDialog();
      } else {
        this.closeOptionDialog();
      }
      await this.render({ refreshModel: false });
      return;
    }

    const target = event?.target?.closest?.(
      ".settings-nav-item, .settings-content-focusable, .settings-dialog-option, [data-text-dialog-role='field']"
    );
    if (!target || !this.container?.contains?.(target)) {
      return;
    }

    event?.preventDefault?.();
    if (target.classList.contains("settings-nav-item")) {
      const navIndex = Number(target.dataset.navIndex);
      if (Number.isFinite(navIndex)) {
        this.navIndex = clamp(navIndex, 0, Math.max(0, this.visibleSections.length - 1));
      }
      this.focusZone = "nav";
      // The row itself says which section it opens. Going through the index by
      // position could open the wrong one, or nothing, once the two disagree.
      await this.openSection(String(target.dataset.section || ""));
      return;
    }

    this.container
      .querySelectorAll(".focusable.focused")
      .forEach((node) => node.classList.remove("focused"));
    target.classList.add("focused");
    focusSettingsNode(target);

    if (String(target.dataset.focusKey || "") === "about:supporters") {
      await Router.navigate("supportersContributors");
      return;
    }

    if (this.textDialog) {
      const field = target.closest?.("[data-text-dialog-role='field']");
      if (field) {
        this.focusZone = "dialog";
        this.dialogFocusIndex = 0;
        return;
      }
      const button = target.closest?.(".settings-text-dialog-button[data-dialog-index]");
      if (button) {
        this.focusZone = "dialog";
        this.dialogFocusIndex = clamp(
          Number(button.dataset.dialogIndex || 1),
          1,
          this.getTextDialogMaxFocusIndex()
        );
        await this.activateFocused();
        return;
      }
      return;
    }

    if (target.classList.contains("settings-dialog-option")) {
      const dialogIndex = Number(target.dataset.dialogIndex);
      if (Number.isFinite(dialogIndex)) {
        this.dialogFocusIndex = dialogIndex;
      }
    } else {
      this.focusZone = "content";
      this.contentFocusKey = String(target.dataset.focusKey || this.contentFocusKey || "");
    }

    await this.activateFocused();
  },

  async activateFocused() {
    if (this.textDialog) {
      const current = this.container.querySelector(".focusable.focused");
      const action = current?.dataset?.textDialogAction || "";
      if (action === "save") {
        await this.submitTextDialog();
        await this.render();
        return;
      }
      if (action === "toggleSensitive") {
        this.textDialog.sensitiveVisible = !this.textDialog.sensitiveVisible;
        await this.render({ refreshModel: false });
        return;
      }
      if (action === "clear") {
        await this.clearTextDialog();
        await this.render();
        return;
      }
      if (action === "cancel") {
        this.closeTextDialog();
        await this.render({ refreshModel: false });
        return;
      }
      this.dialogFocusIndex = 0;
      this.applyFocus();
      return;
    }

    if (this.optionDialog) {
      const option = this.optionDialog.options[this.dialogFocusIndex];
      if (!option) {
        return;
      }
      if (this.optionDialog.multiChoice) {
        const optionId = String(option.id);
        const selectedIds = new Set(this.optionDialog.selectedIds || []);
        if (selectedIds.has(optionId)) {
          selectedIds.delete(optionId);
        } else {
          selectedIds.add(optionId);
        }
        this.optionDialog.selectedIds = selectedIds;
        if (typeof this.optionDialog.onToggle === "function") {
          await this.optionDialog.onToggle(Array.from(selectedIds), option);
        }
        await this.render();
        return;
      }
      if (typeof this.optionDialog.onSelect === "function") {
        const shouldClose = await this.optionDialog.onSelect(option);
        if (shouldClose === false) {
          await this.render({ refreshModel: false });
          return;
        }
      }
      this.closeOptionDialog();
      await this.render();
      return;
    }

    const current = this.container.querySelector(".focusable.focused");
    if (!current) {
      return;
    }

    if (String(current.dataset.focusKey || "") === "about:supporters") {
      await Router.navigate("supportersContributors");
      return;
    }

    const zone = String(current.dataset.zone || "");

    if (isRootSidebarNode(current)) {
      activateLegacySidebarAction(String(current.dataset.action || ""), "settings");
      if (isSelectedSidebarAction(String(current.dataset.action || ""), "settings")) {
        await this.closeSidebarToNav();
      }
      return;
    }

    if (zone === "nav") {
      await this.activateNavSelection();
      const firstContent = this.container.querySelector(".settings-content-focusable");
      if (firstContent) {
        this.focusZone = "content";
        this.contentFocusKey =
          this.activeSection === "appearance"
            ? this.getAppearanceThemeFocusKey()
            : String(firstContent.dataset.focusKey || "");
        this.rememberAppearanceThemeFocusKey(this.contentFocusKey);
        this.applyFocus();
      }
      return;
    }

    const focusKey = String(current.dataset.focusKey || "");
    const action = this.actionMap.get(focusKey);
    if (!action) {
      return;
    }

    this.contentFocusKey = focusKey;
    this.rememberAppearanceThemeFocusKey(this.contentFocusKey);
    const role = String(current.dataset.role || "");
    const isSectionToggle = role === "section-toggle";
    this.suppressNextContentFocusScroll =
      this.focusZone === "content" && (role === "toggle" || isSectionToggle);
    await action();

    // The page is redrawn by whichever of the two routes owns this screen. It
    // used to ask only for `settings`, so on the section page an action ran and
    // nothing was ever drawn from it: a row that looked dead because the state
    // it changed was never rendered.
    const currentRoute = Router.getCurrent?.();
    if (currentRoute === SETTINGS_ROUTE || currentRoute === SETTINGS_SECTION_ROUTE) {
      await this.render({ refreshModel: !isSectionToggle });
      this.focusZone = "content";
      this.applyFocus();
    }
  },

  async onKeyDown(event) {
    if (Platform.isBrowser() && (this.optionDialog || this.textDialog)) {
      const dialog = this.container.querySelector("[data-settings-dialog] [role=dialog]");
      if (event.key === "Tab" && dialog) {
        const controls = [
          ...dialog.querySelectorAll("button, input, textarea, select, a[href]")
        ].filter(
          (control) => !control.disabled && control.tabIndex >= 0 && control.getClientRects().length
        );
        const focused = controls.indexOf(document.activeElement);
        const next =
          focused < 0
            ? event.shiftKey
              ? controls.length - 1
              : 0
            : (focused + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
        event.preventDefault();
        const target = controls[next] || dialog;
        this.dialogFocusIndex = Number(target.dataset.dialogIndex || 0);
        this.applyFocus();
        if (document.activeElement !== target) target.focus();
        return;
      }
    }
    if (event?.target?.closest?.("[data-media-type-dialog]")) return;
    if (
      event?.target?.closest?.("[data-media-connections]") &&
      event.target.matches("input, select, button, summary") &&
      !Platform.isBackEvent(event)
    )
      return;
    if (
      event?.target?.matches?.("[data-layout-range], [data-appearance-color]") &&
      !Platform.isBackEvent(event)
    )
      return;
    const layoutTab = event?.target?.closest?.(".settings-layout-topic-tab");
    if (
      Platform.isBrowser() &&
      layoutTab &&
      ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
    ) {
      event.preventDefault();
      const current = LAYOUT_SETTINGS_GROUPS.indexOf(layoutTab.dataset.focusKey.split(":").at(-1));
      const count = LAYOUT_SETTINGS_GROUPS.length;
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? count - 1
            : (current + (event.key === "ArrowLeft" ? -1 : 1) + count) % count;
      this.toggleExpandedSection("layout", LAYOUT_SETTINGS_GROUPS[next]);
      this.contentFocusKey = `layout:tab:${LAYOUT_SETTINGS_GROUPS[next]}`;
      this.focusZone = "content";
      await this.render({ refreshModel: false });
      return;
    }
    const discoveryTab = event?.target?.closest?.(".settings-discovery-tab");
    if (
      Platform.isBrowser() &&
      discoveryTab &&
      ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
    ) {
      event.preventDefault();
      const topics = visibleContentDiscoveryTopics(ExperienceModeStore.isEssential());
      const current = topics.indexOf(discoveryTab.dataset.focusKey.split(":").at(-1));
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? topics.length - 1
            : (current + (event.key === "ArrowLeft" ? -1 : 1) + topics.length) % topics.length;
      await this.selectContentDiscoveryTopic(topics[next]);
      this.contentFocusKey = `contentDiscovery:tab:${topics[next]}`;
      this.focusZone = "content";
      await this.render({ refreshModel: false });
      return;
    }
    const playbackTab = event?.target?.closest?.(".settings-playback-tab");
    if (
      Platform.isBrowser() &&
      playbackTab &&
      ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
    ) {
      event.preventDefault();
      const current = PLAYBACK_SETTINGS_GROUPS.indexOf(
        String(playbackTab.dataset.focusKey || "")
          .split(":")
          .at(-1)
      );
      const count = PLAYBACK_SETTINGS_GROUPS.length;
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? count - 1
            : (current + (event.key === "ArrowLeft" ? -1 : 1) + count) % count;
      const group = PLAYBACK_SETTINGS_GROUPS[next];
      this.toggleExpandedSection("playback", group);
      this.contentFocusKey = `playback:tab:${group}`;
      this.focusZone = "content";
      await this.render({ refreshModel: false });
      return;
    }
    if (Platform.isBrowser() && event?.target?.closest?.(".desktop-navigation")) {
      return;
    }

    if (Platform.isBrowser() && this.desktopAddonExpanded) {
      const handled = await this.desktopAddonManager.handleKeyDown(event);
      if (handled) return;
    }
    if (Platform.isBrowser() && this.desktopPluginExpanded) {
      const handled = await this.desktopPluginManager.handleKeyDown(event);
      if (handled) return;
    }

    if (Platform.isBackEvent(event)) {
      event?.preventDefault?.();
      if (this.textDialog) {
        this.closeTextDialog();
        await this.render({ refreshModel: false });
        return;
      }
      if (this.optionDialog) {
        this.closeOptionDialog();
        await this.render({ refreshModel: false });
        return;
      }
      // In the browser a section is its own route: Back is the browser's, so
      // this handler leaves it alone once the dialogs above are closed.
      if (settingsUsesRoutePages()) {
        return;
      }
      if (this.focusZone === "sidebar") {
        await this.closeSidebarToNav();
      } else {
        await this.openSidebar();
      }
      return;
    }

    const code = Number(event?.keyCode || 0);

    if (this.textDialog) {
      const activeField = document.activeElement?.matches?.("[data-text-dialog-role='field']");
      if ((code === 38 || code === 40) && !(activeField && this.textDialog.multiline)) {
        event?.preventDefault?.();
        const delta = code === 38 ? -1 : 1;
        this.dialogFocusIndex = clamp(
          this.dialogFocusIndex + delta,
          0,
          this.getTextDialogMaxFocusIndex()
        );
        this.applyFocus();
        return;
      }
      if (code === 37 || code === 39) {
        if (!activeField) {
          event?.preventDefault?.();
          this.dialogFocusIndex = clamp(
            this.dialogFocusIndex + (code === 37 ? -1 : 1),
            0,
            this.getTextDialogMaxFocusIndex()
          );
          this.applyFocus();
        }
        return;
      }
      if (code === 13 && activeField) {
        if (this.textDialog.multiline) {
          return;
        }
        event?.preventDefault?.();
        event?.stopPropagation?.();
        event?.stopImmediatePropagation?.();
        await this.submitTextDialog();
        await this.render();
        return;
      }
    }

    if (this.optionDialog) {
      if (code === 38 || code === 40 || code === 37 || code === 39) {
        event?.preventDefault?.();
        const count = this.optionDialog.options.length;
        const cols = Math.max(1, Number(this.optionDialog.optionColumns || 1));
        const index = this.dialogFocusIndex;
        let next = index;
        if (code === 38) {
          next = index - cols;
        } else if (code === 40) {
          next = index + cols;
        } else if (code === 37) {
          if (index % cols > 0) next = index - 1;
        } else if (code === 39) {
          if (index % cols < cols - 1 && index + 1 < count) next = index + 1;
        }
        if (next >= 0 && next < count && next !== index) {
          this.dialogFocusIndex = next;
          this.applyFocus();
        }
        return;
      }
    }

    if (code === 38 || code === 40 || code === 37 || code === 39) {
      event?.preventDefault?.();

      if (this.focusZone === "sidebar") {
        if (code === 38) {
          this.sidebarFocusIndex = clamp(
            this.sidebarFocusIndex - 1,
            0,
            Math.max(0, getRootSidebarNodes(this.container, this.layoutPrefs).length - 1)
          );
          this.applyFocus();
          return;
        }
        if (code === 40) {
          this.sidebarFocusIndex = clamp(
            this.sidebarFocusIndex + 1,
            0,
            Math.max(0, getRootSidebarNodes(this.container, this.layoutPrefs).length - 1)
          );
          this.applyFocus();
          return;
        }
        if (code === 39) {
          await this.closeSidebarToNav();
          return;
        }
      }

      if (this.focusZone === "nav") {
        const horizonStyle = String(this.model?.theme?.settingsUiStyle || "CLASSIC") === "HORIZON";
        if (horizonStyle && code === 37) {
          this.moveNavFocus(this.navIndex - 1);
          return;
        }
        if (horizonStyle && code === 39) {
          this.moveNavFocus(this.navIndex + 1);
          return;
        }
        if (horizonStyle && code === 40) {
          const firstContent = this.container.querySelector(".settings-content-focusable");
          if (firstContent) {
            this.focusZone = "content";
            this.contentFocusKey = String(firstContent.dataset.focusKey || "");
            this.applyFocus();
          }
          return;
        }
        if (horizonStyle && code === 38) {
          const sidebarNodes = getRootSidebarNodes(this.container, this.layoutPrefs);
          const selectedSidebarNode = getRootSidebarSelectedNode(this.container, this.layoutPrefs);
          this.sidebarFocusIndex = Math.max(0, sidebarNodes.indexOf(selectedSidebarNode));
          await this.openSidebar();
          return;
        }
        if (code === 38) {
          this.moveNavFocus(this.navIndex - 1);
          return;
        }
        if (code === 40) {
          this.moveNavFocus(this.navIndex + 1);
          return;
        }
        if (code === 37) {
          const sidebarNodes = getRootSidebarNodes(this.container, this.layoutPrefs);
          const selectedSidebarNode = getRootSidebarSelectedNode(this.container, this.layoutPrefs);
          this.sidebarFocusIndex = Math.max(0, sidebarNodes.indexOf(selectedSidebarNode));
          await this.openSidebar();
          return;
        }
        if (code === 39) {
          const firstContent = this.container.querySelector(".settings-content-focusable");
          if (firstContent) {
            this.focusZone = "content";
            this.contentFocusKey = String(firstContent.dataset.focusKey || "");
            this.applyFocus();
          }
          return;
        }
      }

      if (this.focusZone === "content") {
        if (code === 38 && String(this.model?.theme?.settingsUiStyle || "CLASSIC") === "HORIZON") {
          if (!this.moveContent("up")) {
            this.syncNavFocusToActive();
            this.focusZone = "nav";
            this.applyFocus();
          }
          return;
        }
        if (code === 37) {
          const moved = this.moveContent("left");
          if (!moved) {
            this.syncNavFocusToActive();
            this.focusZone = "nav";
            this.applyFocus();
          }
          return;
        }
        if (code === 38) {
          this.moveContent("up");
          return;
        }
        if (code === 40) {
          this.moveContent("down");
          return;
        }
        if (code === 39) {
          this.moveContent("right");
          return;
        }
      }
    }

    if (!isSettingsActivateEvent(event)) {
      return;
    }

    event?.preventDefault?.();
    await this.activateFocused();
  },

  consumeBackRequest() {
    if (this.textDialog) {
      this.closeTextDialog();
      void this.render({ refreshModel: false });
      return true;
    }
    if (this.optionDialog) {
      this.closeOptionDialog();
      void this.render({ refreshModel: false });
      return true;
    }
    // Settings is two routes in the browser: the index, and the section opened
    // from it. Back there is the browser's own, so the router pops the route
    // and nothing here may swallow it.
    if (settingsUsesRoutePages()) {
      return false;
    }
    if (this.focusZone === "sidebar") {
      void this.closeSidebarToNav();
    } else {
      void this.openSidebar();
    }
    return true;
  },

  cleanup() {
    this.persistUiState();
    this.unbindHeaderCollapse();
    this.mediaServerSettingsUnsubscribe?.();
    this.mediaServerSettingsUnsubscribe = null;
    this.settingsPanelLayoutQuery?.removeEventListener?.("change", this.settingsPanelLayoutChanged);
    this.settingsPanelLayoutQuery = null;
    this.settingsPanelLayoutChanged = null;
    this.presentedSectionId = null;
    this.layoutRangeInteraction = false;
    this.layoutSettingsContentId = null;
    this.integrationSettingsContentId = null;
    this.contentDiscoveryTopic = undefined;
    this.contentDiscoveryActiveTopic = null;
    this.contentDiscoveryContentId = null;
    this.contentDiscoveryLoaded = null;
    this.desktopMediaServersManager?.dispose?.();
    this.playbackSettingsLayoutQuery?.removeEventListener?.(
      "change",
      this.playbackSettingsLayoutChanged
    );
    this.playbackSettingsLayoutQuery = null;
    this.playbackSettingsLayoutChanged = null;
    this.playbackSettingsContentId = null;
    this.offlineDownloadsUnsubscribe?.();
    this.offlineDownloadsUnsubscribe = null;
    this.browserHorizontalTabScrollCleanup?.();
    this.browserHorizontalTabScrollCleanup = null;
    this.settingsRailDragCleanup?.();
    this.settingsRailDragCleanup = null;
    this.stopTraktPolling?.();
    this.stopDesktopTraktPolling?.();
    this.stopDesktopSimklPolling?.();
    this.stopDebridDeviceAuth();
    this.desktopAddonManager?.dispose?.();
    const containerListeners = this.container?.__settingsListeners;
    if (containerListeners) {
      Object.entries(containerListeners).forEach(([event, handler]) =>
        this.container.removeEventListener(event, handler)
      );
      delete this.container.__settingsListeners;
    }
    const navSlot = this.container?.querySelector?.("[data-settings-nav]");
    if (navSlot && this.handleRailScrollBound) {
      navSlot.removeEventListener("scroll", this.handleRailScrollBound);
    }
    if (navSlot?.settingsScrollAnimationFrame) {
      cancelAnimationFrame(navSlot.settingsScrollAnimationFrame);
      navSlot.settingsScrollAnimationFrame = null;
    }
    this.handleRailScrollBound = null;
    this.railScrollNode = null;
    this.activeSection = null;
    this.focusZone = "nav";
    this.sidebarFocusIndex = 0;
    this.navIndex = -1;
    this.contentFocusKey = null;
    this.appearanceThemeFocusKey = null;
    this.integrationView = "hub";
    this.expandedSections = {};
    this.optionDialog = null;
    this.textDialog = null;
    this.dialogFocusIndex = 0;
    this.sidebarExpanded = false;
    this.pillIconOnly = false;
    this.desktopAddonExpanded = false;
    this.desktopPluginExpanded = false;
    this.suppressNextContentFocusScroll = false;
    this.renderedSectionId = null;
    ScreenUtils.hide(this.container);
  }
};

/**
 * The section page's own screen object.
 *
 * Two routes, one screen definition: the index in `settings`, the section in
 * `settingsSection`. They must not be the same object. The router keeps a page
 * it has navigated away from mounted underneath the next one -- it suspends
 * `this.routes[current]` and restores it on Back -- so a second route sharing
 * that object rewrites the container the suspended page still lives in, and
 * the page restored on Back is drawn into the wrong element with the wrong
 * state. Each route gets its own instance, built the way the router builds a
 * second Detail: methods only, taken before this screen has ever run.
 */
export const SettingsSectionScreen = createScreenPrototype(SettingsScreen) || SettingsScreen;
