import { inheritAttributes, stringToMpdXml, toM3u8, toPlaylists } from "mpd-parser";

function httpMediaUrl(entry, base) {
  const url = new URL(entry.resolvedUri || entry.uri, base);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password)
    throw Error("adaptive-resource-url-invalid");
  return url.href;
}

function byteRange(value) {
  if (!value) return "";
  if (
    !Number.isSafeInteger(value.length) ||
    value.length <= 0 ||
    !Number.isSafeInteger(value.offset) ||
    value.offset < 0
  )
    throw Error("adaptive-dash-range-invalid");
  return `${value.length}@${value.offset}`;
}

function mediaPlaylist(playlist, base) {
  if (
    playlist?.sidx ||
    !playlist?.segments?.length ||
    playlist.contentProtection ||
    playlist.attributes?.contentProtection
  )
    throw Error("adaptive-dash-representation-unsupported");
  const maximum = playlist.segments.reduce(
    (duration, item) => Math.max(duration, item.duration),
    0
  );
  if (!Number.isFinite(maximum) || maximum <= 0) throw Error("adaptive-dash-duration-invalid");
  const lines = [
    "#EXTM3U",
    "#EXT-X-VERSION:7",
    "#EXT-X-PLAYLIST-TYPE:VOD",
    `#EXT-X-TARGETDURATION:${Math.ceil(maximum)}`
  ];
  let previousMap = "";
  for (const segment of playlist.segments) {
    const duration = Number(segment.duration);
    if (!segment.map || !Number.isFinite(duration) || duration <= 0 || segment.key)
      throw Error("adaptive-dash-segment-unsupported");
    const initRange = byteRange(segment.map.byterange);
    const map = `#EXT-X-MAP:URI="${httpMediaUrl(segment.map, base)}"${initRange ? `,BYTERANGE="${initRange}"` : ""}`;
    if (segment.discontinuity) lines.push("#EXT-X-DISCONTINUITY");
    if (map !== previousMap || segment.discontinuity) lines.push(map);
    previousMap = map;
    lines.push(`#EXTINF:${duration},`);
    const range = byteRange(segment.byterange);
    if (range) lines.push(`#EXT-X-BYTERANGE:${range}`);
    lines.push(httpMediaUrl(segment, base));
  }
  return lines.concat("#EXT-X-ENDLIST", "").join("\n");
}

function quoted(value) {
  return String(value ?? "")
    .replace(/["\r\n]/g, " ")
    .trim();
}

function topRepresentation(playlists = []) {
  return playlists
    .filter(
      (playlist) =>
        playlist.segments?.length &&
        !playlist.sidx &&
        !playlist.contentProtection &&
        !playlist.attributes?.contentProtection &&
        playlist.segments[0].map?.uri &&
        !/^(?:vp8|vp9|vp09|opus|vorbis)\b/i.test(playlist.attributes?.CODECS || "")
    )
    .sort((a, b) => Number(b.attributes?.BANDWIDTH || 0) - Number(a.attributes?.BANDWIDTH || 0))[0];
}

export async function openDashPlaylist(url, fetchResource, signal) {
  const response = await fetchResource(url, { signal });
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(Error("adaptive-dash-manifest-http-error"), {
      httpStatus: response.status
    });
  }
  const base = response.url || url;
  const xml = await response.text();
  let manifest;
  let mainAudioIds;
  try {
    const { representationInfo, locations, contentSteeringInfo, eventStream } = inheritAttributes(
      stringToMpdXml(xml),
      { manifestUri: base }
    );
    const dashPlaylists = toPlaylists(representationInfo);
    // The parser assigns a fallback group when the MPD has no main audio role.
    mainAudioIds = new Set(
      dashPlaylists
        .filter(
          ({ attributes }) =>
            attributes.id != null &&
            attributes.role?.value === "main" &&
            (attributes.contentType === "audio" || attributes.mimeType?.startsWith("audio/"))
        )
        .map(({ attributes }) => attributes.id)
    );
    manifest = toM3u8({
      dashPlaylists,
      locations,
      contentSteering: contentSteeringInfo,
      eventStream
    });
  } catch (cause) {
    throw Error("adaptive-dash-manifest-invalid", { cause });
  }
  if (!manifest.endList || manifest.playlists?.some((playlist) => playlist.endList === false))
    throw Error("adaptive-dash-live-unsupported");
  const video = topRepresentation(manifest.playlists);
  if (!video) throw Error("adaptive-dash-video-unsupported");

  // These playlists exist only inside the input. Media bytes still come from the MPD's URLs.
  const playlistBase = new URL(`./.nuvio-dash-${globalThis.crypto.randomUUID()}/`, base);
  const playlists = new Map();
  const add = (name, text) => {
    const href = new URL(`${name}.m3u8`, playlistBase).href;
    playlists.set(href, text);
    return href;
  };
  const videoUrl = add("video", mediaPlaylist(video, base));
  const lines = ["#EXTM3U", "#EXT-X-VERSION:7"];
  const group = manifest.mediaGroups?.AUDIO?.[video.attributes?.AUDIO] || {};
  const codecs = new Set(
    String(video.attributes?.CODECS || "")
      .split(",")
      .filter(Boolean)
  );
  let audioCount = 0;
  for (const [name, option] of Object.entries(group)) {
    const audio = topRepresentation(option.playlists);
    if (!audio) continue;
    const audioUrl = add(`audio-${++audioCount}`, mediaPlaylist(audio, base));
    const language = quoted(option.language);
    const isDefault = option.default && mainAudioIds.has(audio.attributes?.NAME);
    lines.push(
      `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="${quoted(name) || `Audio ${audioCount}`}"${language ? `,LANGUAGE="${language}"` : ""},DEFAULT=${isDefault ? "YES" : "NO"},AUTOSELECT=YES,URI="${audioUrl}"`
    );
    if (audio.attributes?.CODECS) codecs.add(audio.attributes.CODECS);
  }
  if (Object.keys(group).length && !audioCount) throw Error("adaptive-dash-audio-unsupported");
  lines.push(
    `#EXT-X-STREAM-INF:BANDWIDTH=${Number(video.attributes?.BANDWIDTH) || 1}${codecs.size ? `,CODECS="${quoted([...codecs].join(","))}"` : ""}${audioCount ? ',AUDIO="audio"' : ""}`,
    videoUrl,
    ""
  );
  return {
    inputUrl: add("master", lines.join("\n")),
    fetchSource(resource, options) {
      const href = resource instanceof Request ? resource.url : String(resource);
      if (!playlists.has(href)) return fetchResource(resource, options);
      const text = playlists.get(href);
      const headers = {
        "Content-Type": "application/vnd.apple.mpegurl",
        "Content-Length": new TextEncoder().encode(text).byteLength
      };
      return Promise.resolve(new Response(text, { headers }));
    }
  };
}
