// SDH text filter: removes sound descriptions, speaker labels and music cues
// that hearing-impaired subtitles carry, while keeping the markup around the
// dialogue (VTT tags, ASS override tags) intact.
const squareBrackets = /\[[^\]]*\][ \t]*/g;
const chevrons = /[<>]{2,}[ \t]*/g;
const parentheses =
  /(?:\((?=[A-Za-z0-9 '#.,"\\\-\r\n]*\))(?![0-9]*\))[^)]*\)|（(?=[A-Za-z0-9 '#.,"\\\-\r\n]*）)(?![0-9]*）)[^）]*）)[ \t]*/g;
const speakerLabel = /^([ \t]*-[ \t]*)?([A-Za-z0-9 ()'#.,]+|\[[^\]\r\n]*\]):(?=\s|$)[ \t]*/gm;
const vttTag = /^<\/?(?:b|i|u|c|v|lang|ruby|rt)(?:[ .][^>]*)?>/i;

export function isSdhSpeakerLabel(label, textFollows) {
  if (label.startsWith("[")) return true;
  if (!/[A-Za-z]/.test(label)) return false;
  if (!/[a-z]/.test(label)) return true;
  if (!textFollows) return false;
  const words = label.trim().split(/[ \t]+/);
  return words.length <= 3 && words.every((word) => !/^[a-z]/.test(word));
}

/**
 * Removes SDH text from one cue's content. Chars are mapped back to the source
 * so markup that is not part of the text (VTT tags, ASS override blocks) stays.
 */
function stripCueText(source, { ass = false } = {}) {
  const text = String(source ?? "").replace(/\r\n?/g, "\n");
  if (!text.trim()) {
    return text;
  }
  const characters = [];
  const spans = [];
  const markup = [];
  let drawing = false;
  for (let index = 0; index < text.length;) {
    if (ass && text[index] === "{") {
      const block = /^\{[^}]*\}/.exec(text.slice(index));
      if (block) {
        const modes = [...block[0].matchAll(/\\p(\d+)/g)];
        if (modes.length) {
          drawing = Number(modes[modes.length - 1][1]) > 0;
        }
        markup.push([index, block[0].length]);
        index += block[0].length;
        continue;
      }
    }
    if (!ass && text[index] === "<") {
      const tag = vttTag.exec(text.slice(index));
      if (tag) {
        markup.push([index, tag[0].length]);
        index += tag[0].length;
        continue;
      }
    }
    if (ass && drawing) {
      index += 1;
      continue;
    }
    if (ass && text[index] === "\\" && /[Nnh]/.test(text[index + 1] || "")) {
      characters.push(text[index + 1] === "h" ? " " : "\n");
      spans.push([index, 2]);
      index += 2;
      continue;
    }
    characters.push(text[index]);
    spans.push([index, 1]);
    index += 1;
  }
  const keep = new Uint8Array(characters.length).fill(1);
  const removeMatches = (regex, preserve = () => 0) => {
    let plain = "";
    for (let index = 0; index < characters.length; index += 1) {
      plain += keep[index] ? characters[index] : " ";
    }
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(plain))) {
      const prefix = preserve(match, plain);
      if (prefix != null) {
        for (let index = match.index + prefix; index < match.index + match[0].length; index += 1) {
          keep[index] = 0;
        }
      }
    }
  };
  removeMatches(chevrons);
  removeMatches(speakerLabel, (match, plain) => {
    const follows =
      plain
        .slice(match.index + match[0].length)
        .split("\n")[0]
        .trim().length > 0;
    return isSdhSpeakerLabel(match[2], follows) ? (match[1] || "").length : null;
  });
  removeMatches(squareBrackets);
  removeMatches(parentheses);

  const keepMask = new Uint8Array(text.length);
  markup.forEach(([start, length]) => keepMask.fill(1, start, start + length));
  for (let index = 0; index < characters.length; index += 1) {
    if (!keep[index]) {
      continue;
    }
    const [start, length] = spans[index];
    keepMask.fill(1, start, start + length);
  }
  let result = "";
  for (let index = 0; index < text.length; index += 1) {
    if (keepMask[index]) {
      result += text[index];
    }
  }
  // Removed descriptions can leave empty lines; drop them.
  result = result
    .split("\n")
    .filter(
      (line) =>
        line
          .replace(/\{[^}]*\}/g, "")
          .replace(/<[^>]*>/g, "")
          .trim().length > 0
    )
    .join("\n");
  return result.trim() ? result : "";
}

export function stripSubtitleSdh(input, { ass = false } = {}) {
  const source = String(input ?? "").replace(/\r\n?/g, "\n");
  if (!source.trim()) {
    return source;
  }
  if (!ass) {
    return stripCueText(source, { ass: false });
  }
  let inEvents = false;
  let fields = null;
  return source
    .split("\n")
    .map((line) => {
      const section = /^\s*\[([^\]]+)\]/.exec(line);
      if (section) {
        inEvents = section[1].toLowerCase() === "events";
        fields = null;
        return line;
      }
      if (!inEvents) {
        return line;
      }
      const format = /^\s*Format\s*:\s*(.*)/i.exec(line);
      if (format) {
        fields = format[1]
          .trim()
          .toLowerCase()
          .split(",")
          .map((field) => field.trim());
        return line;
      }
      const dialogue = /^(\s*Dialogue\s*:\s*)(.*?)(\r?)$/i.exec(line);
      if (!dialogue) {
        return line;
      }
      const eventFields = fields || [
        "layer",
        "start",
        "end",
        "style",
        "name",
        "marginl",
        "marginr",
        "marginv",
        "effect",
        "text"
      ];
      const textIndex = eventFields.indexOf("text");
      if (textIndex < 0 || textIndex !== eventFields.length - 1) {
        return line;
      }
      let start = 0;
      for (let field = 0; field < textIndex; field += 1) {
        const comma = dialogue[2].indexOf(",", start);
        if (comma < 0) {
          return line;
        }
        start = comma + 1;
      }
      const filtered = stripCueText(dialogue[2].slice(start), { ass: true });
      if (!filtered.trim()) {
        return "";
      }
      return dialogue[1] + dialogue[2].slice(0, start) + filtered + dialogue[3];
    })
    .join("\n");
}
