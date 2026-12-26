// Creator Workbench browser test (Playwright + Chromium). Synthetic data only.
// Run: NEXTAUTH_SECRET=<test secret> npx next dev -p 3200   then
//      NEXTAUTH_SECRET=<same> node tests/e2e/workbench.e2e.mjs http://127.0.0.1:3200 <out-dir>
// It mints a local test session cookie with the dev server's own throwaway secret and seeds a
// synthetic production in localStorage. No external services are contacted.
import { createRequire } from 'node:module';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Playwright may be installed globally (NODE_PATH); ESM imports ignore NODE_PATH, require does not.
const { chromium, firefox, webkit } = createRequire(import.meta.url)('playwright');

const BASE = process.argv[2] || 'http://127.0.0.1:3200';
const OUT = process.argv[3] || fs.mkdtempSync('/tmp/wb-e2e-');
const SECRET = process.env.NEXTAUTH_SECRET;
if (!SECRET) throw new Error('NEXTAUTH_SECRET (the dev server test secret) is required');
const PID = 'wb-synthetic-1';
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };

const project = { id: PID, name: 'Synthetic Saga', concept: '', genre: 'fantasy', tone: '', era: '', tech_level: '', magic_system: '', world_overview: '', creation_myth: '', themes: [], current_conflict: '', prophecy_hooks: [], created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };

const engine = process.env.WORKBENCH_BROWSER || 'chromium';
const browserType = { chromium, firefox, webkit }[engine];
if (!browserType) throw new Error('Unsupported WORKBENCH_BROWSER');
const browser = await browserType.launch(process.env.WORKBENCH_BROWSER_PATH ? { executablePath: process.env.WORKBENCH_BROWSER_PATH } : {});
const mobileViewport = process.env.WORKBENCH_MOBILE_VIEWPORT === '1';
if (mobileViewport && engine !== 'chromium') throw new Error('This mobile-viewport smoke uses desktop Chromium only; it is not native mobile.');
const ctx = await browser.newContext(mobileViewport
  ? { acceptDownloads: true, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }
  : { acceptDownloads: true, viewport: { width: 1600, height: 1000 } });
const token = await encode({ token: { sub: '00000000-0000-4000-8000-000000000001', email: 'synthetic@example.invalid', name: 'Synthetic' }, secret: SECRET });
const host = new URL(BASE).hostname;
await ctx.addCookies([{ name: 'next-auth.session-token', value: token, domain: host, path: '/', httpOnly: true, sameSite: 'Lax' }]);
await ctx.addInitScript(([key, p]) => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([p])); }, ['phoenix_projects', project]);
// Force negotiation into MP4 without mocking the encoder or encoded bytes.
const forceMp4 = process.env.WORKBENCH_FORCE_MP4 === '1';
const fullHD = process.env.WORKBENCH_FULL_HD === '1';
const minMotionFps = process.env.WORKBENCH_MIN_MOTION_FPS === undefined
  ? null : Number(process.env.WORKBENCH_MIN_MOTION_FPS);
if (minMotionFps !== null && (!Number.isFinite(minMotionFps) || minMotionFps <= 0)) throw new Error('Invalid motion FPS qualification threshold.');
const minVideoFps = process.env.WORKBENCH_MIN_VIDEO_FPS === undefined ? null : Number(process.env.WORKBENCH_MIN_VIDEO_FPS);
if (minVideoFps !== null && (!Number.isFinite(minVideoFps) || minVideoFps <= 0)) throw new Error('Invalid edited-video FPS qualification threshold.');
const width = fullHD ? 1920 : 1280, height = fullHD ? 1080 : 720;
if (forceMp4) await ctx.addInitScript(() => {
  const native = MediaRecorder.isTypeSupported.bind(MediaRecorder);
  MediaRecorder.isTypeSupported = mime => !mime.startsWith('video/webm') && native(mime);
});
// Observe the app-created Blob type without replacing recording or encoding.
await ctx.addInitScript(() => {
  const create = URL.createObjectURL.bind(URL);
  window.workbenchBlobTypes = new Map();
  URL.createObjectURL = blob => { const url = create(blob); window.workbenchBlobTypes.set(url, blob.type); return url; };
});
// Observe real canvas draws without replacing drawing or recording.
await ctx.addInitScript(() => {
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  window.workbenchPaintTimes = {};
  window.workbenchVideoDraws = [];
  CanvasRenderingContext2D.prototype.drawImage = function (...args) {
    const key = this.canvas.dataset?.testid;
    if (key && window.workbenchPaintTimes[key]) window.workbenchPaintTimes[key].push(performance.now());
    if (key === 'video-canvas' && args[0] instanceof HTMLVideoElement) { window.workbenchVideoDraws.push({time:args[0].currentTime,ready:args[0].readyState,seeking:args[0].seeking}); if(window.workbenchVideoDraws.length>120)window.workbenchVideoDraws.shift(); }
    return draw.apply(this, args);
  };
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
const waitStatus = (re, sel = 'wb-status', timeout = 30000) => page.waitForFunction(([s, src]) => new RegExp(src).test(document.querySelector(`[data-testid=${s}]`)?.textContent || ''), [sel, re.source], { timeout });

await page.goto(`${BASE}/universe/${PID}/workbench`, { timeout: 120000 });
await page.waitForSelector('[data-testid=wb-canvas]', { timeout: 120000 });
ok('workbench route renders behind auth', await page.isVisible('text=Creator Workbench'));
if (mobileViewport) {
  await page.getByRole('tab',{name:'Video',exact:true}).tap();
  ok('emulated touch opens Video tab',await page.locator('[data-testid=video-canvas]').isVisible());
  await page.getByRole('tab',{name:'Picture · Comic · Cards',exact:true}).tap();
  ok('emulated touch returns to Picture tab',await page.locator('[data-testid=wb-canvas]').isVisible());
}

// Synthetic photo: blue→green gradient with a red "object" square at (180..240, 120..180).
const photoB64 = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 400; c.height = 300;
  const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 400, 300);
  gr.addColorStop(0, '#2a5bd7'); gr.addColorStop(1, '#3fbf7f'); g.fillStyle = gr; g.fillRect(0, 0, 400, 300);
  g.fillStyle = '#ff0000'; g.fillRect(180, 120, 60, 60);
  return c.toDataURL('image/png').split(',')[1];
});
const photo = path.join(OUT, 'synthetic-photo.png');
fs.writeFileSync(photo, Buffer.from(photoB64, 'base64'));
const notImage = path.join(OUT, 'notes.txt');
fs.writeFileSync(notImage, 'not an image');

const fileInput = label => page.locator(`label:has-text("${label}") input[type=file]`).first();

// Negative: non-image as photo.
await fileInput('Open photo…').setInputFiles(notImage);
await waitStatus(/not an image/);
ok('open photo rejects a non-image file', true);

await fileInput('Open photo…').setInputFiles(photo);
await waitStatus(/Opened synthetic-photo\.png \(400×300/);
ok('open photo loads at native size', true);

const pixel = (x, y) => page.evaluate(([x, y]) => Array.from(document.querySelector('[data-testid=wb-canvas]').getContext('2d').getImageData(x, y, 1, 1).data), [x, y]);
const before = await pixel(210, 150);
const corner = await pixel(20, 20);
ok('red object present before Magic Erase', before[0] > 200 && before[1] < 40, before.join(','));

// Magic Erase: paint across the square, then Erase.
await page.getByRole('button', { name: 'Magic Erase', exact: true }).click();
await page.locator('#wb-brush').fill('110');
// In a narrow viewport the brush control is below the canvas: scroll back
// before calculating coordinates. Use real touch dispatch in touch emulation.
const pictureCanvas = page.locator('[data-testid=wb-canvas]');
await pictureCanvas.scrollIntoViewIfNeeded();
const box = await pictureCanvas.boundingBox();
const toScreen = (x, y) => [box.x + (x / 400) * box.width, box.y + (y / 300) * box.height];
const touch = mobileViewport ? await ctx.newCDPSession(page) : null;
for (let y = 118; y <= 182; y += 8) {
  const [sx, sy] = toScreen(176, y), [ex, ey] = toScreen(244, y);
  if (touch) {
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:sx,y:sy}]});
    for(let i=1;i<=6;i++) await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:sx+(ex-sx)*i/6,y:sy+(ey-sy)*i/6}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  } else {
    await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(ex, ey, { steps: 6 }); await page.mouse.up();
  }
}
await touch?.detach();
await page.getByRole('button', { name: 'Erase', exact: true }).click();
await waitStatus(/Magic Erase filled [\d,]+ px \(texture\)/);
// Mask overlay hides when leaving the Magic tool; inspect the picture with the select tool.
await page.click('button:has-text("Select / move")');
const after = await pixel(210, 150);
const neighbour = await pixel(160, 150);
ok('Magic Erase removed the red object', !(after[0] > 200 && after[1] < 60), `centre ${after.join(',')}`);
ok('Magic Erase fill blends with surroundings', Math.abs(after[2] - neighbour[2]) < 60 && Math.abs(after[1] - neighbour[1]) < 60, `centre ${after.slice(0, 3)} vs left ${neighbour.slice(0, 3)}`);
ok('pixels outside the erase area untouched', JSON.stringify(await pixel(20, 20)) === JSON.stringify(corner), corner.join(','));

// Undo restores the object.
await page.getByRole('button', { name: 'Undo', exact: true }).click();
const undone = await pixel(210, 150);
ok('Undo restores the erased object', undone[0] > 200 && undone[1] < 40, undone.join(','));

// Looks.
await page.click('button:has-text("Noir")');
const noir = await pixel(30, 30);
ok('Noir look renders greyscale', Math.abs(noir[0] - noir[1]) < 6 && Math.abs(noir[1] - noir[2]) < 6, noir.join(','));
await page.click('button:has-text("Original")');

// Comic: 2×2 on current canvas, then put art into panel 1.
await page.getByRole('tab', { name: 'Comic', exact: true }).click();
await page.selectOption('#wb-page', 'current');
await page.click('button:has-text("2 × 2 grid")');
await page.click('button:has-text("Apply page layout")');
await waitStatus(/with 4 panels/);
ok('comic layout creates 4 panel frames', (await page.locator('aside[aria-label="Layers and properties"] button:has-text("Frame ·")').count()) === 4);
await page.click('aside[aria-label="Layers and properties"] button:has-text("Panel 1")');
await fileInput('Fill selected frame…').setInputFiles(photo);
await waitStatus(/Image placed in frame/);
ok('art placed inside a selected panel', await page.isVisible('text=Frame · Panel 1 (art)'));

// Lettering + stickers.
await page.getByRole('tab', { name: 'Lettering', exact: true }).click();
await page.click('button:has-text("Speech balloon")');
await page.fill('#wb-text', 'Synthetic dialogue');
ok('speech balloon added and editable', await page.isVisible('text=Balloon · Synthetic dialogue'));
await page.click('button:has-text("SFX — impact")');
await page.getByRole('tab', { name: 'Stickers', exact: true }).click();
await page.click('button[aria-label="Add POW burst sticker"]');
ok('sticker added as a layer', await page.isVisible('text=Image · POW burst'));
await page.locator('[data-testid=wb-canvas]').screenshot({ path: path.join(OUT, 'workbench-comic.png') });
await page.keyboard.press('Delete');
ok('Delete key removes the selected layer', !(await page.isVisible('text=Image · POW burst')));

// Export PNG.
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Export PNG")')]);
const pngPath = path.join(OUT, 'export.png'); await dl.saveAs(pngPath);
const png = fs.readFileSync(pngPath);
ok('PNG export is a real PNG', png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && png.length > 1000, `${png.length} bytes`);

// Save, reload, load.
await page.getByRole('button', { name: 'Save', exact: true }).click();
await waitStatus(/Saved in this browser/);
await page.reload();
await page.waitForSelector('[data-testid=wb-canvas]');
await page.getByRole('button', { name: 'Load', exact: true }).click();
await waitStatus(/Loaded project from this browser/);
ok('saved project restores layers after reload', await page.isVisible('text=Balloon · Synthetic dialogue') && await page.isVisible('text=Frame · Panel 1 (art)'));

// Negative: bad project file keeps current work.
const badJson = path.join(OUT, 'bad-project.json');
fs.writeFileSync(badJson, JSON.stringify({ format: 'phoenix-creator-workbench', doc: { width: 99999, height: 10, objects: [] }, base: null }));
await fileInput('Open project…').setInputFiles(badJson);
await waitStatus(/Could not load from bad-project\.json: Invalid canvas size\. Current work kept/);
ok('invalid project file rejected, work kept', await page.isVisible('text=Balloon · Synthetic dialogue'));
const evilJson = path.join(OUT, 'remote-image-project.json');
fs.writeFileSync(evilJson, JSON.stringify({ format: 'phoenix-creator-workbench', doc: { width: 100, height: 100, objects: [{ id: 'x', kind: 'image', x: 0, y: 0, w: 10, h: 10, src: 'https://example.invalid/track.png', label: 'x' }] }, base: null }));
await fileInput('Open project…').setInputFiles(evilJson);
await waitStatus(/Image layers must be embedded images/);
ok('project with remote image URL rejected', true);

// Use the browser's actual encoded output, not the negotiated MIME as proof.
async function checkDownload(download, stem, section, timelineSeconds, withAudio = false) {
  const filename = download.suggestedFilename();
  const ext = path.extname(filename);
  const mime = ext === '.mp4' ? 'video/mp4' : 'video/webm';
  ok(stem + ' uses the correct filename', filename === stem + ext && ['.webm', '.mp4'].includes(ext) && (!forceMp4 || ext === '.mp4'), filename);
  const dest = path.join(OUT, filename);
  await download.saveAs(dest);
  const buf = fs.readFileSync(dest);
  const header = ext === '.mp4' ? buf.subarray(4, 8).toString() === 'ftyp' : buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  ok(stem + ' bytes match filename', header && buf.length > 1000, `${buf.length} bytes`);
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_format', '-show_streams', '-of', 'json', dest], { encoding: 'utf8' }));
  const format = probe.format.format_name;
  const video = probe.streams.find(s => s.codec_type === 'video');
  ok(stem + ' independently probes container and streams', (ext === '.mp4' ? format.includes('mp4') : format.includes('webm')) && video?.width === width && video?.height === height && (!withAudio || probe.streams.some(s => s.codec_type === 'audio')), format);
  const decodedFrames = Number(video?.nb_read_frames);
  const measuredFps = decodedFrames / Number(probe.format.duration);
  ok(stem + ' actual encoded frames decoded', Number.isSafeInteger(decodedFrames) && decodedFrames > 0 && Number.isFinite(measuredFps),
    decodedFrames + ' decoded frames / ' + probe.format.duration + ' s = ' + measuredFps.toFixed(2) + ' frames/s (not CFR)');
  if (section === 'motion' && minMotionFps !== null)
    ok('motion encoded FPS meets named performance gate', measuredFps >= minMotionFps, measuredFps.toFixed(2) + ' vs ' + minMotionFps + ' minimum');
  if (section === 'video' && minVideoFps !== null)
    ok('edited video encoded FPS meets named performance gate', measuredFps >= minVideoFps, measuredFps.toFixed(2) + ' vs ' + minVideoFps + ' minimum');
  ok(stem + ' encoded duration agrees with timeline', Math.abs(Number(probe.format.duration) - timelineSeconds) < 1, probe.format.duration);
  // The test fixture has colored source content. White title text over a black
  // missing clip must not qualify as a decoded source frame.
  const sampleTimes = section === 'video' ? [0.25, 0.75, 1.5, 2.5, 3] : [0.25, 0.75, 1.5, timelineSeconds / 2];
  for (const sampleTime of sampleTimes) {
    const rgb = execFileSync('ffmpeg', ['-v','error','-ss',String(sampleTime),'-i',dest,'-frames:v','1','-vf','scale=32:32','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
    let chromatic = 0;
    for (let i = 0; i + 2 < rgb.length; i += 3)
      if (Math.max(rgb[i], rgb[i+1], rgb[i+2]) - Math.min(rgb[i], rgb[i+1], rgb[i+2]) > 15) chromatic++;
    ok(stem + ' decoded colored source at ' + sampleTime.toFixed(2) + 's', rgb.length === 32*32*3 && chromatic >= 256, chromatic + '/1024 chromatic pixels');
  }
  const media = await page.locator(`section:has([data-testid=${section}-canvas]) a:has-text("Download video")`).evaluate(async a => {
    const mime = window.workbenchBlobTypes.get(a.href);
    const v = document.createElement('video'); v.preload = 'auto'; v.muted = true;
    const wait = (predicate, label) => new Promise((resolve, reject) => {
      const events = ['loadedmetadata','loadeddata','canplay','seeked','timeupdate'];
      const cleanup = () => { clearTimeout(timer); clearInterval(poll); for (const event of events) v.removeEventListener(event, check); v.removeEventListener('error', fail); };
      const fail = () => { cleanup(); reject(new Error('Media playback failed: ' + label)); };
      const check = () => { if (v.error) { fail(); return; } if (predicate()) { cleanup(); resolve(); } };
      const timer = setTimeout(() => { cleanup(); reject(new Error('Media metadata/seek timed out: ' + label)); }, 10000);
      const poll = setInterval(check, 50);
      for (const event of events) v.addEventListener(event, check);
      v.addEventListener('error', fail);
      check();
    });
    const decoded = () => v.readyState >= 2 && !v.seeking && v.videoWidth > 0;
    v.src = a.href;
    try {
      await wait(() => decoded() && Number.isFinite(v.duration) && v.duration > 0, 'initial decoded frame');
      const seeks = [];
      for(const fraction of [0.5, 0.8, 0.2, 0.5]) {
        const target = v.duration * fraction;
        v.currentTime = target;
        await wait(() => decoded() && Math.abs(v.currentTime - target) < 0.1, 'decoded seek to ' + fraction);
        seeks.push({ target, actual:v.currentTime, readyState:v.readyState });
      }
      return { mime, duration:v.duration, time:v.currentTime, width:v.videoWidth, seeks };
    } finally { v.removeAttribute('src'); v.load(); }
  });
  ok(stem + ' Blob MIME and seek agree', media.mime === mime && Number.isFinite(media.duration) && Math.abs(media.time - media.duration / 2) < 0.1 && media.width === width && media.seeks.length === 4 && media.seeks.every(s => s.readyState >= 2 && Math.abs(s.target - s.actual) < 0.1), JSON.stringify(media));
}

// Send to Motion: render a short motion comic.
await page.click('button:has-text("Send to Motion")');
await waitStatus(/Loaded page 400×300 with 4 panels/, 'motion-status');
ok('page + panels handed to Motion', true);
if (fullHD) await page.selectOption('#mo-aspect', '16:9-hd');
ok('motion canvas matches selected native resolution', await page.locator('[data-testid=motion-canvas]').getAttribute('width') === String(width) && await page.locator('[data-testid=motion-canvas]').getAttribute('height') === String(height));
await page.locator('#mo-hold').fill('0.5');
await page.locator('#mo-move').fill('0.3');
await page.evaluate(() => { window.workbenchPaintTimes['motion-recording-canvas'] = []; window.workbenchPaintTimes['motion-canvas'] = []; });
await page.click('button:has-text("Export video") >> nth=0');
await waitStatus(/Rendered [\d.]+ MB video\/(webm|mp4)/, 'motion-status', 60000);
const paintTimes = await page.evaluate(() => window.workbenchPaintTimes['motion-recording-canvas']);
const paintHz = (paintTimes.length - 1) * 1000 / (paintTimes.at(-1) - paintTimes[0]);
ok('motion actual canvas paints respect presentation budget', paintTimes.length > 10 && paintHz >= 15 && paintHz <= 35, `${paintTimes.length} draws; ${paintHz.toFixed(2)} draws/s (not encoded FPS)`);
const motionStatus = await page.textContent('[data-testid=motion-status]');
const motionSeconds = Number(motionStatus.match(/ · ([\d.]+) s timeline/)[1]);
const [mdl] = await Promise.all([page.waitForEvent('download'), page.click('section:has([data-testid=motion-canvas]) a:has-text("Download video")')]);
await checkDownload(mdl, 'motion-comic', 'motion', motionSeconds);

// Send to Video, add a still, trim, title, export.
await page.click('button:has-text("Send to Video")');
await waitStatus(/Added Motion comic/, 'video-status');
if (fullHD) await page.selectOption('#video-resolution', '1080');
ok('video canvas matches selected native resolution', await page.locator('[data-testid=video-canvas]').getAttribute('width') === String(width) && await page.locator('[data-testid=video-canvas]').getAttribute('height') === String(height));
await page.locator('section:has([data-testid=video-canvas]) label:has-text("Add clips") input').setInputFiles(photo);
await waitStatus(/Added synthetic-photo\.png \(3\.0 s\)/, 'video-status');
await page.fill('[aria-label="Duration for synthetic-photo.png"]', '1.5');
await page.click('button:has-text("+ Title")');
await page.fill('[aria-label="Title text"]', 'THE END');
await page.fill('[aria-label="Out point for Motion comic"]', '2');
ok('trim updates timeline length', (await page.textContent('section:has([data-testid=video-canvas])')).includes('/ 3.5 s'));
// Rapid scrub requests used to race the fallback timeout and paint stale source
// pixels. Decode an independent reference using the same browser sampling path;
// FFmpeg independently checks the file's actual decoded pixels above.
const motionPath = path.join(OUT, mdl.suggestedFilename());
const targetPixels = execFileSync('ffmpeg', ['-v','error','-ss','0.75','-i',motionPath,'-frames:v','1','-vf','scale=32:32','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
ok('independent scrub reference is a decoded RGB frame', targetPixels.length === 32*32*3);
const reference = await page.locator('section:has([data-testid=motion-canvas]) a:has-text("Download video")').evaluate(async a => {
  const v=document.createElement('video');v.preload='auto';v.muted=true;
  const wait=(condition,label)=>new Promise((resolve,reject)=>{
    let timer; const events=['loadeddata','seeked','canplay','timeupdate'];
    const clean=()=>{clearTimeout(timer);for(const e of events)v.removeEventListener(e,check);v.removeEventListener('error',fail);};
    const fail=()=>{clean();reject(new Error('Reference decode failed '+label));};
    const check=()=>{if(v.error){fail();return;}if(condition()){clean();resolve();}};
    timer=setTimeout(()=>{clean();reject(new Error('Reference decode timeout '+label));},10000);
    for(const e of events)v.addEventListener(e,check);v.addEventListener('error',fail);check();
  });
  v.src=a.href;
  try {
    await wait(()=>v.readyState>=2 && !v.seeking && v.videoWidth>0,'initial');
    v.currentTime=0.75;
    await wait(()=>v.readyState>=2 && !v.seeking && Math.abs(v.currentTime-0.75)<0.04,'seek');
    const actual=document.querySelector('[data-testid=video-canvas]');
    const native=document.createElement('canvas');native.width=actual.width;native.height=actual.height;
    const n=native.getContext('2d');n.fillStyle='#000';n.fillRect(0,0,native.width,native.height);
    const scale=Math.min(native.width/v.videoWidth,native.height/v.videoHeight);
    n.drawImage(v,(native.width-v.videoWidth*scale)/2,(native.height-v.videoHeight*scale)/2,v.videoWidth*scale,v.videoHeight*scale);
    const sample=document.createElement('canvas');sample.width=32;sample.height=32;
    const sc=sample.getContext('2d');sc.drawImage(native,0,0,32,32);
    return Array.from(sc.getImageData(0,0,32,32).data);
  } finally {v.removeAttribute('src');v.load();}
});
const playhead = page.getByRole('slider', { name: 'Video playhead' });
await playhead.fill('1.5');
await playhead.fill('2.8');
await playhead.fill('0.75');
const preview = await page.waitForFunction(expected => {
  const source = document.querySelector('[data-testid=video-canvas]');
  const c = document.createElement('canvas'); c.width=32;c.height=32;
  const ctx=c.getContext('2d');ctx.drawImage(source,0,0,32,32);
  const data=ctx.getImageData(0,0,32,32).data;
  let difference=0;
  // Exclude the lower title overlay; compare actual source imagery.
  for(let i=0;i<32*22;i++) for(let ch=0;ch<3;ch++) difference+=Math.abs(data[i*4+ch]-expected[i*4+ch]);
  const average=difference/(32*22*3);
  window.workbenchScrubDiff=average;
  const draw=window.workbenchVideoDraws.at(-1);
  return average < 8 && draw && !draw.seeking && draw.ready>=2 && Math.abs(draw.time-0.75)<0.04 ? {average,draw} : false;
}, reference, {timeout:10000}).catch(async e => {
  console.error('SCRUB DIAGNOSTIC', JSON.stringify(await page.evaluate(()=>({difference:window.workbenchScrubDiff,draws:window.workbenchVideoDraws,slider:document.querySelector('[aria-label="Video playhead"]')?.value,status:document.querySelector('[data-testid=video-status]')?.textContent}))));
  await page.screenshot({path:path.join(OUT,'scrub-failure.png')}); throw e;
});
ok('rapid scrub displays latest decoded source frame', true, JSON.stringify(await preview.jsonValue()));

await page.click('section:has([data-testid=video-canvas]) button:has-text("Export video")');
await waitStatus(/Exported [\d.]+ MB video\/(webm|mp4) · 3\.5 s|Audio mixer|Recorded audio|No partial|No unverified|failed|timed out/i, 'video-status', 60000);
const terminalVideoStatus = await page.textContent('[data-testid=video-status]');
if (!/Exported [\d.]+ MB video\/(webm|mp4) · 3\.5 s/.test(terminalVideoStatus)) {
  ok('video export completed', false, terminalVideoStatus);
  await browser.close();
  process.exit(1);
}
const [vdl] = await Promise.all([page.waitForEvent('download'), page.click('section:has([data-testid=video-canvas]) a:has-text("Download video")')]);
await checkDownload(vdl, 'workbench-edit', 'video', 3.5, true);
const videoSection = page.locator('section:has([data-testid=video-canvas])');
const previousUrl = await videoSection.locator('a:has-text("Download video")').getAttribute('href');
await videoSection.getByRole('button', { name: 'Export video', exact: true }).click();
await waitStatus(/Recording in real time/, 'video-status');
await videoSection.getByRole('button', { name: 'Cancel export', exact: true }).click();
await waitStatus(/Recording cancelled/, 'video-status');
ok('cancelled export preserves previous valid download', await videoSection.locator('a:has-text("Download video")').getAttribute('href') === previousUrl && await videoSection.getByRole('button', { name: 'Export video', exact: true }).isEnabled());

// Cards (last: replaces the canvas).
await page.getByRole('tab', { name: 'Picture · Comic · Cards', exact: true }).click();
await page.getByRole('tab', { name: 'Cards', exact: true }).click();
await page.click('button:has-text("Trading card")');
ok('trading card template sets 750×1050 canvas', await page.isVisible('text=Canvas 750×1050'));
await page.screenshot({ path: path.join(OUT, 'workbench-card.png') });

ok('no uncaught page errors', errors.length === 0, errors.join(' | '));
console.log(`browser: ${engine} ${browser.version()} · forced MP4: ${forceMp4} · resolution: ${width}×${height}`);
await browser.close();
