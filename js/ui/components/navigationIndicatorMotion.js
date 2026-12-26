export const NAVIGATION_INDICATOR_CAPTURE_TTL_MS = 5000;

const PAGE_ROUTE_TO_NAV_ROUTE = new Map([
  ["home", "home"],
  ["search", "search"],
  ["library", "library"],
  ["settings", "settings"],
  ["settingsSection", "settings"]
]);

export function navigationIndicatorRouteForPage(routeName) {
  return PAGE_ROUTE_TO_NAV_ROUTE.get(String(routeName || "")) || "";
}

export function isFloatingNavigationPlacement(placement) {
  return placement === "top" || placement === "bottom";
}

export function canAnimateNavigationIndicator({
  previous,
  activeRoute,
  placement,
  now = Date.now(),
  reducedMotion = false
} = {}) {
  if (!previous || !previous.rect || reducedMotion) return false;
  if (!isFloatingNavigationPlacement(previous.placement)) return false;
  if (!isFloatingNavigationPlacement(placement)) return false;
  if (!previous.targetRoute || previous.targetRoute !== String(activeRoute || "")) return false;
  if (!previous.route || previous.route === previous.targetRoute) return false;
  if (!Number.isFinite(previous.at) || !Number.isFinite(now)) return false;
  const age = now - previous.at;
  return age >= 0 && age <= NAVIGATION_INDICATOR_CAPTURE_TTL_MS;
}

export function navigationIndicatorOffset(previousRect, activeRect) {
  if (!previousRect || !activeRect) return null;
  return {
    x: Number(previousRect.left || 0) - Number(activeRect.left || 0),
    y: Number(previousRect.top || 0) - Number(activeRect.top || 0),
    width: Number(previousRect.width || 0),
    height: Number(previousRect.height || 0)
  };
}
