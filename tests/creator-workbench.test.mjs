import test from 'node:test';
import assert from 'node:assert/strict';

const { inpaint, dilateMask } = await import('../src/lib/workbench/inpaint.ts');
const P = await import('../src/lib/workbench/presets.ts');
const T = await import('../src/lib/workbench/timeline.ts');

// Synthetic images only.
function gradient(w, h) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    d[i] = Math.round((x / (w - 1)) * 255); d[i + 1] = Math.round((y / (h - 1)) * 200); d[i + 2] = 90; d[i + 3] = 255;
  }
  return d;
}
function stripes(w, h, period = 8) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, on = Math.floor(x / (period / 2)) % 2 === 0;
    d[i] = on ? 230 : 20; d[i + 1] = on ? 230 : 20; d[i + 2] = on ? 230 : 20; d[i + 3] = 255;
  }
  return d;
}
function squareMask(w, h, x0, y0, s) {
  const m = new Uint8Array(w * h);
  for (let y = y0; y < y0 + s; y++) for (let x = x0; x < x0 + s; x++) m[y * w + x] = 1;
  return m;
}
function meanAbsErr(a, b, mask, w, h) {
  let e = 0, n = 0;
  for (let i = 0; i < w * h; i++) if (mask[i]) { for (let c = 0; c < 3; c++) e += Math.abs(a[i * 4 + c] - b[i * 4 + c]); n += 3; }
  return e / n;
}

test('magic erase (smooth) reconstructs a gradient under a removed object', () => {
  const w = 96, h = 80, truth = gradient(w, h);
  const img = truth.slice();
  const mask = squareMask(w, h, 30, 25, 24);
  for (let i = 0; i < w * h; i++) if (mask[i]) { img[i * 4] = 255; img[i * 4 + 1] = 0; img[i * 4 + 2] = 255; } // "object"
  const { data, filled } = inpaint(img, w, h, mask, { mode: 'smooth' });
  assert.equal(filled, 24 * 24);
  assert.ok(meanAbsErr(data, truth, mask, w, h) < 4, 'gradient error ' + meanAbsErr(data, truth, mask, w, h));
  for (let i = 0; i < w * h * 4; i++) if (!mask[i >> 2]) assert.equal(data[i], img[i]); // outside untouched
});

test('magic erase (texture) recovers stripes better than smooth fill', () => {
  const w = 96, h = 64, truth = stripes(w, h);
  const img = truth.slice();
  const mask = squareMask(w, h, 40, 20, 16);
  for (let i = 0; i < w * h; i++) if (mask[i]) { img[i * 4] = 200; img[i * 4 + 1] = 0; img[i * 4 + 2] = 0; }
  const smooth = meanAbsErr(inpaint(img, w, h, mask, { mode: 'smooth' }).data, truth, mask, w, h);
  const tex = meanAbsErr(inpaint(img, w, h, mask, { mode: 'texture', seed: 7 }).data, truth, mask, w, h);
  assert.ok(tex < smooth * 0.6, `texture ${tex} vs smooth ${smooth}`);
  // Texture output must contain real stripe values, not grey mush.
  const out = inpaint(img, w, h, mask, { mode: 'texture', seed: 7 }).data;
  let extremes = 0;
  for (let i = 0; i < w * h; i++) if (mask[i] && (out[i * 4] > 200 || out[i * 4] < 50)) extremes++;
  assert.ok(extremes > 16 * 16 * 0.7);
});

test('magic erase rejects bad input and is a no-op on an empty mask', () => {
  const img = gradient(10, 10);
  assert.throws(() => inpaint(img, 10, 10, new Uint8Array(5)), /Mask/);
  assert.throws(() => inpaint(img, 11, 10, new Uint8Array(110)), /buffer/);
  assert.throws(() => inpaint(img, 10, 10, new Uint8Array(100).fill(1)), /whole image/);
  const r = inpaint(img, 10, 10, new Uint8Array(100));
  assert.equal(r.filled, 0); assert.deepEqual(r.data, img);
  const d = dilateMask(squareMask(10, 10, 4, 4, 1), 10, 10, 1);
  assert.equal(d.reduce((a, b) => a + b, 0), 9);
});

test('comic layouts fit the page without overlaps', () => {
  for (const L of P.COMIC_LAYOUTS) {
    const rects = P.layoutPanels(L.id, 1200, 1800, 16, 40);
    const expected = L.rows.reduce((a, r) => a + (r[0] < 0 ? r.length - 1 : r.length), 0);
    assert.equal(rects.length, expected, L.id);
    for (const r of rects) {
      assert.ok(r.x >= 40 && r.y >= 40 && r.x + r.w <= 1161 && r.y + r.h <= 1761, L.id + JSON.stringify(r));
    }
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      const overlap = a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
      assert.ok(!overlap, `${L.id} panels ${i},${j} overlap`);
    }
  }
  assert.throws(() => P.layoutPanels('nope', 100, 100), /Unknown/);
  assert.throws(() => P.layoutPanels('grid-9', 100, 100, 40, 40), /too large/);
});

test('balloon paths exist for every lettering kind and tails reach the speaker', () => {
  const rect = { x: 100, y: 100, w: 300, h: 160 };
  for (const p of P.LETTERING_PRESETS) {
    const d = P.balloonPath(p.kind, rect, { x: 120, y: 420 });
    if (p.kind === 'sfx') assert.equal(d, ''); else assert.match(d, /^M[\d.]/);
  }
  assert.ok(P.balloonPath('speech', rect, { x: 120, y: 420 }).includes('L120 420'));
  assert.ok(!P.balloonPath('speech', rect, null).includes('L120 420'));
  const lines = P.wrapText('one two three four five', 9 * 7, s => s.length * 7);
  assert.deepEqual(lines, ['one two', 'three', 'four five']);
});

test('card templates have regions inside the canvas; stickers are valid SVG', () => {
  for (const c of P.CARD_TEMPLATES) {
    const regions = c.regions(c.width, c.height);
    assert.ok(regions.length > 0, c.id);
    for (const r of regions) assert.ok(r.rect.x >= 0 && r.rect.y >= 0 && r.rect.x + r.rect.w <= c.width && r.rect.y + r.rect.h <= c.height, c.id + ' ' + r.role);
  }
  const ids = new Set();
  for (const s of P.STICKERS) {
    assert.ok(!ids.has(s.id)); ids.add(s.id);
    assert.match(s.svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    assert.ok(!/<script|on\w+=|href=/i.test(s.svg), 'sticker must be inert: ' + s.id);
    assert.ok(P.stickerDataUrl(s).startsWith('data:image/svg+xml'));
  }
  assert.equal(P.adjustmentsToFilter({ ...P.NEUTRAL_ADJUSTMENTS, brightness: 9999, blur: -5 }).split(' ')[0], 'brightness(300%)');
});

test('motion camera: easing, log-zoom interpolation and panel tour', () => {
  assert.equal(T.ease('easeInOut', 0.5), 0.5);
  assert.equal(T.ease('hold', 0.9), 0);
  const keys = [{ t: 0, cx: 0, cy: 0, zoom: 1, easing: 'linear' }, { t: 2, cx: 100, cy: 50, zoom: 4, easing: 'linear' }];
  const mid = T.sampleCamera(keys, 1);
  assert.equal(mid.cx, 50); assert.equal(mid.cy, 25); assert.ok(Math.abs(mid.zoom - 2) < 1e-9);
  assert.deepEqual(T.sampleCamera(keys, -1), { cx: 0, cy: 0, zoom: 1 });
  assert.deepEqual(T.sampleCamera(keys, 9), { cx: 100, cy: 50, zoom: 4 });
  const panels = P.layoutPanels('grid-4', 1200, 1800);
  const tour = T.buildPanelTour(panels, 1200, 1800);
  assert.equal(tour.length, 2 + panels.length * 2 + 2);
  for (let i = 1; i < tour.length; i++) assert.ok(tour[i].t >= tour[i - 1].t);
  const v = T.viewRect({ cx: 10, cy: 10, zoom: 2 }, 1200, 1800);
  assert.deepEqual(v, { x: 0, y: 0, w: 600, h: 900 });
});

test('video sequence: trim, locate, split, reorder, titles', () => {
  let a = { id: 'a', name: 'A', duration: 10, inPoint: 0, outPoint: 10 };
  const b = { id: 'b', name: 'B', duration: 5, inPoint: 0, outPoint: 5 };
  a = T.trimClip(a, 2, 6);
  assert.equal(T.clipLength(a), 4);
  assert.equal(T.sequenceDuration([a, b]), 9);
  assert.deepEqual(T.locate([a, b], 1), { index: 0, sourceTime: 3, clipStart: 0 });
  assert.deepEqual(T.locate([a, b], 5), { index: 1, sourceTime: 1, clipStart: 4 });
  assert.equal(T.locate([a, b], 9), null);
  assert.deepEqual(T.trimClip(b, 9, 1), { ...b, inPoint: 4.9, outPoint: 5 });
  const parts = T.splitClip(a, 4, 'a2');
  assert.equal(parts.length, 2); assert.equal(T.clipLength(parts[0]) + T.clipLength(parts[1]), 4);
  assert.equal(T.splitClip(a, 2.05, 'x').length, 1);
  assert.deepEqual(T.moveItem([1, 2, 3], 0, 2), [2, 3, 1]);
  assert.equal(T.activeTitles([{ id: 't', text: 'Hi', start: 1, end: 2, position: 'top' }], 1.5).length, 1);
  assert.equal(T.activeTitles([{ id: 't', text: '  ', start: 1, end: 2, position: 'top' }], 1.5).length, 0);
});

const A = await import('../src/lib/workbench/ai.ts');

test('AI letterer: request validation, prompt and strict output parsing', () => {
  assert.throws(() => A.parseLetteringRequest(null), /JSON object/);
  assert.throws(() => A.parseLetteringRequest({ panels: [] }), /At least one/);
  assert.throws(() => A.parseLetteringRequest({ panels: Array(25).fill({}) }), /At most 24/);
  assert.throws(() => A.parseLetteringRequest({ panels: [{}], premise: '  ' }), /Describe/);
  const req = A.parseLetteringRequest({ panels: [{ description: 'Hero on roof' }, { description: 'x'.repeat(900) }], premise: 'Chase', tone: 'tense' });
  assert.equal(req.panels[1].description.length, 600);
  const prompt = A.buildLetteringPrompt(req);
  assert.match(prompt, /Panel 1: Hero on roof/); assert.match(prompt, /Tone: tense/); assert.match(prompt, /"lettering"/);
  const out = A.parseLetteringOutput(JSON.stringify({ lettering: [
    { panel: 1, kind: 'speech', speaker: 'KAI', text: '  Move!  ' },
    { panel: 1, kind: 'laser', text: 'unknown kind becomes speech' },
    { panel: 3, kind: 'speech', text: 'out of range dropped' },
    { panel: 2, kind: 'sfx', text: '' },
    { panel: 2, kind: 'sfx', text: 'KRAK' },
  ] }), 2);
  assert.deepEqual(out.map(o => [o.panel, o.kind, o.text]), [[1, 'speech', 'Move!'], [1, 'speech', 'unknown kind becomes speech'], [2, 'sfx', 'KRAK']]);
  assert.throws(() => A.parseLetteringOutput('not json', 2), /invalid JSON/);
  assert.throws(() => A.parseLetteringOutput('{"lettering":[{"panel":9,"text":"x"}]}', 2), /no usable/);
  const many = A.parseLetteringOutput(JSON.stringify({ lettering: Array(10).fill({ panel: 1, kind: 'speech', text: 'a' }) }), 1);
  assert.equal(many.length, 4);
  assert.equal(A.mockLettering, undefined, 'no placeholder lettering generator may ship');
});

test('AI image: request validation, style prompt, output verification, no placeholder generator', () => {
  assert.throws(() => A.parseImageRequest({ prompt: 'hi' }), /at least 3/);
  assert.throws(() => A.parseImageRequest({ prompt: 'x'.repeat(1001) }), /too long/);
  const r = A.parseImageRequest({ prompt: ' a  cat ', size: '999x999', style: 'nope' });
  assert.deepEqual(r, { prompt: 'a cat', size: '1024x1024', style: 'none' });
  assert.match(A.buildImagePrompt({ ...r, style: 'manga' }), /^a cat\. Style: black and white manga/);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(40).fill(0)]).toString('base64');
  assert.equal(A.verifyImageBase64(png).mime, 'image/png');
  const jpg = Buffer.from([0xff, 0xd8, 0xff, ...Array(40).fill(1)]).toString('base64');
  assert.equal(A.verifyImageBase64(jpg).mime, 'image/jpeg');
  assert.throws(() => A.verifyImageBase64(Buffer.from('<svg onload=alert(1)>' + ' '.repeat(40)).toString('base64')), /unsupported/);
  assert.throws(() => A.verifyImageBase64(undefined), /no image/);
  assert.throws(() => A.verifyImageBase64(png, 10), /size limit/);
  assert.equal(A.mockImageDataUrl, undefined, 'no placeholder image generator may ship');
});

test('magic wand flood select and reading-time holds', () => {
  const w = 10, h = 4, d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const x = i % w; const v = x < 4 || x > 7 ? 200 : 20; d.set([v, v, v, 255], i * 4); }
  const m = A.floodSelect(d, w, h, 0, 0, 10, true);
  assert.equal(m.reduce((a, b) => a + b, 0), 16); // left block only
  const all = A.floodSelect(d, w, h, 0, 0, 10, false);
  assert.equal(all.reduce((a, b) => a + b, 0), 24); // both bright blocks
  assert.equal(A.floodSelect(d, w, h, -1, 0, 10).reduce((a, b) => a + b, 0), 0);
  assert.equal(A.readingHold(0), 1.5);
  assert.equal(A.readingHold(33), 8);
  assert.equal(A.readingHold(10), 4.2);
  assert.equal(A.wordCount('  one two  three '), 3);
  const tour = T.buildPanelTour([{ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }], 20, 10, { establish: 1, move: 1, hold: 2, holds: [5] });
  assert.equal(tour[3].t - tour[2].t, 5); // panel 1 uses its own hold
  assert.equal(tour[5].t - tour[4].t, 2); // panel 2 falls back to default
});

test('Workbench ships only real materials: shipped fonts, outlined sticker lettering, no mock paths', async () => {
  const fs = await import('node:fs');
  assert.equal(P.FONT_DISPLAY, '"Bangers", sans-serif');
  assert.equal(P.FONT_DIALOGUE, '"Comic Neue", sans-serif');
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  for (const dep of ['@fontsource/bangers', '@fontsource/comic-neue', 'fix-webm-duration']) assert.ok(pkg.dependencies[dep], dep + ' must be a runtime dependency');
  for (const s of P.STICKERS) assert.ok(!/<text/.test(s.svg), `sticker ${s.id} must not depend on fonts`);
  for (const p of P.LETTERING_PRESETS) assert.ok(p.font === P.FONT_DISPLAY || p.font === P.FONT_DIALOGUE, p.id);
  const routes = ['src/app/api/generate/image/route.ts', 'src/app/api/generate/lettering/route.ts'].map(f => fs.readFileSync(f, 'utf8'));
  for (const r of routes) { assert.doesNotMatch(r, /mockGenerationResponse|mockImage|mockLettering/); assert.match(r, /aiUnavailable/); }
});

const C = await import('../src/lib/workbench/canon-cards.ts');

test('canon character cards use only real filled-in fields', () => {
  const full = { id: 'c1', universe_id: 'u', faction_id: 'f1', name: 'Kai Jax', title: 'The Ash Runner', role: 'Courier who outruns the storm', motivations: 'Find his sister', fears: 'Fire', powers: 'Speed', weaknesses: 'Pride', relationships: [], arc_potential: '', status: 'alive', canon_status: 'canon' };
  const fill = C.characterCardFill(full, [{ id: 'f1', name: 'Iron Market' }]);
  assert.equal(fill.headline, 'Kai Jax'); assert.equal(fill.subtitle, 'The Ash Runner');
  assert.equal(fill.body, 'Courier who outruns the storm\nFaction: Iron Market\nWants: Find his sister\nFears: Fire');
  assert.equal(fill.stats, 'Power: Speed  ·  Weakness: Pride');
  const sparse = C.characterCardFill({ ...full, title: '', role: '', motivations: '', fears: '', powers: '', weaknesses: '', faction_id: undefined }, []);
  assert.deepEqual(sparse, { headline: 'Kai Jax', subtitle: '', body: '', stats: '' }, 'empty fields stay empty — nothing invented');
  const long = 'x\n'.repeat(10000);
  const fitted = C.fitCanonContext(long, 12000);
  assert.ok(fitted.length <= 12000 + 60 && fitted.endsWith('[Canon truncated to fit the request limit.]'));
  assert.equal(C.fitCanonContext('short'), 'short');
});

const M = await import('../src/lib/canon-db-mapping.ts');

test('cloud canon rows map to app types without inventing values', () => {
  const base = { id: 'x', projectId: 'p', version: 1, createdAt: new Date(), updatedAt: new Date() };
  const f = M.mapFaction({ ...base, name: 'Iron Market', type: null, ideology: 'Profit', leader: null, resources: null, allies: ['a'], enemies: null, territory: null, internalConflict: null, objective: null, symbol: null, canonStatus: 'canon' });
  assert.deepEqual([f.universe_id, f.type, f.ideology, f.allies, f.enemies, f.symbol, f.canon_status], ['p', '', 'Profit', ['a'], [], undefined, 'canon']);
  const c = M.mapCharacter({ ...base, factionId: null, name: 'Scout', title: null, role: null, motivations: null, fears: null, powers: null, weaknesses: null, relationships: 'not-an-array', arcPotential: null, status: '', canonStatus: '', appearance: null, speechStyle: null });
  assert.equal(c.faction_id, undefined); assert.equal(c.title, ''); assert.deepEqual(c.relationships, []);
  assert.equal(c.status, 'alive'); assert.equal(c.canon_status, 'draft');
  const t = M.mapTimelineEvent({ ...base, title: 'Burn', eraMarker: null, summary: 's', affectedCharacters: null, affectedFactions: ['f'], affectedLocations: [], consequences: null, hiddenTruths: null, canonStatus: 'canon' });
  assert.deepEqual([t.era_marker, t.affected_characters, t.affected_factions, t.hidden_truths], ['', [], ['f'], undefined]);
  const a = M.mapStoryArc({ ...base, title: 'Arc', type: 'main', summary: null, startPoint: null, endPoint: null, involvedCharacters: [], involvedFactions: [], themes: ['loss'], turningPoints: null, canonStatus: 'draft' });
  assert.deepEqual([a.type, a.start_point, a.themes, a.turning_points], ['main', '', ['loss'], []]);
  const r = M.mapLoreRule({ ...base, category: null, title: 'Ash', description: null, appliesTo: null, canonStatus: 'canon' });
  assert.deepEqual([r.category, r.description, r.applies_to], ['', '', []]);
  const l = M.mapLocation({ ...base, name: 'Heights', type: 'district', region: null, description: 'Smoke', strategicValue: null, mythicImportance: null, canonStatus: 'canon' });
  assert.deepEqual([l.region, l.description, l.strategic_value], ['', 'Smoke', '']);
});

const BL = await import('../src/lib/workbench/balloon-layout.ts');

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (r, p) => r.x >= p.x - 0.5 && r.y >= p.y - 0.5 && r.x + r.w <= p.x + p.w + 0.5 && r.y + r.h <= p.y + p.h + 0.5;
const pointIn = (pt, r) => pt.x > r.x && pt.x < r.x + r.w && pt.y > r.y && pt.y < r.y + r.h;
function assertClean(panel, kinds, label) {
  const placed = BL.layoutPanelLettering(panel, kinds);
  assert.equal(placed.length, kinds.length, label);
  placed.forEach((p, i) => assert.equal(p.index, i, label + ' order'));
  const drawn = placed.map(p => BL.drawnBounds(p.kind, p.rect));
  drawn.forEach((d, i) => assert.ok(inside(d, panel), `${label}: ${placed[i].kind} outside panel ${JSON.stringify(d)}`));
  for (let i = 0; i < drawn.length; i++) for (let j = i + 1; j < drawn.length; j++)
    assert.ok(!overlaps(drawn[i], drawn[j]), `${label}: ${placed[i].kind}#${i} overlaps ${placed[j].kind}#${j}`);
  placed.forEach((p, i) => { if (!p.tail) return; assert.ok(pointIn(p.tail, panel), `${label}: tail outside panel`);
    drawn.forEach((d, j) => { if (j !== i) assert.ok(!pointIn(p.tail, d), `${label}: tail of #${i} lands in #${j}`); }); });
}

test('balloon layout: the 8 items OpenAI returned live no longer overlap (5 overlapping pairs before)', () => {
  const p1 = ['caption', 'sfx', 'thought', 'speech'], p2 = ['speech', 'thought', 'sfx', 'speech'];
  assertClean({ x: 48, y: 48, w: 1504, h: 540 }, p1, 'live P1');
  assertClean({ x: 48, y: 612, w: 1504, h: 540 }, p2, 'live P2');
});

test('balloon layout: every mix of 1–8 items stays inside the panel without overlap', () => {
  const kinds = ['speech', 'thought', 'shout', 'whisper', 'caption', 'radio', 'sfx'];
  const panels = [{ x: 0, y: 0, w: 1504, h: 540 }, { x: 10, y: 10, w: 700, h: 900 }, { x: 0, y: 0, w: 400, h: 400 }];
  let cases = 0;
  for (const panel of panels) for (let n = 1; n <= 8; n++) for (let s = 0; s < kinds.length; s++) {
    const mix = Array.from({ length: n }, (_, i) => kinds[(s + i * 3) % kinds.length]);
    assertClean(panel, mix, `${panel.w}x${panel.h} ${mix.join(',')}`); cases++;
  }
  assert.equal(cases, 3 * 8 * 7);
});

test('fitFontSize picks the largest size whose wrapped text fits, never overflows', () => {
  const measure = (s, size) => s.length * size * 0.55;
  const box = { w: 400, h: 160 };
  const size = BL.fitFontSize('Too close! I can’t let them catch me!', box, measure, { max: 60 });
  const lines = s => { const words = 'Too close! I can’t let them catch me!'.split(' '); let l = 1, line = ''; for (const w of words) { const t = line ? line + ' ' + w : w; if (measure(t, s) <= box.w * 0.6) line = t; else { l++; line = w; } } return l; };
  assert.ok(lines(size) * size * 1.12 <= box.h * 0.62, 'fits');
  assert.ok(lines(size + 1) * (size + 1) * 1.12 > box.h * 0.62 || size === 60, 'largest');
  assert.equal(BL.fitFontSize('hi', box, measure, { max: 30 }), 30, 'capped at max');
  assert.equal(BL.fitFontSize('Supercalifragilisticexpialidocious'.repeat(3), { w: 50, h: 20 }, measure, { max: 30, min: 8 }), 8, 'floors at min');
});
