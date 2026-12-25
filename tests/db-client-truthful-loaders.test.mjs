import test from 'node:test';
import assert from 'node:assert/strict';

const DB = await import('../src/lib/db-client.ts');
const real = globalThis.fetch;
const reply = (status, body, isJson = true) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => { if (!isJson) throw new SyntaxError('not json'); return body; } });

const loaders = [
  ['dbGetProjects', () => DB.dbGetProjects(), 'projects'],
  ['dbGetCharacters', () => DB.dbGetCharacters('p1'), 'characters'],
  ['dbGetScenes', () => DB.dbGetScenes('p1'), 'scenes'],
  ['dbGetStoryboardPanels', () => DB.dbGetStoryboardPanels('s1'), 'storyboard panels'],
  ['dbGetAssets', () => DB.dbGetAssets('p1'), 'project assets'],
];

test('loaders return real data on success', async () => {
  try {
    globalThis.fetch = reply(200, { ok: true, data: [{ id: 'a' }] });
    for (const [name, call] of loaders) assert.deepEqual(await call(), [{ id: 'a' }], name);
    globalThis.fetch = reply(200, { ok: true });
    for (const [name, call] of loaders) assert.deepEqual(await call(), [], name + ' genuinely empty');
  } finally { globalThis.fetch = real; }
});

test('loaders throw DbLoadError on failure instead of returning an empty list', async () => {
  try {
    const cases = [
      [reply(500, { ok: false, error: 'Database not initialized' }), 500, /Database not initialized/],
      [reply(401, { ok: false, error: 'Unauthorized: Session missing or expired.' }), 401, /Unauthorized/],
      [reply(502, null, false), 502, /HTTP 502/],
      [reply(200, { ok: false }), 200, /HTTP 200/],
      [reply(200, { ok: true, data: { not: 'a list' } }), 200, /unexpected response shape/],
      [async () => { throw new TypeError('Failed to fetch'); }, 0, /Failed to fetch/],
    ];
    for (const [fetchImpl, status, msg] of cases) {
      globalThis.fetch = fetchImpl;
      for (const [name, call, what] of loaders) {
        await assert.rejects(call(), err => err instanceof DB.DbLoadError && err.status === status && err.what === what && msg.test(err.message) && err.message.startsWith(`Could not load ${what}`), `${name} @${status}`);
      }
    }
  } finally { globalThis.fetch = real; }
});

test('ids are URL-encoded in loader requests', async () => {
  const seen = [];
  try {
    globalThis.fetch = async url => { seen.push(url); return { ok: true, status: 200, json: async () => ({ ok: true, data: [] }) }; };
    await DB.dbGetCharacters('a/b?c');
    assert.equal(seen[0], '/api/db/projects/a%2Fb%3Fc/characters');
  } finally { globalThis.fetch = real; }
});
