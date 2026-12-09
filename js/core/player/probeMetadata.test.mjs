import assert from "node:assert/strict";
import test from "node:test";
import { normalizeProbe } from "./probeMetadata.js";

const streams = [
  { codec_type: "video", codec_name: "h264" },
  { codec_type: "audio", codec_name: "aac" }
];

test("chapters survive normalization, sorted and bounded", () => {
  const result = normalizeProbe({
    streams,
    format: { format_name: "matroska,webm", duration: "1400" },
    chapters: [
      { start_time: "1300.000000", end_time: "1380.000000", tags: { title: "Ending" } },
      { start_time: "0.000000", end_time: "30.000000", tags: { title: "Opening" } },
      { start_time: "30.000000", end_time: "60.000000", tags: { title: "  " } }
    ]
  });
  assert.deepEqual(result.chapters, [
    { startTime: 0, endTime: 30, title: "Opening" },
    { startTime: 30, endTime: 60 },
    { startTime: 1300, endTime: 1380, title: "Ending" }
  ]);
});

test("a chapter with no usable span is not shown, but the file still reports none", () => {
  const result = normalizeProbe({
    streams,
    format: { format_name: "mp4" },
    chapters: [
      { start_time: "5", end_time: "5" },
      { start_time: "10", end_time: "9" },
      { start_time: "-1", end_time: "10" },
      { start_time: "nope", end_time: "10" }
    ]
  });
  assert.deepEqual(result.chapters, []);
});

test("a probe without chapters reports an empty list, not a missing key", () => {
  const result = normalizeProbe({ streams, format: { format_name: "matroska,webm" } });
  assert.deepEqual(result.chapters, []);
});
