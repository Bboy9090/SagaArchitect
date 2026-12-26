// Requires actual FFmpeg (libx264, libvpx-vp9, libopus, AAC) and FFprobe.
// No test skips or simulated encoding; run as a separate local media gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { normalizeWorkbenchExport, verifyMaster } from '../scripts/normalize-workbench-export.mjs';

function ffmpeg(args) {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n', ...args], { maxBuffer: 16 * 1024 * 1024 });
}
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');

test('real portrait VFR WebM and synthetic audio become a padded 1080p/24 CFR master without source mutation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'workbench-master-test-'));
  try {
    const input = join(dir, 'portrait.webm'), output = join(dir, 'master.mp4');
    ffmpeg(['-f', 'lavfi', '-i', 'color=c=red:s=180x320:r=30:d=1', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1',
      '-vf', "select='not(eq(mod(n,3),1))'", '-fps_mode', 'vfr', '-c:v', 'libvpx-vp9', '-c:a', 'libopus', input]);
    const before = sha(input);
    const r = await normalizeWorkbenchExport(input, output);
    assert.equal(sha(input), before);
    assert.equal(r.sha256, sha(output));
    assert.equal(r.width, 1920); assert.equal(r.height, 1080);
    assert.equal(r.framesPerSecond, 24); assert.equal(r.frames, 24);
    assert.equal(r.videoCodec, 'h264'); assert.equal(r.audioCodec, 'aac');
    const frames = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', output], { encoding: 'utf8' })).frames;
    assert.equal(frames.length, 24);
    frames.forEach((frame, i) => assert.ok(Math.abs(Number(frame.best_effort_timestamp_time) - i / 24) < 0.000001));
    // Actual decoded padding and source pixels: black left edge, red content centre.
    const rgb = (x, y) => ffmpeg(['-ss', '0.2', '-i', output, '-vf', `crop=2:2:${x}:${y},format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-']);
    const edge = rgb(0, 0), centre = rgb(960, 540);
    assert.ok(edge[0] < 15 && edge[1] < 15 && edge[2] < 15, 'letterbox remains black');
    assert.ok(centre[0] > 200 && centre[1] < 30 && centre[2] < 30, 'source red image preserved');
    const volume = spawnSync('ffmpeg', ['-hide_banner', '-i', output, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
    assert.equal(volume.status, 0);
    const mean = Number(volume.stderr.match(/mean_volume: (-?[\d.]+) dB/)?.[1]);
    assert.ok(Number.isFinite(mean) && mean > -30 && mean < -10, 'real sine audio remains audible');
    await assert.rejects(normalizeWorkbenchExport(input, output), /refusing to overwrite/);
    assert.equal(sha(output), r.sha256);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('silent MP4 stays silent; malformed input and nonconforming video fail closed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'workbench-master-test-'));
  try {
    const input = join(dir, 'silent.mp4'), output = join(dir, 'silent-master.mp4'), bad = join(dir, 'broken.webm'), missing = join(dir, 'never-created.mp4');
    ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=25:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', input]);
    const r = await normalizeWorkbenchExport(input, output);
    assert.equal(r.audioCodec, null); assert.equal(r.frames, 24);
    assert.throws(() => verifyMaster(input, false), /verification failed/);
    assert.throws(() => verifyMaster(output, true), /audio does not match/);
    writeFileSync(bad, 'not a video');
    await assert.rejects(normalizeWorkbenchExport(bad, missing), /failed/);
    assert.equal(existsSync(missing), false);
    await assert.rejects(normalizeWorkbenchExport(input, input), /refusing to overwrite/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
