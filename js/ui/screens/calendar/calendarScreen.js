import { Router } from "../../navigation/router.js";
import { ScreenUtils } from "../../navigation/screen.js";
import { I18n } from "../../../i18n/index.js";
import { Platform } from "../../../platform/index.js";
import { LayoutPreferences } from "../../../data/local/layoutPreferences.js";
import { CalendarRepository } from "../../../data/repository/calendarRepository.js";
import {
  bindDesktopNavigationEvents,
  renderDesktopNavigation
} from "../../components/desktopNavigation.js";
import {
  bindRootSidebarEvents,
  getSidebarProfileState,
  renderRootSidebar
} from "../../components/sidebarNavigation.js";
import { renderLoadingBar } from "../../components/loadingIndicator.js";
import { escapeAttribute, escapeHtml } from "../home/homeUtils.js";
import {
  getBrowserVerticalScrollTop,
  setBrowserVerticalScrollTop
} from "../../navigation/browserScrollPosition.js";
import {
  CALENDAR_FUTURE_DAYS,
  CALENDAR_PAST_DAYS,
  addMonthsToMonthKey,
  buildCalendarDays,
  buildMonthGrid,
  calendarItemKey,
  calendarWatchedKeys,
  compareMonthKeys,
  firstDayOfWeekForLocale,
  monthStartDate
} from "../../../core/calendar/calendarDays.js";
import {
  addLocalDays,
  localDateFromKey,
  localDateKey
} from "../../../core/util/episodeReleaseDate.js";
import {
  calendarChipText,
  calendarEpisodeLine,
  calendarPanelSubtitle,
  dateBadgeParts,
  formatAirDateLabel,
  formatMonthTitle,
  formatPanelDate,
  formatShortDate,
  formatWeekdayLabels
} from "./calendarPresentation.js";

const RENDER_DEBOUNCE_MS = 120;

function t(key, params = {}, fallback = key) {
  return I18n.t(key, params, { fallback });
}

function monthKeyOf(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function calendarEntryMatchesSearch(entry = {}, query = "") {
  if (!query) return true;
  const fields = [
    entry.name,
    entry.title,
    entry.originalName,
    ...(Array.isArray(entry.episodes) ? entry.episodes.map((episode) => episode?.title) : [])
  ];
  return fields.some((value) =>
    String(value || "")
      .toLowerCase()
      .includes(query)
  );
}

export const CalendarScreen = {
  getRouteStateKey() {
    return "calendar";
  },

  captureRouteState() {
    const selectedDate = this.selectedDate || this.today || new Date();
    return {
      viewMode: this.viewMode === "agenda" ? "agenda" : "month",
      monthKey: String(this.selectedMonth || monthKeyOf(selectedDate)),
      selectedDateKey: localDateKey(selectedDate),
      lastEpisodeKey: this.lastEpisodeKey || "",
      focusKey: this.captureFocusKey()
    };
  },

  initializeView({
    layoutPrefs = LayoutPreferences.get(),
    restoredState = null,
    embedded = false,
    searchQuery = "",
    autoFocus = true
  } = {}) {
    this.layoutPrefs = layoutPrefs;
    this.destroyed = false;
    this.embedded = embedded;
    this.embeddedActive = embedded;
    this.calendarMountToken = Number(this.calendarMountToken || 0) + 1;
    this.isBrowser = Platform.isBrowser();
    this.today = localDateFromKey(localDateKey(new Date())) || new Date();
    this.selectedDate = this.today;
    this.selectedMonth = monthKeyOf(this.today);
    this.viewMode = this.layoutPrefs.calendarViewMode === "agenda" ? "agenda" : "month";
    this.allDays = [];
    this.agendaDays = [];
    this.daysByDate = new Map();
    this.itemsByKey = {};
    this.watchedKeys = new Set();
    this.targets = null;
    this.snapshot = null;
    this.hasRefreshed = false;
    this.isRefreshing = true;
    this.autoFocusPending = autoFocus;
    this.restoredFocusKey = "";
    this.lastEpisodeKey = "";
    this.calendarRenderTimer = null;
    this.searchQuery = String(searchQuery || "");
    this.embeddedRevealFocusTimer = null;

    if (restoredState && typeof restoredState === "object") {
      this.viewMode = restoredState.viewMode === "agenda" ? "agenda" : "month";
      this.selectedMonth = String(restoredState.monthKey || this.selectedMonth);
      const restoredDate = localDateFromKey(restoredState.selectedDateKey);
      if (restoredDate) {
        this.selectedDate = restoredDate;
      }
      this.restoredFocusKey = String(restoredState.focusKey || "");
      this.lastEpisodeKey = String(restoredState.lastEpisodeKey || "");
      if (!this.restoredFocusKey && this.lastEpisodeKey) {
        this.restoredFocusKey = `episode:${this.lastEpisodeKey}`;
      }
    }
  },

  async mount(_params = {}, navigationContext = {}) {
    if (this.embedded) {
      this.unmountEmbedded();
    }
    this.container = document.getElementById("calendar");
    if (!this.container) {
      return;
    }
    ScreenUtils.show(this.container);
    const layoutPrefs = LayoutPreferences.get();
    if (layoutPrefs.hideCalendar) {
      ScreenUtils.hide(this.container);
      void Router.navigate("home", {}, { replaceHistory: true });
      return;
    }

    const restored =
      navigationContext?.restoreRouteState && navigationContext?.restoredState
        ? navigationContext.restoredState
        : null;
    this.initializeView({
      layoutPrefs,
      restoredState: restored,
      embedded: false,
      autoFocus: true
    });
    this.sidebarProfile = null;
    try {
      this.sidebarProfile = await getSidebarProfileState();
    } catch (error) {
      console.warn("Calendar profile state failed", error);
    }

    this.snapshot = CalendarRepository.getCachedSnapshot();
    this.computeCalendarModel();
    this.bindCalendarEvents();
    this.render();
    void this.loadCalendarData();
  },

  async mountEmbedded(host, { searchQuery = "" } = {}) {
    if (!host) {
      return;
    }
    this.container = host;
    this.initializeView({
      layoutPrefs: LayoutPreferences.get(),
      embedded: true,
      searchQuery,
      autoFocus: false
    });
    this.sidebarProfile = null;
    this.snapshot = CalendarRepository.getCachedSnapshot();
    this.computeCalendarModel();
    this.bindCalendarEvents();
    this.render();
    void this.loadCalendarData();
  },

  isEmbeddedMounted() {
    return Boolean(
      this.embedded &&
      this.embeddedActive &&
      !this.destroyed &&
      this.container &&
      Router.getCurrent() === "library"
    );
  },

  attachEmbeddedHost(host) {
    if (!this.isEmbeddedMounted() || !host || host === this.container) {
      return;
    }
    this.unbindCalendarEvents();
    this.container = host;
    this.bindCalendarEvents();
    this.render({ preserveFocus: false, preserveScroll: false });
  },

  setEmbeddedSearchQuery(query) {
    if (!this.isEmbeddedMounted()) {
      return;
    }
    const next = String(query || "");
    if (next === (this.searchQuery || "")) {
      return;
    }
    this.searchQuery = next;
    this.computeCalendarModel();
    this.render({ preserveFocus: true, preserveScroll: true });
  },

  unmountEmbedded() {
    if (!this.embedded) {
      return;
    }
    this.cleanup();
    this.embedded = false;
    this.embeddedActive = false;
  },

  unbindCalendarEvents() {
    if (this.container && this.calendarClickHandler) {
      this.container.removeEventListener("click", this.calendarClickHandler);
    }
    if (this.container && this.calendarErrorHandler) {
      this.container.removeEventListener("error", this.calendarErrorHandler, true);
    }
    this.calendarClickHandler = null;
    this.calendarErrorHandler = null;
    this.calendarEventsBound = false;
  },

  bindCalendarEvents() {
    if (!this.container || this.calendarEventsBound) {
      return;
    }
    this.calendarEventsBound = true;
    this.calendarClickHandler = (event) => this.handleCalendarClick(event);
    this.calendarErrorHandler = (event) => this.handleCalendarImageError(event);
    this.container.addEventListener("click", this.calendarClickHandler);
    this.container.addEventListener("error", this.calendarErrorHandler, true);
  },

  onRouteRevealed({ previousRoute = "" } = {}) {
    if (!this.isMounted()) {
      return;
    }
    if (LayoutPreferences.get().hideCalendar) {
      // Let the Back/Forward transaction that revealed this layer settle before
      // routing away from it. isMounted() is checked again in the timer.
      clearTimeout(this.hiddenCalendarRedirectTimer);
      this.hiddenCalendarRedirectTimer = setTimeout(() => {
        this.hiddenCalendarRedirectTimer = null;
        if (!this.isMounted() || !LayoutPreferences.get().hideCalendar) {
          return;
        }
        void Router.goHome();
      }, 0);
      return;
    }
    if (previousRoute !== "detail") {
      return;
    }
    // The layer stayed mounted while Detail was on top, so mount()'s focus
    // restore does not run when the episode closes. Put focus back on the row
    // that opened it once the Back transaction has finished.
    clearTimeout(this.revealFocusTimer);
    this.revealFocusTimer = setTimeout(() => {
      this.revealFocusTimer = null;
      if (!this.isMounted()) {
        return;
      }
      const rowKey = this.lastEpisodeKey ? `episode:${this.lastEpisodeKey}` : "";
      if (!rowKey || !this.focusCalendarKey(rowKey)) {
        this.focusInitialCalendarNode();
      }
    }, 0);
  },

  cleanup() {
    this.destroyed = true;
    if (this.embedded) {
      this.embeddedActive = false;
    }
    if (this.hiddenCalendarRedirectTimer) {
      clearTimeout(this.hiddenCalendarRedirectTimer);
      this.hiddenCalendarRedirectTimer = null;
    }
    if (this.revealFocusTimer) {
      clearTimeout(this.revealFocusTimer);
      this.revealFocusTimer = null;
    }
    if (this.embeddedRevealFocusTimer) {
      clearTimeout(this.embeddedRevealFocusTimer);
      this.embeddedRevealFocusTimer = null;
    }
    this.calendarMountToken = Number(this.calendarMountToken || 0) + 1;
    if (this.calendarRenderTimer) {
      clearTimeout(this.calendarRenderTimer);
      this.calendarRenderTimer = null;
    }
    this.unbindCalendarEvents();
    ScreenUtils.hide(this.container);
  },

  isMounted() {
    if (this.destroyed || !this.container) {
      return false;
    }
    if (this.embedded) {
      return Boolean(this.embeddedActive) && Router.getCurrent() === "library";
    }
    return Router.getCurrent() === "calendar";
  },

  onEmbeddedRouteRevealed({ previousRoute = "" } = {}) {
    if (!this.isEmbeddedMounted() || previousRoute !== "detail") {
      return;
    }
    clearTimeout(this.embeddedRevealFocusTimer);
    this.embeddedRevealFocusTimer = setTimeout(() => {
      this.embeddedRevealFocusTimer = null;
      if (!this.isEmbeddedMounted()) {
        return;
      }
      const rowKey = this.lastEpisodeKey ? `episode:${this.lastEpisodeKey}` : "";
      if (!rowKey || !this.focusCalendarKey(rowKey)) {
        this.focusInitialCalendarNode();
      }
    }, 0);
  },

  computeCalendarModel() {
    const snapshot = this.snapshot || CalendarRepository.getCachedSnapshot();
    this.snapshot = snapshot;
    const targetIds = Array.isArray(this.targets)
      ? new Set(this.targets.map((target) => String(target.contentId || "")))
      : null;
    const query = String(this.searchQuery || "")
      .trim()
      .toLowerCase();
    const series = (snapshot.series || []).filter(
      (entry) =>
        (!targetIds || targetIds.has(String(entry.contentId || ""))) &&
        calendarEntryMatchesSearch(entry, query)
    );

    this.today = localDateFromKey(localDateKey(new Date())) || this.today || new Date();
    const today = this.today;
    const now = Date.now();
    const locale = I18n.getLocale();
    const firstMonth = addMonthsToMonthKey(monthKeyOf(today), -1);
    const from = monthStartDate(firstMonth) || today;
    const to = addLocalDays(today, CALENDAR_FUTURE_DAYS);
    const allDays = buildCalendarDays({
      series,
      now,
      from,
      to,
      formatAirDate: (date) => formatAirDateLabel(date, locale, today)
    });

    this.allDays = allDays;
    this.daysByDate = new Map(allDays.map((day) => [localDateKey(day.date), day]));
    const agendaFrom = addLocalDays(today, -CALENDAR_PAST_DAYS);
    this.agendaDays = allDays.filter((day) => {
      const key = localDateKey(day.date);
      return key >= localDateKey(agendaFrom) && key <= localDateKey(to);
    });
    this.firstMonth = firstMonth;
    const lastDataMonth = allDays.length
      ? monthKeyOf(allDays[allDays.length - 1].date)
      : monthKeyOf(today);
    const nextMonth = addMonthsToMonthKey(monthKeyOf(today), 1);
    this.lastMonth = compareMonthKeys(nextMonth, lastDataMonth) >= 0 ? nextMonth : lastDataMonth;
    if (compareMonthKeys(this.selectedMonth, this.firstMonth) < 0) {
      this.selectedMonth = this.firstMonth;
    }
    if (compareMonthKeys(this.selectedMonth, this.lastMonth) > 0) {
      this.selectedMonth = this.lastMonth;
    }
    this.firstDayOfWeek = firstDayOfWeekForLocale(locale);
    this.watchedKeys = calendarWatchedKeys(
      allDays,
      CalendarRepository.getWatchedEpisodeMap(),
      CalendarRepository.getSiblings()
    );
    this.itemsByKey = {};
    allDays.forEach((day) => {
      (day.items || []).forEach((item) => {
        this.itemsByKey[calendarItemKey(item)] = item;
      });
    });
  },

  async loadCalendarData() {
    const mountToken = this.calendarMountToken;
    const stillMounted = () => mountToken === this.calendarMountToken && this.isMounted();
    if (!stillMounted()) {
      return;
    }

    this.isRefreshing = true;
    this.updateCalendarUpdatingLabel();
    let targets = null;
    try {
      targets = await CalendarRepository.getTargets({ force: true });
    } catch (error) {
      console.warn("Calendar targets failed", error);
    }
    if (!stillMounted()) {
      return;
    }
    if (Array.isArray(targets)) {
      this.targets = targets;
      this.computeCalendarModel();
      this.scheduleRender();
    }

    try {
      await CalendarRepository.refresh({
        targets: Array.isArray(targets) ? targets : null,
        onSnapshot: (snapshot) => {
          if (!stillMounted()) {
            return;
          }
          this.snapshot = snapshot;
          this.scheduleRender();
        }
      });
    } catch (error) {
      console.warn("Calendar refresh failed", error);
    } finally {
      if (stillMounted()) {
        this.isRefreshing = false;
        this.hasRefreshed = true;
        this.snapshot = CalendarRepository.getCachedSnapshot();
        this.computeCalendarModel();
        this.render({ preserveFocus: true, preserveScroll: true });
      }
    }
  },

  async reloadCalendar() {
    if (!this.isMounted()) {
      return;
    }
    this.hasRefreshed = true;
    void this.loadCalendarData();
  },

  scheduleRender() {
    if (!this.isMounted() || this.calendarRenderTimer) {
      return;
    }
    this.calendarRenderTimer = setTimeout(() => {
      this.calendarRenderTimer = null;
      if (!this.isMounted()) {
        return;
      }
      this.computeCalendarModel();
      this.render({ preserveFocus: true, preserveScroll: true });
    }, RENDER_DEBOUNCE_MS);
  },

  render({ preserveFocus = true, preserveScroll = true, focusKey = "" } = {}) {
    if (!this.container || this.destroyed) {
      return;
    }
    const activeKey = focusKey || (preserveFocus ? this.captureFocusKey() : "");
    const scrollTop = preserveScroll ? getBrowserVerticalScrollTop(this.container) : null;
    if (this.embedded) {
      this.container.innerHTML = `
        <div class="calendar-embedded-view">
          ${this.renderCalendarHeader()}
          <div class="calendar-content">${this.renderCalendarContent()}</div>
        </div>
      `;
      ScreenUtils.indexFocusables(this.container);
      if (preserveScroll && scrollTop != null) {
        setBrowserVerticalScrollTop(scrollTop, this.container);
      }
      if (this.autoFocusPending) {
        this.autoFocusPending = false;
        const key = this.restoredFocusKey || activeKey;
        this.restoredFocusKey = "";
        if (!key || !this.focusCalendarKey(key)) {
          this.focusInitialCalendarNode();
        }
      } else if (activeKey) {
        this.focusCalendarKey(activeKey);
      }
      return;
    }
    const useDesktopNavigation = this.isBrowser;
    const rootNavigation = useDesktopNavigation
      ? renderDesktopNavigation({ selectedRoute: "library", profile: this.sidebarProfile })
      : renderRootSidebar({
          selectedRoute: "library",
          profile: this.sidebarProfile,
          layout: this.layoutPrefs,
          expanded: false,
          pillIconOnly: false
        });

    this.container.innerHTML = `
      <div class="home-shell home-screen-shell calendar-shell${useDesktopNavigation ? " desktop-navigation-enabled" : ""}">
        ${rootNavigation}
        <main class="home-main calendar-main">
          ${this.renderCalendarHeader()}
          <div class="calendar-content">${this.renderCalendarContent()}</div>
        </main>
      </div>
    `;

    ScreenUtils.indexFocusables(this.container);
    if (useDesktopNavigation) {
      bindDesktopNavigationEvents(this.container);
    } else {
      bindRootSidebarEvents(this.container, { currentRoute: "calendar" });
    }
    if (preserveScroll && scrollTop != null) {
      setBrowserVerticalScrollTop(scrollTop, this.container);
    }

    if (this.autoFocusPending) {
      this.autoFocusPending = false;
      const key = this.restoredFocusKey || activeKey;
      this.restoredFocusKey = "";
      if (!key || !this.focusCalendarKey(key)) {
        this.focusInitialCalendarNode();
      }
    } else if (activeKey) {
      this.focusCalendarKey(activeKey);
    }
  },

  renderCalendarHeader() {
    const updating = Boolean(this.isRefreshing && (this.allDays || []).length);
    return `
      <header class="calendar-header">
        <div class="calendar-header-copy">
          <h1 class="calendar-title">${escapeHtml(t("calendar_title", {}, "Calendar"))}</h1>
          <span class="calendar-updating${updating ? " is-visible" : ""}" aria-live="polite" aria-hidden="${updating ? "false" : "true"}">${escapeHtml(t("calendar_updating", {}, "Updating…"))}</span>
        </div>
        <div class="calendar-view-switcher" role="tablist" aria-label="${escapeAttribute(t("calendar_title", {}, "Calendar"))}">
          ${this.renderViewModeButton("month", "calendar_view_month", "Month")}
          ${this.renderViewModeButton("agenda", "calendar_view_agenda", "Agenda")}
        </div>
      </header>
    `;
  },

  renderViewModeButton(mode, labelKey, fallback) {
    const selected = this.viewMode === mode;
    return `
      <button type="button"
              class="calendar-view-mode focusable${selected ? " is-selected" : ""}"
              role="tab"
              aria-selected="${selected ? "true" : "false"}"
              data-action="setCalendarView"
              data-view-mode="${mode}"
              data-focus-key="view:${mode}">
        ${mode === "month" ? this.monthIconSvg() : this.agendaIconSvg()}
        <span>${escapeHtml(t(labelKey, {}, fallback))}</span>
      </button>
    `;
  },

  renderCalendarContent() {
    if (!this.allDays.length) {
      if (!this.hasRefreshed && this.isRefreshing) {
        return `<section class="calendar-loading">${renderLoadingBar()}</section>`;
      }
      return this.renderCalendarEmptyState();
    }
    if (this.viewMode === "agenda" && !this.agendaDays.length) {
      return this.renderCalendarEmptyState();
    }
    return this.viewMode === "agenda" ? this.renderAgendaView() : this.renderMonthView();
  },

  renderMonthView() {
    const cells = buildMonthGrid({
      monthKey: this.selectedMonth,
      firstDayOfWeek: this.firstDayOfWeek,
      today: this.today,
      daysByDate: this.daysByDate
    });
    const canGoBack = compareMonthKeys(this.selectedMonth, this.firstMonth) > 0;
    const canGoForward = compareMonthKeys(this.selectedMonth, this.lastMonth) < 0;
    const weekdays = formatWeekdayLabels(this.firstDayOfWeek, I18n.getLocale());
    return `
      <section class="calendar-month-view">
        <div class="calendar-month-main">
          <div class="calendar-month-nav">
            <button type="button"
                    class="calendar-month-arrow focusable${canGoBack ? "" : " is-disabled"}"
                    aria-label="${escapeAttribute(t("calendar_previous_month", {}, "Previous month"))}"
                    aria-disabled="${canGoBack ? "false" : "true"}"
                    data-action="calendarPrevMonth"
                    data-focus-key="action:prevMonth">
              ${this.chevronSvg("left")}
            </button>
            <span class="calendar-month-title">${escapeHtml(
              formatMonthTitle(this.selectedMonth, I18n.getLocale())
            )}</span>
            <button type="button"
                    class="calendar-month-arrow focusable${canGoForward ? "" : " is-disabled"}"
                    aria-label="${escapeAttribute(t("calendar_next_month", {}, "Next month"))}"
                    aria-disabled="${canGoForward ? "false" : "true"}"
                    data-action="calendarNextMonth"
                    data-focus-key="action:nextMonth">
              ${this.chevronSvg("right")}
            </button>
            <span class="calendar-month-spacer"></span>
            <button type="button" class="calendar-today-button focusable" data-action="calendarToday" data-focus-key="action:today">
              ${escapeHtml(t("calendar_today", {}, "Today"))}
            </button>
          </div>
          <div class="calendar-weekdays" aria-hidden="true">
            ${weekdays.map((label) => `<span class="calendar-weekday">${escapeHtml(label)}</span>`).join("")}
          </div>
          <div class="calendar-grid">
            ${cells.map((cell) => this.renderMonthCell(cell)).join("")}
          </div>
        </div>
        <aside class="calendar-day-panel" id="calendarDayPanel">
          ${this.renderCalendarDayPanel()}
        </aside>
      </section>
    `;
  },

  renderMonthCell(cell) {
    const key = localDateKey(cell.date);
    const selected = key === localDateKey(this.selectedDate);
    const count = cell.day?.items?.length || 0;
    const artwork = (cell.artwork || []).filter(Boolean);
    const label = formatPanelDate(cell.date, I18n.getLocale(), this.today);
    return `
      <button type="button"
              class="calendar-cell focusable${cell.inMonth ? "" : " is-outside"}${count ? " has-items" : ""}${cell.isToday ? " is-today" : ""}${selected ? " is-selected" : ""}"
              data-action="selectCalendarDay"
              data-calendar-date="${escapeAttribute(key)}"
              data-focus-key="cell:${escapeAttribute(key)}"
              aria-label="${escapeAttribute(label)}"
              aria-pressed="${selected ? "true" : "false"}">
        <span class="calendar-cell-day">${escapeHtml(String(cell.date.getDate()))}</span>
        ${
          artwork.length || cell.overflow
            ? `<span class="calendar-cell-artwork">
                 ${artwork
                   .map(
                     (url) =>
                       `<span class="calendar-artwork-tile"><img src="${escapeAttribute(url)}" alt="" loading="lazy" decoding="async" /></span>`
                   )
                   .join("")}
                 ${cell.overflow ? `<span class="calendar-artwork-overflow">+${cell.overflow}</span>` : ""}
               </span>`
            : ""
        }
      </button>
    `;
  },

  renderCalendarDayPanel() {
    const key = localDateKey(this.selectedDate);
    const day = this.daysByDate.get(key) || null;
    const items = day?.items || [];
    const loading = !this.hasRefreshed && !items.length && this.isRefreshing;
    const nextDate = this.nextAirDateAfter(this.selectedDate);
    return `
      <div class="calendar-day-panel-head">
        <div class="calendar-day-panel-title">${escapeHtml(
          formatPanelDate(this.selectedDate, I18n.getLocale(), this.today)
        )}</div>
        <div class="calendar-day-panel-subtitle${key === localDateKey(this.today) ? " is-today" : ""}">${escapeHtml(
          calendarPanelSubtitle(this.selectedDate, this.today, items.length, loading)
        )}</div>
      </div>
      ${
        items.length
          ? `<div class="calendar-day-list">${items
              .map((item) => this.renderEpisodeRow(item))
              .join("")}</div>`
          : loading
            ? `<div class="calendar-day-loading">${renderLoadingBar()}</div>`
            : `<div class="calendar-day-empty">
                 ${this.emptyDayIconSvg()}
                 <div class="calendar-day-empty-text">${escapeHtml(
                   t("calendar_day_empty", {}, "Nothing airing")
                 )}</div>
                 ${
                   nextDate
                     ? `<button type="button" class="calendar-next-airing focusable" data-action="jumpToNextAiring" data-next-date="${escapeAttribute(
                         localDateKey(nextDate)
                       )}" data-focus-key="action:nextAiring">
                          ${escapeHtml(
                            t(
                              "calendar_next_airing",
                              [formatShortDate(nextDate, I18n.getLocale(), this.today)],
                              "Next: %1$s"
                            )
                          )}
                        </button>`
                     : ""
                 }
               </div>`
      }
    `;
  },

  renderAgendaView() {
    return `
      <section class="calendar-agenda" aria-label="${escapeAttribute(
        t("calendar_view_agenda", {}, "Agenda")
      )}">
        ${this.agendaDays.map((day) => this.renderAgendaDay(day)).join("")}
      </section>
    `;
  },

  renderAgendaDay(day) {
    const parts = dateBadgeParts(day.date, this.today, I18n.getLocale());
    const key = localDateKey(day.date);
    return `
      <div class="calendar-agenda-day" data-calendar-date="${escapeAttribute(key)}">
        <div class="calendar-date-badge${parts.isToday ? " is-today" : ""}${key < localDateKey(this.today) ? " is-past" : ""}">
          <span class="calendar-date-weekday">${escapeHtml(parts.weekday)}</span>
          <span class="calendar-date-day">${escapeHtml(parts.day)}</span>
          <span class="calendar-date-month">${escapeHtml(parts.month)}</span>
        </div>
        <div class="calendar-agenda-row">
          ${(day.items || []).map((item) => this.renderEpisodeRow(item)).join("")}
        </div>
      </div>
    `;
  },

  renderEpisodeRow(item) {
    const key = calendarItemKey(item);
    const useEpisodeThumbnails = this.layoutPrefs?.useEpisodeThumbnailsInCw !== false;
    const thumbnail = useEpisodeThumbnails
      ? item.episodeThumbnail || item.thumbnail || item.backdrop || item.poster || ""
      : item.backdrop || item.poster || "";
    const blur = this.shouldBlurEpisodeThumbnail(item, key, useEpisodeThumbnails);
    const chip = calendarChipText(item, this.today);
    const chipClass = item.isPremiere
      ? " is-premiere"
      : item.isNewSeasonRelease
        ? " is-new-season"
        : item.hasAired === false
          ? " is-upcoming"
          : "";
    const rowTitle = [item.name || item.contentId, calendarEpisodeLine(item), chip]
      .filter(Boolean)
      .join(", ");
    return `
      <button type="button"
              class="calendar-episode-row focusable"
              data-action="openCalendarEpisode"
              data-calendar-key="${escapeAttribute(key)}"
              data-focus-key="episode:${escapeAttribute(key)}"
              aria-label="${escapeAttribute(rowTitle)}">
        <span class="calendar-episode-thumb${blur ? " is-blurred" : ""}">
          <span class="calendar-episode-thumb-fallback material-icons" aria-hidden="true">play_circle_outline</span>
          ${
            thumbnail
              ? `<img src="${escapeAttribute(thumbnail)}" alt="" loading="lazy" decoding="async" />`
              : ""
          }
        </span>
        <span class="calendar-episode-copy">
          <span class="calendar-episode-name">${escapeHtml(item.name || item.contentId)}</span>
          <span class="calendar-episode-line">${escapeHtml(calendarEpisodeLine(item))}</span>
          <span class="calendar-episode-chip${chipClass}">${escapeHtml(chip)}</span>
        </span>
      </button>
    `;
  },

  shouldBlurEpisodeThumbnail(item, key, useEpisodeThumbnails) {
    if (
      !this.layoutPrefs?.blurContinueWatchingNextUp ||
      this.watchedKeys?.has(key) ||
      !useEpisodeThumbnails
    ) {
      return false;
    }
    const still = String(item.episodeThumbnail || "").trim();
    if (!still) {
      return false;
    }
    const seriesArtwork = [item.backdrop, item.background, item.poster]
      .map((value) => String(value || "").trim())
      .filter(Boolean);
    return !seriesArtwork.includes(still);
  },

  renderCalendarEmptyState() {
    return `
      <section class="calendar-empty-state">
        ${this.emptyCalendarIconSvg()}
        <h2>${escapeHtml(t("calendar_empty_title", {}, "No upcoming episodes"))}</h2>
        <p>${escapeHtml(
          t(
            "calendar_empty_subtitle",
            {},
            "New episodes of series in your library and the shows you are watching appear here"
          )
        )}</p>
      </section>
    `;
  },

  nextAirDateAfter(date) {
    const key = localDateKey(date);
    for (const day of this.allDays || []) {
      if (localDateKey(day.date) > key) {
        return day.date;
      }
    }
    return null;
  },

  setCalendarView(mode) {
    const next = mode === "agenda" ? "agenda" : "month";
    if (next === this.viewMode) {
      return;
    }
    this.viewMode = next;
    LayoutPreferences.set({ calendarViewMode: next });
    this.layoutPrefs = LayoutPreferences.get();
    this.autoFocusPending = false;
    this.render({ preserveFocus: false, focusKey: `view:${next}` });
  },

  shiftCalendarMonth(delta) {
    const target = addMonthsToMonthKey(this.selectedMonth, Number(delta) || 0);
    if (
      compareMonthKeys(target, this.firstMonth) < 0 ||
      compareMonthKeys(target, this.lastMonth) > 0
    ) {
      return false;
    }
    this.selectedMonth = target;
    this.selectedDate =
      target === monthKeyOf(this.today) ? this.today : monthStartDate(target) || this.today;
    this.autoFocusPending = false;
    this.render({
      preserveFocus: false,
      focusKey: `cell:${localDateKey(this.selectedDate)}`
    });
    return true;
  },

  jumpToToday() {
    this.selectedDate = localDateFromKey(localDateKey(new Date())) || this.today;
    this.selectedMonth = monthKeyOf(this.selectedDate);
    this.autoFocusPending = false;
    this.render({
      preserveFocus: false,
      focusKey: `cell:${localDateKey(this.selectedDate)}`
    });
  },

  selectCalendarDay(key) {
    const date = localDateFromKey(key);
    if (!date) {
      return;
    }
    this.selectedDate = date;
    this.updateCalendarSelection();
  },

  updateCalendarSelection() {
    if (!this.container) {
      return;
    }
    const key = localDateKey(this.selectedDate);
    this.container.querySelectorAll(".calendar-cell[data-calendar-date]").forEach((cell) => {
      const selected = String(cell.dataset.calendarDate || "") === key;
      cell.classList.toggle("is-selected", selected);
      cell.setAttribute("aria-pressed", selected ? "true" : "false");
    });
    const panel = this.container.querySelector("#calendarDayPanel");
    if (panel) {
      panel.innerHTML = this.renderCalendarDayPanel();
      ScreenUtils.indexFocusables(panel);
    }
  },

  jumpToNextAiring(key) {
    const date = localDateFromKey(key);
    if (!date) {
      return;
    }
    this.selectedDate = date;
    this.selectedMonth = monthKeyOf(date);
    this.autoFocusPending = false;
    this.render({
      preserveFocus: false,
      focusKey: `cell:${key}`
    });
  },

  openCalendarEpisode(key) {
    const item = this.itemsByKey?.[key];
    if (!item?.contentId) {
      return;
    }
    const contentType = String(item.contentType || item.type || "series");
    this.lastEpisodeKey = key;
    if (item.date) {
      this.selectedDate = item.date;
      this.selectedMonth = monthKeyOf(item.date);
    }
    void Router.navigate("detail", {
      itemId: item.contentId,
      itemType: contentType,
      fallbackTitle: item.name || item.contentId,
      fallbackPoster: item.poster || "",
      preferredSeason: Number(item.season),
      targetSeason: Number(item.season),
      targetEpisode: Number(item.episode),
      targetEpisodeId: item.videoId || ""
    });
  },

  handleCalendarImageError(event) {
    const image = event.target;
    if (!image || image.tagName !== "IMG") {
      return;
    }
    const artworkTile = image.closest?.(".calendar-artwork-tile");
    if (artworkTile) {
      artworkTile.remove();
      return;
    }
    if (image.closest?.(".calendar-episode-thumb")) {
      image.style.display = "none";
    }
  },

  handleCalendarClick(event) {
    if (!this.isMounted()) {
      return;
    }
    const node = event.target?.closest?.("[data-action]");
    if (!node || !this.container?.contains(node)) {
      return;
    }
    const action = String(node.dataset.action || "");
    if (!action) {
      return;
    }
    if (action === "setCalendarView") {
      this.setCalendarView(node.dataset.viewMode);
      return;
    }
    if (action === "calendarPrevMonth") {
      this.shiftCalendarMonth(-1);
      return;
    }
    if (action === "calendarNextMonth") {
      this.shiftCalendarMonth(1);
      return;
    }
    if (action === "calendarToday") {
      this.jumpToToday();
      return;
    }
    if (action === "selectCalendarDay") {
      this.selectCalendarDay(node.dataset.calendarDate);
      return;
    }
    if (action === "jumpToNextAiring") {
      this.jumpToNextAiring(node.dataset.nextDate);
      return;
    }
    if (action === "openCalendarEpisode") {
      this.openCalendarEpisode(node.dataset.calendarKey);
    }
  },

  captureFocusKey() {
    const active = document.activeElement;
    if (!active || !this.container?.contains(active)) {
      return "";
    }
    if (active.dataset?.focusKey) {
      return active.dataset.focusKey;
    }
    if (active.dataset?.desktopRoute) {
      return `nav:${active.dataset.desktopRoute}`;
    }
    if (active.dataset?.action) {
      return `action:${active.dataset.action}`;
    }
    return "";
  },

  focusCalendarKey(key) {
    if (!key || !this.container) {
      return false;
    }
    let target = null;
    if (key.startsWith("nav:")) {
      const route = key.slice(4);
      target =
        Array.from(this.container.querySelectorAll("[data-desktop-route]")).find(
          (node) => String(node.dataset.desktopRoute || "") === route
        ) || null;
    } else {
      target =
        Array.from(this.container.querySelectorAll("[data-focus-key]")).find(
          (node) => String(node.dataset.focusKey || "") === key
        ) || null;
    }
    if (!target) {
      return false;
    }
    target.focus?.({ preventScroll: true });
    return true;
  },

  focusInitialCalendarNode() {
    if (!this.container) {
      return;
    }
    const cell = this.container.querySelector(
      `.calendar-cell[data-calendar-date="${escapeAttribute(localDateKey(this.selectedDate))}"]`
    );
    if (cell && this.viewMode === "month") {
      cell.focus?.({ preventScroll: true });
      return;
    }
    if (this.viewMode === "agenda") {
      const row = this.container.querySelector(".calendar-episode-row");
      if (row) {
        row.focus?.({ preventScroll: true });
        return;
      }
    }
    const viewButton = this.container.querySelector(
      `.calendar-view-mode[data-view-mode="${escapeAttribute(this.viewMode)}"]`
    );
    viewButton?.focus?.({ preventScroll: true });
  },

  updateCalendarUpdatingLabel() {
    const label = this.container?.querySelector(".calendar-updating");
    if (!label) {
      return;
    }
    const visible = Boolean(this.isRefreshing && (this.allDays || []).length);
    label.classList.toggle("is-visible", visible);
    label.setAttribute("aria-hidden", visible ? "false" : "true");
  },

  monthIconSvg() {
    return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zM8 11H4V6h4v5zm6 0h-4V6h4v5zm6 0h-4V6h4v5zM8 18H4v-5h4v5zm6 0h-4v-5h4v5zm6 0h-4v-5h4v5z"/></svg>`;
  },

  agendaIconSvg() {
    return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M20 13H3c-.55 0-1 .45-1 1v6c0 .55.45 1 1 1h17c.55 0 1-.45 1-1v-6c0-.55-.45-1-1-1zm0-10H3c-.55 0-1 .45-1 1v6c0 .55.45 1 1 1h17c.55 0 1-.45 1-1V4c0-.55-.45-1-1-1z"/></svg>`;
  },

  chevronSvg(direction) {
    const path =
      direction === "left"
        ? '<path fill="currentColor" d="M15.41 16.59 10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z"/>'
        : '<path fill="currentColor" d="M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z"/>';
    return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${path}</svg>`;
  },

  emptyDayIconSvg() {
    return `<svg class="calendar-empty-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M9.31 17l2.44-2.44L14.19 17l1.06-1.06-2.44-2.44 2.44-2.44L14.19 10l-2.44 2.44L9.31 10l-1.06 1.06 2.44 2.44-2.44 2.44L9.31 17zM19 3h-1V1h-2v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V8h14v11z"/></svg>`;
  },

  emptyCalendarIconSvg() {
    return `<svg class="calendar-empty-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M19 4h-1V2h-2v2H8V2H6v2H5c-1.11 0-1.99.9-1.99 2L3 20c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V10h14v10zM9 14H7v-2h2v2zm4 0h-2v-2h2v2zm4 0h-2v-2h2v2zm-8 4H7v-2h2v2zm4 0h-2v-2h2v2zm4 0h-2v-2h2v2z"/></svg>`;
  }
};
