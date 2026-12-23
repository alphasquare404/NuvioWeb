/**
 * Focus without scrolling the page. NuvioWeb already relies on `preventScroll`
 * in its dialog code; this helper keeps that behaviour in one place for the
 * rating panel and stars.
 */
export function focusWithoutScroll(element, options = {}) {
  if (!element || typeof element.focus !== "function") {
    return undefined;
  }
  try {
    return element.focus({ preventScroll: true, ...options });
  } catch (_) {
    try {
      return element.focus();
    } catch (_) {
      return undefined;
    }
  }
}
