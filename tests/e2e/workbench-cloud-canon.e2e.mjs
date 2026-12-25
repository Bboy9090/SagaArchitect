// Cloud canon for the Creator Workbench, against a REAL PostgreSQL database (no mocks).
// Setup (throwaway local database, synthetic rows):
//   initdb + pg_ctl on 127.0.0.1:5433, createdb wb_canon_test,
//   DATABASE_URL=postgresql://postgres@127.0.0.1:5433/wb_canon_test npx drizzle-kit migrate,
//   psql -f tests/e2e/fixtures/cloud-canon-seed.sql (owner c1 + project 1111…, other user c2 + project 2222…),
//   DATABASE_URL=… NEXTAUTH_SECRET=<s> npx next dev -p 3202
// Run: NEXTAUTH_SECRET=<s> node tests/e2e/workbench-cloud-canon.e2e.mjs http://127.0.0.1:3202 <out-dir>
import { createRequire } from 'node:module';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';

const { chromium, request } = createRequire(import.meta.url)('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:3202';
const OUT = process.argv[3] || fs.mkdtempSync('/tmp/wb-cloud-canon-');
const SECRET = process.env.NEXTAUTH_SECRET;
if (!SECRET) throw new Error('NEXTAUTH_SECRET (the dev server test secret) is required');
const OWNER = '00000000-0000-4000-8000-0000000000c1';
const OTHER = '00000000-0000-4000-8000-0000000000c2';
const PROJECT = '11111111-1111-4111-8111-111111111111';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };
const host = new URL(BASE).hostname;
const cookieFor = async user => ({ name: 'next-auth.session-token', value: await encode({ token: { sub: user, id: user, email: 'synthetic@example.invalid' }, secret: SECRET }), domain: host, path: '/', httpOnly: true, sameSite: 'Lax', expires: -1, secure: false });
const ctxFor = async user => request.newContext({ baseURL: BASE, storageState: { cookies: user ? [await cookieFor(user)] : [], origins: [] } });

// ── API against the real database ──
const anon = await ctxFor(null);
ok('canon route requires sign-in', (await anon.get(`/api/db/projects/${PROJECT}/canon`)).status() === 401);
const owner = await ctxFor(OWNER);
const res = await owner.get(`/api/db/projects/${PROJECT}/canon`);
const body = await res.json();
const d = body.data || {};
ok('owner reads the full canon bible from Postgres', res.status() === 200 && body.ok === true, String(res.status()));
ok('all six canon collections returned with the seeded counts',
  d.characters?.length === 2 && d.factions?.length === 1 && d.locations?.length === 1 && d.timeline?.length === 1 && d.story_arcs?.length === 1 && d.lore_rules?.length === 1,
  JSON.stringify(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.length]))));
const kai = d.characters?.find(c => c.name === 'Kai Jax');
ok('rows map to app types (snake_case, relations kept)', kai && kai.faction_id === '33333333-3333-4333-8333-333333333333' && kai.universe_id === PROJECT && kai.canon_status === 'canon' && d.lore_rules[0].title === 'Ash never settles');
const scout = d.characters?.find(c => c.name === 'Nameless Scout');
ok('NULL columns become empty strings — nothing invented', scout && scout.title === '' && scout.role === '' && scout.motivations === '' && scout.faction_id === undefined, JSON.stringify(scout));
ok('response is not cached', res.headers()['cache-control'] === 'no-store');
const other = await ctxFor(OTHER);
const forbidden = await other.get(`/api/db/projects/${PROJECT}/canon`);
const forbiddenText = await forbidden.text();
ok("another user cannot read this project's canon", forbidden.status() >= 400 && forbidden.status() < 500 && !forbiddenText.includes('Kai Jax'), String(forbidden.status()));
ok('unknown project is refused', (await owner.get('/api/db/projects/99999999-9999-4999-8999-999999999999/canon')).status() >= 400);

// ── Workbench in cloud (database) mode ──
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
await ctx.addCookies([await cookieFor(OWNER)]);
await ctx.addInitScript(() => localStorage.setItem('phoenix_storage_mode', 'db'));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
await page.goto(`${BASE}/universe/${PROJECT}/workbench`, { timeout: 120000 });
await page.waitForSelector('[data-testid=wb-canvas]', { timeout: 120000 });
ok('Workbench opens the cloud project', await page.isVisible('text=one place for Cloud Canon Saga'));
await page.getByRole('tab', { name: 'AI', exact: true }).click();
ok('Letterer offers the full cloud canon with real counts', await page.isVisible('text=Use project canon (2 characters, 1 factions, 1 locations, 1 lore rules · from cloud)'));
await page.getByRole('tab', { name: 'Cards', exact: true }).click();
await page.selectOption('[aria-label="Character for card"]', '44444444-4444-4444-8444-444444444444');
await page.click('[data-testid=canon-cards] button:has-text("Character card")');
await page.waitForFunction(() => /filled from canon: Kai Jax/.test(document.querySelector('[data-testid=wb-status]')?.textContent || ''));
await page.locator('[data-testid=wb-canvas]').screenshot({ path: path.join(OUT, 'cloud-canon-card.png') });
// Layer labels are truncated, so open the body text layer and read its full text.
await page.locator('aside[aria-label="Layers and properties"] button', { hasText: 'Text · The Ash Runner' }).click();
const bodyText = await page.inputValue('#wb-text');
ok('cloud character card shows the faction resolved from Postgres', bodyText.includes('Faction: Iron Market') && bodyText.includes('Wants: Find his sister'), JSON.stringify(bodyText));

// Failure path (canon endpoint answer replaced by Playwright with HTTP 500 — a labelled simulation of an outage):
const page2 = await ctx.newPage();
await page2.route('**/api/db/projects/*/canon', r => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'CANON_READ_FAILED', error: 'Could not read project canon' }) }));
await page2.goto(`${BASE}/universe/${PROJECT}/workbench`);
await page2.waitForSelector('[data-testid=wb-canvas]');
await page2.getByRole('tab', { name: 'AI', exact: true }).click();
await page2.waitForSelector('[data-testid=canon-error]');
const errText = await page2.textContent('[data-testid=canon-error]');
ok('canon outage is reported, not shown as "no canon"', /Cloud canon could not be loaded: Could not read project canon/.test(errText) && !(await page2.isVisible('text=No canon recorded for this production yet')), errText);

ok('no uncaught page errors', errors.length === 0, errors.join(' | '));
console.log(`browser: chromium ${browser.version()} · database: PostgreSQL (local, synthetic rows)`);
results.forEach(r => console.log(r));
await browser.close();
