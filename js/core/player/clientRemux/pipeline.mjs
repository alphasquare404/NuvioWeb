import {
  Input,
  ALL_FORMATS,
  BlobSource,
  CustomSource,
  Output,
  Mp4OutputFormat,
  StreamTarget,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  EncodedAudioPacketSource,
  EncodedPacket
} from "mediabunny";
import { readRange } from "./range.mjs";
import { openAdaptiveInput } from "./adaptiveInput.mjs";
import { transcodeInput } from "./transcodePipeline.mjs";
import { createSourceReader, LIBRARY_CACHE_BYTES } from "./sourceReader.mjs";
import { MAX_MEDIA_FRAGMENT_BYTES } from "./bufferBudget.mjs";
import { createAudioGridNormalizer, inspectCopiedAudioTiming } from "./audioTiming.mjs";
import {
  readVideoTrackTiming,
  readVideoFragmentTiming,
  MAX_RANDOM_ACCESS_POINTS
} from "./fragmentTiming.mjs";
import {
  createWebmOutput,
  outputMime,
  readWebmCluster,
  webmAudioCodecs,
  webmVideoCodecs
} from "./webmOutput.mjs";

// Separate component budgets, not a cap on total browser or decoder memory.
// The muxer closes fragments at keyframes; a 1s minimum does not bound GOP size.
export const MAX_PENDING_PACKET_BYTES = MAX_MEDIA_FRAGMENT_BYTES;

// Pinned non-chunked StreamTarget writes complete top-level ISO BMFF boxes.
// Count only encoded mdat payload, never moov/moof headers, and retain no bytes.
export function mediaPayloadBytes(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0,
    total = 0;
  while (at < bytes.length) {
    if (bytes.length - at < 8) throw Error("output-box-invalid");
    let size = view.getUint32(at),
      header = 8;
    if (size === 1) {
      if (bytes.length - at < 16) throw Error("output-box-invalid");
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    }
    if (!Number.isSafeInteger(size) || size < header || size > bytes.length - at)
      throw Error("output-box-invalid");
    if (view.getUint32(at + 4) === 0x6d646174) total += size - header;
    at += size;
  }
  return total;
}

export async function remux({
  url,
  sourceFile = null,
  start = 0,
  audioIndex = 0,
  expectedAudio = null,
  transcode = false,
  signal,
  stats = {},
  write,
  writeOutput,
  beforePacket,
  supportsOutput = async () => true,
  beforeEncode,
  metadata,
  fetcher = fetch,
  adaptiveKind,
  requestHeaders,
  onAdaptiveRequest,
  cacheRead,
  allowDurationScan = false
}) {
  const started = performance.now(),
    stamp = (name) => {
      stats[name] = Math.round(performance.now() - started);
    };
  stats.packetBudgetBytes = MAX_PENDING_PACKET_BYTES;
  stats.outputWriteBudgetBytes = MAX_MEDIA_FRAGMENT_BYTES;
  stats.pipelinePhase = "source-open";
  const localSource = Boolean(sourceFile) || /^blob:/i.test(String(url || ""));
  if (!adaptiveKind && !localSource && !stats.size)
    await readRange(url, 0, 1, signal, stats, fetcher);
  let input;
  if (adaptiveKind) {
    input = await openAdaptiveInput({
      url,
      kind: adaptiveKind,
      headers: requestHeaders,
      signal,
      stats,
      fetcher,
      onHttpEvent: onAdaptiveRequest
    });
  } else if (localSource) {
    // An offline copy is already local. A BlobSource reads it by range without
    // asking a worker fetch to honor an HTTP Range header, which Safari ignores
    // for blob: URLs, and without copying the whole file into memory.
    const blob = sourceFile || (await (await fetch(url, { signal })).blob());
    stats.size = blob.size;
    input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  } else {
    input = new Input({
      formats: ALL_FORMATS,
      source: new CustomSource({
        getSize: () => stats.size,
        read: createSourceReader({ url, signal, stats, fetcher, cacheRead }),
        maxCacheSize: LIBRARY_CACHE_BYTES,
        prefetchProfile: "none"
      })
    });
  }
  let output;
  try {
    if (adaptiveKind && (await (await input.getPrimaryVideoTrack())?.isLive()))
      throw Error("adaptive-hls-live-unsupported");
    if (transcode)
      return await transcodeInput({
        input,
        start,
        audioIndex,
        signal,
        stats,
        metadata,
        write,
        writeOutput,
        supportsOutput,
        beforeEncode,
        audioOnly: transcode === "audio",
        allowDurationScan
      });
    stats.pipelinePhase = "track-discovery";
    const video = await input.getPrimaryVideoTrack();
    const audioTracks = await input.getAudioTracks();
    stats.audioTrackCount = audioTracks.length;
    if (audioTracks.length > 32) throw Error("audio-track-limit");
    if (
      !Number.isInteger(audioIndex) ||
      audioIndex < 0 ||
      (audioTracks.length ? audioIndex >= audioTracks.length : audioIndex !== 0)
    )
      throw Error("audio-track-unavailable");
    const audio = audioTracks[audioIndex];
    stats.pipelinePhase = "codec-check";
    const [videoCodec, audioCodec] = await Promise.all([video?.getCodec(), audio?.getCodec()]);
    stats.video = videoCodec || null;
    stats.audio = audioCodec || null;
    const format = new Mp4OutputFormat({ fastStart: "fragmented" });
    if (
      !videoCodec ||
      !(
        format.getSupportedVideoCodecs().includes(videoCodec) ||
        webmVideoCodecs.includes(videoCodec)
      )
    )
      throw Error("client-output-video-codec-unsupported");
    if (
      audio &&
      (!audioCodec ||
        !(
          format.getSupportedAudioCodecs().includes(audioCodec) ||
          webmAudioCodecs.includes(audioCodec)
        ))
    )
      throw Error("client-output-audio-codec-unsupported");
    const vc = await video.getDecoderConfig(),
      ac = audio ? await audio.getDecoderConfig() : null;
    const videoParameter = await video.getCodecParameterString();
    const copyMimeTypes = (codec, codecString) => {
      if (!videoParameter || (codec && !codecString)) return [];
      return [
        ...(format.getSupportedVideoCodecs().includes(videoCodec) &&
        (!codec || format.getSupportedAudioCodecs().includes(codec))
          ? [outputMime("fmp4", "video", videoParameter, codecString)]
          : []),
        ...(webmVideoCodecs.includes(videoCodec) && (!codec || webmAudioCodecs.includes(codec))
          ? [outputMime("webm", "video", videoParameter, codecString)]
          : [])
      ];
    };
    if (
      expectedAudio?.index === audioIndex &&
      (expectedAudio.count !== audioTracks.length ||
        (expectedAudio.codec && expectedAudio.codec !== audioCodec) ||
        (expectedAudio.channels && expectedAudio.channels !== ac?.numberOfChannels) ||
        (expectedAudio.sampleRate && expectedAudio.sampleRate !== ac?.sampleRate))
    )
      throw Error("audio-probe-mismatch");
    const availableAudio = await Promise.all(
      audioTracks.map(async (track, index) => {
        let codec = null,
          config = null,
          codecString = "";
        try {
          codec = track === audio ? audioCodec : await track.getCodec();
          config = track === audio ? ac : await track.getDecoderConfig();
          codecString = await track.getCodecParameterString();
        } catch {
          /* An unreadable alternative must not block the selected track. */
        }
        const mimes = codec && config ? copyMimeTypes(codec, codecString) : [];
        const [name, language, disposition] = await Promise.all([
          track.getName().catch(() => null),
          track.getLanguageCode().catch(() => "und"),
          track.getDisposition().catch(() => null)
        ]);
        return {
          id: String(track.id),
          index,
          label: String(name || (language !== "und" && language) || "Audio " + (index + 1)).slice(
            0,
            256
          ),
          language,
          codec,
          disposition,
          channels: config?.numberOfChannels || 0,
          sampleRate: config?.sampleRate || 0,
          mime: mimes[0] || "",
          mimes,
          supported: mimes.length > 0
        };
      })
    );
    const mimes = audio ? availableAudio[audioIndex].mimes : copyMimeTypes(null, null);
    let mime;
    for (const candidate of mimes) {
      if (await supportsOutput({ mime: candidate })) {
        mime = candidate;
        break;
      }
    }
    if (!mime) throw Error("output-codecs-unsupported");
    const webm = mime.startsWith("video/webm;");
    let duration = await input.getDurationFromMetadata();
    if (!(duration > 0) && allowDurationScan) duration = await input.computeDuration();
    if (!(duration > 0) || !Number.isFinite(duration)) throw Error("duration-unavailable");
    if (start >= duration) throw Error("seek-outside-duration");
    stamp("tracksReadyMs");
    stats.pipelinePhase = "key-packets";
    const vs = new EncodedPacketSink(video),
      as = audio ? new EncodedPacketSink(audio) : null;
    let vp = (await vs.getKeyPacket(start)) || (await vs.getFirstKeyPacket());
    if (!vp) throw Error("video-keyframe-unavailable");
    // Keep the selected audio's preroll with the video random-access start.
    // The renderer still seeks to the requested source time; no timestamps shift.
    const audioAnchor = Math.max(0, vp.timestamp);
    let ap = !as
      ? null
      : audioAnchor === 0
        ? await as.getFirstPacket()
        : (await as.getPacket(audioAnchor)) || (await as.getFirstPacket());
    stamp("keyPacketsReadyMs");
    // Copied audio is written by a muxer that derives every sample duration from the
    // timestamp deltas. MKV stores those on a millisecond grid, so a frame that is not
    // a whole number of milliseconds is written at the grid value (AAC 48 kHz: 21/22 ms
    // for a 21.333 ms frame). Snap the copy back onto the codec's frame grid so the
    // muxer writes the length the decoder really produces; WebKit's audio renderer
    // hears the mismatch as stutter and a slow drift. Gaps re-anchor, never fill.
    const copiedAudioTiming = audio
      ? await inspectCopiedAudioTiming({
          track: audio,
          codec: audioCodec,
          sampleRate: ac?.sampleRate,
          anchor: audioAnchor
        })
      : null;
    const normalizeAudioTimestamp =
      copiedAudioTiming?.needed === true
        ? createAudioGridNormalizer({
            frameSamples: copiedAudioTiming.frameSamples,
            sampleRate: ac.sampleRate
          })
        : null;
    if (normalizeAudioTimestamp) {
      stats.copiedAudioFrameSamples = copiedAudioTiming.frameSamples;
      stats.copiedAudioTimingNormalized = true;
    }
    const audioPacketFor = (packet) => {
      if (!normalizeAudioTimestamp) return { packet, timestamp: packet.timestamp };
      const timestamp = normalizeAudioTimestamp(packet.timestamp);
      if (timestamp === null) return { packet, timestamp: packet.timestamp };
      return {
        packet: new EncodedPacket(
          packet.data,
          packet.type,
          timestamp,
          copiedAudioTiming.frameDuration,
          packet.sequenceNumber,
          packet.byteLength,
          packet.sideData
        ),
        timestamp
      };
    };
    let apTiming = ap ? audioPacketFor(ap) : null;
    stats.pipelinePhase = "output-metadata";
    await metadata({
      audioIndex,
      audioTracks: availableAudio,
      sourceContainer: (await input.getFormat()).name,
      sourceSizeBytes: stats.size,
      duration,
      start: vp.timestamp,
      requested: start,
      mime,
      video: videoCodec,
      audio: audioCodec || null,
      channels: ac?.numberOfChannels,
      sampleRate: ac?.sampleRate,
      firstAudioTimestamp: ap?.timestamp
    });
    stamp("metadataAckMs");
    const vout = new EncodedVideoPacketSource(videoCodec),
      aout = audio ? new EncodedAudioPacketSource(audioCodec) : null;
    let pendingBytes = 0,
      outputPosition = 0,
      outputDrained = Promise.resolve(),
      videoTiming,
      pendingRaps = [],
      pendingClusterPayload = 0;
    const noteFragment = (timing, timestamp) => {
      pendingRaps.push(...timing.randomAccessPoints);
      stats.videoReorderGuardSeconds = Math.max(
        stats.videoReorderGuardSeconds || 0,
        timing.reorderGuardSeconds
      );
      if (pendingRaps.length > MAX_RANDOM_ACCESS_POINTS) throw Error("output-timing-invalid");
      if (stats.lastFragmentTimestamp !== undefined)
        stats.maxFragmentInterval = Math.max(
          stats.maxFragmentInterval || 0,
          timestamp - stats.lastFragmentTimestamp
        );
      stats.lastFragmentTimestamp = timestamp;
      stats.fragmentCount = (stats.fragmentCount || 0) + 1;
    };
    output = new Output({
      format: webm
        ? createWebmOutput((data, _position, timestamp) => {
            const timing = readWebmCluster(data, timestamp, 1);
            pendingClusterPayload += timing.payloadBytes;
            noteFragment(timing, timestamp);
          })
        : new Mp4OutputFormat({
            fastStart: "fragmented",
            minimumFragmentDuration: 1,
            onMoov(data) {
              videoTiming = readVideoTrackTiming(data);
            },
            onMoof(data, _position, timestamp) {
              const timing = readVideoFragmentTiming(data, videoTiming);
              noteFragment(timing, timestamp);
            }
          }),
      target: new StreamTarget(
        new WritableStream({
          async write(chunk) {
            if (signal.aborted) throw Error("cancelled");
            if (chunk.position !== outputPosition) throw Error("non-sequential-output");
            if (chunk.data.length > MAX_MEDIA_FRAGMENT_BYTES)
              throw Error("output-write-exceeds-buffer-budget");
            stats.muxedBytes = chunk.position + chunk.data.length;
            pendingBytes -= webm ? pendingClusterPayload : mediaPayloadBytes(chunk.data);
            pendingClusterPayload = 0;
            if (pendingBytes < 0) throw Error("packet-accounting-invalid");
            stats.pendingPacketBytes = pendingBytes;
            // A flushed payload now belongs to output staging. Do not accumulate
            // another GOP while OPFS/MSE is waiting for acknowledgement.
            let drained;
            outputDrained = new Promise((resolve) => (drained = resolve));
            const randomAccessPoints = pendingRaps;
            pendingRaps = [];
            try {
              const firstMedia = outputPosition > 0 && stats.firstMediaReadyMs === undefined;
              if (firstMedia) {
                stamp("firstMediaReadyMs");
                stats.firstMediaInputBytes = stats.bytes;
                stats.firstMediaRequests = stats.requests;
              }
              // Split disk writes and transfers; muxer allocations are measured separately.
              stats.maxOutputWrite = Math.max(stats.maxOutputWrite || 0, chunk.data.length);
              if (writeOutput && !webm) {
                await writeOutput(chunk.data, {
                  position: chunk.position,
                  randomAccessPoints,
                  randomAccessGuardSeconds: stats.videoReorderGuardSeconds || 0
                });
              } else {
                for (let i = 0; i < chunk.data.length; i += 256 * 1024) {
                  await write(chunk.data.subarray(i, i + 256 * 1024), {
                    writeBytes: chunk.data.length,
                    first: i === 0,
                    last: i + 256 * 1024 >= chunk.data.length,
                    randomAccessPoints: i === 0 ? randomAccessPoints : undefined,
                    randomAccessGuardSeconds:
                      i === 0 ? stats.videoReorderGuardSeconds || 0 : undefined
                  });
                }
              }
              outputPosition += chunk.data.length;
              stats.outputBytes = outputPosition;
              if (firstMedia) stamp("firstMediaWrittenMs");
            } finally {
              drained();
            }
          }
        })
      )
    });
    output.addVideoTrack(vout);
    if (aout) output.addAudioTrack(aout);
    stats.pipelinePhase = "mux-output";
    await output.start();
    let firstV = true,
      firstA = true;
    while (vp || ap) {
      await outputDrained;
      await beforePacket?.();
      if (signal.aborted) throw Error("cancelled");
      const isV = !!vp && (!apTiming || vp.timestamp <= apTiming.timestamp);
      const packet = isV ? vp : apTiming.packet;
      pendingBytes += packet.byteLength;
      stats.pendingPacketBytes = pendingBytes;
      stats.maxPendingPackets = Math.max(stats.maxPendingPackets || 0, pendingBytes);
      if (pendingBytes > MAX_PENDING_PACKET_BYTES) throw Error("fragment-packet-budget");
      stats.packets = (stats.packets || 0) + 1;
      stats.inputPacketBytes = (stats.inputPacketBytes || 0) + packet.byteLength;
      if (isV) {
        await vout.add(packet, firstV ? { decoderConfig: vc } : undefined);
        firstV = false;
        vp = await vs.getNextPacket(vp);
        if (!vp) vout.close();
      } else {
        await aout.add(packet, firstA ? { decoderConfig: ac } : undefined);
        firstA = false;
        ap = await as.getNextPacket(ap);
        apTiming = ap ? audioPacketFor(ap) : null;
        if (!ap) aout.close();
      }
    }
    await output.finalize();
    return stats;
  } catch (e) {
    await output?.cancel().catch(() => {});
    throw e;
  } finally {
    input.dispose();
  }
}
