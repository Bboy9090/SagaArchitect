// LIVE OpenAI smoke test for the Creator Workbench AI tools. Spends real money (small):
// exactly ONE image generation and ONE lettering completion per run. Run only with the owner's approval.
// Server: AI_PROVIDER=openai OPENAI_API_KEY=<real key or proxy placeholder> OPENAI_IMAGE_QUALITY=low \
//         NEXTAUTH_SECRET=<s> npx next dev -p 3203
// Run:    NEXTAUTH_SECRET=<s> node tests/e2e/workbench-live-openai.e2e.mjs http://127.0.0.1:3203 <out-dir>
// Behind an HTTPS proxy (e.g. cloud containers) also start the server with NODE_USE_ENV_PROXY=1 (Node >= 22.21),
// because Node's built-in fetch — used by the OpenAI SDK — ignores HTTPS_PROXY otherwise.
// First live pass: 2026-12-25, 7/7 (gpt-image-2 low 1536x1024 + gpt-4o-mini lettering).
import { createRequire } from 'node:module';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:3203';
const OUT = process.argv[3] || fs.mkdtempSync('/tmp/wb-live-openai-');
const SECRET = process.env.NEXTAUTH_SECRET;
if (!SECRET) throw new Error('NEXTAUTH_SECRET (the dev server test secret) is required');
const USER = '00000000-0000-4000-8000-0000000000d1';
const PID = 'wb-live-openai';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };

const project = { id: PID, name: 'Live Smoke Saga', concept: '', genre: 'noir', tone: '', era: '', tech_level: '', magic_system: '', world_overview: '', creation_myth: '', themes: [], current_conflict: '', prophecy_hooks: [], created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
await ctx.addCookies([{ name: 'next-auth.session-token', value: await encode({ token: { sub: USER, id: USER, email: 'synthetic@example.invalid' }, secret: SECRET }), domain: new URL(BASE).hostname, path: '/', httpOnly: true, sameSite: 'Lax' }]);
await ctx.addInitScript(([k, p]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify([p])); }, ['phoenix_projects', project]);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
// Record every AI request the page makes, to prove the spend cap (1 image + 1 lettering).
const aiCalls = [];
page.on('response', async r => {
  const u = new URL(r.url());
  if (u.pathname === '/api/generate/image' || u.pathname === '/api/generate/lettering') {
    let j = {}; try { j = await r.json(); } catch {}
    aiCalls.push({ path: u.pathname, status: r.status(), mode: r.headers()['x-phoenix-generation-mode'], provider: j.provider, model: j.model, bytes: j.bytes, items: Array.isArray(j.lettering) ? j.lettering.length : undefined, error: j.code });
  }
});
const waitStatus = (re, timeout = 180000) => page.waitForFunction(src => new RegExp(src).test(document.querySelector('[data-testid=wb-status]')?.textContent || ''), re.source, { timeout });

await page.goto(`${BASE}/universe/${PID}/workbench`, { timeout: 120000 });
await page.waitForSelector('[data-testid=wb-canvas]', { timeout: 120000 });
await page.getByRole('tab', { name: 'Comic', exact: true }).click();
await page.selectOption('#wb-page', 'current');
await page.click('button:has-text("Two tiers")');
await page.click('button:has-text("Apply page layout")');
await waitStatus(/with 2 panels/);

await page.getByRole('tab', { name: 'AI', exact: true }).click();
await page.waitForFunction(() => /AI provider: openai\. Lettering available\. Image generation available\./.test(document.querySelector('[data-testid=ai-availability]')?.textContent || ''), null, { timeout: 30000 });
ok('AI panel reports the live OpenAI provider', true);

// 1 live image → panel 1.
await page.click('aside[aria-label="Layers and properties"] button:has-text("Panel 1")');
await page.selectOption('[aria-label="Place generated image"]', 'frame');
await page.selectOption('[aria-label="Image shape"]', '1536x1024');
await page.fill('[aria-label="Image prompt"]', 'A lone courier sprinting across smoky rooftops at dusk, city lights below');
let t0 = Date.now();
await page.click('button:has-text("Generate image")');
await page.waitForFunction(() => /AI image placed|AI Image failed/.test(document.querySelector('[data-testid=wb-status]')?.textContent || ''), null, { timeout: 180000 });
const imgStatus = await page.textContent('[data-testid=wb-status]');
const imgMs = Date.now() - t0;
ok('live OpenAI image generated and placed in panel 1', /AI image placed \(openai · gpt-image-2\)/.test(imgStatus) && await page.isVisible('text=Frame · Panel 1 (art)'), `${imgStatus} · ${imgMs} ms`);
const imgDims = await page.evaluate(() => {
  const imgs = [...document.images].filter(i => i.src.startsWith('data:image/png') || i.src.startsWith('data:image/jpeg') || i.src.startsWith('data:image/webp'));
  return imgs.map(i => [i.naturalWidth, i.naturalHeight]);
}).catch(() => []);

// 1 live lettering completion → balloons in both panels.
await page.fill('[aria-label="Scene premise"]', 'A courier escapes rooftop pursuers and finds an unexpected ally');
await page.fill('[aria-label="Panel 1 description"]', 'Courier sprints across rooftops, pursuers behind');
await page.fill('[aria-label="Panel 2 description"]', 'A hooded stranger offers a hand at the roof edge');
t0 = Date.now();
await page.click('button:has-text("Write lettering")');
await page.waitForFunction(() => /AI wrote \d+ lettering items|AI Letterer failed/.test(document.querySelector('[data-testid=wb-status]')?.textContent || ''), null, { timeout: 120000 });
const letStatus = await page.textContent('[data-testid=wb-status]');
const letMs = Date.now() - t0;
ok('live OpenAI lettering returned usable items', /AI wrote \d+ lettering items/.test(letStatus), `${letStatus} · ${letMs} ms`);
const lettering = await page.locator('ol li').allTextContents();
if (/AI wrote/.test(letStatus)) {
  await page.click('button:has-text("Place all")');
  await waitStatus(/Placed \d+ balloons without overlaps/);
}
const balloons = (await page.locator('aside[aria-label="Layers and properties"] button').allTextContents()).filter(t => t.startsWith('Balloon ·'));
ok('live lettering placed as balloons in the page', balloons.length >= 2, `${balloons.length} balloons`);

const images = aiCalls.filter(c => c.path === '/api/generate/image');
const letters = aiCalls.filter(c => c.path === '/api/generate/lettering');
ok('spend cap held: exactly 1 image + 1 lettering request', images.length === 1 && letters.length === 1, JSON.stringify(aiCalls));
ok('both responses are marked live (no placeholder)', aiCalls.every(c => c.mode === 'live' && c.status === 200), JSON.stringify(aiCalls.map(c => [c.status, c.mode])));
await page.locator('[data-testid=wb-canvas]').screenshot({ path: path.join(OUT, 'live-openai-page.png') });
fs.writeFileSync(path.join(OUT, 'live-openai-evidence.json'), JSON.stringify({ at: new Date().toISOString(), aiCalls, imgMs, letMs, imgDims, lettering }, null, 2));

ok('no uncaught page errors', errors.length === 0, errors.join(' | '));
console.log(`browser: chromium ${browser.version()}`);
console.log('lettering:', JSON.stringify(lettering));
results.forEach(r => console.log(r));
await browser.close();
