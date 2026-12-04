import { readFile } from "node:fs/promises";
import path from "node:path";

function applyPinnedRules(source, rules, subject) {
  for (const [before, after] of rules) {
    if (source.split(before).length !== 2)
      throw Error(
        `Pinned MediaBunny ${subject} policy no longer matches; review the dependency before building.`
      );
    source = source.replace(before, after);
  }
  return source;
}

// Scoped to the remux worker, never an on-disk edit of node_modules. We do not
// export attachment artwork/fonts and plain-text subtitles use their own reader.
// The pinned demuxer otherwise requests an entire Attachments element at once.
export function omitRemuxAttachments(source) {
  const rules = [
    ["id === EBMLId.Tags || id === EBMLId.Attachments", "id === EBMLId.Tags"],
    [
      "seekEntry.id === EBMLId.Attachments && !segment.attachmentsSeen",
      "false /* remux omits font/artwork attachment payloads */"
    ]
  ];
  return applyPinnedRules(source, rules, "attachment");
}

// MPEG-TS carries ISO 639 language per elementary PID in the program map.
// HLS media playlists may have no separate manifest entry for these tracks.
function preserveMpegTsTrackLanguages(source) {
  const rules = [
    [
      "let hasDtsDescriptor = false;",
      "let hasDtsDescriptor = false;\n                        let languageCode = UNDETERMINED_LANGUAGE;"
    ],
    [
      "if (descriptorTag === 0x6a) {",
      `if (descriptorTag === 0x0a && languageCode === UNDETERMINED_LANGUAGE
                                && descriptorLength >= 4 && descriptorLength % 4 === 0
                                && descriptorEndPos <= esInfoEndPos
                                && descriptorEndPos <= sectionEndPos - BITS_IN_CRC_32) {
                                while (bitstream.pos < descriptorEndPos && languageCode === UNDETERMINED_LANGUAGE) {
                                    const code = String.fromCharCode(
                                        bitstream.readAlignedByte(), bitstream.readAlignedByte(), bitstream.readAlignedByte()
                                    ).toLowerCase();
                                    bitstream.skipBits(8); // ISO 639 audio type
                                    if (/^[a-z]{3}$/.test(code)) languageCode = code;
                                }
                            }
                            else if (descriptorTag === 0x6a) {`
    ],
    [
      "pid: elementaryPid,\n                                streamType,",
      "pid: elementaryPid,\n                                streamType,\n                                languageCode,"
    ],
    [
      "getLanguageCode() {\n        return UNDETERMINED_LANGUAGE;\n    }",
      "getLanguageCode() {\n        return this.elementaryStream.languageCode;\n    }"
    ]
  ];
  return applyPinnedRules(source, rules, "MPEG-TS language");
}

function exposeHlsSourceDefault(source) {
  // MediaBunny uses disposition.default for AUTOSELECT. The UI needs DEFAULT separately.
  return applyPinnedRules(
    source,
    [
      [
        "primary: this.internalTrack.default,",
        "primary: this.internalTrack.default,\n            sourceDefault: this.internalTrack.default,"
      ]
    ],
    "HLS source default"
  );
}

export function remuxLibraryPolicy({ onModifiedSource } = {}) {
  return {
    name: "mediabunny-demuxer-policy",
    setup(build) {
      build.onLoad({ filter: /(?:matroska|mpeg-ts|hls)-demuxer\.js$/ }, async ({ path: file }) => {
        if (!file.replaceAll("\\", "/").includes("/node_modules/mediabunny/")) return;
        const packageFile = path.resolve(path.dirname(file), "../../../../package.json");
        if (JSON.parse(await readFile(packageFile, "utf8")).version !== "1.66.5")
          throw Error("Review MediaBunny demuxer policy for this version.");
        const source = await readFile(file, "utf8");
        if (path.basename(file) === "mpeg-ts-demuxer.js")
          return { contents: preserveMpegTsTrackLanguages(source), loader: "js" };
        if (path.basename(file) === "hls-demuxer.js")
          return { contents: exposeHlsSourceDefault(source), loader: "js" };
        const contents = omitRemuxAttachments(source);
        await onModifiedSource?.(contents);
        return { contents, loader: "js" };
      });
    }
  };
}
