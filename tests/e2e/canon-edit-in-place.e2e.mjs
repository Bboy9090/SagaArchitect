// Edit canon entries in place (factions, timeline events, story arcs, lore rules) for cloud projects
// against a REAL PostgreSQL database, and for local projects in this browser. The same entry is
// updated (same id, version + 1), fields the form does not show are kept, and a failed save is shown
// without changing anything. Synthetic data only.
// Setup: as cloud-canon-editing.e2e.mjs (PostgreSQL 16 db gen_test, all migrations, db-loaders seed,
//   dev server on :3205 with NEXTAUTH_SECRET).
// Run: DATABASE_URL=… NEXTAUTH_SECRET=<s> node tests/e2e/canon-edit-in-place.e2e.mjs <base> <out-dir>
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.argv[2] || 'http://localhost:3205';
const OUT = process.argv[3] || fs.mkdtempSync('/tmp/canon-edit-');
const SECRET = process.env.NEXTAUTH_SECRET;
const DB = process.env.DATABASE_URL;
if (!SECRET || !DB) throw new Error('NEXTAUTH_SECRET and DATABASE_URL are required');
const OWNER = '00000000-0000-4000-8000-0000000000c1';
const P = '11111111-1111-4111-8111-111111111111';
const FACTION = '33333333-3333-4333-8333-333333333333';
const L = '99999999-9999-4999-8999-999999999999';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };
const sql = q => execFileSync('psql', [DB, '-tAc', q], { encoding: 'utf8' }).trim();

// A field the faction form does not show: it must survive an edit.
sql(`update factions set symbol='cog', allies='{"Old Ally"}' where id='${FACTION}'`);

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
    localStorage.setItem(`phoenix_factions_${id}`, JSON.stringify([{ id: 'f-old', universe_id: id, name: 'Old Guard', type: 'order', ideology: 'i', leader: 'l', resources: 'r', allies: [], enemies: [], territory: 't', internal_conflict: 'x', objective: 'o', symbol: 'shield', canon_status: 'canon' }]));
  }, [L]);
  return ctx;
}
async function open(ctx, url) {
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${url}: ${e}`));
  await page.goto(BASE + url, { timeout: 120000 });
  return page;
}
const cloud = await context('db');

// Cloud faction: edit name + allies; same row, version + 1, symbol kept, history "update".
let page = await open(cloud, `/universe/${P}/factions`);
await page.waitForSelector('text=Iron Market', { timeout: 120000 });
const v0 = Number(sql(`select version from factions where id='${FACTION}'`));
await page.getByText('Iron Market').first().hover();
await page.getByRole('button', { name: 'Edit faction Iron Market' }).click();
const nameInput = page.locator('input[placeholder="Faction name"]');
ok('cloud faction edit: form opens prefilled', (await nameInput.inputValue()) === 'Iron Market' && (await page.locator('input[placeholder="Ally 1, Ally 2"]').inputValue()) === 'Old Ally');
await nameInput.fill('Iron Market Guild');
await page.fill('input[placeholder="Ally 1, Ally 2"]', 'Old Ally, Glass Choir');
await page.getByRole('button', { name: 'Save Faction' }).click();
await page.waitForSelector('text=Iron Market Guild', { timeout: 30000 });
const row = sql(`select name||'|'||array_to_string(allies,',')||'|'||coalesce(symbol,'')||'|'||version from factions where id='${FACTION}'`);
ok('cloud faction edit: same row updated, unseen field kept, version + 1', row === `Iron Market Guild|Old Ally,Glass Choir|cog|${v0 + 1}`, row);
ok('cloud faction edit: no duplicate created', sql(`select count(*) from factions where project_id='${P}'`) === '1');
ok('cloud faction edit: recorded as an update in version history', sql(`select count(*) from version_history where entity_id='${FACTION}' and action='update'`) === '1');
await page.reload();
await page.waitForSelector('text=Iron Market Guild', { timeout: 60000 });
ok('cloud faction edit: survives reload', true);

// Failed save: shown, modal stays, nothing changes.
await page.route('**/api/db/projects/*/canon/factions', r => r.request().method() === 'POST'
  ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Database not initialized' }) }) : r.continue());
await page.getByText('Iron Market Guild').first().hover();
await page.getByRole('button', { name: 'Edit faction Iron Market Guild' }).click();
await page.locator('input[placeholder="Faction name"]').fill('Should Not Save');
await page.getByRole('button', { name: 'Save Faction' }).click();
await page.waitForSelector('[data-testid=load-error]', { timeout: 30000 });
ok('cloud faction edit: failed save shown, form kept open, nothing changed (simulated HTTP 500)',
  /Nothing was changed\./.test(await page.textContent('[data-testid=load-error]')) && await page.locator('input[placeholder="Faction name"]').isVisible() && sql(`select name from factions where id='${FACTION}'`) === 'Iron Market Guild' && !(await page.isVisible('h3:text("Should Not Save")')),
  await page.textContent('[data-testid=load-error]'));
await page.screenshot({ path: path.join(OUT, 'cloud-faction-edit-failure.png') });
await page.close();

// Cloud timeline, arc and lore edits.
page = await open(cloud, `/universe/${P}/timeline`);
await page.waitForSelector('text=The Long Burn', { timeout: 120000 });
await page.getByText('The Long Burn').hover();
await page.getByRole('button', { name: 'Edit timeline event The Long Burn' }).click();
await page.getByRole('textbox').first().fill('The Long Burn (revised)');
await page.getByRole('button', { name: /Save/ }).last().click();
await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 30000 });
await page.waitForSelector('text=The Long Burn (revised)', { timeout: 30000 });
ok('cloud timeline edit: same row updated', sql(`select count(*) from timeline_events where project_id='${P}'`) === '1' && sql(`select title from timeline_events where project_id='${P}'`) === 'The Long Burn (revised)');
await page.close();

page = await open(cloud, `/universe/${P}/arcs`);
await page.waitForSelector('text=Sister Search', { timeout: 120000 });
await page.getByText('Sister Search').hover();
await page.getByRole('button', { name: 'Edit story arc Sister Search' }).click();
const arcTitle = page.locator('input').first();
ok('cloud arc edit: form prefilled with the arc', (await arcTitle.inputValue()) === 'Sister Search');
await arcTitle.fill('Sister Search, Part Two');
await page.getByRole('button', { name: /Save/ }).last().click();
await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 30000 });
await page.waitForSelector('text=Sister Search, Part Two', { timeout: 30000 });
ok('cloud arc edit: same row updated, type kept', sql(`select title||'|'||type from story_arcs where project_id='${P}'`) === 'Sister Search, Part Two|main');
await page.close();

page = await open(cloud, `/universe/${P}/lore`);
await page.waitForSelector('text=Ash never settles', { timeout: 120000 });
await page.getByText('Ash never settles').hover();
await page.getByRole('button', { name: 'Edit lore rule Ash never settles' }).click();
ok('cloud lore edit: form prefilled', (await page.locator('input[placeholder="Name of this lore rule"]').inputValue()) === 'Ash never settles');
await page.fill('textarea[placeholder="Detailed explanation of this rule..."]', 'Ash stays airborne for two days');
await page.getByRole('button', { name: 'Save Rule' }).click();
// The form closes only after the server confirmed the save.
await page.waitForSelector('input[placeholder="Name of this lore rule"]', { state: 'detached', timeout: 30000 });
// Descriptions show only when a rule is expanded; expand it and check the new text is displayed.
await page.getByRole('button', { name: '▼ Read Rule' }).click();
await page.waitForSelector('p:text("Ash stays airborne for two days")', { timeout: 30000 });
ok('cloud lore edit: same row updated', sql(`select count(*)||'|'||max(description) from lore_rules where project_id='${P}'`) === '1|Ash stays airborne for two days');
await page.close();

// Local faction edit: same id in this browser, unseen field kept, no duplicate.
const local = await context('local');
page = await open(local, `/universe/${L}/factions`);
await page.waitForSelector('text=Old Guard', { timeout: 120000 });
await page.getByText('Old Guard').hover();
await page.getByRole('button', { name: 'Edit faction Old Guard' }).click();
await page.locator('input[placeholder="Faction name"]').fill('Old Guard Reborn');
await page.getByRole('button', { name: 'Save Faction' }).click();
await page.waitForSelector('text=Old Guard Reborn', { timeout: 30000 });
const stored = await page.evaluate(id => JSON.parse(localStorage.getItem(`phoenix_factions_${id}`)), L);
ok('local faction edit: same entry updated in this browser, unseen field kept', stored.length === 1 && stored[0].id === 'f-old' && stored[0].name === 'Old Guard Reborn' && stored[0].symbol === 'shield', JSON.stringify(stored.map(f => [f.id, f.name, f.symbol])));
await page.close();

ok('no uncaught page errors', errors.length === 0, errors.join(' | '));
await browser.close();
fs.writeFileSync(path.join(OUT, 'result-canon-edit.txt'), results.join('\n') + '\n');
console.log(results.join('\n'));
