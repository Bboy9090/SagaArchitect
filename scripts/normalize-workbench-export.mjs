// Local post-production master. No browser/encoder capability claim is made.
// Input is a completed Workbench WebM or MP4 file; never overwrite it or a
// pre-existing output. Require FFmpeg/FFprobe in PATH (no downloads or network).
import { execFileSync, spawnSync } from 'node:child_process';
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

// Two-pass EBU R128 loudnorm plus an independent measurement of the final
// decoded AAC stream. Headroom guards against codec true-peak overshoot.
const AUDIO_TARGET = { integratedLUFS: -16, truePeakLimitDBTP: -1.5, processingPeakDBTP: -2, loudnessRangeLU: 11 };
const loudnormBase = 'loudnorm=I=-16:TP=-2:LRA=11';

function measureAudio(file, streamIndex) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', file,
    '-map', streamIndex, '-vn', '-af', loudnormBase + ':print_format=json', '-f', 'null', '-'],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error('Audio loudness measurement failed: ' + String(r.error || r.stderr).slice(-1000));
  const block = r.stderr.match(/\{\s*"input_i"[\s\S]*?\}/g)?.at(-1);
  if (!block) throw new Error('Audio loudness measurement did not return a receipt.');
  const raw = JSON.parse(block);
  const field = name => {
    if (raw[name] === '-inf') return null;
    const value = Number(raw[name]);
    if (typeof raw[name] !== 'string' || !Number.isFinite(value)) throw new Error('Invalid loudness measurement: ' + name);
    return value;
  };
  // Null explicitly means below the meter gate, not zero loudness.
  return { integratedLUFS: field('input_i'), truePeakDBTP: field('input_tp'),
    loudnessRangeLU: field('input_lra'), thresholdLUFS: field('input_thresh'),
    offsetLU: raw.target_offset === 'inf' || raw.target_offset === '-inf' ? null : field('target_offset') };
}

// Container stream start_time can mask codec preroll/edit lists (notably
// Opus in browser MP4). Compare decoded audio timestamps, not that metadata.
function decodedAudioInterval(file, sampleRate, origin = 0) {
  const sr = Number(sampleRate);
  const frames = probe(file, ['-select_streams', 'a:0', '-show_frames',
    '-show_entries', 'frame=best_effort_timestamp_time,nb_samples']).frames || [];
  if (!frames.length || !Number.isFinite(sr) || sr <= 0) throw new Error('No decoded audio interval.');
  const first = Number(frames[0].best_effort_timestamp_time) - origin;
  const last = frames.at(-1);
  const end = Number(last.best_effort_timestamp_time) - origin + Number(last.nb_samples) / sr;
  if (!Number.isFinite(first) || !Number.isFinite(end) || end <= first) throw new Error('Invalid decoded audio timing.');
  return { startSeconds: first, endSeconds: end };
}

export async function normalizeWorkbenchExport(source, destination, { masterAudio = false } = {}) {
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
  let audioMaster = { status: masterAudio ? 'no-source-audio' : 'not-requested' };
  let audioFilter = [];
  if (masterAudio && audio) {
    const measured = measureAudio(input, `0:${audio.index}`);
    if (measured.integratedLUFS === null) {
      // Silence/under-gate material has no meaningful integrated target.
      // Never synthesize an audio bed or amplify noise to a fictitious target.
      audioMaster = { status: 'below-measurement-gate', source: measured, target: AUDIO_TARGET };
    } else {
      if ([measured.truePeakDBTP, measured.loudnessRangeLU, measured.thresholdLUFS, measured.offsetLU].some(v => v === null))
        throw new Error('Audio loudness measurement is incomplete.');
      const sourceAudioDuration = Number(audio.duration);
      const trimDuration = Number.isFinite(sourceAudioDuration) && sourceAudioDuration > 0 ? sourceAudioDuration : duration;
      audioFilter = ['-af', loudnormBase + `:measured_I=${measured.integratedLUFS}:measured_TP=${measured.truePeakDBTP}:measured_LRA=${measured.loudnessRangeLU}:measured_thresh=${measured.thresholdLUFS}:offset=${measured.offsetLU}:linear=true:print_format=summary,atrim=duration=${trimDuration}`];
      audioMaster = { status: 'pending-verification', source: measured, target: AUDIO_TARGET };
    }
  }
  const tmpDir = mkdtempSync(join(dirname(output), '.workbench-master-'));
  const temp = join(tmpDir, 'master.mp4');
  try {
    const filter = 'scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2:out_range=tv,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24:start_time=0';
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n', '-protocol_whitelist', 'file,pipe',
      '-i', input, '-map', `0:${video.index}`, ...(audio ? ['-map', `0:${audio.index}`] : []),
      '-vf', filter, '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-color_range', 'tv',
      '-fps_mode', 'cfr', '-video_track_timescale', '24000',
      ...(audio ? [...audioFilter, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'] : ['-an']),
      '-map_metadata', '-1', '-map_chapters', '-1', '-movflags', '+faststart', temp];
    run('ffmpeg', args);
    const verified = verifyMaster(temp, Boolean(audio));
    if (!Number.isFinite(verified.durationSeconds) || Math.abs(verified.durationSeconds - duration) > 0.25)
      throw new Error('Master verification failed: output duration differs from the source by more than 250 ms.');
    if (masterAudio && audio) {
      const measured = measureAudio(temp, '0:a:0');
      const finalInfo = inspect(temp);
      const finalAudio = finalInfo.streams.find(s => s.codec_type === 'audio');
      const sourceInterval = decodedAudioInterval(input, audio.sample_rate, Number(info.format.start_time) || 0);
      const outputInterval = decodedAudioInterval(temp, finalAudio.sample_rate, Number(finalInfo.format.start_time) || 0);
      if (Math.abs(outputInterval.startSeconds - sourceInterval.startSeconds) > 0.05 ||
          Math.abs(outputInterval.endSeconds - sourceInterval.endSeconds) > 0.05)
        throw new Error('Audio master verification failed: decoded audio start/end differs by more than 50 ms.');
      audioMaster = { ...audioMaster, sourceInterval, outputInterval };
      if (audioMaster.status === 'pending-verification') {
        if (measured.integratedLUFS === null || Math.abs(measured.integratedLUFS - AUDIO_TARGET.integratedLUFS) > 1 ||
            measured.truePeakDBTP === null || measured.truePeakDBTP > AUDIO_TARGET.truePeakLimitDBTP)
          throw new Error(`Audio master verification failed: decoded AAC measured ${measured.integratedLUFS} LUFS / ${measured.truePeakDBTP} dBTP; expected -16 ±1 LUFS and ≤ -1.5 dBTP.`);
        audioMaster = { ...audioMaster, status: 'verified', output: measured };
      } else {
        // An under-gate source must not emerge as a newly audible master.
        if (measured.integratedLUFS !== null) throw new Error('Audio master verification failed: under-gate source became measurable.');
        audioMaster = { ...audioMaster, output: measured };
      }
    }
    const sha256 = await fileHash(temp);
    // Atomic no-clobber publication: linkSync fails if another process created
    // the target since our initial check. A failed encode never leaves that path.
    linkSync(temp, output);
    return { input, output, inputWidth: video.width, inputHeight: video.height, inputDurationSeconds: duration, sourceAudioTracks: info.streams.filter(s => s.codec_type === 'audio').length, sha256, ...verified, audioMaster };
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , source, output, ...extra] = process.argv;
  if (!source || !output || (extra.length && (extra.length !== 1 || extra[0] !== '--master-audio'))) {
    console.error('Usage: node scripts/normalize-workbench-export.mjs <local-input.webm|mp4> <new-output.mp4> [--master-audio]');
    process.exitCode = 2;
  } else {
    try { console.log(JSON.stringify(await normalizeWorkbenchExport(source, output, { masterAudio: extra.includes('--master-audio') }), null, 2)); }
    catch (err) { console.error(err.message); process.exitCode = 1; }
  }
}
