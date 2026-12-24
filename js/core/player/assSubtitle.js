// SSA/ASS keeps its presentation in the script itself: styles, per-line
// overrides, positioning, karaoke timing and animated transforms all live in
// the text. Flattening those packets to plain cues destroys the subtitle, so
// the embedded reader keeps the packet intact and libass (through JASSUB)
// draws it instead.

const ASS_EVENT_FORMAT =
  "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text";

const ASS_SUBTITLE_CODEC = /^S_TEXT\/(?:ASS|SSA)$/i;

export function isAssSubtitleCodec(codec) {
  return ASS_SUBTITLE_CODEC.test(String(codec || "").trim());
}

export function isAssSubtitleContent(content) {
  const value = String(content || "").replace(/^\uFEFF/, "");
  return /^\s*\[(?:Script Info|V4\+? Styles)\]/m.test(value) && /^\s*Dialogue\s*:/m.test(value);
}

export function isSubtitleFontAttachment(file = {}) {
  const name = String(file?.name || "")
    .trim()
    .toLowerCase();
  const mime = String(file?.mime || file?.mimeType || "")
    .trim()
    .toLowerCase();
  return /\.(?:ttf|otf|woff2?)$/.test(name) || /(?:font|truetype|opentype)/.test(mime);
}

function toFiniteSeconds(value) {
  const seconds = Number(value);
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
}

/** ASS timestamps have centisecond precision and a single-digit hour field. */
export function formatAssTimestamp(value) {
  const centiseconds = Math.round(toFiniteSeconds(value) * 100);
  const hours = Math.floor(centiseconds / 360000);
  const minutes = Math.floor((centiseconds % 360000) / 6000);
  const seconds = Math.floor((centiseconds % 6000) / 100);
  const fraction = centiseconds % 100;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(fraction).padStart(2, "0")}`;
}

/**
 * Matroska's S_TEXT/ASS packet fields are:
 * ReadOrder, Layer, Style, Name, MarginL, MarginR, MarginV, Effect, Text.
 * ASS Dialogue fields insert Start/End after Layer; the rest map directly.
 */
export function parseMkvAssDialogue(raw) {
  const fields = String(raw ?? "").split(",");
  if (fields.length < 9) {
    throw Error("subtitle-ass-dialogue-invalid");
  }
  return {
    readOrder: fields[0],
    layer: fields[1],
    style: fields[2],
    name: fields[3],
    marginL: fields[4],
    marginR: fields[5],
    marginV: fields[6],
    effect: fields[7],
    text: fields.slice(8).join(",")
  };
}

export function buildAssDialogue({ start, end, raw, ...fields } = {}) {
  const startSeconds = toFiniteSeconds(start);
  const endSeconds = Math.max(startSeconds + 0.01, toFiniteSeconds(end));
  const fallback = raw == null ? null : parseMkvAssDialogue(raw);
  const source = fallback ? { ...fallback, ...fields } : fields;
  const layer = String(source.layer || "0");
  const values = [
    layer,
    formatAssTimestamp(startSeconds),
    formatAssTimestamp(endSeconds),
    String(source.style || "Default"),
    String(source.name || ""),
    String(source.marginL || "0"),
    String(source.marginR || "0"),
    String(source.marginV || "0"),
    String(source.effect || ""),
    String(source.text ?? "")
  ];
  return `Dialogue: ${values.join(",")}`;
}

function normalizedHeaderLines(header) {
  const lines = String(header || "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines;
}

function eventSectionBounds(lines) {
  const start = lines.findIndex((line) => /^\s*\[Events\]\s*$/i.test(line));
  if (start < 0) return null;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^\s*\[[^\]]+\]\s*$/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return { start, end };
}

/**
 * A Matroska ASS codec header has the script metadata and the [Events] Format
 * line but no dialogue. Rebuild a complete script from that header and the
 * current window's events; any dialogue already in the header is discarded so
 * a rolling window never shows the same line twice.
 */
export function buildAssScript(header, events = []) {
  const dialogue = events
    .map((event) => (typeof event === "string" ? event : buildAssDialogue(event)))
    .map((line) => String(line || "").trim())
    .filter(Boolean);
  const lines = normalizedHeaderLines(header);
  const bounds = eventSectionBounds(lines);
  const before = bounds ? lines.slice(0, bounds.start) : lines.slice();
  const after = bounds ? lines.slice(bounds.end) : [];
  let formatLine = bounds
    ? lines.slice(bounds.start + 1, bounds.end).find((line) => /^\s*Format\s*:/i.test(line))
    : null;

  while (before.length && !before[before.length - 1].trim()) before.pop();
  while (after.length && !after[0].trim()) after.shift();
  if (!formatLine) formatLine = ASS_EVENT_FORMAT;

  const output = [...before];
  if (output.length) output.push("");
  output.push("[Events]", formatLine);
  if (dialogue.length) output.push(...dialogue);
  if (after.length) output.push("", ...after);
  return `${output.join("\n")}\n`;
}

export function buildAssScriptFromMkvEvents(header, cues = []) {
  const events = [];
  for (const cue of cues) {
    if (!cue) continue;
    try {
      events.push(
        buildAssDialogue({
          start: cue.start,
          end: cue.end,
          raw: cue.ass ?? cue.text
        })
      );
    } catch {
      // One malformed packet must not take down the rest of the subtitle track.
    }
  }
  return buildAssScript(header, events);
}
