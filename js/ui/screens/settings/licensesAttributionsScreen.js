import { I18n } from "../../../i18n/index.js";
import { ScreenUtils } from "../../navigation/screen.js";
import { Router } from "../../navigation/router.js";
import { APP_IDENTITY } from "../../../core/app/appIdentity.js";

export const LICENSES_ATTRIBUTION_SECTIONS = [
  {
    title: "NuvioWeb",
    items: [["NuvioWeb", APP_IDENTITY.licenseUrl, "GNU General Public License v3.0"]]
  },
  {
    titleKey: "licenses_attributions_section_data",
    items: [
      ["tmdb", "https://www.themoviedb.org"],
      ["trakt", "https://trakt.tv"],
      ["simkl", "https://simkl.com"],
      ["premiumize", "https://www.premiumize.me"],
      ["torbox", "https://torbox.app"],
      ["mdblist", "https://mdblist.com"],
      ["introdb", "https://introdb.app/"],
      ["imdb", "https://developer.imdb.com/non-commercial-datasets/"]
    ]
  },
  {
    titleKey: "settings.sections.playback.label",
    items: [
      ["hls.js 1.5.20", "https://github.com/video-dev/hls.js", "Apache-2.0"],
      ["dash.js 4.7.4", "https://github.com/Dash-Industry-Forum/dash.js", "BSD-3-Clause"],
      ["Mediabunny 1.66.5", "https://github.com/Vanilagy/mediabunny", "MPL-2.0"],
      ["JSZip 3.10.1", "https://github.com/Stuk/jszip", "MIT OR GPL-3.0-or-later"],
      ["libbitsub 1.10.1", "https://github.com/altqx/libbitsub", "MIT"],
      ["JASSUB 2.5.39 / libass", "https://github.com/ThaUnknown/jassub", "LGPL-2.1-or-later"]
    ]
  }
];

function t(key, fallback = key) {
  return I18n.t(key, {}, { fallback });
}

function escapeHtml(value = "") {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export const LicensesAttributionsScreen = {
  async mount() {
    this.container = document.getElementById("licensesAttributions");
    ScreenUtils.show(this.container);
    this.container.innerHTML = `
      <main class="licenses-screen">
        <header><h1>${escapeHtml(t("licenses_attributions_title", "Licenses & Attribution"))}</h1><p>${escapeHtml(t("licenses_attributions_section_data", "Data & services"))}</p></header>
        <div class="licenses-list">
          ${LICENSES_ATTRIBUTION_SECTIONS.map((section) => `
            <section><h2>${escapeHtml(section.title || t(section.titleKey))}</h2>
              ${section.items.map(([id, url, license], index) => `<button class="license-row focusable" data-url="${escapeHtml(url)}" data-index="${index}"><strong>${escapeHtml(license ? id : t(`licenses_attributions_${id}_title`, id))}</strong><span>${escapeHtml(license || t(`licenses_attributions_${id}_body`, ""))}</span></button>`).join("")}
            </section>`).join("")}
        </div>
      </main>`;
    this.onClickBound = this.onClick.bind(this);
    this.onKeyDownBound = this.onKeyDown.bind(this);
    this.container.addEventListener("click", this.onClickBound);
    document.addEventListener("keydown", this.onKeyDownBound);
    ScreenUtils.setInitialFocus(this.container);
  },

  onClick(event) {
    const url = event.target.closest("[data-url]")?.dataset.url;
    if (url) window.open?.(url, "_blank");
  },

  async onKeyDown(event) {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      ScreenUtils.moveFocus(this.container, event.key === "ArrowUp" ? -1 : 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      this.container.querySelector(".focusable.focused")?.click();
    } else if (event.key === "Escape" || event.key === "Backspace") {
      event.preventDefault();
      await Router.back();
    }
  },

  cleanup() {
    this.container?.removeEventListener("click", this.onClickBound);
    document.removeEventListener("keydown", this.onKeyDownBound);
    ScreenUtils.hide(this.container);
  }
};
