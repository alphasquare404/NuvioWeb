const URL_PATTERN = /[a-z][a-z0-9+.-]*:\/\/[^\s)]+/gi;
const LONG_TOKEN = /[A-Za-z0-9_-]{24,}/g;

function cleanCharacters(text, limit) {
  let result = "";
  for (let at = 0; at < text.length && result.length < limit; at++) {
    const code = text.charCodeAt(at);
    result += code >= 0x20 && code !== 0x7f ? text[at] : " ";
  }
  return result;
}

function clean(value, limit) {
  return cleanCharacters(
    String(value ?? "")
      .replace(URL_PATTERN, "[url]")
      .replace(LONG_TOKEN, "[redacted]"),
    limit
  );
}

function cleanFrame(line, limit) {
  const text = String(line ?? "").replace(URL_PATTERN, (raw) => {
    const suffix = /(?::\d+){1,2}$/.exec(raw)?.[0] ?? "";
    const bare = (suffix ? raw.slice(0, -suffix.length) : raw).split(/[?#]/)[0];
    return (bare.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, "") || "[url]") + suffix;
  });
  return cleanCharacters(text.replace(LONG_TOKEN, "[redacted]"), limit);
}

function stackFrames(error) {
  return String(error?.stack || "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("at ") || /@.+:\d+:\d+/.test(line))
    .slice(0, 3)
    .map((line) => cleanFrame(line, 180));
}

// RangeError messages from platform/encoder code are often the only clue left
// after the caught error name. Keep only a bounded, sanitized message and a few
// stack frames so a failure can be diagnosed without logging source URLs.
export function rangeErrorDetail(error, origin = "main") {
  const name = String(error?.workerErrorName || error?.name || "");
  if (name !== "RangeError") return undefined;
  const message = clean(error?.message, 180);
  const frames = stackFrames(error);
  return {
    origin,
    ...(message && message !== name ? { message } : {}),
    ...(frames.length ? { frames } : {})
  };
}
