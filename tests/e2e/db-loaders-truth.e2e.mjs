// Truthful database loaders across Phoenix pages, against a REAL PostgreSQL database.
// Success paths read real rows; failure paths replace ONE endpoint's answer with HTTP 500 using
// Playwright routing (a labelled simulation of an outage) and require a visible error — never an
// empty list, a false 0, a redirect, or a stuck spinner.
// Setup: local PostgreSQL 16 on 127.0.0.1:5433, db loaders_test, `npx drizzle-kit migrate`, then
//   psql -f tests/e2e/fixtures/db-loaders-seed.sql ; DATABASE_URL=… NEXTAUTH_SECRET=<s> npx next dev -p 3204
// Run: NEXTAUTH_SECRET=<s> node tests/e2e/db-loaders-truth.e2e.mjs http://127.0.0.1:3204 <out-dir>
import { createRequire } from 'node:module';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:3204';
const OUT = process.argv[3] || fs.mkdtempSync('/tmp/db-loaders-');
const SECRET = process.env.NEXTAUTH_SECRET;
if (!SECRET) throw new Error('NEXTAUTH_SECRET (the dev server test secret) is required');
const OWNER = '00000000-0000-4000-8000-0000000000c1';
const P = '11111111-1111-4111-8111-111111111111';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
await ctx.addCookies([{ name: 'next-auth.session-token', value: await encode({ token: { sub: OWNER, id: OWNER, email: 'synthetic@example.invalid' }, secret: SECRET }), domain: new URL(BASE).hostname, path: '/', httpOnly: true, sameSite: 'Lax' }]);
await ctx.addInitScript(() => localStorage.setItem('phoenix_storage_mode', 'db'));
const errors = [];

async function open(url, failPattern) {
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${url}: ${e}`));
  if (failPattern) {
    await page.route(failPattern, r => r.request().method() === 'GET'
      ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Database not initialized' }) })
      : r.continue());
  }
  await page.goto(BASE + url, { timeout: 120000 });
  return page;
}
const banner = async (page, what) => {
  await page.waitForSelector('[data-testid=load-error]', { timeout: 60000 });
  const t = await page.textContent('[data-testid=load-error]');
  return t.includes(`Could not load ${what}`) && t.includes('Database not initialized') ? t : `MISSING (${t})`;
};

// Dashboard
let page = await open('/dashboard');
await page.waitForSelector('text=Cloud Canon Saga', { timeout: 120000 });
ok('dashboard: real projects from Postgres', true);
await page.close();
page = await open('/dashboard', '**/api/db/projects');
const dashBanner = await banner(page, 'projects');
ok('dashboard: projects outage shows an error (not stuck, not "empty slate")', !dashBanner.startsWith('MISSING') && !(await page.isVisible('text=Your production slate is open')), dashBanner);
await page.screenshot({ path: path.join(OUT, 'dashboard-outage.png') });
await page.close();
page = await open('/dashboard', `**/api/db/projects/*/characters`);
await page.waitForSelector('text=Cloud Canon Saga', { timeout: 60000 });
const countBanner = await banner(page, 'characters');
const counts = await page.locator('div.text-blue-300').allTextContents();
ok('dashboard: character-count outage shows — and an error, not 0', !countBanner.startsWith('MISSING') && counts.includes('—') && !counts.includes('0'), `card counts: ${JSON.stringify(counts)}`);
await page.close();

// Characters
page = await open(`/universe/${P}/characters`);
await page.waitForSelector('text=Kai Jax', { timeout: 120000 });
ok('characters: real rows listed', true);
await page.close();
page = await open(`/universe/${P}/characters`, '**/api/db/projects/*/characters');
const chBanner = await banner(page, 'characters');
ok('characters: outage shows an error', !chBanner.startsWith('MISSING'), chBanner);
await page.close();

// Scenes
page = await open(`/universe/${P}/scenes`);
await page.waitForSelector('text=Rooftop Chase', { timeout: 120000 });
ok('scenes: real rows listed', true);
await page.close();
page = await open(`/universe/${P}/scenes`, '**/api/db/projects/*/scenes');
const scBanner = await banner(page, 'scenes');
ok('scenes: outage shows an error', !scBanner.startsWith('MISSING'), scBanner);
await page.close();

// Storyboard (panels are per scene)
page = await open(`/universe/${P}/storyboard`);
await page.waitForSelector('text=Kai leaps a gap', { timeout: 120000 });
ok('storyboard: real panel listed', true);
await page.close();
page = await open(`/universe/${P}/storyboard`, '**/api/db/scenes/*/storyboard');
const sbBanner = await banner(page, 'storyboard panels');
ok('storyboard: panel outage shows an error', !sbBanner.startsWith('MISSING'), sbBanner);
await page.close();

// Export preview counts
page = await open(`/universe/${P}/export`, '**/api/db/projects/*/characters');
const exBanner = await banner(page, 'characters');
const exText = await page.textContent('main').catch(async () => page.textContent('body'));
ok('export: count outage shows an error and —, not a false 0', !exBanner.startsWith('MISSING') && exText.includes('—'), exBanner);
await page.close();

// Project overview: must stay on the page (used to redirect to the dashboard)
page = await open(`/universe/${P}`, '**/api/db/projects/*/characters');
const ovBanner = await banner(page, 'characters');
ok('overview: characters outage shows an error and stays on the project', !ovBanner.startsWith('MISSING') && page.url().endsWith(`/universe/${P}`), page.url());
await page.screenshot({ path: path.join(OUT, 'overview-outage.png') });
await page.close();

// Motion: scenes outage must not leave the page stuck loading
page = await open(`/universe/${P}/motion`, '**/api/db/projects/*/scenes');
const moBanner = await banner(page, 'scenes');
ok('motion: scenes outage shows an error and the studio still loads', !moBanner.startsWith('MISSING') && await page.isVisible('text=Motion Comic Studio'), moBanner);
await page.close();

// Image studio: asset list outage is non-blocking
page = await open(`/universe/${P}/image`, '**/api/db/projects/*/assets');
const imBanner = await banner(page, 'project assets');
ok('image studio: asset outage shows an error and the studio still loads', !imBanner.startsWith('MISSING') && await page.isVisible('text=Image Studio'), imBanner);
await page.close();

ok('no uncaught page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`browser: chromium ${browser.version()} · database: PostgreSQL 16 (local, synthetic rows)`);
results.forEach(r => console.log(r));
await browser.close();
