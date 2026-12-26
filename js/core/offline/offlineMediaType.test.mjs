import test from "node:test";
import assert from "node:assert/strict";
import {
  detectMediaMimeTypeFromBytes,
  mediaExtensionForMimeType,
  mediaMimeTypeFromName,
  resolveMediaMimeType
} from "./offlineMediaType.js";

function bytes(parts) {
  return Uint8Array.from(parts.flat());
}

function ascii(value) {
  return Array.from(Buffer.from(value, "ascii"));
}

test("a filename extension is used only when no usable declared type exists", () => {
  assert.equal(mediaMimeTypeFromName("The Wire.1080p.mkv"), "video/x-matroska");
  assert.equal(resolveMediaMimeType({ filename: "The Wire.1080p.mkv" }), "video/x-matroska");
  assert.equal(
    resolveMediaMimeType({ mimeType: "application/octet-stream", filename: "clip.mkv" }),
    "video/x-matroska"
  );
});

test("a declared video type still wins over a disagreeing filename", () => {
  assert.equal(
    resolveMediaMimeType({ mimeType: "video/mp4", filename: "release.mkv" }),
    "video/mp4"
  );
});

test("add-on aliases and URLs are recognized instead of defaulting to MP4", () => {
  assert.equal(resolveMediaMimeType({ sourceType: "mkv" }), "video/x-matroska");
  assert.equal(
    resolveMediaMimeType({ url: "https://cdn.example/stream/file.mkv?token=1" }),
    "video/x-matroska"
  );
  assert.equal(resolveMediaMimeType({}), "");
});

test("container signatures identify MP4, QuickTime, Matroska, WebM, AVI, Ogg, FLV and MPEG-TS", () => {
  assert.equal(
    detectMediaMimeTypeFromBytes(bytes([[0, 0, 0, 0x18], ascii("ftypisom")])),
    "video/mp4"
  );
  assert.equal(
    detectMediaMimeTypeFromBytes(bytes([[0, 0, 0, 0x14], ascii("ftypqt  ")])),
    "video/quicktime"
  );
  assert.equal(
    detectMediaMimeTypeFromBytes(bytes([[0x1a, 0x45, 0xdf, 0xa3], ascii("matroska")])),
    "video/x-matroska"
  );
  assert.equal(
    detectMediaMimeTypeFromBytes(bytes([[0x1a, 0x45, 0xdf, 0xa3], ascii("webm")])),
    "video/webm"
  );
  assert.equal(
    detectMediaMimeTypeFromBytes(bytes([ascii("RIFF"), [0, 0, 0, 0], ascii("AVI ")])),
    "video/x-msvideo"
  );
  assert.equal(detectMediaMimeTypeFromBytes(bytes([ascii("OggS")])), "video/ogg");
  assert.equal(detectMediaMimeTypeFromBytes(bytes([ascii("FLV")])), "video/x-flv");
  const ts = new Uint8Array(189);
  ts[0] = 0x47;
  ts[188] = 0x47;
  assert.equal(detectMediaMimeTypeFromBytes(ts), "video/mp2t");
});

test("bytes beat an earlier wrong label after the download completes", () => {
  const mkvBytes = bytes([[0x1a, 0x45, 0xdf, 0xa3], ascii("matroska")]);
  assert.equal(detectMediaMimeTypeFromBytes(mkvBytes), "video/x-matroska");
  assert.equal(mediaExtensionForMimeType("video/x-matroska"), "mkv");
  assert.equal(mediaExtensionForMimeType("video/mp4"), "mp4");
});
