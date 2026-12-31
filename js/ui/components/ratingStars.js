// Compact, directly interactive stars for the mobile episode context menu.
// Five stars cover 1-10; tapping the left half of a star selects its odd
// value and the right half its even value. Tapping the currently selected
// value again clears the rating.
import { I18n } from "../../i18n/index.js";

const STAR_COUNT = 5;
const STAR_MAX = 10;
const STAR_PATH =
  "M11.11 3.79Q12 2 12.89 3.79L14.41 6.88Q14.94 7.95 16.13 8.13L19.53 8.62Q21.51 8.91 20.08 10.31L17.61 12.71Q16.76 13.55 16.96 14.73L17.54 18.12Q17.88 20.09 16.11 19.16L13.06 17.56Q12 17 10.94 17.56L7.89 19.16Q6.12 20.09 6.46 18.12L7.04 14.73Q7.24 13.55 6.39 12.71L3.92 10.31Q2.49 8.91 4.47 8.62L7.87 8.13Q9.06 7.95 9.59 6.88Z";

function t(key, params = {}, fallback = key) {
  return I18n.t(key, params, { fallback });
}

function formatRating(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  return Number.isInteger(number) ? String(number) : number.toFixed(1);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function starSvg(className) {
  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${STAR_PATH}" fill="currentColor"/></svg>`;
}

export function createRatingStars({
  value = 0,
  onSelect = () => {},
  showHeading = true,
  toggleSelection = true
} = {}) {
  let currentValue = Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
  let busy = false;

  const root = el("div", "rating-menu");
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", t("rating_your_rating", {}, "Your rating"));

  const head = el("div", "rating-menu-head");
  head.appendChild(el("span", "rating-menu-title", t("rating_your_rating", {}, "Your rating")));
  const valueEl = el("span", "rating-menu-value");
  head.appendChild(valueEl);
  if (showHeading) root.appendChild(head);

  const stars = el("div", "rating-stars rating-stars-compact");
  stars.setAttribute("role", "slider");
  stars.setAttribute("aria-valuemin", "0");
  stars.setAttribute("aria-valuemax", String(STAR_MAX));
  stars.tabIndex = 0;
  const fills = [];
  for (let index = 0; index < STAR_COUNT; index += 1) {
    const star = el("span", "rating-star");
    star.dataset.index = String(index);
    star.innerHTML = `${starSvg("rating-star-empty")}<span class="rating-star-fill">${starSvg("rating-star-filled")}</span>`;
    stars.appendChild(star);
    fills.push(star);
  }
  root.appendChild(stars);

  const statusEl = el("div", "rating-menu-status");
  statusEl.setAttribute("role", "status");
  statusEl.setAttribute("aria-live", "polite");
  root.appendChild(statusEl);

  function render() {
    const rounded = Math.round(currentValue);
    valueEl.textContent = currentValue > 0 ? `${formatRating(currentValue)}/${STAR_MAX}` : "";
    stars.setAttribute("aria-valuenow", String(rounded));
    stars.setAttribute(
      "aria-valuetext",
      currentValue > 0
        ? t("rating_value", [formatRating(currentValue)], `${formatRating(currentValue)} out of 10`)
        : t("rating_rate", {}, "Rate")
    );
    fills.forEach((star, index) => {
      const fraction = Math.min(1, Math.max(0, currentValue / 2 - index));
      star.style.setProperty("--rating-fill", `${fraction * 100}%`);
    });
    stars.classList.toggle("is-busy", busy);
    stars.setAttribute("aria-disabled", busy ? "true" : "false");
  }

  function choose(nextValue) {
    if (busy) return;
    const next = nextValue == null ? null : Math.min(STAR_MAX, Math.max(1, Math.round(nextValue)));
    const nextNumber = next == null ? 0 : next;
    const removes = toggleSelection && currentValue > 0 && nextNumber === Math.round(currentValue);
    void onSelect(removes ? null : next);
  }

  for (const star of fills) {
    star.addEventListener("click", (event) => {
      if (busy) return;
      const index = Number(star.dataset.index || 0);
      const rect = star.getBoundingClientRect?.();
      const x = rect && rect.width > 0 ? event.clientX - rect.left : rect?.width || 0;
      const leftHalf = rect && rect.width > 0 ? x < rect.width / 2 : false;
      choose(index * 2 + (leftHalf ? 1 : 2));
    });
  }

  stars.addEventListener("keydown", (event) => {
    if (busy) return;
    const key = String(event.key || "");
    if (key === "ArrowRight" || key === "ArrowUp") {
      event.preventDefault();
      choose(currentValue <= 0 ? 1 : currentValue + 1);
    } else if (key === "ArrowLeft" || key === "ArrowDown") {
      event.preventDefault();
      choose(Math.max(1, currentValue - 1));
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      choose(currentValue <= 0 ? 1 : currentValue);
    }
  });

  render();

  return {
    element: root,
    setValue(nextValue) {
      const number = Number(nextValue);
      currentValue = Number.isFinite(number) && number > 0 ? number : 0;
      render();
    },
    setBusy(nextBusy) {
      busy = Boolean(nextBusy);
      render();
    },
    setStatus(message = "", isError = false) {
      statusEl.textContent = String(message || "");
      statusEl.classList.toggle("is-error", Boolean(isError));
    }
  };
}
