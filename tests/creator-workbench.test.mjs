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
