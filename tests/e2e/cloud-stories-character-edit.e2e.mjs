// Cloud AI drafts and character editing against a REAL PostgreSQL database.
// Stories: a generated draft of a cloud project is saved to generated_stories, listed after reload,
// deleted; load/delete failures are shown. Characters: Edit updates the same row and keeps fields the
// form does not show (relationships, appearance); local edit updates the same entry in this browser.
// Synthetic data only. The AI provider is the local test fixture (tests/e2e/mock_provider.js).
// Setup: as cloud-canon-editing.e2e.mjs (fixture-provider dev server on :3205, db gen_test seeded).
// Run: DATABASE_URL=… NEXTAUTH_SECRET=<s> node tests/e2e/cloud-stories-character-edit.e2e.mjs <base> <out-dir>
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.argv[2] || 'http://localhost:3205';
const OUT = process.argv[3] || fs.mkdtempSync('/tmp/cloud-stories-');
const SECRET = process.env.NEXTAUTH_SECRET;
const DB = process.env.DATABASE_URL;
if (!SECRET || !DB) throw new Error('NEXTAUTH_SECRET and DATABASE_URL are required');
const OWNER = '00000000-0000-4000-8000-0000000000c1';
const P = '11111111-1111-4111-8111-111111111111';
const OTHER_PROJECT = '22222222-2222-4222-8222-222222222222';
const KAI = '44444444-4444-4444-8444-444444444444';
const L = '99999999-9999-4999-8999-999999999999';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };
const sql = q => execFileSync('psql', [DB, '-tAc', q], { encoding: 'utf8' }).trim();
sql(`update characters set relationships='[{"character_id":"55555555-5555-4555-8555-555555555555","type":"ally"}]'::jsonb, appearance='Soot-streaked coat' where id='${KAI}'`);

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
    localStorage.setItem(`phoenix_characters_${id}`, JSON.stringify([{ id: 'c-local', universe_id: id, name: 'Wren', title: 'Scout', role: 'r', motivations: 'm', fears: 'f', powers: 'p', weaknesses: 'w', arc_potential: 'a', status: 'alive', canon_status: 'canon', relationships: [{ character_id: 'c-x', type: 'rival' }], appearance: 'Grey cloak' }]));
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

// Stories: generate → saved in Postgres → listed after reload → delete.
let page = await open(cloud, `/universe/${P}/stories`);
await page.getByRole('button', { name: 'AI Generator' }).click({ timeout: 120000 });
await page.getByRole('button', { name: '✨ Generate Story' }).click();
await page.waitForSelector('text=MOCK STORY', { timeout: 60000 });
ok('cloud stories: generated draft saved to Postgres', sql(`select count(*)||'|'||max(title)||'|'||max(content) from generated_stories where project_id='${P}'`) === '1|Mock Title|MOCK STORY');
ok('cloud stories: save recorded in version history', sql(`select count(*) from version_history where project_id='${P}' and entity_type='generated_story' and action='create'`) === '1');
await page.reload();
await page.getByRole('button', { name: 'AI Generator' }).click({ timeout: 120000 });
await page.waitForSelector('text=Generated Stories (1)', { timeout: 60000 });
ok('cloud stories: draft listed after reload (from the database, not this browser)', await page.evaluate(id => localStorage.getItem(`phoenix_stories_${id}`) === null, P));

// Failed delete is shown; nothing removed.
await page.getByText('Mock Title').first().click();
await page.route('**/api/db/projects/*/stories/*', r => r.request().method() === 'DELETE'
  ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Database not initialized' }) }) : r.continue());
await page.getByRole('button', { name: 'Delete story Mock Title' }).click();
await page.waitForSelector('[data-testid=load-error]', { timeout: 30000 });
const delErr = await page.textContent('[data-testid=load-error]');
ok('cloud stories: failed delete shown, draft kept (simulated HTTP 500)', /Could not delete the story: Database not initialized\. Nothing was changed\./.test(delErr) && sql(`select count(*) from generated_stories where project_id='${P}'`) === '1', delErr);
await page.unroute('**/api/db/projects/*/stories/*');
await page.getByRole('button', { name: 'Delete story Mock Title' }).click();
await page.waitForSelector('text=Generated Stories (1)', { state: 'detached', timeout: 30000 });
ok('cloud stories: delete removes the row', sql(`select count(*) from generated_stories where project_id='${P}'`) === '0');
await page.close();

// Stories list outage is shown, not an empty history.
page = await open(cloud, `/universe/${P}/stories`);
await page.route('**/api/db/projects/*/stories', r => r.request().method() === 'GET'
  ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Database not initialized' }) }) : r.continue());
await page.reload();
await page.waitForSelector('[data-testid=load-error]', { timeout: 120000 });
ok('cloud stories: list outage shown (simulated HTTP 500)', /Could not load saved stories: Database not initialized/.test(await page.textContent('[data-testid=load-error]')));
await page.close();

// API boundary.
const api = cloud.request;
let r = await api.post(`${BASE}/api/db/projects/${P}/stories`, { data: { title: 'x', format: 'scene', content: '   ' } });
ok('api: story without content rejected (400)', r.status() === 400 && /content is required/.test((await r.json()).error));
r = await api.post(`${BASE}/api/db/projects/${P}/stories`, { data: { title: 'x', format: 'poem', content: 'c' } });
ok('api: unknown story format rejected (400)', r.status() === 400);
r = await api.get(`${BASE}/api/db/projects/${OTHER_PROJECT}/stories`);
ok("api: another owner's stories refused (403)", r.status() === 403);

// Character edit (cloud): same row, unseen fields kept.
page = await open(cloud, `/universe/${P}/characters`);
await page.waitForSelector('text=Kai Jax', { timeout: 120000 });
await page.getByText('Kai Jax').first().hover();
await page.getByRole('button', { name: 'Edit character Kai Jax' }).click();
const nameInput = page.locator('input[placeholder="Character name"]');
ok('cloud character edit: form opens prefilled', (await nameInput.inputValue()) === 'Kai Jax');
await nameInput.fill('Kai Jax Ashborn');
await page.getByRole('button', { name: 'Save Character' }).click();
await page.waitForSelector('text=Kai Jax Ashborn', { timeout: 30000 });
const row = sql(`select name||'|'||coalesce(appearance,'')||'|'||(relationships->0->>'type')||'|'||coalesce(faction_id::text,'') from characters where id='${KAI}'`);
ok('cloud character edit: same row updated; relationships, appearance and faction kept', row === 'Kai Jax Ashborn|Soot-streaked coat|ally|33333333-3333-4333-8333-333333333333', row);
ok('cloud character edit: no duplicate', sql(`select count(*) from characters where project_id='${P}'`) === '2');
await page.reload();
await page.waitForSelector('text=Kai Jax Ashborn', { timeout: 60000 });
ok('cloud character edit: survives reload', true);
await page.close();

// Character edit (local): same entry in this browser.
const local = await context('local');
page = await open(local, `/universe/${L}/characters`);
await page.waitForSelector('text=Wren', { timeout: 120000 });
await page.getByText('Wren').first().hover();
await page.getByRole('button', { name: 'Edit character Wren' }).click();
await page.locator('input[placeholder="Character name"]').fill('Wren of the Ash');
await page.getByRole('button', { name: 'Save Character' }).click();
await page.waitForSelector('text=Wren of the Ash', { timeout: 30000 });
const stored = await page.evaluate(id => JSON.parse(localStorage.getItem(`phoenix_characters_${id}`)), L);
ok('local character edit: same entry updated, relationships and appearance kept', stored.length === 1 && stored[0].id === 'c-local' && stored[0].name === 'Wren of the Ash' && stored[0].appearance === 'Grey cloak' && stored[0].relationships[0].type === 'rival', JSON.stringify(stored[0]).slice(0, 200));
await page.screenshot({ path: path.join(OUT, 'local-character-edit.png') });
await page.close();

ok('no uncaught page errors', errors.length === 0, errors.join(' | '));
await browser.close();
fs.writeFileSync(path.join(OUT, 'result-stories-characters.txt'), results.join('\n') + '\n');
console.log(results.join('\n'));
