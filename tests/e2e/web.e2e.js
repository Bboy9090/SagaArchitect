// Run: node tests/e2e/mock_provider.js & ; AI_PROVIDER=openai OPENAI_API_KEY=dummy-local-mock OPENAI_BASE_URL=http://127.0.0.1:9911/v1 APP_ENV=<development|staging> npx next dev -p 3100
// then: node tests/e2e/web.e2e.js http://127.0.0.1:3100 <development|staging>+mock-provider. No paid provider calls: all completions hit the local mock.
const { chromium, request } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:3100', LABEL = process.argv[3] || 'dev+mock-provider';
const DEMO = 'demo-ashen-veil-001';
const results = []; const ok = (n, c, extra = '') => { results.push([c ? 'PASS' : 'FAIL', `[${LABEL}] ${n} ${extra}`]); if (!c) process.exitCode = 1; };
(async () => {
  const browser = await chromium.launch(); const page = await browser.newPage();
  await page.goto(BASE + '/'); // same-origin browser context for fetch()
  const call = (url, init) => page.evaluate(async ([u, i]) => { const r = await fetch(u, i); let j = null; try { j = await r.json(); } catch {} return { s: r.status, h: r.headers.get('x-phoenix-generation-mode'), j }; }, [url, init || {}]);
  const post = (url, body) => call(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  // canonical story-context API
  const g = await call(`/api/universes/${DEMO}/story-context`);
  ok('story-context GET demo 200 + canon', g.s === 200 && g.j.universe_name && g.j.prompt_context.length > 200 && Array.isArray(g.j.relevant_characters) && g.j.relevant_characters.length > 0);
  const fields = ['universe_tone', 'technology_level', 'core_theme', 'timeline_context', 'timeline_context_text', 'world_rules', 'stats'];
  ok('story-context Rainstorms alias fields present', fields.every(f => f in g.j), fields.filter(f => !(f in g.j)).join(','));
  ok('story-context timeline capped at 6', g.j.timeline_context.length <= 6);
  const u = await call('/api/universes/user-xyz/story-context');
  ok('story-context GET unknown universe -> schema doc, no fabricated canon', u.s === 200 && !u.j.prompt_context && u.j.post_endpoint);
  const p = await post('/api/universes/u1/story-context', { universe: { id: 'u1', name: 'Synthetic', tone: 'grim', genre: 'fantasy', themes: ['a'] } });
  ok('story-context POST synthetic universe 200', p.s === 200 && p.j.universe_name === 'Synthetic', JSON.stringify(p.j?.error || ''));
  ok('story-context POST id mismatch -> 400', (await post('/api/universes/u1/story-context', { universe: { id: 'other', name: 'X' } })).s === 400);
  ok('story-context POST missing universe -> 400', (await post('/api/universes/u1/story-context', {})).s === 400);
  const bad = await post('/api/universes/u1/story-context', '{bad json');
  ok('story-context POST malformed JSON -> 400, no parser detail', bad.s === 400 && !('detail' in (bad.j||{})), String(bad.s));
  ok('story-context POST array body -> 400', (await post('/api/universes/u1/story-context', [])).s === 400);
  // generation via mocked provider
  const gen = mode => post('/api/generate/story', { lore_universe_id: DEMO, format: 'scene', focusPrompt: `[[mode:${mode}]]` });
  const r = { ok: await gen('ok'), http500: await gen('http500'), http429: await gen('http429'), empty: await gen('empty'), malformed: await gen('malformed') };
  console.log(JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { s: v.s, h: v.h, code: v.j?.code, mode: v.j?.generation_mode, title: v.j?.story?.title }]))));
  ok('generate: provider ok -> story from provider', r.ok.s === 200 && r.ok.j.story?.content === 'MOCK STORY');
  ok('generate: unknown lore id -> 404', (await post('/api/generate/story', { lore_universe_id: 'nope' })).s === 404);
  ok('generate: missing universe -> 400', (await post('/api/generate/story', { format: 'scene' })).s === 400);
  for (const k of ['http500', 'http429', 'malformed']) ok(`generate: provider ${k} -> non-200, no fake story`, r[k].s >= 500 && !r[k].j?.story, `status=${r[k].s}`);
  if (LABEL.startsWith('staging')) ok('generate: empty provider reply -> 502 AI_PROVIDER_FAILED', r.empty.s === 502 && r.empty.j.code === 'AI_PROVIDER_FAILED');
  else ok('generate: empty provider reply (dev) -> labelled mock, not passed as real', r.empty.h === 'mock');
  console.log(`browser: chromium ${browser.version()}`); results.forEach(x => console.log(x.join(' ')));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
