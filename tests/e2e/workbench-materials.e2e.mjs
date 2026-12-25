// ZIES materials + media-truth checks for the Creator Workbench (Playwright + Chromium + ffmpeg).
// Synthetic data only. Requires ffmpeg/ffprobe on PATH and a dev server started with a throwaway
// NEXTAUTH_SECRET. Run: NEXTAUTH_SECRET=<s> node tests/e2e/workbench-materials.e2e.mjs <base> <out-dir>
//
// Verifies the things a screenshot cannot:
//  1. Every font the Workbench draws with is actually loaded in the browser (no silent fallback).
//  2. Video export really carries the source clip's audio (stream present AND audible), checked with ffprobe.
//  3. Without an AI provider the AI tools are honestly unavailable (disabled + 503), never placeholder output.
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:3200';
const OUT = process.argv[3] || fs.mkdtempSync('/tmp/wb-materials-');
const SECRET = process.env.NEXTAUTH_SECRET;
if (!SECRET) throw new Error('NEXTAUTH_SECRET (the dev server test secret) is required');
const USER = '00000000-0000-4000-8000-0000000000b2';
const PID = 'wb-materials-synthetic';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };

// Reference clip: 3 s test pattern + 440 Hz tone (generated locally, no downloads).
const clip = path.join(OUT, 'tone-clip.webm');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:v', 'libvpx', '-b:v', '1M', '-c:a', 'libopus', '-shortest', clip]);
// ffmpeg writes its analysis to stderr, so read stderr (not stdout).
const meanVolume = file => spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
const containerDuration = file => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim();
const probeStreams = file => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim().split('\n');

const token = await encode({ token: { sub: USER, id: USER, email: 'synthetic@example.invalid' }, secret: SECRET });
const project = { id: PID, name: 'Materials Synthetic Saga', concept: '', genre: '', tone: '', era: '', tech_level: '', magic_system: '', world_overview: '', creation_myth: '', themes: [], current_conflict: '', prophecy_hooks: [], created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1600, height: 1000 } });
await ctx.addCookies([{ name: 'next-auth.session-token', value: token, domain: new URL(BASE).hostname, path: '/', httpOnly: true, sameSite: 'Lax' }]);
await ctx.addInitScript(([k, p]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify([p])); }, ['phoenix_projects', project]);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
await page.goto(`${BASE}/universe/${PID}/workbench`, { timeout: 120000 });
await page.waitForSelector('[data-testid=wb-canvas]', { timeout: 120000 });

// 1. Fonts: every family named by the Workbench's font registry must be loaded, not a fallback.
const fontReport = await page.evaluate(async () => {
  const fams = (window.__workbenchFonts || []);
  await document.fonts.ready;
  return { declared: fams, missing: fams.filter(f => !document.fonts.check(`32px "${f}"`, 'A')), loaded: fams.filter(f => document.fonts.check(`32px "${f}"`, 'A')) };
});
ok('Workbench declares its font registry', fontReport.declared.length >= 2, JSON.stringify(fontReport.declared));
ok('every Workbench font is loaded (no silent fallback)', fontReport.declared.length > 0 && fontReport.missing.length === 0, `missing: ${fontReport.missing.join(', ') || 'none'}`);
// grep exits 1 when nothing matches — that is the passing case, so use spawnSync.
const srcFonts = spawnSync('grep', ['-rhoE', 'Impact|Arial Black|Comic Sans MS|Trebuchet MS|Courier New|Georgia', 'src/lib/workbench', 'src/components/workbench'], { encoding: 'utf8', cwd: process.cwd() }).stdout.trim();
ok('no unshipped system fonts referenced in Workbench source', srcFonts === '', srcFonts.split('\n').slice(0, 4).join(','));

// 2. Video export audio truth.
await page.getByRole('tab', { name: 'Video', exact: true }).click();
await page.locator('section:has([data-testid=video-canvas]) label:has-text("Add clips") input').setInputFiles(clip);
await page.waitForFunction(() => /Added tone-clip\.webm/.test(document.querySelector('[data-testid=video-status]')?.textContent || ''), null, { timeout: 30000 });
await page.click('section:has([data-testid=video-canvas]) button:has-text("Export video")');
await page.waitForFunction(() => /Exported [\d.]+ MB/.test(document.querySelector('[data-testid=video-status]')?.textContent || ''), null, { timeout: 60000 });
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('a:has-text("Download video")')]);
const outFile = path.join(OUT, 'export-with-audio.webm'); await dl.saveAs(outFile);
const streams = probeStreams(outFile);
const vol = meanVolume(outFile).match(/mean_volume: (-?[\d.]+) dB/);
ok('exported video contains a video stream', streams.includes('video'), streams.join(','));
ok('exported video contains an audio stream', streams.includes('audio'), streams.join(','));
ok('exported audio is audible (source tone present, not silence)', vol && Number(vol[1]) > -45, vol ? `${vol[1]} dB mean` : 'no audio measured');
const dur = containerDuration(outFile);
ok('exported WebM declares its duration', Number.isFinite(Number(dur)) && Math.abs(Number(dur) - 3) < 0.6, `container duration ${dur}`);

// 2b. Seeking the exported file in two real players: Chromium's <video> element and ffmpeg.
const exportedB64 = fs.readFileSync(outFile).toString('base64');
const seek = await page.evaluate(async b64 => {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto';
  v.src = URL.createObjectURL(new Blob([bytes], { type: 'video/webm' }));
  await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('decode error')); });
  const duration = v.duration;
  const t0 = performance.now();
  v.currentTime = 2.0;
  await new Promise((res, rej) => { v.onseeked = res; setTimeout(() => rej(new Error('seek timeout')), 8000); });
  return { duration, currentTime: v.currentTime, ms: Math.round(performance.now() - t0), seekableEnd: v.seekable.length ? v.seekable.end(0) : 0 };
}, exportedB64).catch(e => ({ error: String(e) }));
ok('Chromium <video> reports a finite duration and seeks to 2.0 s', !seek.error && Number.isFinite(seek.duration) && Math.abs(seek.currentTime - 2.0) < 0.15 && seek.seekableEnd > 2.5, JSON.stringify(seek));
const ffSeek = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', '2.0', '-i', outFile, '-frames:v', '1', '-f', 'image2', path.join(OUT, 'seek-2s.png'), '-y'], { encoding: 'utf8' });
ok('ffmpeg seeks to 2.0 s and decodes a frame', ffSeek.status === 0 && fs.existsSync(path.join(OUT, 'seek-2s.png')) && fs.statSync(path.join(OUT, 'seek-2s.png')).size > 1000, ffSeek.stderr.trim().slice(0, 120));
const cues = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags', '-of', 'json', outFile], { encoding: 'utf8' });
console.log('info: exported WebM has no Cues (seek index); ffmpeg note:', (spawnSync('ffmpeg', ['-hide_banner', '-i', outFile, '-f', 'null', '-'], { encoding: 'utf8' }).stderr.match(/Unknown-sized element[^\n]*/) || ['none'])[0], cues.status === 0 ? '' : '');

// 3. AI without a provider: honest unavailability.
await page.getByRole('tab', { name: 'Picture · Comic · Cards', exact: true }).click();
await page.getByRole('tab', { name: 'AI', exact: true }).click();
await page.fill('[aria-label="Image prompt"]', 'a castle in fog');
const genDisabled = await page.locator('button:has-text("Generate image")').isDisabled();
const letterDisabled = await page.locator('button:has-text("Write lettering")').isDisabled();
const aiNote = await page.textContent('[data-testid=ai-availability]').catch(() => '');
ok('AI buttons disabled when no provider is configured', genDisabled && letterDisabled, aiNote);
const apiImg = await page.evaluate(async () => { const r = await fetch('/api/generate/image', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'a castle in fog' }) }); return { s: r.status, mode: r.headers.get('x-phoenix-generation-mode'), j: await r.json() }; });
ok('AI Image API returns 503 (no placeholder image) without a provider', apiImg.s === 503 && !apiImg.j.image && apiImg.mode !== 'mock', `${apiImg.s} ${apiImg.j.code}`);
const apiLet = await page.evaluate(async () => { const r = await fetch('/api/generate/lettering', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ panels: [{ description: 'x' }], premise: 'y' }) }); return { s: r.status, j: await r.json() }; });
ok('AI Letterer API returns 503 (no placeholder text) without a provider', apiLet.s === 503 && !apiLet.j.lettering, `${apiLet.s} ${apiLet.j.code}`);

ok('no uncaught page errors', errors.length === 0, errors.join(' | '));
console.log(`browser: chromium ${browser.version()} · ffmpeg ${execFileSync('ffmpeg', ['-version'], { encoding: 'utf8' }).split('\n')[0].split(' ')[2]}`);
results.forEach(r => console.log(r));
await browser.close();
