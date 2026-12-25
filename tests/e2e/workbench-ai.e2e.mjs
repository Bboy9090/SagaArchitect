// Creator Workbench AI tools — browser + API test (Playwright + Chromium). Synthetic data only.
// Server A (live path, no paid calls): node tests/e2e/mock_provider.js &
//   AI_PROVIDER=openai OPENAI_API_KEY=dummy-local-mock OPENAI_BASE_URL=http://127.0.0.1:9911/v1 NEXTAUTH_SECRET=<s> npx next dev -p 3200
// Server B (no provider): NEXTAUTH_SECRET=<s> npx next dev -p 3201 (separate checkout or after stopping A)
// Run: NEXTAUTH_SECRET=<s> node tests/e2e/workbench-ai.e2e.mjs <mode: live|noprovider> <base-url> <out-dir>
import { createRequire } from 'node:module';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';

const { chromium, request } = createRequire(import.meta.url)('playwright');
const MODE = process.argv[2] || 'live';
const BASE = process.argv[3] || 'http://127.0.0.1:3200';
const OUT = process.argv[4] || fs.mkdtempSync('/tmp/wb-ai-e2e-');
const SECRET = process.env.NEXTAUTH_SECRET;
if (!SECRET) throw new Error('NEXTAUTH_SECRET (the dev server test secret) is required');
const USER = '00000000-0000-4000-8000-0000000000a1';
const PID = 'wb-ai-synthetic';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} [${MODE}] ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };

const token = await encode({ token: { sub: USER, id: USER, email: 'synthetic@example.invalid' }, secret: SECRET });
const host = new URL(BASE).hostname;
const cookie = { name: 'next-auth.session-token', value: token, domain: host, path: '/', httpOnly: true, sameSite: 'Lax' };

// ── API checks ──
const anon = await request.newContext({ baseURL: BASE });
const anonRes = await anon.post('/api/generate/image', { data: { prompt: 'a rooftop at night' } });
ok('AI Image requires sign-in (401 without session)', anonRes.status() === 401, String(anonRes.status()));
ok('AI Letterer requires sign-in (401 without session)', (await anon.post('/api/generate/lettering', { data: { panels: [{}], premise: 'x' } })).status() === 401);
const api = await request.newContext({ baseURL: BASE, storageState: { cookies: [{ ...cookie, expires: -1, secure: false }], origins: [] } });
const bad = await api.post('/api/generate/image', { data: { prompt: 'hi' } });
ok('invalid prompt rejected with 400', bad.status() === 400, JSON.stringify(await bad.json()));
ok('malformed JSON rejected with 400', (await api.post('/api/generate/lettering', { data: '{nope', headers: { 'content-type': 'application/json' } })).status() === 400);

if (MODE === 'noprovider') {
  const img = await api.post('/api/generate/image', { data: { prompt: 'a castle in fog', size: '1536x1024' } });
  const body = await img.json();
  ok('no provider: AI Image is unavailable (503), returns no image', img.status() === 503 && body.code === 'AI_PROVIDER_NOT_CONFIGURED' && !body.image, `${img.status()} ${body.code}`);
  const let_ = await api.post('/api/generate/lettering', { data: { panels: [{ description: 'a' }, { description: 'b' }], premise: 'test' } });
  const lb = await let_.json();
  ok('no provider: AI Letterer is unavailable (503), returns no text', let_.status() === 503 && lb.code === 'AI_PROVIDER_NOT_CONFIGURED' && !lb.lettering, `${let_.status()} ${lb.code}`);
  const st = await (await api.get('/api/workbench/ai-status')).json();
  ok('ai-status reports no provider truthfully', st.ok === true && st.text === false && st.image === false && st.provider === null, JSON.stringify(st));
  ok('ai-status requires sign-in', (await anon.get('/api/workbench/ai-status')).status() === 401);
  let last = 0;
  for (let i = 0; i < 20; i++) last = (await api.post('/api/generate/image', { data: { prompt: 'rate limit probe ' + i } })).status();
  ok('AI Image rate limit enforced before anything else (20/hour per user → 429)', last === 429, String(last));
  results.forEach(r => console.log(r));
  process.exit();
}

// ── Browser checks (live path via local mock provider) ──
const project = { id: PID, name: 'AI Synthetic Saga', concept: '', genre: '', tone: '', era: '', tech_level: '', magic_system: '', world_overview: '', creation_myth: '', themes: [], current_conflict: '', prophecy_hooks: [], created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
await ctx.addCookies([cookie]);
const canonCharacters = [
  { id: 'c-kai', universe_id: PID, faction_id: 'f-iron', name: 'Kai Jax', title: 'The Ash Runner', role: 'Courier who outruns the storm', motivations: 'Find his sister', fears: 'Fire', powers: 'Speed', weaknesses: 'Pride', relationships: [], arc_potential: '', status: 'alive', canon_status: 'canon' },
  { id: 'c-sparse', universe_id: PID, name: 'Nameless Scout', title: '', role: '', motivations: '', fears: '', powers: '', weaknesses: '', relationships: [], arc_potential: '', status: 'alive', canon_status: 'draft' },
];
const canonFactions = [{ id: 'f-iron', universe_id: PID, name: 'Iron Market', type: 'guild', ideology: 'Profit', leader: '', territory: '', objective: '', allies: [], enemies: [], canon_status: 'canon' }];
await ctx.addInitScript(([pid, p, chars, facs]) => {
  if (!localStorage.getItem('phoenix_projects')) localStorage.setItem('phoenix_projects', JSON.stringify([p]));
  localStorage.setItem(`phoenix_characters_${pid}`, JSON.stringify(chars));
  localStorage.setItem(`phoenix_factions_${pid}`, JSON.stringify(facs));
}, [PID, project, canonCharacters, canonFactions]);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
const waitStatus = (re, sel = 'wb-status', timeout = 60000) => page.waitForFunction(([s, src]) => new RegExp(src).test(document.querySelector(`[data-testid=${s}]`)?.textContent || ''), [sel, re.source], { timeout });
const layers = () => page.locator('aside[aria-label="Layers and properties"] button').allTextContents();

await page.goto(`${BASE}/universe/${PID}/workbench`, { timeout: 120000 });
await page.waitForSelector('[data-testid=wb-canvas]', { timeout: 120000 });

// Comic page with 4 panels on the blank canvas.
await page.getByRole('tab', { name: 'Comic', exact: true }).click();
await page.selectOption('#wb-page', 'current');
await page.click('button:has-text("2 × 2 grid")');
await page.click('button:has-text("Apply page layout")');
await waitStatus(/with 4 panels/);

// AI Image → new layer.
await page.getByRole('tab', { name: 'AI', exact: true }).click();
await page.waitForFunction(() => /AI provider: openai\. Lettering available\. Image generation available\./.test(document.querySelector('[data-testid=ai-availability]')?.textContent || ''));
ok('AI tab shows the real provider status', true);
await page.fill('[aria-label="Image prompt"]', 'a rooftop at night with neon signs');
await page.click('button:has-text("Generate image")');
await waitStatus(/AI image placed \(openai · gpt-image-2\)/);
ok('AI Image (live path) adds a new layer', (await layers()).some(t => t.startsWith('Image · AI · a rooftop')));

// AI Image → selected frame.
await page.click('aside[aria-label="Layers and properties"] button:has-text("Panel 2")');
await page.selectOption('[aria-label="Place generated image"]', 'frame');
await page.click('button:has-text("Generate image")');
await waitStatus(/AI image placed/);
ok('AI Image fills the selected panel', (await layers()).some(t => t === 'Frame · Panel 2 (art)'));

// Provider failures change nothing.
const before = (await layers()).length;
await page.selectOption('[aria-label="Place generated image"]', 'layer');
await page.fill('[aria-label="Image prompt"]', '[[mode:badimage]] a fake image');
await page.click('button:has-text("Generate image")');
await waitStatus(/AI Image failed: .*AI_PROVIDER_FAILED.*Nothing was changed/);
ok('non-image provider output rejected (502), nothing placed', (await layers()).length === before);
await page.fill('[aria-label="Image prompt"]', '[[mode:http500]] upstream down');
await page.click('button:has-text("Generate image")');
await waitStatus(/AI Image failed: .*AI_PROVIDER_FAILED/);
ok('provider HTTP 500 surfaces as failure, nothing placed', (await layers()).length === before);

// AI Letterer → place balloons into the 4 panels.
ok('Letterer offers real project canon with counts', await page.isVisible('text=Use project canon (2 characters, 1 factions, 0 locations, 0 lore rules)'));
await page.fill('[aria-label="Scene premise"]', 'Two rivals meet on a rooftop');
for (let i = 1; i <= 4; i++) await page.fill(`[aria-label="Panel ${i} description"]`, `beat ${i}`);
await page.click('button:has-text("Write lettering")');
await waitStatus(/AI wrote 4 lettering items/);
await page.click('button:has-text("Place all")');
await waitStatus(/Placed 4 balloons without overlaps/);
const balloonLayers = (await layers()).filter(t => t.startsWith('Balloon · Mock provider line'));
ok('AI Letterer places one balloon per panel', balloonLayers.length === 4, balloonLayers.join(' | '));
const calls = await (await fetch('http://127.0.0.1:9911/__calls')).json();
const letterCall = calls.filter(c => c.prompt.includes('professional comic letterer')).pop();
ok('Letterer prompt carries the project canon (character + faction)', letterCall && letterCall.prompt.includes('Kai Jax') && letterCall.prompt.includes('Iron Market'));

// Motion auto-timing: dialogue lengthens holds.
await page.click('button:has-text("Send to Motion")');
await waitStatus(/with 4 panels/, 'motion-status');
const dur = async () => Number((await page.textContent('section:has([data-testid=motion-canvas]) span.text-slate-400')).split('/')[1].replace('s', '').trim());
await page.locator('#mo-hold').fill('0.5');
const autoOn = await dur();
await page.getByLabel('Auto-time panels by their dialogue (reading speed)').uncheck();
const autoOff = await dur();
ok('motion auto-timing uses dialogue reading time', autoOn > autoOff, `auto ${autoOn}s vs fixed ${autoOff}s`);

// Magic Wand: paint a blob, wand-select it, erase it.
await page.getByRole('tab', { name: 'Picture · Comic · Cards', exact: true }).click();
await page.getByRole('tab', { name: 'Picture', exact: true }).click();
await page.getByRole('button', { name: 'Brush', exact: true }).click();
await page.locator('#wb-brush').fill('60');
const box = await page.locator('[data-testid=wb-canvas]').boundingBox();
const at = (x, y) => [box.x + (x / 1600) * box.width, box.y + (y / 1200) * box.height];
// Inside panel 3 (bottom-left), in the band below its balloon and right of the tail.
await page.mouse.move(...at(500, 1100)); await page.mouse.down(); await page.mouse.move(...at(620, 1100), { steps: 8 }); await page.mouse.up();
const px = (x, y) => page.evaluate(([x, y]) => Array.from(document.querySelector('[data-testid=wb-canvas]').getContext('2d').getImageData(x, y, 1, 1).data), [x, y]);
const blob = await px(560, 1100);
ok('brush stroke painted', blob[0] < 60, blob.join(','));
await page.getByRole('button', { name: 'Magic Wand', exact: true }).click();
await page.mouse.click(...at(560, 1100));
await waitStatus(/Magic Wand selected [\d,]+ px/);
const sel = Number((await page.textContent('[data-testid=wb-status]')).match(/selected ([\d,]+) px/)[1].replace(/,/g, ''));
ok('Magic Wand selects just the stroke', sel > 2000 && sel < 60000, `${sel} px`);
await page.getByRole('button', { name: 'Erase', exact: true }).click();
await waitStatus(/Magic Erase filled/);
await page.getByRole('button', { name: 'Select / move', exact: true }).click();
const cleaned = await px(560, 1100);
ok('wand + Magic Erase removes the stroke', cleaned[0] > 200 && cleaned[1] > 200, cleaned.join(','));

await page.locator('[data-testid=wb-canvas]').screenshot({ path: path.join(OUT, 'workbench-ai.png') });

// Replay of the real live OpenAI lettering (8 items, 2 panels) through the new non-overlapping layout.
await page.getByRole('tab', { name: 'Picture · Comic · Cards', exact: true }).click();
await page.getByRole('button', { name: 'New blank', exact: true }).click();
await page.getByRole('tab', { name: 'Comic', exact: true }).click();
await page.selectOption('#wb-page', 'current');
await page.click('button:has-text("Two tiers")');
await page.click('button:has-text("Apply page layout")');
await waitStatus(/with 2 panels/);
await page.getByRole('tab', { name: 'AI', exact: true }).click();
await page.fill('[aria-label="Scene premise"]', '[[mode:replay8]] courier rooftop escape');
await page.click('button:has-text("Write lettering")');
await waitStatus(/AI wrote 8 lettering items/);
await page.click('button:has-text("Place all")');
await waitStatus(/Placed 8 balloons without overlaps/);
ok('replayed live lettering placed (8 balloons)', (await layers()).filter(t => t.startsWith('Balloon ·')).length === 8);
await page.locator('[data-testid=wb-canvas]').screenshot({ path: path.join(OUT, 'replay8-layout.png') });

// Canon cards: real fields only.
await page.getByRole('tab', { name: 'Cards', exact: true }).click();
await page.selectOption('[aria-label="Character for card"]', 'c-kai');
await page.click('[data-testid=canon-cards] button:has-text("Character card")');
await waitStatus(/filled from canon: Kai Jax/);
const cardLayers = await layers();
ok('canon character card uses the real name and fields', cardLayers.includes('Text · Kai Jax') && cardLayers.some(t => t.startsWith('Text · The Ash Runner')), cardLayers.join(' | '));
await page.locator('[data-testid=wb-canvas]').screenshot({ path: path.join(OUT, 'canon-card.png') });
await page.selectOption('[aria-label="Character for card"]', 'c-sparse');
await page.click('[data-testid=canon-cards] button:has-text("Trading card")');
await waitStatus(/filled from canon: Nameless Scout/);
const sparseText = (await layers()).filter(t => t.startsWith('Text ·'));
ok('sparse character: no invented text — only the name and production', sparseText.length === 2 && sparseText.includes('Text · Nameless Scout') && sparseText.includes('Text · AI Synthetic Saga'), sparseText.join(' | '));
ok('no uncaught page errors', errors.length === 0, errors.join(' | '));
console.log(`browser: chromium ${browser.version()}`);
results.forEach(r => console.log(r));
await browser.close();
