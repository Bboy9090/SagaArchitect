import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { requestGeneration, pickArray, pickObject, appendGenerated, GenerationError } from '../src/lib/generation-client.ts';

function stubFetch(status, body, headers = {}) {
  globalThis.fetch = async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}
const LIVE = { 'x-phoenix-generation-mode': 'live' };

test('live output is returned', async () => {
  stubFetch(200, { characters: [{ name: 'Ada' }] }, LIVE);
  const out = await requestGeneration('/api/generate/characters', {}, pickArray('characters'), 'characters');
  assert.deepEqual(out, [{ name: 'Ada' }]);
});

test('built-in sample (mock) output is refused, never returned', async () => {
  stubFetch(200, { characters: [{ name: 'The Unnamed Wanderer' }] }, { 'x-phoenix-generation-mode': 'mock' });
  await assert.rejects(requestGeneration('/x', {}, pickArray('characters'), 'characters'),
    e => e instanceof GenerationError && e.code === 'AI_PROVIDER_NOT_CONFIGURED' && /Nothing was saved/.test(e.message));
});

test('unlabelled output is refused', async () => {
  stubFetch(200, { characters: [{ name: 'X' }] });
  await assert.rejects(requestGeneration('/x', {}, pickArray('characters'), 'characters'), e => e.code === 'UNVERIFIED_GENERATION');
});

test('server errors surface the server message and status', async () => {
  stubFetch(503, { ok: false, code: 'AI_PROVIDER_NOT_CONFIGURED', error: 'Live AI generation is unavailable because the AI provider is not configured.' });
  await assert.rejects(requestGeneration('/x', {}, pickArray('factions'), 'factions'),
    e => e.status === 503 && e.code === 'AI_PROVIDER_NOT_CONFIGURED' && /provider is not configured/.test(e.message));
  stubFetch(502, 'Bad gateway <html>');
  await assert.rejects(requestGeneration('/x', {}, pickArray('factions'), 'factions'), e => e.status === 502 && /HTTP 502/.test(e.message));
});

test('network failures and empty/missing payloads are errors', async () => {
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(requestGeneration('/x', {}, pickArray('events'), 'timeline events'), /Could not reach the server.*fetch failed/);
  stubFetch(200, { events: [] }, LIVE);
  await assert.rejects(requestGeneration('/x', {}, pickArray('events'), 'timeline events'), e => e.code === 'EMPTY_GENERATION');
  stubFetch(200, { arc: null }, LIVE);
  await assert.rejects(requestGeneration('/x', {}, pickObject('arc'), 'story arc'), e => e.code === 'EMPTY_GENERATION');
});

test('generated items are appended, existing ones kept', () => {
  assert.deepEqual(appendGenerated([{ id: 'a' }], [{ id: 'b' }]), [{ id: 'a' }, { id: 'b' }]);
});

function walk(dir) {
  return readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
}

test('no client page calls a canon generation route without the truth boundary', () => {
  const offenders = walk('src').filter(p => /\.(tsx?|mjs)$/.test(p) && !p.startsWith(join('src', 'app', 'api')))
    .filter(p => /fetch\(\s*['`]\/api\/generate\/(universe|characters|factions|locations|timeline|arc|story)/.test(readFileSync(p, 'utf8')));
  assert.deepEqual(offenders, [], 'use requestGeneration() from src/lib/generation-client.ts');
});

test('canon generation routes label live output', () => {
  for (const r of ['universe', 'characters', 'factions', 'locations', 'timeline', 'arc', 'story']) {
    const src = readFileSync(`src/app/api/generate/${r}/route.ts`, 'utf8');
    assert.match(src, /liveGenerationResponse\(/, `${r} must label live output`);
    assert.doesNotMatch(src, /return NextResponse\.json\(JSON\.parse\(content\)\)/, `${r} returns unlabelled output`);
  }
});

test('new-world page has no placeholder fallback foundation', () => {
  const src = readFileSync('src/app/universe/new/page.tsx', 'utf8');
  assert.doesNotMatch(src, /Fallback to placeholder/);
  assert.doesNotMatch(src, /is a world shaped by/);
});
