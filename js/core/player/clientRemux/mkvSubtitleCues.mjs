// Optional Matroska subtitle index. No video-index lookback guesses.
export const CUE_LIMITS = Object.freeze({
  cueRecords: 65536,
  cueIndexBytes: 8 * 1024 ** 2,
  // Multilingual files can have hundreds of thousands of tiny cue elements
  // even within the index byte limit (45 subtitle tracks need ~295k).
  // Keep CPU work bounded independently of bytes and retained track records.
  cueElements: 1000000,
  cueResolvedEntries: 8192,
  // ASS signs can contain dozens of overdrawn events per second. A window of
  // several seconds of a single karaoke/sign effect routinely exceeds 512
  // events, so this is bounded by the reader's own window budget instead.
  // Dense modified ASS sign/karaoke windows can hold >13k candidates. Keep a
  // finite guard, but do not let one busy OP/ED window abort the track.
  cueWindowCandidates: 32768,
  // Matroska displays a subtitle block without BlockDuration until the next
  // block for the same track. The last block has no successor, so use a short
  // fallback instead of rejecting an otherwise readable track.
  implicitCueSeconds: 5,
  seekHeads: 4,
  // A dense ASS window has thousands of tiny subtitle blocks scattered
  // through video-sized clusters. Each separate block read is an HTTP range
  // request, which can exhaust provider rate limits long before bandwidth.
  // Group nearby block windows into a small number of larger ranges, merging
  // the smallest gaps first until the target count or byte budget is met.
  // Eight round trips is the target here; the 32 MiB budget bounds the extra
  // video data paged in to get there.
  cuePrefetchRequests: 8,
  cuePrefetchBytes: 32 * 1024 ** 2,
  cuePrefetchClusterBytes: 512,
  cuePrefetchBlockBytes: 1024,
  cueClusters: 16384
});
const C = {
  seekHead: 0x114d9b74,
  seek: 0x4dbb,
  id: 0x53ab,
  position: 0x53ac,
  cues: 0x1c53bb6b,
  point: 0xbb,
  time: 0xb3,
  positions: 0xb7,
  track: 0xf7,
  cluster: 0xf1,
  relative: 0xf0,
  duration: 0xb2,
  codecState: 0xea
};
const FIELDS = 6,
  // Only used for Cues entries without CueDuration. The block itself still
  // supplies the exact end; this bounds how far back such a position is kept
  // as a candidate before it is resolved.
  UNKNOWN_DURATION_LOOKBACK = 60,
  invalid = () => {
    throw Error("subtitle-cues-invalid");
  };
// Merge sparse cue windows into the fewest transport ranges possible without
// exceeding the byte budget. Overlapping ranges are always combined; gaps are
// then opened in ascending order because they add the least extra video data
// for each request removed.
export function coalesceCueRanges(spans, { requests = Infinity, bytes = Infinity } = {}) {
  const sorted = [];
  for (const span of spans) {
    const start = Math.max(0, Math.floor(span.start));
    const end = Math.floor(span.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    sorted.push({ start, end });
  }
  sorted.sort((a, b) => a.start - b.start || a.end - b.end);
  const groups = [];
  for (const span of sorted) {
    const last = groups[groups.length - 1];
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else groups.push({ ...span });
  }
  const base = groups.reduce((sum, group) => sum + group.end - group.start, 0);
  if (groups.length <= requests && base <= bytes) return groups;
  const gaps = [];
  for (let i = 1; i < groups.length; i++)
    gaps.push({ at: i, gap: groups[i].start - groups[i - 1].end });
  gaps.sort((a, b) => a.gap - b.gap || a.at - b.at);
  const merged = new Set();
  let count = groups.length;
  let total = base;
  for (const { at, gap } of gaps) {
    if (count <= requests || total + gap > bytes) break;
    merged.add(at);
    total += gap;
    count--;
  }
  const out = [];
  for (let i = 0; i < groups.length; i++) {
    if (i > 0 && merged.has(i)) {
      out[out.length - 1].end = Math.max(out[out.length - 1].end, groups[i].end);
      continue;
    }
    out.push({ ...groups[i] });
  }
  return out;
}
export class MkvSubtitleCues {
  constructor(reader) {
    this.reader = reader;
    this.heads = [];
    this.position = null;
    this.loaded = false;
    this.trackId = null;
    this.data = null;
    this.storage = null;
    this.records = 0;
    this.reasons = new Map();
    this.resolved = new Map();
    this.clusters = new Map();
    this.reason = null;
    this.startIndex = null;
  }
  nextTrackStart(trackId, start) {
    if (!this.data) return null;
    let starts = this.startIndex?.get(trackId);
    if (!starts) {
      starts = [];
      for (let i = 0; i < this.records; i++) {
        const n = i * FIELDS;
        if (this.data[n] === trackId) starts.push(this.data[n + 1]);
      }
      starts.sort((a, b) => a - b);
      (this.startIndex ??= new Map()).set(trackId, starts);
    }
    let low = 0,
      high = starts.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (starts[mid] <= start) low = mid + 1;
      else high = mid;
    }
    return low < starts.length ? starts[low] : null;
  }
  absolute(relative) {
    const at = this.reader.segmentStart + relative;
    if (!Number.isSafeInteger(at) || at < this.reader.segmentStart || at >= this.reader.end)
      invalid();
    return at;
  }
  async head(parent, signal) {
    const r = this.reader;
    for (let at = parent.start; at < parent.end;) {
      const e = await r.header(at, parent.end, signal);
      at = e.end;
      if (e.id !== C.seek) continue;
      let id = null,
        pos = null;
      for (let p = e.start; p < e.end;) {
        const c = await r.header(p, e.end, signal);
        p = c.end;
        if (c.id === C.id) id = await r.uint(c, signal);
        else if (c.id === C.position) pos = await r.uint(c, signal);
      }
      if (pos === null) continue;
      if (id === C.cues) this.locate(this.absolute(pos));
      else if (id === C.seekHead) {
        if (this.heads.length >= CUE_LIMITS.seekHeads) throw Error("subtitle-seekhead-budget");
        this.heads.push(this.absolute(pos));
      }
    }
  }
  locate(at) {
    if (this.position !== null && this.position !== at) invalid();
    this.position = at;
  }
  async load(signal, trackId, { timingOnly = false } = {}) {
    signal?.throwIfAborted();
    const track = this.reader.tracks.find((t) => t.id === trackId && t.supported);
    if (!track) throw Error("subtitle-track-unsupported");
    if (this.loaded && this.trackId === trackId && this.timingOnly === timingOnly) return;
    // Exactly one catalog allocation. Reuse its storage across language changes;
    // unpublished/aborted contents cannot be mistaken for a complete catalog.
    this.loaded = false;
    this.trackId = trackId;
    this.timingOnly = timingOnly;
    this.data = null;
    this.records = 0;
    this.reasons.clear();
    this.resolved.clear();
    this.reason = null;
    this.startIndex = null;
    const r = this.reader,
      priorElements = r.elements,
      priorLimit = r.elementLimit,
      started = r.stats.bytes || 0,
      headsBefore = [...this.heads],
      positionBefore = this.position;
    let attempts = 0;
    const visited = new Set();
    r.stats.subtitleCueSkippedPositions = 0;
    r.elements = 0;
    r.elementLimit = CUE_LIMITS.cueElements;
    try {
      while (this.position === null && this.heads.length) {
        const at = this.heads.shift();
        if (visited.has(at)) continue;
        visited.add(at);
        if (++attempts > CUE_LIMITS.seekHeads) throw Error("subtitle-seekhead-budget");
        const h = await r.header(at, r.end, signal);
        if (h.id !== C.seekHead || h.unknown) invalid();
        await this.head(h, signal);
      }
      if (this.position === null) {
        this.reason = "subtitle-cues-missing";
        this.loaded = true;
        return;
      }
      const parent = await r.header(this.position, r.end, signal);
      if (parent.id !== C.cues || parent.unknown) invalid();
      if (parent.end - parent.at > CUE_LIMITS.cueIndexBytes)
        throw Error("subtitle-cues-byte-budget");
      // The catalog is parsed sequentially. Reading it once avoids one small
      // request per element while staying inside the existing eight-megabyte cap.
      await r.prefetchRanges([{ start: parent.start, end: parent.end }], signal);
      const data = (this.storage ??= new Float64Array(CUE_LIMITS.cueRecords * FIELDS));
      let records = 0,
        skipped = 0;
      const reasons = new Map();
      for (let at = parent.start; at < parent.end;) {
        const e = await r.header(at, parent.end, signal);
        at = e.end;
        if (e.unknown) invalid();
        if (e.id !== C.point) continue;
        let time = null,
          positionCount = 0;
        const positions = [];
        for (let p = e.start; p < e.end;) {
          const c = await r.header(p, e.end, signal);
          p = c.end;
          if (c.unknown) invalid();
          if (c.id === C.time) {
            if (time !== null) invalid();
            time = await r.uint(c, signal);
          } else if (c.id === C.positions) {
            if (++positionCount > 128) throw Error("subtitle-cues-point-budget");
            const pos = await this.trackPosition(c, signal, trackId);
            if (pos) positions.push(pos);
            else skipped++;
          }
        }
        if (time === null) invalid();
        for (const pos of positions) {
          if (pos.cluster === undefined) invalid();
          if (!timingOnly && (pos.relative === undefined || pos.codecState)) {
            reasons.set(
              pos.track,
              pos.relative === undefined
                ? "subtitle-cue-position-missing"
                : "subtitle-cue-codec-state"
            );
            continue;
          }
          if (records >= CUE_LIMITS.cueRecords) throw Error("subtitle-cues-record-budget");
          const start = time * r.scale - track.delay;
          const end = pos.duration > 0 ? start + pos.duration * r.scale : timingOnly ? start : NaN;
          if (!Number.isFinite(start) || (Number.isFinite(end) && end < start)) invalid();
          data.set(
            [pos.track, start, end, this.absolute(pos.cluster), pos.relative ?? 0, time],
            records++ * FIELDS
          );
        }
      }
      signal?.throwIfAborted();
      this.data = records ? data : null;
      if (!records) this.storage = null;
      this.reason = records ? null : "subtitle-track-cues-missing";
      this.records = records;
      this.reasons = reasons;
      this.loaded = true;
      r.stats.subtitleCueSkippedPositions = skipped;
    } catch (error) {
      // Optional malformed/oversized catalog falls back to the proven scanner.
      // Transport and abort failures retain their meaning; never hide them.
      if (error.name === "AbortError" || !/^subtitle-/.test(error.message)) {
        this.heads = headsBefore;
        this.position = positionBefore;
        throw error;
      }
      this.reason = error.message;
      this.data = null;
      this.storage = null;
      this.records = 0;
      this.startIndex = null;
      this.loaded = true;
    } finally {
      r.stats.subtitleCueIndexReadBytes = (r.stats.bytes || 0) - started;
      r.stats.subtitleCueIndexElements = r.elements;
      r.elements = priorElements;
      r.elementLimit = priorLimit;
    }
  }
  async trackPosition(parent, signal, trackId) {
    const r = this.reader,
      pos = {},
      pending = new Map(),
      fields = new Map([
        [C.cluster, "cluster"],
        [C.relative, "relative"],
        [C.duration, "duration"],
        [C.codecState, "codecState"]
      ]);
    for (let at = parent.start; at < parent.end;) {
      const e = await r.header(at, parent.end, signal);
      at = e.end;
      if (e.unknown) invalid();
      if (e.id === C.track) {
        if (pos.track !== undefined) invalid();
        pos.track = await r.uint(e, signal);
        if (!pos.track) invalid();
        if (pos.track !== trackId) return null;
      } else {
        const key = fields.get(e.id);
        if (key) {
          if (pending.has(key)) invalid();
          pending.set(key, e);
        }
      }
    }
    if (!pos.track || !pending.has("cluster")) invalid();
    // Track may appear after the other fields. Decode those fields only after
    // selection is known; EBML field ordering is not assumed.
    for (const [key, e] of pending) pos[key] = await r.uint(e, signal);
    return pos;
  }
  availability(track) {
    if (track !== this.trackId) return "subtitle-track-cues-not-loaded";
    if (this.reasons.has(track)) return this.reasons.get(track);
    if (!this.data) return this.reason || "subtitle-cues-missing";
    return this.records ? null : "subtitle-track-cues-missing";
  }
  async timeline(track, signal) {
    await this.load(signal, track, { timingOnly: true });
    const cues = [];
    for (let i = 0; i < this.records; i++) {
      const at = i * FIELDS;
      const start = this.data[at + 1];
      const duration = this.data[at + 2] - start;
      cues.push({
        startMs: Math.max(0, Math.round(start * 1000)),
        durationMs: duration > 0 ? Math.round(duration * 1000) : null
      });
    }
    return cues;
  }
  candidates(track, from, to) {
    const selected = [];
    for (let i = 0; i < this.records; i++) {
      const n = i * FIELDS;
      const start = this.data[n + 1];
      const end = this.data[n + 2];
      // A Matroska Cues entry may omit CueDuration. Keep the position and
      // resolve the real end from the block on demand; a recent-start lookback
      // catches long effects that started before the window.
      const overlaps = Number.isFinite(end)
        ? end > from && start < to
        : start < to && start >= from - UNKNOWN_DURATION_LOOKBACK;
      if (this.data[n] === track && overlaps) {
        if (selected.length >= CUE_LIMITS.cueWindowCandidates) {
          throw Error("subtitle-window-budget");
        }
        selected.push(i);
      }
    }
    return selected;
  }
  async prefetchCandidates(indices, signal) {
    const spans = [];
    for (const index of indices) {
      if (this.resolved.has(index)) continue;
      const n = index * FIELDS;
      const clusterAt = this.data[n + 3];
      const relative = this.data[n + 4];
      if (!Number.isFinite(clusterAt) || !Number.isFinite(relative)) continue;
      if (!this.clusters.has(clusterAt)) {
        spans.push({ start: clusterAt, end: clusterAt + CUE_LIMITS.cuePrefetchClusterBytes });
      }
      const block = clusterAt + relative;
      spans.push({ start: block, end: block + CUE_LIMITS.cuePrefetchBlockBytes });
    }
    if (!spans.length) return;
    const ranges = coalesceCueRanges(spans, {
      requests: CUE_LIMITS.cuePrefetchRequests,
      bytes: CUE_LIMITS.cuePrefetchBytes
    });
    await this.reader.prefetchRanges(ranges, signal);
  }
  async resolve(index, track, signal) {
    signal?.throwIfAborted();
    if (this.resolved.has(index)) {
      const value = this.resolved.get(index);
      this.resolved.delete(index);
      this.resolved.set(index, value);
      return value;
    }
    const r = this.reader,
      n = index * FIELDS,
      [, expectedStart, expectedEnd, clusterAt, relative] = this.data.subarray(n, n + FIELDS),
      hasExpectedEnd = Number.isFinite(expectedEnd);
    let cluster = this.clusters.get(clusterAt);
    if (!cluster) {
      const header = await r.header(clusterAt, r.end, signal);
      if (header.id !== 0x1f43b675 || header.unknown) invalid();
      let timestamp = null;
      for (let at = header.start; at < header.end;) {
        const e = await r.header(at, header.end, signal);
        at = e.end;
        if (e.id === 0xe7) {
          timestamp = await r.uint(e, signal);
          break;
        }
        if (e.id === 0xa3 || e.id === 0xa0 || e.unknown) invalid();
      }
      if (timestamp === null) invalid();
      cluster = { start: header.start, end: header.end, timestamp };
      if (this.clusters.size >= CUE_LIMITS.cueClusters)
        this.clusters.delete(this.clusters.keys().next().value);
      this.clusters.set(clusterAt, cluster);
    }
    const { timestamp } = cluster;
    if (!Number.isSafeInteger(cluster.start + relative) || cluster.start + relative >= cluster.end)
      invalid();
    const e = await r.header(cluster.start + relative, cluster.end, signal);
    if (e.id !== 0xa0 && e.id !== 0xa3) invalid();
    if (e.unknown) invalid();
    let block = e,
      // A Cues duration is still authoritative when the block is a SimpleBlock
      // without its own BlockDuration. Resolve it before the block read so the
      // timing verification below can validate against it.
      duration = hasExpectedEnd ? Math.max(0, expectedEnd - expectedStart) : track.defaultDuration;
    if (e.id === 0xa0) {
      block = null;
      for (let at = e.start; at < e.end;) {
        const c = await r.header(at, e.end, signal);
        at = c.end;
        if (c.id === 0xa1) block = c;
        else if (c.id === 0x9b) duration = (await r.uint(c, signal)) * r.scale;
      }
      if (!block) invalid();
    }
    // Use the same bounded block parser as the sequential path, then verify the
    // catalog against actual track, timestamp and duration before trusting it.
    const record = await r.blockRecord(block, duration, timestamp, signal);
    let implicitEnd = false;
    if (record && record[6] === 2 && !hasExpectedEnd) {
      // No duration anywhere in the Cues or block: Matroska keeps the event on
      // screen until the next block for this track. Multiple blocks can share a
      // start time (layered signs), so the next strictly later start is used.
      record[2] =
        this.nextTrackStart(track.id, record[1]) ?? record[1] + CUE_LIMITS.implicitCueSeconds;
      record[6] = 0;
      implicitEnd = true;
    }
    if (
      !record ||
      record[0] !== track.id ||
      Math.abs(record[1] - expectedStart) > 1e-6 ||
      (hasExpectedEnd && Math.abs(record[2] - expectedEnd) > 1e-6)
    )
      throw Error("subtitle-cue-timing-mismatch");
    // Keep inferred durations out of the Cues catalog. Otherwise a later window
    // would treat the inference as an authoritative CueDuration and reject the
    // block if its own duration differs (for example an explicit zero duration).
    if (!hasExpectedEnd && !implicitEnd) this.data[n + 2] = record[2];
    if (this.resolved.size >= CUE_LIMITS.cueResolvedEntries)
      this.resolved.delete(this.resolved.keys().next().value);
    this.resolved.set(index, record);
    return record;
  }
}
