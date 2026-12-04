const VIDEO_GAP = 0.005;
const AUDIO_GAP = 0.02;

export function decodePlaybackWindow(job, origin, duration, hasAudio) {
  const picture = job.lastDrawn || job.pictures[0]?.sample;
  const start = Math.max(job.start, (picture?.timestamp ?? origin + job.start) - origin);
  let pictureEnd = picture ? picture.timestamp + (picture.duration || 0) : origin + job.start;
  for (const { sample } of job.pictures) {
    if (sample.timestamp > pictureEnd + VIDEO_GAP) break;
    pictureEnd = Math.max(pictureEnd, sample.timestamp + (sample.duration || 0));
  }
  const pictureEnded = job.videoDone && !job.pictures.length;

  let soundEnd = hasAudio ? job.audioUntil : origin + duration;
  for (const { chunk } of job.sounds) {
    if (chunk.timestamp > soundEnd + AUDIO_GAP) break;
    soundEnd = Math.max(soundEnd, chunk.timestamp + chunk.duration);
  }
  const soundEnded = !hasAudio || (job.audioDone && !job.sounds.length);
  const videoEnd = pictureEnded ? duration : pictureEnd - origin;
  const audioEnd = soundEnded ? duration : soundEnd - origin;
  return {
    start,
    videoEnd,
    audioEnd,
    end: Math.max(job.start, Math.min(videoEnd, audioEnd, duration))
  };
}

export function decodeStarvedTrack(time, { videoEnd, audioEnd }) {
  const videoStarved = videoEnd < time - 0.08;
  const audioStarved = audioEnd < time - 0.04;
  if (videoStarved && (!audioStarved || videoEnd <= audioEnd)) return "video";
  return audioStarved ? "audio" : null;
}
