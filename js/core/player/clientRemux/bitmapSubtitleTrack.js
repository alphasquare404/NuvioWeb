// Bitmap (PGS) subtitle support shared by the remux reader, the subtitle worker
// and the player overlay. VobSub needs an external idx palette, so only PGS can
// be rebuilt from Matroska blocks alone.
export const BITMAP_SUBTITLE_MAX_BYTES = 24 * 1024 * 1024;
export const BITMAP_SPAN_MERGE_GAP_BYTES = 64 * 1024;

export function isBitmapSubtitleCodec(codec) {
  const text = String(codec || "")
    .trim()
    .toUpperCase();
  return text === "S_HDMV/PGS" || text === "S_VOBSUB" || text === "S_DVDSUB";
}

export function bitmapSubtitleFormat(codec) {
  const text = String(codec || "")
    .trim()
    .toUpperCase();
  return text === "S_HDMV/PGS" ? "pgs" : null;
}

/**
 * Blocks of one Matroska subtitle track are small and close together, so the
 * reader merges their file offsets into a few larger spans before fetching.
 */
export function mergeBitmapBlockSpans(parts, maxGap = BITMAP_SPAN_MERGE_GAP_BYTES) {
  const spans = [];
  for (const part of Array.isArray(parts) ? parts : []) {
    const start = Number(part?.offset);
    const size = Number(part?.size);
    if (!Number.isFinite(start) || !Number.isFinite(size) || size <= 0) {
      continue;
    }
    const end = start + size;
    const last = spans[spans.length - 1];
    if (last && start >= last.start && start - last.end <= maxGap) {
      last.end = Math.max(last.end, end);
      last.parts.push({ offset: start, size });
      continue;
    }
    spans.push({ start, end, parts: [{ offset: start, size }] });
  }
  return spans;
}

/**
 * Content rectangle of a `contain` video inside its element; PGS coordinates
 * (for example 1920x1080) map onto that rectangle, not onto the element.
 */
export function bitmapSubtitleLayout({
  screenWidth,
  screenHeight,
  videoWidth,
  videoHeight,
  elementWidth,
  elementHeight
}) {
  const sw = Number(screenWidth) || 0;
  const sh = Number(screenHeight) || 0;
  const vw = Number(videoWidth) || sw;
  const vh = Number(videoHeight) || sh;
  const ew = Number(elementWidth) || 0;
  const eh = Number(elementHeight) || 0;
  if (!sw || !sh || !ew || !eh) {
    return null;
  }
  const videoScale = Math.min(ew / vw, eh / vh);
  const width = vw * videoScale;
  const height = vh * videoScale;
  return {
    left: (ew - width) / 2,
    top: (eh - height) / 2,
    width,
    height,
    scaleX: width / sw,
    scaleY: height / sh
  };
}

/** Draw decoded PGS compositions (RGBA bitmaps) onto the overlay canvas. */
export function drawBitmapSubtitleFrame(canvas, frame, layout, scratch) {
  const context = canvas?.getContext?.("2d");
  if (!context || !canvas) {
    return false;
  }
  const pixelRatio = Math.max(1, Math.min(3, Number(globalThis.devicePixelRatio) || 1));
  const width = Math.max(1, Math.round((canvas.clientWidth || 0) * pixelRatio));
  const height = Math.max(1, Math.round((canvas.clientHeight || 0) * pixelRatio));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, width, height);
  const compositions = Array.isArray(frame?.compositions) ? frame.compositions : [];
  if (!layout || !compositions.length || !scratch) {
    return false;
  }
  const scratchContext = scratch.getContext?.("2d");
  if (!scratchContext) {
    return false;
  }
  let drawn = false;
  for (const composition of compositions) {
    const cw = Math.max(1, Math.round(Number(composition?.width) || 0));
    const ch = Math.max(1, Math.round(Number(composition?.height) || 0));
    if (!composition?.rgba || !cw || !ch) {
      continue;
    }
    if (scratch.width !== cw) scratch.width = cw;
    if (scratch.height !== ch) scratch.height = ch;
    scratchContext.putImageData(new ImageData(composition.rgba, cw, ch), 0, 0);
    context.drawImage(
      scratch,
      (layout.left + Number(composition.x || 0) * layout.scaleX) * pixelRatio,
      (layout.top + Number(composition.y || 0) * layout.scaleY) * pixelRatio,
      cw * layout.scaleX * pixelRatio,
      ch * layout.scaleY * pixelRatio
    );
    drawn = true;
  }
  return drawn;
}
