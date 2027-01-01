// Cloud canon editing: factions, lore, timeline, arcs and locations of a cloud project are added,
// deleted and generated against a REAL PostgreSQL database; references are stored as written (names);
// failures are shown; ownership and validation are enforced. Synthetic data only. The AI provider is
// the local OpenAI-compatible test fixture (tests/e2e/mock_provider.js), never a paid API.
// Setup: PostgreSQL 16 on 127.0.0.1:5433 db gen_test with all repo migrations (incl. 0008) and
//   tests/e2e/fixtures/db-loaders-seed.sql; server A from generation-truth.e2e.mjs (fixture provider).
// Run: DATABASE_URL=… NEXTAUTH_SECRET=<s> node tests/e2e/cloud-canon-editing.e2e.mjs <base> <out-dir>
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.argv[2] || 'http://localhost:3205';
const OUT = process.argv[3] || fs.mkdtempSync('/tmp/cloud-canon-');
const SECRET = process.env.NEXTAUTH_SECRET;
const DB = process.env.DATABASE_URL;
if (!SECRET || !DB) throw new Error('NEXTAUTH_SECRET and DATABASE_URL are required');
const OWNER = '00000000-0000-4000-8000-0000000000c1';
const P = '11111111-1111-4111-8111-111111111111';
const OTHER_PROJECT = '22222222-2222-4222-8222-222222222222';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };
const sql = q => execFileSync('psql', [DB, '-tAc', q], { encoding: 'utf8' }).trim();

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
await ctx.addCookies([{ name: 'next-auth.session-token', value: await encode({ token: { sub: OWNER, id: OWNER, email: 'synthetic@example.invalid' }, secret: SECRET }), domain: new URL(BASE).hostname, path: '/', httpOnly: true, sameSite: 'Lax' }]);
await ctx.addInitScript(() => localStorage.setItem('phoenix_storage_mode', 'db'));
const errors = [];
async function open(url) {
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${url}: ${e}`));
  await page.goto(BASE + url, { timeout: 120000 });
  return page;
}

// Factions: add (form) → Postgres; delete → gone; generate → appended with name references.
let page = await open(`/universe/${P}/factions`);
await page.waitForSelector('text=Iron Market', { timeout: 120000 });
await page.getByRole('button', { name: '+ Add Faction' }).click();
await page.fill('input[placeholder="Faction name"]', 'Glass Choir');
await page.fill('input[placeholder="Ally 1, Ally 2"]', 'Iron Market, The Ash Storm');
await page.getByRole('button', { name: 'Save Faction' }).click();
await page.waitForSelector('text=Glass Choir', { timeout: 30000 });
ok('cloud factions: added faction saved to Postgres with name references', sql(`select allies from factions where project_id='${P}' and name='Glass Choir'`) === '{"Iron Market","The Ash Storm"}', sql(`select allies from factions where name='Glass Choir'`));
await page.reload();
await page.waitForSelector('text=Glass Choir', { timeout: 60000 });
ok('cloud factions: added faction survives reload', true);
await page.getByText('Glass Choir').hover();
await page.getByRole('button', { name: 'Delete faction Glass Choir' }).click();
await page.waitForSelector('text=Glass Choir', { state: 'detached', timeout: 30000 });
ok('cloud factions: delete removes the row', sql(`select count(*) from factions where name='Glass Choir'`) === '0');
await page.getByRole('button', { name: '✨ Generate Factions' }).click();
await page.waitForSelector('text=Fixture Faction', { timeout: 60000 });
ok('cloud factions: generated faction appended (existing kept) and saved with name references',
  await page.isVisible('text=Iron Market') && sql(`select allies||enemies from factions where project_id='${P}' and name='Fixture Faction'`) === '{"Iron Market","The Ash Storm"}');
ok('cloud factions: changes recorded in version history', Number(sql(`select count(*) from version_history where project_id='${P}' and entity_type='faction'`)) >= 3);

// A failed delete is shown and nothing disappears.
await page.route('**/api/db/projects/*/canon/factions/*', r => r.request().method() === 'DELETE'
  ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Database not initialized' }) }) : r.continue());
await page.getByText('Iron Market').first().hover();
await page.getByRole('button', { name: 'Delete faction Iron Market' }).click();
await page.waitForSelector('[data-testid=load-error]', { timeout: 30000 });
const delErr = await page.textContent('[data-testid=load-error]');
ok('cloud factions: failed delete shown, entry kept (simulated HTTP 500)', /Could not delete factions entry: Database not initialized\. Nothing was changed\./.test(delErr) && await page.isVisible('text=Iron Market') && sql(`select count(*) from factions where name='Iron Market'`) === '1', delErr);
await page.screenshot({ path: path.join(OUT, 'cloud-factions-edit.png') });
await page.close();

// Lore: add with applies_to names; conflicts computed from cloud canon.
page = await open(`/universe/${P}/lore`);
await page.waitForSelector('text=Ash never settles', { timeout: 120000 });
await page.getByRole('button', { name: '+ Add Lore Rule' }).click();
await page.fill('input[placeholder="Name of this lore rule"]', 'Storm debt');
await page.fill('input[placeholder="Character 1, Faction 2, Location 3"]', 'Kai Jax, Iron Market');
await page.getByRole('button', { name: 'Save Rule' }).click();
await page.waitForSelector('text=Storm debt', { timeout: 30000 });
ok('cloud lore: rule saved to Postgres with name references', sql(`select applies_to from lore_rules where title='Storm debt'`) === '{"Kai Jax","Iron Market"}');
await page.close();

// Timeline and arcs: generated entries saved with name references.
page = await open(`/universe/${P}/timeline`);
await page.waitForSelector('text=The Long Burn', { timeout: 120000 });
await page.getByRole('button', { name: '✨ Generate Timeline' }).click();
await page.waitForSelector('text=Fixture Event', { timeout: 60000 });
ok('cloud timeline: generated event appended and saved with name references', await page.isVisible('text=The Long Burn') &&
  sql(`select affected_characters||affected_factions||affected_locations from timeline_events where title='Fixture Event'`) === '{"Kai Jax","Iron Market","Ashblock Heights"}');
await page.close();
page = await open(`/universe/${P}/arcs`);
await page.waitForSelector('text=Sister Search', { timeout: 120000 });
await page.getByRole('button', { name: /✨ Generate Single Hero Arc/ }).click();
await page.waitForSelector('text=Fixture Arc', { timeout: 60000 });
ok('cloud arcs: generated arc saved with name references', sql(`select involved_characters||involved_factions from story_arcs where title='Fixture Arc'`) === '{"Kai Jax","Iron Market"}');
await page.close();

// Overview: cloud location generation saves to Postgres and updates the count.
const locBefore = Number(sql(`select count(*) from locations where project_id='${P}'`));
page = await open(`/universe/${P}`);
await page.waitForSelector(`text=Locations (${locBefore})`, { timeout: 120000 });
await page.getByText(`Locations (${locBefore})`, { exact: true }).click();
await page.getByRole('button', { name: '✨ Generate Locations' }).click();
await page.waitForSelector(`text=Locations (${locBefore + 1})`, { timeout: 60000 });
ok('cloud overview: generated location saved to Postgres and counted', Number(sql(`select count(*) from locations where project_id='${P}'`)) === locBefore + 1);
await page.close();

// API boundary: validation, unknown section, ownership.
const api = ctx.request;
let r = await api.post(`${BASE}/api/db/projects/${P}/canon/arcs`, { data: { title: 'Bad', type: 'not-a-type' } });
ok('api: invalid entry rejected with the reason (400)', r.status() === 400 && /type must be one of/.test((await r.json()).error));
r = await api.post(`${BASE}/api/db/projects/${P}/canon/factions`, { data: { name: '' } });
ok('api: missing name rejected (400)', r.status() === 400);
r = await api.post(`${BASE}/api/db/projects/${P}/canon/spells`, { data: { name: 'x' } });
ok('api: unknown section 404', r.status() === 404);
r = await api.post(`${BASE}/api/db/projects/${OTHER_PROJECT}/canon/factions`, { data: { name: 'Intruder' } });
ok("api: another owner's project refused (403), nothing written", r.status() === 403 && sql(`select count(*) from factions where name='Intruder'`) === '0', `status=${r.status()}`);
const otherFaction = sql(`insert into factions (project_id, name) values ('${OTHER_PROJECT}','Their Faction') returning id`).split('\n')[0];
r = await api.post(`${BASE}/api/db/projects/${P}/canon/factions`, { data: { id: otherFaction, name: 'Hijack' } });
ok("api: updating another project's entry by id refused, row unchanged", r.status() === 400 && sql(`select name from factions where id='${otherFaction}'`) === 'Their Faction', `status=${r.status()}`);
r = await api.delete(`${BASE}/api/db/projects/${P}/canon/factions/${otherFaction}`);
ok("api: deleting another project's entry via own project → 404, row kept", r.status() === 404 && sql(`select count(*) from factions where id='${otherFaction}'`) === '1');

ok('no uncaught page errors', errors.length === 0, errors.join(' | '));
await browser.close();
fs.writeFileSync(path.join(OUT, 'result-cloud-canon.txt'), results.join('\n') + '\n');
console.log(results.join('\n'));
