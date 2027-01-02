// Offline browser playback/decode of actual completed master files.
// WORKBENCH_BROWSER=firefox node tests/e2e/workbench-master-playback.e2e.mjs <file.mp4> [...]
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const { chromium, firefox, webkit } = createRequire(import.meta.url)('playwright');
const engine = process.env.WORKBENCH_BROWSER || 'chromium';
const type = { chromium, firefox, webkit }[engine];
const files = process.argv.slice(2);
if (!type || !files.length) throw new Error('Provide a valid WORKBENCH_BROWSER and one or more master MP4 files.');
const browser = await type.launch(process.env.WORKBENCH_BROWSER_PATH ? { executablePath: process.env.WORKBENCH_BROWSER_PATH } : {});
try {
  const page = await browser.newPage();
  for (const file of files) {
    const data = (await readFile(file)).toString('base64');
    const result = await page.evaluate(async base64 => {
      const video = document.createElement('video');
      video.muted = true; video.preload = 'auto'; document.body.append(video);
      const blob = new Blob([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], { type: 'video/mp4' });
      const url = URL.createObjectURL(blob);
      try {
        return await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Seek/decode timed out.')), 15000);
          video.onerror = () => { clearTimeout(timer); reject(new Error(video.error?.message || 'Video decoding failed.')); };
          video.onloadedmetadata = () => { video.currentTime = video.duration / 2; };
          video.onseeked = () => {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = video.videoWidth; canvas.height = video.videoHeight;
              const ctx = canvas.getContext('2d'); ctx.drawImage(video, 0, 0);
              const pixel = Array.from(ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data);
              clearTimeout(timer);
              resolve({ width: video.videoWidth, height: video.videoHeight, duration: video.duration, seek: video.currentTime, pixel });
            } catch (e) { clearTimeout(timer); reject(e); }
          };
          video.src = url;
        });
      } finally { video.removeAttribute('src'); video.load(); video.remove(); URL.revokeObjectURL(url); }
    }, data);
    assert.equal(result.width, 1920); assert.equal(result.height, 1080);
    assert.ok(Number.isFinite(result.duration) && result.duration > 0);
    assert.ok(Math.abs(result.seek - result.duration / 2) < 0.1);
    assert.equal(result.pixel[3], 255);
    console.log('PASS', engine, browser.version(), file, JSON.stringify(result));
  }
} finally { await browser.close(); }
