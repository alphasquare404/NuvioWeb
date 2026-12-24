import JASSUB from "jassub";

function assetUrl(path) {
  return new URL(path, import.meta.url).href;
}

/**
 * Owns one libass renderer for a player screen. Script and font swaps are
 * serialized so a rolling subtitle window never races an in-flight draw or a
 * half-applied track.
 */
export class AssSubtitleRenderer {
  constructor({ canvas, videoWidth = 0, videoHeight = 0 } = {}) {
    this.canvas = canvas;
    this.videoWidth = Number(videoWidth) || 0;
    this.videoHeight = Number(videoHeight) || 0;
    this.instance = null;
    this.appliedContent = "";
    this.latestContent = null;
    this.latestFonts = [];
    this.updatePromise = null;
    this.destroyed = false;
  }

  get hasContent() {
    return Boolean(this.instance && this.appliedContent);
  }

  createInstance(content) {
    if (!this.canvas || typeof this.canvas.transferControlToOffscreen !== "function") {
      throw Error("ass-renderer-canvas-unavailable");
    }
    const width = Math.max(1, Math.round(this.videoWidth || 1920));
    const height = Math.max(1, Math.round(this.videoHeight || 1080));
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    return new JASSUB({
      canvas: this.canvas,
      subContent: content,
      workerUrl: assetUrl("worker.js"),
      wasmUrl: assetUrl("wasm/jassub-worker.wasm"),
      modernWasmUrl: assetUrl("wasm/jassub-worker-modern.wasm"),
      wasmWorkerUrl: assetUrl("wasm/jassub-worker.js"),
      modernWasmWorkerUrl: assetUrl("wasm/jassub-worker-modern.js"),
      availableFonts: {
        "liberation sans": assetUrl("default.woff2")
      },
      defaultFont: "liberation sans",
      queryFonts: "local",
      debug: false
    });
  }

  async addFonts(fonts) {
    if (!fonts.length || !this.instance) return;
    try {
      await this.instance.renderer.addFonts(fonts);
    } catch {
      // An invalid or unsupported embedded font must not hide the subtitle;
      // libass can still draw with its fallback family.
    }
  }

  async flush() {
    if (this.updatePromise) return this.updatePromise;
    this.updatePromise = (async () => {
      while (!this.destroyed && this.latestContent) {
        const content = this.latestContent;
        const fonts = this.latestFonts.splice(0);
        if (content === this.appliedContent) {
          if (!fonts.length) break;
          await this.addFonts(fonts);
          continue;
        }
        if (!this.instance) {
          const instance = this.createInstance(content);
          this.instance = instance;
          await instance.ready;
          this.appliedContent = content;
          await this.addFonts(fonts);
        } else {
          await this.addFonts(fonts);
          await this.instance.renderer.freeTrack();
          await this.instance.renderer.setTrack(content);
          this.appliedContent = content;
        }
      }
    })().finally(() => {
      this.updatePromise = null;
      if (!this.destroyed && this.latestContent && this.latestContent !== this.appliedContent) {
        void this.flush().catch(() => {});
      }
    });
    return this.updatePromise;
  }

  show({ content, fonts = [] } = {}) {
    if (this.destroyed) return Promise.reject(Error("ass-renderer-destroyed"));
    this.latestContent = content ? String(content) : null;
    if (Array.isArray(fonts) && fonts.length) this.latestFonts.push(...fonts);
    return this.flush();
  }

  async renderAt(mediaTime, { width = 0, height = 0 } = {}) {
    if (this.destroyed || !this.hasContent) return;
    const currentWidth = Math.max(1, Math.round(width || this.videoWidth || 1920));
    const currentHeight = Math.max(1, Math.round(height || this.videoHeight || 1080));
    await this.instance.manualRender({
      expectedDisplayTime: typeof performance !== "undefined" ? performance.now() : Date.now(),
      width: currentWidth,
      height: currentHeight,
      mediaTime: Math.max(0, Number(mediaTime) || 0)
    });
  }

  async destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.latestContent = null;
    await this.updatePromise?.catch(() => {});
    const instance = this.instance;
    this.instance = null;
    await instance?.destroy?.().catch(() => {});
  }
}
