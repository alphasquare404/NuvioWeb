import {
  ALL_FORMATS,
  BlobSource,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  StreamTarget
} from "mediabunny";
import { remux } from "./pipeline.mjs";
import {
  offlineAudioCodecName,
  offlineContainerName,
  offlineDeviceSupportsOutput,
  offlineVideoCodecName
} from "./conversionFormat.mjs";

const DOWNLOADS_DIRECTORY = "nuvio-downloads";

function post(message) {
  self.postMessage(message);
}

async function probeSourceFile(sourceFile) {
  if (!(sourceFile instanceof Blob)) throw new Error("source-file-unavailable");
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(sourceFile) });
  try {
    const format = await input.getFormat();
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error("video-track-unavailable");
    const audioTracks = await input.getAudioTracks();
    const audioStreams = [];
    for (let index = 0; index < Math.min(audioTracks.length, 8); index += 1) {
      const track = audioTracks[index];
      const codec = await track.getCodec().catch(() => "");
      const channels = await track.getNumberOfChannels().catch(() => 0);
      audioStreams.push({
        index,
        codec: offlineAudioCodecName(codec),
        channels: Number(channels) || 0
      });
    }
    const videoCodec = await video.getCodec().catch(() => "");
    const audioCodec = await audioTracks[0]?.getCodec().catch(() => "");
    const audioChannels = await audioTracks[0]?.getNumberOfChannels().catch(() => 0);
    return {
      formatMimeType: format.mimeType,
      container: offlineContainerName(format.mimeType),
      videoCodec: offlineVideoCodecName(videoCodec),
      audioCodec: offlineAudioCodecName(audioCodec),
      audioChannels: Number(audioChannels) || 0,
      hasAudio: audioTracks.length > 0,
      audioStreams
    };
  } finally {
    input.dispose?.();
  }
}

async function createOutputFile(fileName) {
  if (!fileName) throw new Error("output-file-unavailable");
  const root = await navigator.storage.getDirectory();
  const downloads = await root.getDirectoryHandle(DOWNLOADS_DIRECTORY, { create: true });
  const handle = await downloads.getFileHandle(fileName, { create: true });
  return {
    directory: downloads,
    handle,
    writable: await handle.createWritable()
  };
}

async function removeOutputFile(directory, fileName) {
  if (!directory || !fileName) return;
  try {
    await directory.removeEntry(fileName);
  } catch {}
}

// The streaming pipeline above emits fragmented MP4 for MSE. A saved file must
// be a regular MP4 with complete sample tables; Safari and Chrome will not open
// a standalone fragmented file reliably. Copying the already-encoded tracks into
// a finalized container is cheap relative to encoding and keeps the expensive
// remux/transcode path unchanged.
async function finalizeMp4File(intermediateFile, finalOutput) {
  let input = null;
  try {
    input = new Input({ formats: ALL_FORMATS, source: new BlobSource(intermediateFile) });
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: false }),
      target: new StreamTarget(
        new WritableStream({
          async write(chunk) {
            // The muxer patches box sizes (and writes moov at the end) using
            // absolute positions; a plain sequential write would corrupt it.
            await finalOutput.writable.write({
              type: "write",
              data: chunk.data,
              position: chunk.position
            });
          }
        })
      )
    });
    const conversion = await Conversion.init({
      input,
      output,
      showWarnings: false
    });
    if (
      !conversion.isValid ||
      conversion.discardedTracks.length > 0 ||
      !conversion.utilizedTracks.some((track) => track.type === "video")
    ) {
      await output.cancel().catch(() => {});
      throw new Error("final-mp4-tracks-unsupported");
    }
    await conversion.execute();
  } finally {
    input?.dispose();
  }
}

async function convertSourceFile({
  sourceFile,
  outputFileName,
  method = "transcode",
  capabilities = {}
} = {}) {
  if (!(sourceFile instanceof Blob)) throw new Error("source-file-unavailable");
  const transcode =
    method === "transcode" ? "video" : method === "audio-transcode" ? "audio" : false;
  const profile = method === "transcode" ? "h264-aac" : "device";
  const intermediateFileName = `${outputFileName}.fragment.mp4`;
  let intermediate = null;
  let output = null;
  let metadataInfo = null;
  try {
    intermediate = await createOutputFile(intermediateFileName);
    await remux({
      url: "",
      sourceFile,
      start: 0,
      audioIndex: 0,
      transcode,
      signal: new AbortController().signal,
      metadata: async (info) => {
        metadataInfo = info;
      },
      supportsOutput: async ({ mime = "" } = {}) =>
        offlineDeviceSupportsOutput({ mime, capabilities, profile }),
      writeOutput: async (data) => {
        await intermediate.writable.write(data);
      },
      allowDurationScan: true,
      stats: {}
    });
    await intermediate.writable.close();
    const intermediateFile = await intermediate.handle.getFile();
    output = await createOutputFile(outputFileName);
    await finalizeMp4File(intermediateFile, output);
    await output.writable.close();
    const file = await output.handle.getFile();
    if (!(file.size > 0)) throw new Error("converted-file-empty");
    await removeOutputFile(intermediate.directory, intermediateFileName);
    return {
      outputSize: file.size,
      mime: "video/mp4",
      video: metadataInfo?.video || null,
      audio: metadataInfo?.audio || null
    };
  } catch (error) {
    if (intermediate) {
      await intermediate.writable.abort().catch(() => {});
    }
    if (output) {
      await output.writable.abort().catch(() => {});
    }
    await removeOutputFile(intermediate?.directory, intermediateFileName).catch(() => {});
    await removeOutputFile(output?.directory, outputFileName).catch(() => {});
    throw error;
  }
}

self.onmessage = async (event) => {
  const message = event.data || {};
  const id = message.id;
  if (message.type === "probe") {
    try {
      const facts = await probeSourceFile(message.sourceFile);
      post({ type: "probed", id, ok: true, facts });
    } catch (error) {
      post({
        type: "probed",
        id,
        ok: false,
        error: String(error?.message || error || "probe-failed")
      });
    }
    return;
  }
  if (message.type === "convert") {
    try {
      const result = await convertSourceFile(message);
      post({ type: "converted", id, ok: true, ...result });
    } catch (error) {
      post({
        type: "converted",
        id,
        ok: false,
        error: String(error?.message || error || "conversion-failed")
      });
    }
  }
};
