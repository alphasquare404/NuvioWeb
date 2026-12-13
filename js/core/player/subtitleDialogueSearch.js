const RESULT_LIMIT = 60;
const MAX_CUE_GAP = 1.5;

function normalize(text, offsets) {
  let value = "";
  let start = 0;
  for (const character of text) {
    const end = start + character.length;
    const folded = character.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "");
    for (const part of folded) {
      if (part === "'" || part === "’") continue;
      const word = /[\p{L}\p{N}]/u.test(part);
      if (!word && (!value || value.endsWith(" "))) continue;
      value += word ? part : " ";
      for (let index = 0; offsets && index < (word ? part.length : 1); index += 1) {
        offsets.push([start, end]);
      }
    }
    start = end;
  }
  return value.trimEnd();
}

export function indexSubtitleDialogue(cues) {
  return Array.from(cues || [])
    .map((cue) => {
      const text = String(cue.text || "")
        .replace(/<[^>]*>/g, "")
        .replace(/\s+/g, " ")
        .trim();
      const offsets = [];
      return {
        start: cue.startTime ?? cue.start,
        end: cue.endTime ?? cue.end,
        text,
        offsets,
        normalized: normalize(text, offsets)
      };
    })
    .filter((cue) => cue.normalized && Number.isFinite(cue.start) && Number.isFinite(cue.end))
    .sort((left, right) => left.start - right.start);
}

export function searchSubtitleDialogue(index, query, limit = RESULT_LIMIT) {
  const needle = normalize(String(query || ""));
  if (!needle) return [];
  const matches = [];
  const append = (cue, next, at) => {
    const boundary = cue.normalized.length;
    const last = at + needle.length - 1;
    const end = next
      ? cue.text.length + 1 + next.offsets[last - boundary - 1][1]
      : cue.offsets[last][1];
    matches.push({
      start: cue.start,
      text: next ? cue.text + " " + next.text : cue.text,
      matchStart: cue.offsets[at][0],
      matchEnd: end
    });
  };
  for (let position = 0; position < index.length && matches.length < limit; position += 1) {
    const cue = index[position];
    const at = cue.normalized.indexOf(needle);
    if (at >= 0) {
      append(cue, null, at);
      continue;
    }
    const next = index[position + 1];
    if (!next || next.start - cue.end > MAX_CUE_GAP) continue;
    const across = (cue.normalized + " " + next.normalized).indexOf(needle);
    if (
      across >= 0 &&
      across < cue.normalized.length &&
      across + needle.length > cue.normalized.length + 1
    ) {
      append(cue, next, across);
    }
  }
  return matches;
}
