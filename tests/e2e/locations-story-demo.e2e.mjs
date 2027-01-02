// Locations page (cloud + local), editing a saved story, and loading the demo into the cloud —
// against a REAL PostgreSQL database. Synthetic data only; AI provider = local test fixture
// (tests/e2e/mock_provider.js). Outages are Playwright-routed HTTP 500s (labelled simulations).
// Setup: as cloud-canon-editing.e2e.mjs (fixture-provider dev server on :3205, db gen_test seeded).
// Run: DATABASE_URL=… NEXTAUTH_SECRET=<s> node tests/e2e/locations-story-demo.e2e.mjs <base> <out-dir>
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.argv[2] || 'http://localhost:3205';
const OUT = process.argv[3] || fs.mkdtempSync('/tmp/loc-story-demo-');
const SECRET = process.env.NEXTAUTH_SECRET;
const DB = process.env.DATABASE_URL;
if (!SECRET || !DB) throw new Error('NEXTAUTH_SECRET and DATABASE_URL are required');
const OWNER = '00000000-0000-4000-8000-0000000000c1';
const P = '11111111-1111-4111-8111-111111111111';
const L = '99999999-9999-4999-8999-999999999999';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };
const sql = q => execFileSync('psql', [DB, '-tAc', q], { encoding: 'utf8' }).trim();
sql(`update locations set mythic_importance='Where the first ash fell' where project_id='${P}' and name='Ashblock Heights'`);

const browser = await chromium.launch();
const errors = [];
async function context(mode) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  await ctx.addCookies([{ name: 'next-auth.session-token', value: await encode({ token: { sub: OWNER, id: OWNER, email: 'synthetic@example.invalid' }, secret: SECRET }), domain: new URL(BASE).hostname, path: '/', httpOnly: true, sameSite: 'Lax' }]);
  if (mode === 'db') await ctx.addInitScript(() => localStorage.setItem('phoenix_storage_mode', 'db'));
  else await ctx.addInitScript(([id]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('phoenix_storage_mode', 'local');
    localStorage.setItem('phoenix_projects', JSON.stringify([{ id, name: 'Local Ember Saga', concept: 'c', genre: 'Fantasy', tone: 'Dark', era: 'Y1', tech_level: 'medieval', magic_system: 'none', current_conflict: 'c', world_overview: 'o', creation_myth: 'm', themes: [], prophecy_hooks: [], production_type: 'novel', template_sections: [], target_deliverables: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() }]));
  }, [L]);
  return ctx;
}
async function open(ctx, url) {
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${url}: ${e}`));
  page.on('dialog', d => d.accept());
  await page.goto(BASE + url, { timeout: 120000 });
  return page;
}
const cloud = await context('db');
const dialogClosed = page => page.getByRole('dialog').waitFor({ state: 'detached', timeout: 30000 });

// Cloud locations: add, edit (unseen field kept), delete, generate.
let page = await open(cloud, `/universe/${P}/locations`);
await page.waitForSelector('text=Ashblock Heights', { timeout: 120000 });
ok('cloud locations: page lists the cloud project\'s locations', true);
await page.getByRole('button', { name: '+ Add Location' }).click();
await page.fill('input[placeholder="Location name"]', 'Glass Spire');
await page.fill('input[placeholder="Region or territory"]', 'South Rim');
await page.getByRole('button', { name: 'Save Location' }).click();
await dialogClosed(page);
ok('cloud locations: added location saved to Postgres', sql(`select region from locations where project_id='${P}' and name='Glass Spire'`) === 'South Rim');
await page.getByText('Ashblock Heights').first().hover();
await page.getByRole('button', { name: 'Edit location Ashblock Heights' }).click();
const regionInput = page.locator('input[placeholder="Region or territory"]');
ok('cloud locations: edit form prefilled', (await regionInput.inputValue()) === 'North Rim');
await regionInput.fill('North Rim (walled)');
await page.getByRole('button', { name: 'Save Location' }).click();
await dialogClosed(page);
const locRow = sql(`select region||'|'||coalesce(mythic_importance,'')||'|'||version from locations where project_id='${P}' and name='Ashblock Heights'`);
ok('cloud locations: edit updates the same row, version + 1, mythic importance kept', locRow === 'North Rim (walled)|Where the first ash fell|2', locRow);
await page.getByText('Glass Spire').first().hover();
await page.getByRole('button', { name: 'Delete location Glass Spire' }).click();
await page.waitForSelector('text=Glass Spire', { state: 'detached', timeout: 30000 });
ok('cloud locations: delete removes the row', sql(`select count(*) from locations where name='Glass Spire'`) === '0');
await page.getByRole('button', { name: '✨ Generate Locations' }).click();
await page.waitForSelector('text=Fixture Location', { timeout: 60000 });
ok('cloud locations: generated location appended and saved', await page.isVisible('text=Ashblock Heights') && sql(`select count(*) from locations where project_id='${P}' and name='Fixture Location'`) === '1');
await page.screenshot({ path: path.join(OUT, 'cloud-locations.png') });
await page.close();

// Local locations: add then edit in this browser.
const local = await context('local');
page = await open(local, `/universe/${L}/locations`);
await page.waitForSelector('text=No Locations Yet', { timeout: 120000 });
await page.getByRole('button', { name: '+ Add Location' }).click();
await page.fill('input[placeholder="Location name"]', 'Cinder Ford');
await page.getByRole('button', { name: 'Save Location' }).click();
await dialogClosed(page);
await page.getByText('Cinder Ford').first().hover();
await page.getByRole('button', { name: 'Edit location Cinder Ford' }).click();
await page.fill('input[placeholder="Region or territory"]', 'Lowlands');
await page.getByRole('button', { name: 'Save Location' }).click();
await dialogClosed(page);
const stored = await page.evaluate(id => JSON.parse(localStorage.getItem(`phoenix_locations_${id}`)), L);
ok('local locations: added then edited in place in this browser', stored.length === 1 && stored[0].name === 'Cinder Ford' && stored[0].region === 'Lowlands', JSON.stringify(stored));
await page.close();

// Story edit (cloud): same row updated; failed save changes nothing.
page = await open(cloud, `/universe/${P}/stories`);
await page.getByRole('button', { name: 'AI Generator' }).click({ timeout: 120000 });
await page.getByRole('button', { name: '✨ Generate Story' }).click();
await page.waitForSelector('text=MOCK STORY', { timeout: 60000 });
const storyId = sql(`select id from generated_stories where project_id='${P}'`);
await page.getByRole('button', { name: 'Edit story Mock Title' }).click();
await page.getByLabel('Story title').fill('The Rooftop Run');
await page.getByLabel('Story text').fill('Kai ran across the rooftops as the ash fell.');
await page.getByRole('button', { name: 'Save story' }).click();
await page.waitForSelector('text=Kai ran across the rooftops as the ash fell.', { timeout: 30000 });
ok('cloud story edit: same row updated with the new title and text', sql(`select count(*)||'|'||max(title)||'|'||max(content) from generated_stories where project_id='${P}' and id='${storyId}'`) === '1|The Rooftop Run|Kai ran across the rooftops as the ash fell.');
await page.route('**/api/db/projects/*/stories', r => r.request().method() === 'POST'
  ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Database not initialized' }) }) : r.continue());
await page.getByRole('button', { name: 'Edit story The Rooftop Run' }).click();
await page.getByLabel('Story title').fill('Should Not Save');
await page.getByRole('button', { name: 'Save story' }).click();
await page.waitForSelector('[data-testid=load-error]', { timeout: 30000 });
ok('cloud story edit: failed save shown, editor kept, row unchanged (simulated HTTP 500)',
  /Could not save the story: Database not initialized\. Nothing was changed\./.test(await page.textContent('[data-testid=load-error]')) && await page.getByLabel('Story title').isVisible() && sql(`select title from generated_stories where id='${storyId}'`) === 'The Rooftop Run');
await page.close();

// Cloud demo: full canon copied into a new server-created project.
const before = Number(sql(`select count(*) from projects where owner_id='${OWNER}'`));
page = await open(cloud, '/dashboard');
await page.getByRole('button', { name: 'Explore the Demo Studio' }).click({ timeout: 120000 });
await page.waitForURL(/\/universe\/[0-9a-f-]{36}$/, { timeout: 120000 });
const demoId = page.url().split('/').pop();
const counts = sql(`select (select count(*) from factions where project_id='${demoId}')||'|'||(select count(*) from characters where project_id='${demoId}')||'|'||(select count(*) from locations where project_id='${demoId}')||'|'||(select count(*) from timeline_events where project_id='${demoId}')||'|'||(select count(*) from story_arcs where project_id='${demoId}')||'|'||(select count(*) from lore_rules where project_id='${demoId}')`);
const expected = execFileSync(process.execPath, ['--input-type=module', '-e', "import * as d from './src/lib/demo-universe.ts'; console.log([d.demoFactions, d.demoCharacters, d.demoLocations, d.demoTimeline, d.demoArcs, d.demoLoreRules].map(a => a.length).join('|'))"], { encoding: 'utf8' }).trim();
ok('cloud demo: new project with the whole demo canon (factions|characters|locations|timeline|arcs|lore)', counts === expected && sql(`select name from projects where id='${demoId}'`) === 'The Ashen Veil', `db ${counts} vs demo ${expected}`);
ok('cloud demo: character faction links point at the copied factions', sql(`select count(*) from characters c where c.project_id='${demoId}' and c.faction_id is not null and not exists (select 1 from factions f where f.id=c.faction_id and f.project_id='${demoId}')`) === '0');
await page.close();

page = await open(cloud, '/dashboard');
await page.route('**/api/db/projects', r => r.request().method() === 'POST'
  ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Database not initialized' }) }) : r.continue());
await page.getByRole('button', { name: 'Explore the Demo Studio' }).click({ timeout: 120000 });
await page.waitForSelector('[data-testid=demo-error]', { timeout: 60000 });
ok('cloud demo: failure shown, nothing created, stays on dashboard (simulated HTTP 500)',
  /could not be loaded: Database not initialized\. Nothing was created\./.test(await page.textContent('[data-testid=demo-error]')) && page.url().endsWith('/dashboard') && Number(sql(`select count(*) from projects where owner_id='${OWNER}'`)) === before + 1);
await page.close();

ok('no uncaught page errors', errors.length === 0, errors.join(' | '));
await browser.close();
fs.writeFileSync(path.join(OUT, 'result-locations-story-demo.txt'), results.join('\n') + '\n');
console.log(results.join('\n'));
