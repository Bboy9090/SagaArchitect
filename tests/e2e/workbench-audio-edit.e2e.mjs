// Synthetic two-clip AV qualification for the real Phoenix Creator Bench editor.
// Run against a loopback dev server with the SAME throwaway NEXTAUTH_SECRET:
// WORKBENCH_BROWSER=firefox WORKBENCH_MIN_VIDEO_FPS=23 NEXTAUTH_SECRET=... \
//   node tests/e2e/workbench-audio-edit.e2e.mjs http://127.0.0.1:3200 <out-dir>
// Optional: WORKBENCH_FULL_HD=1; WORKBENCH_FORCE_MP4=1 (native MP4 negotiation only);
// WORKBENCH_BROWSER_PATH=<existing browser executable>. No external media/services.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { encode } from 'next-auth/jwt';

const { chromium, firefox } = createRequire(import.meta.url)('playwright');
const base = new URL(process.argv[2] || 'http://127.0.0.1:3200');
if (base.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(base.hostname)) throw new Error('Use a loopback development server only.');
const out = path.resolve(process.argv[3] || fs.mkdtempSync('/tmp/wb-audio-edit-'));
fs.mkdirSync(out, { recursive: true });
const secret = process.env.NEXTAUTH_SECRET;
if (!secret) throw new Error('NEXTAUTH_SECRET is required (dev server throwaway secret).');
const engine = process.env.WORKBENCH_BROWSER || 'firefox';
const browserType = { firefox, chromium }[engine];
if (!browserType) throw new Error('Supported desktop test browsers: firefox, chromium.');
const fullHD = process.env.WORKBENCH_FULL_HD === '1';
const forceMp4 = process.env.WORKBENCH_FORCE_MP4 === '1';
const expectBlocked = process.env.WORKBENCH_EXPECT_AUDIO_BLOCKED === '1';
const expectSourceBlocked = process.env.WORKBENCH_EXPECT_SOURCE_BLOCKED === '1';
if (expectBlocked && expectSourceBlocked) throw new Error('Select only one negative test.');
const minimum = Number(process.env.WORKBENCH_MIN_VIDEO_FPS ?? 23);
if (!Number.isFinite(minimum) || minimum <= 0) throw new Error('Invalid raw FPS threshold.');
const width = fullHD ? 1920 : 1280, height = fullHD ? 1080 : 720;
const sampleRate = 48000, sampleW = 64, sampleH = 36;
const clipLength = 2, timelineSeconds = 4, cutAt = clipLength;
const trimIn = 0.4, trimOut = trimIn + clipLength;
const fixtures = [
  { name: 'red-440.webm', color: '0xd52a22', channel: 0, hz: 440 },
  { name: 'blue-700.webm', color: '0x264fd7', channel: 2, hz: 700 },
];
const results = [];
const record = (name, pass, detail = {}) => {
  results.push({ name, pass: Boolean(pass), ...detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name} — ${JSON.stringify(detail)}`);
  if (!pass) process.exitCode = 1;
};
const ff = (tool, args) => execFileSync(tool, args, { maxBuffer: 16 * 1024 * 1024 });
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const probe = file => JSON.parse(ff('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file]));

function frame(file, t) {
  return ff('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1',
    '-vf', `scale=${sampleW}:${sampleH}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
}
function classify(rgb, channel) {
  if (rgb.length !== sampleW * sampleH * 3) throw new Error('FFmpeg did not decode a complete reference frame.');
  let dominant = 0, marker = 0, xsum = 0;
  for (let i = 0; i < sampleW * sampleH; i++) {
    const c = [rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2]];
    if (c[channel] > Math.max(...c.filter((_, j) => j !== channel)) + 50) dominant++;
    else { marker++; xsum += i % sampleW; }
  }
  return { dominantFraction: dominant / (sampleW * sampleH), markerX: marker ? xsum / marker : null };
}
function frameDifference(a, b) {
  if (a.length !== b.length || a.length !== sampleW * sampleH * 3) throw new Error('Incomparable decoded frames.');
  return a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;
}
function audio(file) {
  // Place decoded samples on the media timestamp axis (including initial silence).
  const raw = ff('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0', '-af',
    `aresample=${sampleRate}:async=1:first_pts=0`, '-ac', '1', '-ar', String(sampleRate),
    '-c:a', 'pcm_f32le', '-f', 'f32le', 'pipe:1']);
  return Float32Array.from({ length: raw.length / 4 }, (_, i) => raw.readFloatLE(i * 4));
}
function tone(sample, start, seconds, frequencies) {
  const lo = Math.round(start * sampleRate), hi = lo + Math.round(seconds * sampleRate);
  if (lo < 0 || hi > sample.length || hi <= lo) throw new Error(`Missing decoded audio at ${start}s–${start + seconds}s.`);
  const length = hi - lo;
  let square = 0;
  for (let i = lo; i < hi; i++) square += sample[i] ** 2;
  const rms = Math.sqrt(square / length);
  const amplitudes = frequencies.map(hz => {
    let re = 0, im = 0;
    for (let i = 0; i < length; i++) {
      const angle = 2 * Math.PI * hz * i / sampleRate;
      re += sample[lo + i] * Math.cos(angle); im += sample[lo + i] * Math.sin(angle);
    }
    return 2 * Math.hypot(re, im) / length;
  });
  return { rms, amplitudes };
}
const frequencies = fixtures.map(f => f.hz);
function toneMatches(value, index) {
  const expected = value.amplitudes[index], unexpected = value.amplitudes[1 - index];
  // A real, substantially present tone, not a silent audio stream or incidental spectral peak.
  return value.rms > 0.015 && expected > 0.025 && expected > 5 * unexpected && expected / (Math.SQRT2 * value.rms) > 0.65;
}

for (const [index, fixture] of fixtures.entries()) {
  fixture.file = path.join(out, fixture.name);
  // Original generated test pattern moving left-to-right across solid chromatic background.
  // The 3-second source is longer than the two-second trimmed output segment.
  ff('ffmpeg', ['-v', 'error', '-y', '-filter_complex_threads', '1',
    '-f', 'lavfi', '-i', `color=c=${fixture.color}:s=640x360:r=30:d=3`,
    '-f', 'lavfi', '-i', 'testsrc2=s=128x128:r=30:d=3',
    '-f', 'lavfi', '-i', `sine=frequency=${fixture.hz}:sample_rate=${sampleRate}:duration=3`,
    '-filter_complex', "[0:v][1:v]overlay=x='24+90*t':y=110:eval=frame[v]",
    '-map', '[v]', '-map', '2:a:0', '-c:v', 'libvpx', '-threads', '2', '-b:v', '1500k',
    '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-b:a', '96k', '-t', '3', fixture.file]);
  const first = frame(fixture.file, 0.8), last = frame(fixture.file, 2.0);
  const a = classify(first, fixture.channel), b = classify(last, fixture.channel);
  const measured = tone(audio(fixture.file), 1.0, 0.4, frequencies);
  record(`independent input fixture ${fixture.name}`, a.dominantFraction > 0.75 && b.dominantFraction > 0.75 &&
    Number.isFinite(a.markerX) && Number.isFinite(b.markerX) && b.markerX - a.markerX > 5 &&
    frameDifference(first, last) > 2 && toneMatches(measured, index),
  { sha256: sha(fixture.file), first: a, last: b, tone: measured });
}

const project = { id: 'wb-audio-synthetic', name: 'Synthetic audio edit', concept: '', genre: 'fantasy', tone: '', era: '', tech_level: '', magic_system: '', world_overview: '', creation_myth: '', themes: [], current_conflict: '', prophecy_hooks: [], created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };
const browser = await browserType.launch(process.env.WORKBENCH_BROWSER_PATH ? { executablePath: process.env.WORKBENCH_BROWSER_PATH } : {});
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1600, height: 1000 } });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(String(e)));
const receipt = { engine, browserVersion: browser.version(), resolution: [width, height], forceMp4, minRawFps: minimum, expectedTimelineSeconds: timelineSeconds, expectSourceBlocked };
let output;
try {
  const token = await encode({ token: { sub:'00000000-0000-4000-8000-000000000001', email:'synthetic@example.invalid', name:'Synthetic' }, secret });
  await context.addCookies([{ name: 'next-auth.session-token', value: token, domain: base.hostname, path:'/', httpOnly:true, sameSite:'Lax' }]);
  await context.addInitScript(p => localStorage.setItem('phoenix_projects', JSON.stringify([p])), project);
  // Observe the actual Blob passed to createObjectURL, not a reported MIME or
  // second network fetch (the authenticated page's CSP can restrict blob fetch).
  await context.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL);
    window.workbenchBlobTypes = new Map();
    window.workbenchSourceNames = new Map();
    URL.createObjectURL = blob => {
      const url = create(blob);
      window.workbenchBlobTypes.set(url, blob.type);
      if (blob instanceof File) window.workbenchSourceNames.set(url, blob.name);
      return url;
    };
  });
  if (expectSourceBlocked) await context.addInitScript(() => {
    // Explicit fault injection: the second genuine source's play never starts.
    // All media, preflight seeks and actual MediaRecorder remain native.
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function() {
      if (window.workbenchSourceNames.get(this.src) === 'blue-700.webm') {
        window.workbenchBlockedSourcePlay = true;
        return new Promise(() => {});
      }
      return play.call(this);
    };
  });
  if (forceMp4) await context.addInitScript(() => {
    // Change ONLY format capability negotiation; use native actual MediaRecorder output.
    const native = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = mime => !mime.startsWith('video/webm') && native(mime);
  });
  await page.goto(new URL(`/universe/${project.id}/workbench`, base).href, { timeout: 120000 });
  await page.waitForSelector('[data-testid=wb-canvas]', { timeout: 120000 });
  await page.getByRole('tab', { name:'Video', exact:true }).click();
  const section = page.locator('section:has([data-testid=video-canvas])');
  const status = page.getByTestId('video-status');
  if (fullHD) await page.selectOption('#video-resolution', '1080');
  for (const fixture of fixtures) {
    await section.locator('label:has-text("Add clips") input').setInputFiles(fixture.file);
    await page.waitForFunction(name => document.querySelector('[data-testid=video-status]')?.textContent.includes(`Added ${name}`), fixture.name);
    await page.getByLabel(`In point for ${fixture.name}`, { exact:true }).fill(String(trimIn));
    await page.getByLabel(`Out point for ${fixture.name}`, { exact:true }).fill(String(trimOut));
  }
  const readout = await section.textContent();
  record('two actual file imports and trims produce a four-second sequence', Boolean(readout?.includes('/ 4.0 s')), { readout });
  await section.getByRole('button', { name:'Export video', exact:true }).click();
  if (expectBlocked) {
    await page.waitForFunction(() => {
      const message = document.querySelector('[data-testid=video-status]')?.textContent || '';
      return /Audio mixer|Exported [\d.]+ MB/.test(message);
    }, null, { timeout: 15000 });
    const message = await status.textContent();
    const exportButton = section.getByRole('button', { name:'Export video', exact:true });
    await exportButton.waitFor({ state:'visible' });
    record('unavailable real audio backend rejects export without a download', /Audio mixer/.test(message || '') &&
      !/Exported/.test(message || '') && await section.getByRole('link', { name:'Download video', exact:true }).count() === 0 &&
      await exportButton.isEnabled(), { message });
  } else if (expectSourceBlocked) {
    await page.waitForFunction(() => /No partial video was saved|Exported [\d.]+ MB|Audio mixer/.test(document.querySelector('[data-testid=video-status]')?.textContent || ''), null, { timeout: 20000 });
    const message = await status.textContent();
    const exportButton = section.getByRole('button', { name:'Export video', exact:true });
    await exportButton.waitFor({ state:'visible' });
    record('injected stalled second source rejects export rather than admitting a blank segment',
      Boolean(await page.evaluate(() => window.workbenchBlockedSourcePlay)) &&
      /blue-700\.webm: source/.test(message || '') && /No partial video was saved/.test(message || '') &&
      !/Exported/.test(message || '') && await section.getByRole('link', { name:'Download video', exact:true }).count() === 0 &&
      await exportButton.isEnabled(), { message });
  } else {
  try {
    await page.waitForFunction(() => /Exported [\d.]+ MB video\/(webm|mp4)|Audio mixer|Recorded audio|No partial|No unverified|failed|timed out/i.test(document.querySelector('[data-testid=video-status]')?.textContent || ''), null, { timeout: 60000 });
    if (!/Exported [\d.]+ MB video\/(webm|mp4)/.test(await status.textContent())) throw new Error('Output was rejected by the editor.');
  } catch (err) { throw new Error(`Export did not succeed: ${await status.textContent()}`, { cause:err }); }
  const finalStatus = await status.textContent();
  const link = section.getByRole('link', { name:'Download video', exact:true });
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  const filename = download.suggestedFilename();
  const ext = path.extname(filename);
  output = path.join(out, 'audio-cut' + ext);
  await download.saveAs(output);
  const bytes = fs.readFileSync(output);
  const metadata = probe(output);
  const stream = metadata.streams.find(s => s.codec_type === 'video');
  const audioStream = metadata.streams.find(s => s.codec_type === 'audio');
  const duration = Number(metadata.format.duration), frames = Number(stream?.nb_read_frames);
  const rawFps = frames / duration;
  const mime = await link.evaluate(a => window.workbenchBlobTypes.get(a.href));
  const isWebM = ext === '.webm' && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) && metadata.format.format_name.includes('webm') && mime === 'video/webm';
  const isMp4 = ext === '.mp4' && bytes.subarray(4, 8).toString() === 'ftyp' && metadata.format.format_name.includes('mp4') && mime === 'video/mp4';
  Object.assign(receipt, { filename, finalStatus, sha256:sha(output), bytes:bytes.length, mime, frames, duration, rawFps, videoCodec:stream?.codec_name, audioCodec:audioStream?.codec_name });
  record('actual artifact filename, Blob MIME, header and probed container agree', filename === 'workbench-edit' + ext && (forceMp4 ? isMp4 : isMp4 || isWebM), receipt);
  record('actual output has native resolution, audio, and intended duration', stream?.width === width && stream?.height === height && Boolean(audioStream) && Math.abs(duration - timelineSeconds) < 0.65, { width:stream?.width, height:stream?.height, duration, audioCodec:audioStream?.codec_name });
  record('independent raw decoded-frame FPS meets threshold', frames > 0 && Number.isFinite(rawFps) && rawFps >= minimum, { frames, duration, rawFps, minimum });
  for (const [index, fixture] of fixtures.entries()) {
    const offset = index * cutAt, actualFrames = [];
    for (const t of [0.45, 0.95, 1.50]) {
      const actual = frame(output, offset + t), reference = frame(fixture.file, trimIn + t);
      const measured = classify(actual, fixture.channel), expected = classify(reference, fixture.channel);
      actualFrames.push(actual);
      record(`decoded source color and moving marker at timeline ${offset + t}s`, measured.dominantFraction > 0.75 &&
        Number.isFinite(measured.markerX) && Number.isFinite(expected.markerX) && Math.abs(measured.markerX - expected.markerX) < 5,
      { measured, expected, tolerancePixels:5 });
    }
    const diff = frameDifference(actualFrames[0], actualFrames.at(-1));
    record(`source ${fixture.name} actually moves between decoded output frames`, diff > 2, { meanAbsoluteRgbDifference:diff });
  }
  const samples = audio(output);
  for (const [index, fixture] of fixtures.entries()) {
    for (const t of [0.45, 1.05, 1.45]) {
      const start = index * cutAt + t;
      const measured = tone(samples, start, 0.30, frequencies);
      record(`actual ${fixture.hz}Hz source tone at timeline ${start.toFixed(2)}s`, toneMatches(measured, index), measured);
    }
  }
  // Quantify the cut independently of the editor: classify each short decoded
  // audio window around 2s and bound transition position/gap, without claiming
  // sample-accurate edits or physical speaker output.
  const windows = [];
  for (let i = 0; i <= 20; i++) {
    const center = 1.5 + i * 0.05, measured = tone(samples, center - 0.075, 0.15, frequencies);
    const source = toneMatches(measured, 0) ? 'A' : toneMatches(measured, 1) ? 'B' : 'mixed-or-silent';
    windows.push({ center, source, rms:measured.rms, amplitudes:measured.amplitudes });
  }
  const lastA = windows.filter(w => w.source === 'A').at(-1)?.center;
  const firstB = windows.find(w => w.source === 'B')?.center;
  record('decoded audio switches source near the intended two-second cut', Number.isFinite(lastA) && Number.isFinite(firstB) &&
    Math.abs(lastA - cutAt) <= 0.30 && Math.abs(firstB - cutAt) <= 0.30 && firstB >= lastA && firstB - lastA <= 0.40,
  { lastA, firstB, windows });
  const seeks = await link.evaluate(async a => {
    const v = document.createElement('video'); v.preload = 'auto'; v.muted = true;
    const wait = (predicate, label) => new Promise((resolve, reject) => {
      const events = ['loadedmetadata','loadeddata','canplay','seeked','timeupdate'];
      const cleanup = () => { clearTimeout(timeout); clearInterval(poll); for(const e of events)v.removeEventListener(e, check); v.removeEventListener('error', fail); };
      const fail = () => { cleanup(); reject(new Error(`Media failed during ${label}`)); };
      const check = () => { if(v.error) { fail(); return; } if(predicate()) { cleanup(); resolve(); } };
      const timeout = setTimeout(() => { cleanup(); reject(new Error(`Media timed out during ${label}`)); }, 10000);
      const poll = setInterval(check, 40);
      for(const e of events)v.addEventListener(e, check); v.addEventListener('error', fail); check();
    });
    const ready = () => v.readyState >= 2 && !v.seeking && v.videoWidth > 0;
    v.src = a.href;
    try {
      await wait(() => ready() && Number.isFinite(v.duration), 'initial decode');
      const c = document.createElement('canvas'); c.width = 64; c.height = 36;
      const ctx = c.getContext('2d');
      const result = [];
      for (const [target, channel] of [[0.65,0],[2.65,2],[1.1,0],[3.2,2]]) {
        v.currentTime = target;
        await wait(() => ready() && Math.abs(v.currentTime-target) < 0.10, 'seek to '+target);
        ctx.drawImage(v,0,0,c.width,c.height);
        const p = ctx.getImageData(0,0,c.width,c.height).data;
        let dominant = 0;
        for (let i = 0; i < p.length; i += 4)
          if (p[i+channel] > Math.max(...[p[i],p[i+1],p[i+2]].filter((_,j) => j !== channel)) + 50) dominant++;
        result.push({ target, actual:v.currentTime, readyState:v.readyState, seeking:v.seeking, dominantFraction:dominant/(c.width*c.height) });
      }
      return result;
    } finally { v.removeAttribute('src'); v.load(); }
  });
  record('four nonmonotonic browser seeks decode the correct source color across the cut', seeks.length === 4 && seeks.every(s => Math.abs(s.target-s.actual) < 0.10 && s.readyState >= 2 && !s.seeking && s.dominantFraction > 0.75), { seeks });
  }
  await page.screenshot({ path:path.join(out, 'audio-edit.png') });
  record('no uncaught page errors', pageErrors.length === 0, { pageErrors });
} catch (error) {
  record('browser AV edit completed', false, { error:String(error), status:await page.getByTestId('video-status').textContent({ timeout:1000 }).catch(() => null) });
  await page.screenshot({ path:path.join(out, 'audio-edit-failure.png') }).catch(() => {});
} finally {
  await browser.close();
  fs.writeFileSync(path.join(out, 'audio-edit-receipt.json'), JSON.stringify({ ...receipt, results, output:output ? path.basename(output) : null }, null, 2) + '\n');
}
