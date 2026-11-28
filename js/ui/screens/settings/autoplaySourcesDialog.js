import {
  AUTOPLAY_SOURCE_GROUPS,
  getAutoplaySourcePolicy,
  orderedAutoplaySourceIds,
  isAutoplaySourceEnabled,
  normalizeAutoplaySourcePriority,
  toggleAutoplaySource
} from "../../../core/streams/autoplaySourcePolicy.js";
import { bindListReorderDrag } from "../../components/listReorderDrag.js";

const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]
  );
const titleKeys = {
  addons: ["autoplay_group_addons", "Add-ons"],
  plugins: ["autoplay_group_plugins", "Plugins"],
  servers: ["autoplay_group_servers", "Media Servers"]
};

export function renderAutoplaySources(sources, settings, t) {
  const policy = getAutoplaySourcePolicy(settings);
  const priority = normalizeAutoplaySourcePriority(settings.streamAutoPlaySourcePriority);
  const groups = priority.length ? priority : AUTOPLAY_SOURCE_GROUPS;
  return `<p class="autoplay-source-hint">${escape(t("autoplay_source_priority_hint", {}, "Drag groups and sources to set priority. Switch groups or individual sources on or off."))}</p>
  <div class="autoplay-source-groups" data-autoplay-source-groups>${groups
    .map((group) => {
      const title = t(titleKeys[group][0], {}, titleKeys[group][1]);
      const options = [
        ...new Map(
          sources[group].map((source) => {
            const item = typeof source === "string" ? { id: source, label: source } : source;
            return [item.id, item];
          })
        ).values()
      ];
      const byId = new Map(options.map((option) => [option.id, option]));
      const ordered = orderedAutoplaySourceIds(policy, group, [...byId.keys()])
        .map((id) => byId.get(id))
        .filter(Boolean);
      return `<section class="autoplay-source-group" data-autoplay-group="${group}">
      <div class="autoplay-source-group-heading">
        <button type="button" class="autoplay-source-handle" data-autoplay-handle
          aria-label="${escape(t("autoplay_source_reorder", { group: title }, "Reorder " + title))}"
          aria-keyshortcuts="ArrowUp ArrowDown"><span class="material-icons" aria-hidden="true">drag_indicator</span></button>
        <label><input type="checkbox" data-autoplay-group-toggle ${policy.groups.includes(group) ? "checked" : ""}> <strong>${escape(title)}</strong></label>
      </div>
      <div data-autoplay-source-list>
      ${
        ordered
          .map(({ id, label, unknown }) => {
            const active = isAutoplaySourceEnabled(settings, group, id);
            return `<div class="autoplay-source-row" data-autoplay-row="${escape(id)}">
              <button type="button" class="autoplay-source-handle" data-autoplay-item-handle aria-keyshortcuts="ArrowUp ArrowDown" aria-label="${escape(t("autoplay_source_reorder", { group: label }, "Reorder " + label))}"><span class="material-icons" aria-hidden="true">drag_indicator</span></button>
              <button class="autoplay-source-switch" type="button" role="switch"
          data-autoplay-source="${escape(id)}" aria-checked="${active}"${unknown ? " disabled" : ""}>
          <span class="autoplay-source-name">${escape(label)}${unknown ? `<small>${escape(t("autoplay_addon_support_unknown", {}, "Stream support unknown"))}</small>` : ""}</span>
          <span aria-hidden="true" class="settings-toggle-pill${active ? " is-checked" : ""}"><span class="settings-toggle-thumb"></span></span>
        </button></div>`;
          })
          .join("") ||
        `<small>${escape(t("autoplay_source_group_empty", {}, "No sources connected"))}</small>`
      }
    </div></section>`;
    })
    .join("")}</div>`;
}

export function bindAutoplaySources(slot, { read, save }) {
  const container = slot.querySelector("[data-autoplay-source-groups]");
  if (!container || container.dataset.bound) return;
  container.dataset.bound = "true";
  const bindOrder = (list, handleSelector, itemSelector, key, persist) => {
    const readOrder = () =>
      [...list.querySelectorAll(itemSelector)].map((item) => item.dataset[key]);
    let savedOrder = JSON.stringify(readOrder());
    const saveOrder = () => {
      const order = readOrder();
      if (JSON.stringify(order) === savedOrder) return;
      savedOrder = JSON.stringify(order);
      persist(order);
    };
    bindListReorderDrag({
      container: list,
      handleSelector,
      itemSelector,
      scrollContainer: container,
      onDrop: saveOrder
    });
    list.addEventListener("keydown", (event) => {
      if (!event.target.matches(handleSelector) || !["ArrowUp", "ArrowDown"].includes(event.key))
        return;
      event.preventDefault();
      event.stopPropagation();
      const row = event.target.closest(itemSelector);
      const previous = event.key === "ArrowUp";
      const neighbor = previous ? row.previousElementSibling : row.nextElementSibling;
      if (!neighbor) return;
      if (previous) neighbor.before(row);
      else neighbor.after(row);
      event.target.focus();
      saveOrder();
    });
  };
  bindOrder(
    container,
    "[data-autoplay-handle]",
    "[data-autoplay-group]",
    "autoplayGroup",
    (order) => save({ streamAutoPlaySourcePriority: order })
  );
  for (const list of container.querySelectorAll("[data-autoplay-source-list]")) {
    const group = list.closest("[data-autoplay-group]").dataset.autoplayGroup;
    bindOrder(
      list,
      "[data-autoplay-item-handle]",
      "[data-autoplay-row]",
      "autoplayRow",
      (order) => {
        const policy = getAutoplaySourcePolicy(read());
        const unseen = policy.order[group].filter((id) => !order.includes(id));
        save({
          streamAutoPlaySourcePolicy: {
            ...policy,
            order: { ...policy.order, [group]: [...order, ...unseen] }
          }
        });
      }
    );
  }
  container.addEventListener("change", (event) => {
    if (!event.target.matches("[data-autoplay-group-toggle]")) return;
    const group = event.target.closest("[data-autoplay-group]").dataset.autoplayGroup;
    const policy = getAutoplaySourcePolicy(read());
    const groups = new Set(policy.groups);
    if (event.target.checked) groups.add(group);
    else groups.delete(group);
    save({ streamAutoPlaySourcePolicy: { ...policy, groups: [...groups] } });
  });
  container.addEventListener("click", (event) => {
    const toggle = event.target.closest("[data-autoplay-source]");
    if (!toggle) return;
    const row = toggle.closest("[data-autoplay-group]");
    const group = row.dataset.autoplayGroup;
    const buttons = [...row.querySelectorAll("[data-autoplay-source]:enabled")];
    const settings = read();
    const changed = toggleAutoplaySource(
      settings,
      group,
      toggle.dataset.autoplaySource,
      buttons.map((button) => button.dataset.autoplaySource)
    );
    save(changed);
    for (const button of buttons) {
      const active = isAutoplaySourceEnabled(
        { ...settings, ...changed },
        group,
        button.dataset.autoplaySource
      );
      button.setAttribute("aria-checked", String(active));
      button.querySelector(".settings-toggle-pill").classList.toggle("is-checked", active);
    }
  });
}
