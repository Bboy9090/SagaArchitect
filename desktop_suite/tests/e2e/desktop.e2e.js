// Run: python desktop_suite/tests/e2e/serve_desktop.py desktop_suite <empty-tmp-dir> & then node desktop.e2e.js <same-dir>
// Synthetic store only (temp dir). Requires Flask and Playwright (Chromium).
const STORE = process.argv[2], BASE = 'http://127.0.0.1:8765/';
const results = []; const ok = (n, c) => { results.push([c ? 'PASS' : 'FAIL', n]); if (!c) process.exitCode = 1; };
(async () => {
  const { chromium } = await import('playwright');
  const fs = await import('node:fs'), path = await import('node:path');
  const DB = path.join(STORE, 'universe_bible.json');
  const browser = await chromium.launch(); const page = await browser.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => d.accept());
  await page.goto(BASE); await page.waitForFunction(() => /loaded/.test(document.getElementById('record-status').textContent));
  ok('load: honest status (local records only)', (await page.textContent('#record-status')).includes('full canon engine not integrated'));
  // create entry referencing an uncreated entity -> continuity warning
  await page.fill('#f-name', 'Synthetic Hero'); await page.fill('#f-era', 'Act I');
  await page.selectOption('#f-kind', 'Character'); await page.fill('#f-relations', 'Synthetic Guild');
  await page.fill('#f-body', 'Hero text <img src=x onerror="window.__xss=1">');
  await page.click('#btn-save'); await page.waitForFunction(() => /Saved locally/.test(document.getElementById('record-status').textContent));
  ok('create: persisted to store', JSON.parse(fs.readFileSync(DB)).entries[0].name === 'Synthetic Hero');
  ok('continuity: unresolved relation flagged', (await page.textContent('#continuity-check')).includes('Synthetic Guild'));
  ok('xss: authored HTML not executed', !(await page.evaluate(() => window.__xss)));
  // create the missing entity -> continuity clean
  await page.click('text=+ New'); await page.fill('#f-name', 'Synthetic Guild'); await page.selectOption('#f-kind', 'Faction');
  await page.click('#btn-save'); await page.waitForFunction(() => /resolve cleanly/.test(document.getElementById('continuity-check').textContent));
  ok('continuity: clean after linked entity created', true);
  // edit existing
  await page.click('.entry-item:has-text("Synthetic Hero")'); await page.selectOption('#f-canon', 'Locked');
  await page.fill('#f-body', 'Edited hero text'); await page.click('#btn-save');
  await page.waitForFunction(() => document.getElementById('st-locked').textContent === '1');
  ok('edit: PUT persisted', JSON.parse(fs.readFileSync(DB)).entries.find(e => e.name === 'Synthetic Hero').body === 'Edited hero text');
  // export md
  await page.click('text=Export .md'); await page.waitForFunction(() => /Exported \d+ bytes/.test(document.getElementById('export-status').textContent));
  const exp = (await page.textContent('#export-status')).split('bytes:')[1].trim();
  ok('export: md file on disk contains edit', fs.readFileSync(exp, 'utf8').includes('Edited hero text'));
  // CONFLICT: stale write lock (another instance) -> save rejected, draft kept, store unchanged
  const before = fs.readFileSync(DB); fs.writeFileSync(DB + '.write-lock', '');
  await page.fill('#f-body', 'Draft during lock'); await page.click('#btn-save');
  await page.waitForFunction(() => /Save not confirmed/.test(document.getElementById('record-status').textContent));
  ok('conflict: lock rejects save, draft retained', (await page.inputValue('#f-body')) === 'Draft during lock');
  ok('conflict: store byte-identical', fs.readFileSync(DB).equals(before));
  // RECOVERY: lock reviewed & removed -> retry succeeds with retained draft
  fs.unlinkSync(DB + '.write-lock'); await page.click('#btn-save');
  await page.waitForFunction(() => /Saved locally/.test(document.getElementById('record-status').textContent));
  ok('recovery: retry after lock cleared persists draft', fs.readFileSync(DB, 'utf8').includes('Draft during lock'));
  // CORRUPTION: damaged store -> reload shows failure, save blocked, file untouched, export refused
  fs.writeFileSync(DB, '{broken'); await page.reload();
  await page.waitForFunction(() => /Load failed/.test(document.getElementById('record-status').textContent));
  await page.fill('#f-name', 'Should not save'); await page.click('#btn-save');
  ok('corrupt: save blocked client-side, draft kept', (await page.inputValue('#f-name')) === 'Should not save');
  await page.click('text=Export .md'); await page.waitForFunction(() => /Export failed/.test(document.getElementById('export-status').textContent));
  ok('corrupt: export refused, store untouched', fs.readFileSync(DB, 'utf8') === '{broken');
  // network failure mid-save -> draft retained
  fs.writeFileSync(DB, before); await page.reload(); await page.waitForFunction(() => /loaded/.test(document.getElementById('record-status').textContent));
  await page.route('**/api/bible', r => r.abort()); await page.click('text=+ New');
  await page.fill('#f-name', 'Offline Draft'); await page.click('#btn-save');
  await page.waitForFunction(() => /Save not confirmed/.test(document.getElementById('record-status').textContent));
  ok('network failure: draft retained', (await page.inputValue('#f-name')) === 'Offline Draft');
  ok('no uncaught page errors', errors.length === 0);
  await page.screenshot({ path: path.join(STORE, '..', 'desktop-final.png') });
  console.log(`browser: chromium ${browser.version()}`); results.forEach(r => console.log(r.join(' ')));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
