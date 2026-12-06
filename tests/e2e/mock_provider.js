// Local OpenAI-compatible mock. Mode is chosen per request via the focus prompt marker [[mode:X]].
const calls = [];
(async () => {
  const http = await import('node:http');
  http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const body = JSON.parse(b || '{}'); const prompt = body.messages?.[0]?.content || '';
    const mode = (prompt.match(/\[\[mode:(\w+)\]\]/) || [])[1] || 'ok';
    calls.push({ path: req.url, mode, hasCanon: prompt.includes('Ashen Veil') });
    if (req.url === '/__calls') { res.end(JSON.stringify(calls)); return; }
    const reply = c => res.end(JSON.stringify({ id: 'x', object: 'chat.completion', created: 0, model: body.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: c } }] }));
    res.setHeader('content-type', 'application/json');
    if (mode === 'http500') { res.statusCode = 500; return res.end(JSON.stringify({ error: { message: 'mock upstream failure' } })); }
    if (mode === 'http429') { res.statusCode = 429; return res.end(JSON.stringify({ error: { message: 'mock rate limit' } })); }
    if (mode === 'empty') return reply('');
    if (mode === 'malformed') return reply('{not json');
    reply(JSON.stringify({ title: 'Mock Title', format: 'scene', content: 'MOCK STORY', featured_characters: [], featured_factions: [], featured_locations: [] }));
  });
  }).listen(9911, '127.0.0.1', () => console.log('mock provider on 9911'));
})().catch(e => { console.error(e); process.exit(1); });
