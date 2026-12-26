// Truthful AI generation: generated canon is saved only when it is live provider output, it is
// appended (never replaces existing canon), cloud projects send their cloud canon as context, and
// cloud projects see factions/lore/timeline/arcs/story map read-only instead of being redirected.
// Synthetic data only. Real PostgreSQL; the "live" provider is the local OpenAI-compatible test
// fixture (tests/e2e/mock_provider.js), never a paid API.
// Setup: PostgreSQL 16 on 127.0.0.1:5433 db gen_test, `npx drizzle-kit migrate`,
//   psql -f tests/e2e/fixtures/db-loaders-seed.sql
// Server A (fixture provider): node tests/e2e/mock_provider.js &
//   DATABASE_URL=… NEXTAUTH_SECRET=<s> AI_PROVIDER=openai OPENAI_API_KEY=dummy-local-mock \
//   OPENAI_BASE_URL=http://127.0.0.1:9911/v1 npx next dev -p 3205
// Server B (no AI provider, same database): DATABASE_URL=… NEXTAUTH_SECRET=<s> npx next dev -p 3205
// Run: DATABASE_URL=… NEXTAUTH_SECRET=<s> node tests/e2e/generation-truth.e2e.mjs <live|noprovider> <base> <out-dir>
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { encode } from 'next-auth/jwt';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const MODE = process.argv[2] || 'live';
const BASE = process.argv[3] || 'http://127.0.0.1:3205';
const OUT = process.argv[4] || fs.mkdtempSync('/tmp/gen-truth-');
const SECRET = process.env.NEXTAUTH_SECRET;
const DB = process.env.DATABASE_URL;
if (!SECRET || !DB) throw new Error('NEXTAUTH_SECRET and DATABASE_URL are required');
const OWNER = '00000000-0000-4000-8000-0000000000c1';
const P = '11111111-1111-4111-8111-111111111111';
const L = '99999999-9999-4999-8999-999999999999';
const results = [];
const ok = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) process.exitCode = 1; };
const sql = q => execFileSync('psql', [DB, '-tAc', q], { encoding: 'utf8' }).trim();
const cloudChars = () => Number(sql(`select count(*) from characters where project_id='${P}'`));

const browser = await chromium.launch();
const errors = [];
async function context(mode) {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  await ctx.addCookies([{ name: 'next-auth.session-token', value: await encode({ token: { sub: OWNER, id: OWNER, email: 'synthetic@example.invalid' }, secret: SECRET }), domain: new URL(BASE).hostname, path: '/', httpOnly: true, sameSite: 'Lax' }]);
  if (mode === 'db') await ctx.addInitScript(() => localStorage.setItem('phoenix_storage_mode', 'db'));
  else {
    await ctx.addInitScript(([id]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('phoenix_storage_mode', 'local');
      localStorage.setItem('phoenix_projects', JSON.stringify([{ id, name: 'Local Ember Saga', concept: 'Synthetic', genre: 'Fantasy', tone: 'Dark', era: 'Year 1', tech_level: 'medieval', magic_system: 'none', current_conflict: 'c', world_overview: 'o', creation_myth: 'm', themes: [], prophecy_hooks: [], production_type: 'novel', template_sections: [], target_deliverables: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() }]));
      localStorage.setItem(`phoenix_factions_${id}`, JSON.stringify([{ id: 'f-old', universe_id: id, name: 'Old Guard', type: 'order', ideology: 'i', goals: 'g', resources: 'r', leader: 'l', allies: [], enemies: [], secrets: 's', canon_status: 'canon' }]));
    }, [L]);
  }
  return ctx;
}
async function open(ctx, url) {
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${url}: ${e}`));
  await page.goto(BASE + url, { timeout: 120000 });
  return page;
}

const cloud = await context('db');
const local = await context('local');

if (MODE === 'live') {
  // Cloud characters: context from the cloud canon, output appended and saved to Postgres.
  const before = cloudChars();
  let page = await open(cloud, `/universe/${P}/characters`);
  await page.waitForSelector('text=Kai Jax', { timeout: 120000 });
  const reqP = page.waitForRequest(r => r.url().includes('/api/generate/characters'));
  await page.getByRole('button', { name: '✨ Generate Characters' }).click();
  const body = JSON.parse((await reqP).postData());
  ok('cloud characters: request uses the cloud project (not this browser)', body.universe?.name === 'Cloud Canon Saga', `universe=${body.universe?.name}`);
  ok('cloud characters: request carries cloud canon context', (body.factions || []).some(f => f.name === 'Iron Market') && (body.lore_rules || []).some(r => r.title === 'Ash never settles') && (body.characters || []).some(c => c.name === 'Kai Jax'));
  await page.waitForSelector('text=Fixture Character 2', { timeout: 60000 });
  ok('cloud characters: generated appended, existing kept on screen', await page.isVisible('text=Kai Jax'));
  ok('cloud characters: generated rows saved to Postgres', cloudChars() === before + 2, `${before} → ${cloudChars()}`);
  await page.reload();
  await page.waitForSelector('text=Fixture Character 1', { timeout: 60000 });
  ok('cloud characters: survive reload', await page.isVisible('text=Kai Jax'));
  await page.screenshot({ path: path.join(OUT, 'cloud-characters-generated.png') });
  await page.close();

  // Cloud canon pages: read-only, not redirected.
  for (const [p, text] of [['factions', 'Iron Market'], ['lore', 'Ash never settles'], ['timeline', 'The Long Burn'], ['arcs', 'Sister Search']]) {
    page = await open(cloud, `/universe/${P}/${p}`);
    await page.waitForSelector(`text=${text}`, { timeout: 120000 }).catch(() => {});
    const shown = await page.isVisible(`text=${text}`);
    const notice = await page.isVisible('[data-testid=cloud-read-only]');
    const editable = await page.getByRole('button', { name: /Generate|\+ Add/ }).count();
    ok(`cloud ${p}: cloud canon shown read-only (no redirect, no edit/generate controls)`, page.url().includes(`/${p}`) && shown && notice && editable === 0, `url=${page.url()} shown=${shown} notice=${notice} controls=${editable}`);
    if (p === 'factions') await page.screenshot({ path: path.join(OUT, 'cloud-factions-read-only.png') });
    await page.close();
  }
  page = await open(cloud, `/universe/${P}/storymap`);
  await page.waitForSelector('[data-testid=cloud-read-only]', { timeout: 120000 }).catch(() => {});
  ok('cloud story map: opens read-only (no redirect)', page.url().includes('/storymap') && await page.isVisible('[data-testid=cloud-read-only]'));
  await page.close();

  page = await open(cloud, `/universe/${P}`);
  await page.waitForSelector('text=Cloud Canon Saga', { timeout: 120000 });
  const facTitle = page.getByText('Factions (1)', { exact: true });
  ok('cloud overview: faction count comes from the cloud canon (1, not a false 0)', await facTitle.isVisible().catch(() => false));
  await facTitle.click();
  const facBtn = page.getByRole('button', { name: '✨ Generate', exact: true }).first();
  ok('cloud overview: local-only faction generation is disabled', await facBtn.isDisabled());
  await page.close();

  // Local factions: appended, existing kept.
  page = await open(local, `/universe/${L}/factions`);
  await page.waitForSelector('text=Old Guard', { timeout: 120000 });
  await page.getByRole('button', { name: '✨ Generate Factions' }).click();
  await page.waitForSelector('text=Fixture Faction', { timeout: 60000 });
  const stored = await page.evaluate(id => JSON.parse(localStorage.getItem(`phoenix_factions_${id}`)).map(f => f.name), L);
  ok('local factions: generated appended, existing kept (screen + storage)', await page.isVisible('text=Old Guard') && stored.includes('Old Guard') && stored.includes('Fixture Faction'), JSON.stringify(stored));
  await page.close();
} else {
  // No provider: the dev server answers with labelled sample data; nothing may be saved.
  const before = cloudChars();
  let page = await open(cloud, `/universe/${P}/characters`);
  await page.waitForSelector('text=Kai Jax', { timeout: 120000 });
  await page.getByRole('button', { name: '✨ Generate Characters' }).click();
  await page.waitForSelector('[data-testid=generation-error]', { timeout: 60000 });
  const msg = await page.textContent('[data-testid=generation-error]');
  ok('no provider, cloud characters: refusal shown', /No AI provider is configured/.test(msg) && /Nothing was saved/.test(msg), msg);
  ok('no provider, cloud characters: sample data not shown', !(await page.isVisible('text=The Unnamed Wanderer')));
  ok('no provider, cloud characters: nothing saved to Postgres', cloudChars() === before, `${before} → ${cloudChars()}`);
  await page.screenshot({ path: path.join(OUT, 'noprovider-characters.png') });
  await page.close();

  page = await open(local, `/universe/${L}/factions`);
  await page.waitForSelector('text=Old Guard', { timeout: 120000 });
  await page.getByRole('button', { name: '✨ Generate Factions' }).click();
  await page.waitForSelector('[data-testid=generation-error]', { timeout: 60000 });
  const stored = await page.evaluate(id => JSON.parse(localStorage.getItem(`phoenix_factions_${id}`)).map(f => f.name), L);
  ok('no provider, local factions: refusal shown, storage unchanged', JSON.stringify(stored) === '["Old Guard"]', JSON.stringify(stored));
  await page.close();

  // New world: no placeholder foundation; the creator can retry or continue with their own details.
  page = await open(local, '/universe/new');
  await page.fill('input[name=name]', 'Honest Start');
  await page.fill('textarea[name=concept]', 'Synthetic concept');
  await page.getByRole('button', { name: 'Start Production' }).click();
  await page.waitForSelector('[data-testid=universe-generation-failed]', { timeout: 60000 });
  const failed = await page.textContent('[data-testid=universe-generation-failed]');
  ok('no provider, new world: failure shown, no placeholder foundation', /No AI provider is configured/.test(failed) && !(await page.isVisible('text=is a world shaped by')), failed.slice(0, 160));
  await page.getByRole('button', { name: 'Continue without AI' }).click();
  await page.waitForSelector('text=No AI foundation');
  await page.getByRole('button', { name: 'Save & Open Project Bible' }).click();
  await page.waitForURL(/\/universe\/[0-9a-f-]{36}$/, { timeout: 60000 });
  await page.waitForSelector('text=Honest Start', { timeout: 60000 });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('phoenix_projects')).find(p => p.name === 'Honest Start'));
  ok('no provider, new world: saved with empty foundation, not invented text', saved && saved.world_overview === '' && saved.creation_myth === '' && saved.themes.length === 0);
  await page.screenshot({ path: path.join(OUT, 'noprovider-new-world.png') });
  await page.close();
}

ok('no uncaught page errors', errors.length === 0, errors.join(' | '));
await browser.close();
fs.writeFileSync(path.join(OUT, `result-${MODE}.txt`), results.join('\n') + '\n');
console.log(results.join('\n'));
