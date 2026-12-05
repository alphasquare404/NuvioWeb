import { EncodedPacketSink } from "mediabunny";

// The pinned MP4 muxer rebuilds each sample's duration from timestamp deltas instead
// of the packet's own duration. Matroska stores timestamps on a millisecond grid, so
// a frame that does not last a whole number of milliseconds is written with the grid
// value: an AAC frame of 1024 samples at 48 kHz is 21.333 ms and becomes 21/22 ms.
// Every audio sample then declares a length the decoder never produces, and WebKit's
// MSE audio renderer plays that mismatch: audible stutter, and a slow drift in the
// picture/sound relationship. The same copy is inaudible in Chrome, which normalizes
// the timeline inside its own audio pipeline. Snap the copied audio back onto the
// codec's frame grid so the muxer writes the length the decoder actually produces.
//
// Gaps are preserved. When a packet sits more than half a frame away from the grid,
// the source really is discontinuous (missing packets, a splice, a seek), so the grid
// is re-anchored at that packet's own timestamp instead of being stretched over the
// hole. Nothing is filled in and nothing is moved by more than half a frame.
const FRAME_SAMPLES = { aac: 1024, mp3: 1152 };
const MAX_FRAME_SAMPLES = 8192;
const PROBE_PACKETS = 12;
// A delta that already equals the frame duration means this stream needs no help;
// MP4 sources with exact timestamps land here and keep their original packets.
const SAME_FRAME_TOLERANCE = 1e-6;

/**
 * Decide the codec's frame length from the observed packet spacing.
 *
 * Only codecs whose packets map one-to-one onto MP4 samples are handled. AC-3 and
 * E-AC-3 are deliberately absent: they last an exact number of milliseconds, and the
 * muxer merges their blocks into six-block samples, so touching them could only break
 * that merge.
 */
export function estimateCopiedAudioFrame({ codec, sampleRate, deltas }) {
  const base = FRAME_SAMPLES[codec];
  if (!base || !(sampleRate > 0) || !Array.isArray(deltas)) return null;
  const usable = deltas
    .filter((delta) => Number.isFinite(delta) && delta > 0)
    .sort((a, b) => a - b);
  if (usable.length < 2) return null;
  const median = usable[Math.floor(usable.length / 2)];
  const frameSamples = Math.round((median * sampleRate) / base) * base;
  if (!(frameSamples >= base) || frameSamples > MAX_FRAME_SAMPLES) return null;
  const frameDuration = frameSamples / sampleRate;
  return {
    frameSamples,
    frameDuration,
    needed: !usable.every((delta) => Math.abs(delta - frameDuration) <= SAME_FRAME_TOLERANCE)
  };
}

/**
 * Place each timestamp on a fixed frame grid anchored at the first packet.
 *
 * Returns the timestamp to write for this packet. The grid advances one frame per
 * call, so the timestamps stay monotonic even when the source jitters, and a real
 * discontinuity re-anchors the grid at the source's own value.
 */
export function createAudioGridNormalizer({ frameSamples, sampleRate }) {
  const frameDuration = frameSamples / sampleRate;
  if (!(frameDuration > 0)) return null;
  let anchor = null,
    index = 0,
    last = -Infinity;
  return function normalize(timestamp) {
    if (!Number.isFinite(timestamp)) return null;
    if (anchor === null) {
      anchor = timestamp;
      index = 0;
    } else {
      const expected = anchor + index * frameDuration;
      if (Math.abs(timestamp - expected) > frameDuration / 2) {
        anchor = timestamp;
        index = 0;
      }
    }
    let aligned = anchor + index * frameDuration;
    // A source that steps backwards must never unseat the muxer's timeline.
    if (!(aligned > last)) {
      anchor = last + frameDuration;
      index = 0;
      aligned = anchor;
    }
    index += 1;
    last = aligned;
    return aligned;
  };
}

/**
 * Probe the selected track and return its frame length when its copied timeline needs
 * snapping. Reads a bounded number of packets on its own sink, so the caller's packet
 * cursor is left untouched.
 */
export async function inspectCopiedAudioTiming({ track, codec, sampleRate, anchor = 0 }) {
  if (!track || !FRAME_SAMPLES[codec] || !(sampleRate > 0)) return null;
  const sink = new EncodedPacketSink(track);
  let packet = anchor > 0 ? await sink.getPacket(anchor) : null;
  packet ??= await sink.getFirstPacket();
  if (!packet) return null;
  const deltas = [];
  let previous = packet;
  for (let index = 0; index < PROBE_PACKETS; index += 1) {
    const next = await sink.getNextPacket(previous);
    if (!next) break;
    deltas.push(next.timestamp - previous.timestamp);
    previous = next;
  }
  return estimateCopiedAudioFrame({ codec, sampleRate, deltas });
}
