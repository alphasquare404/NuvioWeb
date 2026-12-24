/* global __NUVIO_JASSUB_ASSET_ID__ */
// The libass runtime is shipped as its own ES module so its worker and WASM
// URLs keep resolving relative to that module. The app bundle only knows how
// to reach it, which keeps JASSUB's import.meta and the multi-megabyte WASM
// payload out of the startup IIFE.
const JASSUB_ASSET_ID =
  typeof __NUVIO_JASSUB_ASSET_ID__ === "undefined" ? "dev" : __NUVIO_JASSUB_ASSET_ID__;

export function supportsAssSubtitleRendering() {
  return (
    typeof window !== "undefined" &&
    typeof document !== "undefined" &&
    typeof Worker === "function" &&
    typeof OffscreenCanvas === "function" &&
    typeof HTMLCanvasElement !== "undefined" &&
    typeof HTMLCanvasElement.prototype.transferControlToOffscreen === "function"
  );
}

export function jassubAssetBase() {
  return new URL(`./assets/libs/jassub/${JASSUB_ASSET_ID}/`, document.baseURI);
}

export async function createAssSubtitleRenderer(options = {}) {
  const module = await import(new URL("ass-subtitle-renderer.js", jassubAssetBase()).href);
  return new module.AssSubtitleRenderer(options);
}
