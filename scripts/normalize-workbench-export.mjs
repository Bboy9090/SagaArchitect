// Local post-production master. No browser/encoder capability claim is made.
// Input is a completed Workbench WebM or MP4 file; never overwrite it or a
// pre-existing output. Require FFmpeg/FFprobe in PATH (no downloads or network).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, linkSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const run = (tool, args) => {
  try {
    return execFileSync(tool, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    throw new Error(`${tool} failed: ${String(err.stderr || err.message).trim().slice(0, 1500)}`, { cause: err });
  }
};
const probe = (file, args = []) => JSON.parse(run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe', ...args, '-of', 'json', file]));
const inspect = file => probe(file, ['-show_streams', '-show_format']);
const fileHash = async file => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
};

// The master uses a 24,000 ticks/s timebase. Verify every decoded frame, not
// avg_frame_rate alone (a variable-frame-rate file can average exactly 24).
export function verifyMaster(file, expectAudio) {
  const info = inspect(file);
  const videos = info.streams.filter(s => s.codec_type === 'video');
  const audios = info.streams.filter(s => s.codec_type === 'audio');
  const v = videos[0];
  if (videos.length !== 1 || !info.format.format_name.split(',').includes('mp4') ||
      v.codec_name !== 'h264' || v.width !== 1920 || v.height !== 1080 ||
      v.pix_fmt !== 'yuv420p' || v.sample_aspect_ratio !== '1:1' ||
      v.avg_frame_rate !== '24/1' || v.time_base !== '1/24000')
    throw new Error('Master verification failed: required MP4/H.264/1080p/24 fps format not present.');
  if (expectAudio ? audios.length !== 1 || audios[0].codec_name !== 'aac' || audios[0].sample_rate !== '48000' : audios.length !== 0)
    throw new Error('Master verification failed: output audio does not match source-audio policy.');
  const frames = probe(file, ['-select_streams', 'v:0', '-show_frames', '-show_entries', 'frame=best_effort_timestamp,duration,pkt_duration']).frames || [];
  if (!frames.length) throw new Error('Master verification failed: no decoded video frames.');
  for (let i = 0; i < frames.length; i++) {
    if (Number(frames[i].best_effort_timestamp) !== i * 1000 || Number(frames[i].duration ?? frames[i].pkt_duration) !== 1000)
      throw new Error(`Master verification failed: non-CFR timestamp or sample duration at frame ${i}.`);
  }
  const seconds = frames.length / 24;
  if (!Number.isFinite(Number(v.duration)) || Math.abs(Number(v.duration) - seconds) > 1 / 24000)
    throw new Error('Master verification failed: video duration does not match decoded frame count.');
  return { width: v.width, height: v.height, videoCodec: v.codec_name, audioCodec: audios[0]?.codec_name ?? null, frames: frames.length, framesPerSecond: 24, videoDurationSeconds: seconds, durationSeconds: Number(info.format.duration), timeBase: v.time_base };
}

export async function normalizeWorkbenchExport(source, destination) {
  const input = resolve(source), output = resolve(destination);
  if (!['.mp4', '.webm'].includes(extname(input).toLowerCase()) || extname(output).toLowerCase() !== '.mp4')
    throw new Error('Input must be a local .webm or .mp4 file; output must be a new .mp4 file.');
  if (!existsSync(input) || !statSync(input).isFile()) throw new Error('Input file is missing or not a regular file.');
  if (input === output || existsSync(output)) throw new Error('Output already exists; refusing to overwrite it.');
  const info = inspect(input);
  const video = info.streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = info.streams.find(s => s.codec_type === 'audio');
  const format = info.format.format_name.split(',');
  const duration = Number(info.format.duration);
  if (!video || !video.width || !video.height || !Number.isFinite(duration) || duration <= 0 ||
      !(extname(input).toLowerCase() === '.webm' ? format.includes('webm') : format.includes('mp4')))
    throw new Error('Input is not a finite, playable Workbench video container.');
  const tmpDir = mkdtempSync(join(dirname(output), '.workbench-master-'));
  const temp = join(tmpDir, 'master.mp4');
  try {
    const filter = 'scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2:out_range=tv,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24:start_time=0';
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n', '-protocol_whitelist', 'file,pipe',
      '-i', input, '-map', `0:${video.index}`, ...(audio ? ['-map', `0:${audio.index}`] : []),
      '-vf', filter, '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-color_range', 'tv',
      '-fps_mode', 'cfr', '-video_track_timescale', '24000',
      ...(audio ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000'] : ['-an']),
      '-map_metadata', '-1', '-map_chapters', '-1', '-movflags', '+faststart', temp];
    run('ffmpeg', args);
    const verified = verifyMaster(temp, Boolean(audio));
    if (!Number.isFinite(verified.durationSeconds) || Math.abs(verified.durationSeconds - duration) > 0.25)
      throw new Error('Master verification failed: output duration differs from the source by more than 250 ms.');
    const sha256 = await fileHash(temp);
    // Atomic no-clobber publication: linkSync fails if another process created
    // the target since our initial check. A failed encode never leaves that path.
    linkSync(temp, output);
    return { input, output, inputWidth: video.width, inputHeight: video.height, inputDurationSeconds: duration, sourceAudioTracks: info.streams.filter(s => s.codec_type === 'audio').length, sha256, ...verified };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , source, output, ...extra] = process.argv;
  if (!source || !output || extra.length) {
    console.error('Usage: node scripts/normalize-workbench-export.mjs <local-input.webm|mp4> <new-output.mp4>');
    process.exitCode = 2;
  } else {
    try { console.log(JSON.stringify(await normalizeWorkbenchExport(source, output), null, 2)); }
    catch (err) { console.error(err.message); process.exitCode = 1; }
  }
}
