// Motion Comic Studio must never build a timeline for one scene from another scene's panels.
// Regression from #193 (found by review): scene A's panels loaded, scene B's panel request fails,
// user switches to B -> A's panels stayed and "Build" used them under B's title.
// Real PostgreSQL (db-loaders seed + one extra scene); B's failure is a Playwright-routed HTTP 500
// (labelled simulation). Synthetic data only.
// Run: DATABASE_URL=… NEXTAUTH_SECRET=<s> node tests/e2e/motion-stale-panels.e2e.mjs <base> <out-dir>
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.argv[2] || 'http://localhost:3205';
const OUT = process.argv[3] || fs.mkdtempSync('/tmp/motion-stale-');
const SECRET = process.env.NEXTAUTH_SECRET;
const DB = process.env.DATABASE_URL;
if (!SECRET || !DB) throw new Error('NEXTAUTH_SECRET and DATABASE_URL are required');
const OWNER = '00000000-0000-4000-8000-0000000000c1';
const P = '11111111-1111-4111-8111-111111111111';
const SCENE_B = '77777777-7777-4777-8777-777777777777';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };
execFileSync('psql', [DB, '-qc', `insert into scenes (id, project_id, title, summary, "order", canon_status) values ('${SCENE_B}','${P}','Empty Alley','No panels yet',2,'draft') on conflict do nothing`]);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
await ctx.addCookies([{ name: 'next-auth.session-token', value: await encode({ token: { sub: OWNER, id: OWNER, email: 'synthetic@example.invalid' }, secret: SECRET }), domain: new URL(BASE).hostname, path: '/', httpOnly: true, sameSite: 'Lax' }]);
await ctx.addInitScript(() => localStorage.setItem('phoenix_storage_mode', 'db'));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
await page.route(`**/api/db/scenes/${SCENE_B}/storyboard`, r => r.request().method() === 'GET'
  ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Database not initialized' }) }) : r.continue());
await page.goto(`${BASE}/universe/${P}/motion`, { timeout: 120000 });
const build = page.getByRole('button', { name: /Build/ }).first();
await page.waitForFunction(() => [...document.querySelectorAll('div')].some(d => d.textContent === '1' && d.nextElementSibling?.textContent?.toLowerCase() === 'panels'), null, { timeout: 120000 });
ok('scene A: its panel is loaded and Build is enabled', await build.isEnabled());
await page.locator('select').filter({ has: page.locator(`option[value="${SCENE_B}"]`) }).selectOption(SCENE_B);
await page.waitForSelector('[data-testid=load-error]', { timeout: 60000 });
const count = await page.evaluate(() => [...document.querySelectorAll('div')].find(d => d.nextElementSibling?.textContent?.toLowerCase() === 'panels')?.textContent);
ok("scene B (load failed): scene A's panels are not shown", count === '0', `panel count shown: ${count}`);
ok("scene B (load failed): Build is disabled, so no timeline is built from scene A's panels", await build.isDisabled());
ok('scene B: the failure is shown', /Could not load storyboard panels: Database not initialized/.test(await page.textContent('[data-testid=load-error]')));
await page.screenshot({ path: path.join(OUT, 'motion-stale-panels.png') });
ok('no uncaught page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(results.join('\n'));
