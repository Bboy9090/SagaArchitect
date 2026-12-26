// Local OpenAI-compatible mock. Mode is chosen per request via the focus prompt marker [[mode:X]].
const calls = [];
(async () => {
  const http = await import('node:http');
  http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const body = JSON.parse(b || '{}'); const prompt = body.messages?.[0]?.content || body.prompt || '';
    const mode = (prompt.match(/\[\[mode:(\w+)\]\]/) || [])[1] || 'ok';
    calls.push({ path: req.url, mode, hasCanon: prompt.includes('Ashen Veil'), prompt: String(prompt).slice(0, 6000) });
    if (req.url === '/__calls') { res.end(JSON.stringify(calls)); return; }
    const reply = c => res.end(JSON.stringify({ id: 'x', object: 'chat.completion', created: 0, model: body.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: c } }] }));
    res.setHeader('content-type', 'application/json');
    if (mode === 'http500') { res.statusCode = 500; return res.end(JSON.stringify({ error: { message: 'mock upstream failure' } })); }
    if (mode === 'http429') { res.statusCode = 429; return res.end(JSON.stringify({ error: { message: 'mock rate limit' } })); }
    if (mode === 'empty') return reply('');
    if (mode === 'malformed') return reply('{not json');
    // Creator Workbench AI Image: images.generate → 1×1 PNG (or JPEG-less garbage for [[mode:badimage]]).
    if (req.url.includes('/images/generations')) {
      if (mode === 'badimage') return res.end(JSON.stringify({ created: 0, data: [{ b64_json: Buffer.from('<svg onload=alert(1)>' + ' '.repeat(40)).toString('base64') }] }));
      const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
      return res.end(JSON.stringify({ created: 0, data: [{ b64_json: png, revised_prompt: 'mock revised: ' + String(body.prompt).slice(0, 40) }] }));
    }
    // [[mode:replay8]]: the exact 8 items gpt-4o-mini returned in the 2026-12-25 live run (2 panels).
    if (mode === 'replay8' && prompt.includes('professional comic letterer')) {
      return reply(JSON.stringify({ lettering: [
        { panel: 1, kind: 'caption', speaker: '', text: 'The cityscape blurs beneath him...' },
        { panel: 1, kind: 'sfx', speaker: '', text: 'THUD!' },
        { panel: 1, kind: 'thought', speaker: '', text: 'Gotta keep moving!' },
        { panel: 1, kind: 'speech', speaker: 'COURIER', text: 'Too close! I can’t let them catch me!' },
        { panel: 2, kind: 'speech', speaker: 'HOODED STRANGER', text: 'This way! Trust me!' },
        { panel: 2, kind: 'thought', speaker: '', text: 'Who is this?' },
        { panel: 2, kind: 'sfx', speaker: '', text: 'SWISH!' },
        { panel: 2, kind: 'speech', speaker: 'COURIER', text: 'Why should I?' },
      ] }));
    }
    // Creator Workbench AI Letterer: one speech line per panel listed in the prompt.
    if (prompt.includes('professional comic letterer')) {
      const panels = (prompt.match(/^Panel \d+:/gm) || []).length || 1;
      return reply(JSON.stringify({ lettering: Array.from({ length: panels }, (_, i) => ({ panel: i + 1, kind: i === 0 ? 'caption' : 'speech', speaker: 'TESTER', text: `Mock provider line ${i + 1}` })) }));
    }
    // Canon generators (truthful-generation e2e): fixture-labelled items, never real provider output.
    if (prompt.includes('generate 5 compelling characters')) {
      return reply(JSON.stringify({ characters: [1, 2].map(i => ({ name: `Fixture Character ${i}`, title: 'Fixture', role: 'supporting', motivations: 'm', fears: 'f', powers: 'p', weaknesses: 'w', arc_potential: 'a', status: 'alive', canon_status: 'draft', relationships: [] })) }));
    }
    if (prompt.includes('compelling factions')) {
      return reply(JSON.stringify({ factions: [{ name: 'Fixture Faction', type: 'guild', ideology: 'fixture', goals: 'g', resources: 'r', leader: 'l', allies: ['Iron Market'], enemies: ['The Ash Storm'], secrets: 's', canon_status: 'draft' }] }));
    }
    if (prompt.includes('generate 8 historical timeline events')) {
      return reply(JSON.stringify({ events: [{ title: 'Fixture Event', era_marker: 'Year 9', summary: 's', affected_characters: ['Kai Jax'], affected_factions: ['Iron Market'], affected_locations: ['Ashblock Heights'], consequences: 'c', canon_status: 'draft' }] }));
    }
    if (prompt.includes('generate 6 compelling locations')) {
      return reply(JSON.stringify({ locations: [{ name: 'Fixture Location', type: 'ruin', region: 'r', description: 'd', strategic_value: 'v', mythic_importance: 'm', canon_status: 'draft' }] }));
    }
    if (prompt.includes('"arc" field')) {
      return reply(JSON.stringify({ arc: { title: 'Fixture Arc', type: 'hero', summary: 's', start_point: 'a', end_point: 'b', involved_characters: ['Kai Jax'], involved_factions: ['Iron Market'], themes: ['loss'], turning_points: ['the fall'], canon_status: 'draft' } }));
    }
    reply(JSON.stringify({ title: 'Mock Title', format: 'scene', content: 'MOCK STORY', featured_characters: [], featured_factions: [], featured_locations: [] }));
  });
  }).listen(9911, '127.0.0.1', () => console.log('mock provider on 9911'));
})().catch(e => { console.error(e); process.exit(1); });
