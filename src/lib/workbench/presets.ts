/**
 * Creator Workbench presets: comic page layouts, lettering/balloon shapes, card templates,
 * built-in stickers and photo looks. Pure data + geometry so they can be unit tested.
 * All sticker artwork here is original to Phoenix Creator Bench.
 */

/** Shipped OFL fonts (loaded by src/lib/workbench/fonts.ts). Display: titles, shouts, SFX. Dialogue: balloons, body. */
export const FONT_DISPLAY = '"Bangers", sans-serif';
export const FONT_DIALOGUE = '"Comic Neue", sans-serif';

export interface Rect { x: number; y: number; w: number; h: number; }

// ───────────────────────────── Comic page layouts ─────────────────────────────

export interface ComicLayoutPreset { id: string; label: string; rows: number[][]; }

/**
 * Each row is a list of relative column widths; rows share height equally unless a row
 * starts with a negative number, which is read as a relative height weight.
 */
export const COMIC_LAYOUTS: ComicLayoutPreset[] = [
  { id: 'splash', label: 'Splash page', rows: [[1]] },
  { id: 'two-tier', label: 'Two tiers', rows: [[1], [1]] },
  { id: 'three-tier', label: 'Three tiers', rows: [[1], [1], [1]] },
  { id: 'grid-4', label: '2 × 2 grid', rows: [[1, 1], [1, 1]] },
  { id: 'grid-6', label: '6-panel grid', rows: [[1, 1], [1, 1], [1, 1]] },
  { id: 'grid-9', label: '9-panel grid', rows: [[1, 1, 1], [1, 1, 1], [1, 1, 1]] },
  { id: 'hero-top', label: 'Big top + 3', rows: [[-2, 1], [1, 1, 1]] },
  { id: 'hero-bottom', label: '3 + big bottom', rows: [[1, 1, 1], [-2, 1]] },
  { id: 'staggered', label: 'Staggered', rows: [[2, 1], [1, 2], [2, 1]] },
  { id: 'widescreen', label: 'Widescreen strips', rows: [[1], [1], [1], [1]] },
  { id: 'strip-3', label: 'Newspaper strip (3)', rows: [[1, 1, 1]] },
  { id: 'strip-4', label: 'Newspaper strip (4)', rows: [[1, 1, 1, 1]] },
];

export function layoutPanels(presetId: string, width: number, height: number, gutter = 16, margin = 32): Rect[] {
  const preset = COMIC_LAYOUTS.find(p => p.id === presetId);
  if (!preset) throw new Error('Unknown comic layout: ' + presetId);
  if (!(width > 0 && height > 0)) throw new Error('Invalid page size');
  gutter = Math.max(0, gutter); margin = Math.max(0, margin);
  const innerW = width - margin * 2, innerH = height - margin * 2;
  const rows = preset.rows.map(r => (r[0] < 0 ? { weight: -r[0], cols: r.slice(1) } : { weight: 1, cols: r }));
  const totalWeight = rows.reduce((a, r) => a + r.weight, 0);
  const usableH = innerH - gutter * (rows.length - 1);
  if (usableH <= 0 || innerW <= 0) throw new Error('Gutter/margin too large for page');
  const rects: Rect[] = [];
  let y = margin;
  for (const row of rows) {
    const rh = usableH * (row.weight / totalWeight);
    const colTotal = row.cols.reduce((a, c) => a + c, 0);
    const usableW = innerW - gutter * (row.cols.length - 1);
    let x = margin;
    for (const c of row.cols) {
      const cw = usableW * (c / colTotal);
      rects.push({ x: Math.round(x), y: Math.round(y), w: Math.round(cw), h: Math.round(rh) });
      x += cw + gutter;
    }
    y += rh + gutter;
  }
  return rects;
}

// ───────────────────────────── Lettering / balloons ─────────────────────────────

export type BalloonKind = 'speech' | 'thought' | 'shout' | 'whisper' | 'caption' | 'radio' | 'sfx';

export interface LetteringPreset {
  id: string; label: string; kind: BalloonKind;
  fill: string; stroke: string; strokeWidth: number; dashed?: boolean;
  font: string; fontSize: number; textColor: string; textStroke?: string; uppercase: boolean; italic?: boolean;
  sampleText: string;
}

export const LETTERING_PRESETS: LetteringPreset[] = [
  { id: 'speech', label: 'Speech balloon', kind: 'speech', fill: '#ffffff', stroke: '#111111', strokeWidth: 3, font: FONT_DIALOGUE, fontSize: 26, textColor: '#111111', uppercase: true, sampleText: 'We have to move. Now!' },
  { id: 'thought', label: 'Thought cloud', kind: 'thought', fill: '#ffffff', stroke: '#111111', strokeWidth: 3, font: FONT_DIALOGUE, fontSize: 24, textColor: '#111111', uppercase: true, italic: true, sampleText: 'Did anyone see that…?' },
  { id: 'shout', label: 'Shout burst', kind: 'shout', fill: '#fff6a8', stroke: '#111111', strokeWidth: 4, font: FONT_DISPLAY, fontSize: 34, textColor: '#111111', uppercase: true, sampleText: 'GET DOWN!' },
  { id: 'whisper', label: 'Whisper (dashed)', kind: 'whisper', fill: '#ffffff', stroke: '#444444', strokeWidth: 2, dashed: true, font: FONT_DIALOGUE, fontSize: 20, textColor: '#333333', uppercase: false, italic: true, sampleText: 'psst… over here' },
  { id: 'caption', label: 'Caption box', kind: 'caption', fill: '#ffe9a8', stroke: '#111111', strokeWidth: 2, font: FONT_DIALOGUE, fontSize: 22, textColor: '#111111', uppercase: false, italic: true, sampleText: 'Meanwhile, across the city…' },
  { id: 'radio', label: 'Radio / device', kind: 'radio', fill: '#e8f6ff', stroke: '#0b4f7a', strokeWidth: 3, font: FONT_DIALOGUE, fontSize: 22, textColor: '#0b2c44', uppercase: true, sampleText: 'Base, do you copy?' },
  { id: 'sfx-pow', label: 'SFX — impact', kind: 'sfx', fill: 'transparent', stroke: 'transparent', strokeWidth: 0, font: FONT_DISPLAY, fontSize: 96, textColor: '#ffcf1a', textStroke: '#c4141b', uppercase: true, sampleText: 'POW!' },
  { id: 'sfx-whoosh', label: 'SFX — motion', kind: 'sfx', fill: 'transparent', stroke: 'transparent', strokeWidth: 0, font: FONT_DISPLAY, fontSize: 72, textColor: '#7fe3ff', textStroke: '#0a2a5e', uppercase: true, italic: true, sampleText: 'WHOOSH' },
];

export interface TailPoint { x: number; y: number; }

const f = (n: number) => Math.round(n * 10) / 10;

/** SVG path data for a balloon of `kind` in `rect`, with an optional tail pointing at `tail`. */
export function balloonPath(kind: BalloonKind, rect: Rect, tail?: TailPoint | null): string {
  const { x, y, w, h } = rect;
  const cx = x + w / 2, cy = y + h / 2, rx = w / 2, ry = h / 2;
  if (kind === 'sfx') return '';
  if (kind === 'caption') return `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z`;
  if (kind === 'radio') {
    const pts: string[] = [];
    const steps = 22;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const k = i % 2 ? 0.9 : 1.04;
      pts.push(`${f(cx + Math.cos(a) * rx * k)} ${f(cy + Math.sin(a) * ry * k)}`);
    }
    return 'M' + pts.join('L') + 'Z' + tailPath(cx, cy, rx, ry, tail, true);
  }
  if (kind === 'shout') {
    const pts: string[] = [];
    const spikes = 16;
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const k = i % 2 ? 0.78 : 1.12;
      pts.push(`${f(cx + Math.cos(a) * rx * k)} ${f(cy + Math.sin(a) * ry * k)}`);
    }
    return 'M' + pts.join('L') + 'Z' + tailPath(cx, cy, rx * 0.85, ry * 0.85, tail, true);
  }
  if (kind === 'thought') {
    const bumps = 11;
    let d = '';
    for (let i = 0; i < bumps; i++) {
      const a0 = (i / bumps) * Math.PI * 2, a1 = ((i + 1) / bumps) * Math.PI * 2, am = (a0 + a1) / 2;
      const p0 = [cx + Math.cos(a0) * rx * 0.9, cy + Math.sin(a0) * ry * 0.9];
      const p1 = [cx + Math.cos(a1) * rx * 0.9, cy + Math.sin(a1) * ry * 0.9];
      const c = [cx + Math.cos(am) * rx * 1.18, cy + Math.sin(am) * ry * 1.18];
      d += (i === 0 ? `M${f(p0[0])} ${f(p0[1])}` : '') + `Q${f(c[0])} ${f(c[1])} ${f(p1[0])} ${f(p1[1])}`;
    }
    d += 'Z';
    if (tail) {
      // Trail of shrinking bubbles towards the speaker.
      for (let i = 1; i <= 3; i++) {
        const t = 0.35 + i * 0.2;
        const bx = cx + (tail.x - cx) * t, by = cy + (tail.y - cy) * t;
        const br = Math.max(3, Math.min(rx, ry) * (0.22 - i * 0.05));
        d += `M${f(bx + br)} ${f(by)}A${f(br)} ${f(br)} 0 1 0 ${f(bx - br)} ${f(by)}A${f(br)} ${f(br)} 0 1 0 ${f(bx + br)} ${f(by)}Z`;
      }
    }
    return d;
  }
  // speech + whisper: ellipse with a wedge tail.
  const ellipse = `M${f(cx + rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 1 ${f(cx - rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 1 ${f(cx + rx)} ${f(cy)}Z`;
  return ellipse + tailPath(cx, cy, rx, ry, tail, false);
}

function tailPath(cx: number, cy: number, rx: number, ry: number, tail: TailPoint | null | undefined, sharp: boolean): string {
  if (!tail) return '';
  const a = Math.atan2(tail.y - cy, tail.x - cx);
  const spread = sharp ? 0.12 : 0.22;
  const bx0 = cx + Math.cos(a - spread) * rx * 0.92, by0 = cy + Math.sin(a - spread) * ry * 0.92;
  const bx1 = cx + Math.cos(a + spread) * rx * 0.92, by1 = cy + Math.sin(a + spread) * ry * 0.92;
  return `M${f(bx0)} ${f(by0)}L${f(tail.x)} ${f(tail.y)}L${f(bx1)} ${f(by1)}Z`;
}

/** Greedy word wrap for balloon text. `measure` returns the rendered width of a string. */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = line + ' ' + words[i];
      if (measure(test) <= maxWidth) line = test; else { lines.push(line); line = words[i]; }
    }
    lines.push(line);
  }
  return lines;
}

// ───────────────────────────── Cards & formats ─────────────────────────────

export interface CardRegion { role: 'border' | 'title' | 'art' | 'stats' | 'text' | 'footer' | 'headline' | 'safe'; rect: Rect; fill?: string; stroke?: string; radius?: number; text?: string; }
export interface CardTemplate { id: string; label: string; width: number; height: number; note: string; regions: (w: number, h: number) => CardRegion[]; background: string; }

const inset = (w: number, h: number, p: number): Rect => ({ x: p, y: p, w: w - p * 2, h: h - p * 2 });

export const CARD_TEMPLATES: CardTemplate[] = [
  {
    id: 'trading', label: 'Trading card (2.5×3.5 in @300dpi)', width: 750, height: 1050, note: 'Standard poker-size trading card with 0.125 in safe margin.', background: '#1b1530',
    regions: (w, h) => [
      { role: 'border', rect: inset(w, h, 18), stroke: '#f4c542', radius: 28 },
      { role: 'title', rect: { x: 54, y: 52, w: w - 108, h: 84 }, fill: '#f4c542', radius: 14, text: 'CHARACTER NAME' },
      { role: 'art', rect: { x: 54, y: 156, w: w - 108, h: 500 }, fill: '#2e2550', stroke: '#f4c542', radius: 10 },
      { role: 'stats', rect: { x: 54, y: 676, w: w - 108, h: 70 }, fill: '#3b2f6b', radius: 10, text: 'PWR 7  ·  SPD 5  ·  WIS 9' },
      { role: 'text', rect: { x: 54, y: 766, w: w - 108, h: 210 }, fill: '#f6f1e3', radius: 10, text: 'Ability text and flavour go here.' },
      { role: 'footer', rect: { x: 54, y: 986, w: w - 108, h: 34 }, text: 'Set 01 · #001' },
    ],
  },
  {
    id: 'character', label: 'Character profile card', width: 1080, height: 1350, note: 'Portrait 4:5 — works for social posts and series bibles.', background: '#0d1b2a',
    regions: (w, h) => [
      { role: 'art', rect: { x: 0, y: 0, w, h: Math.round(h * 0.62) }, fill: '#1b3a5a' },
      { role: 'headline', rect: { x: 60, y: Math.round(h * 0.62) + 30, w: w - 120, h: 110 }, text: 'NAME / ALIAS' },
      { role: 'text', rect: { x: 60, y: Math.round(h * 0.62) + 150, w: w - 120, h: 300 }, fill: 'rgba(255,255,255,0.06)', radius: 16, text: 'Role · Faction · First appearance\nOne-line hook about this character.' },
    ],
  },
  {
    id: 'greeting', label: 'Greeting card front (5×7 in @300dpi)', width: 1500, height: 2100, note: 'Includes 0.125 in bleed guide.', background: '#fff8ef',
    regions: (w, h) => [
      { role: 'safe', rect: inset(w, h, 38), stroke: 'rgba(255,0,80,0.35)' },
      { role: 'art', rect: { x: 120, y: 160, w: w - 240, h: 1300 }, fill: '#ffe1d6', radius: 30 },
      { role: 'headline', rect: { x: 120, y: 1540, w: w - 240, h: 260 }, text: 'Happy Birthday!' },
    ],
  },
  {
    id: 'comic-cover', label: 'Comic cover (6.625×10.25 in @300dpi)', width: 1988, height: 3075, note: 'US comic trim with masthead and trade-dress zones.', background: '#101010',
    regions: (w, h) => [
      { role: 'art', rect: { x: 0, y: 0, w, h }, fill: '#2b2b2b' },
      { role: 'title', rect: { x: 80, y: 80, w: w - 160, h: 520 }, text: 'TITLE' },
      { role: 'footer', rect: { x: 80, y: h - 300, w: 420, h: 220 }, fill: '#ffffff', text: '#1' },
      { role: 'safe', rect: inset(w, h, 75), stroke: 'rgba(0,200,255,0.4)' },
    ],
  },
  {
    id: 'square', label: 'Square post (1080×1080)', width: 1080, height: 1080, note: 'Instagram / feed square.', background: '#14141c',
    regions: (w, h) => [{ role: 'art', rect: { x: 0, y: 0, w, h }, fill: '#22223a' }, { role: 'headline', rect: { x: 60, y: h - 220, w: w - 120, h: 160 }, text: 'Headline' }],
  },
  {
    id: 'thumbnail', label: 'Video thumbnail (1280×720)', width: 1280, height: 720, note: '16:9 thumbnail with bottom-right timestamp safe zone.', background: '#0b0b12',
    regions: (w, h) => [{ role: 'art', rect: { x: 0, y: 0, w, h }, fill: '#1c2240' }, { role: 'headline', rect: { x: 50, y: 60, w: Math.round(w * 0.6), h: 260 }, text: 'BIG TITLE' }, { role: 'safe', rect: { x: w - 220, y: h - 90, w: 190, h: 60 }, stroke: 'rgba(255,80,80,0.5)' }],
  },
  {
    id: 'story', label: 'Vertical story (1080×1920)', width: 1080, height: 1920, note: 'Stories/Shorts with top & bottom UI safe zones.', background: '#120d1f',
    regions: (w, h) => [{ role: 'art', rect: { x: 0, y: 0, w, h }, fill: '#2a1d48' }, { role: 'safe', rect: { x: 0, y: 250, w, h: h - 590 }, stroke: 'rgba(0,255,180,0.35)' }, { role: 'headline', rect: { x: 80, y: 300, w: w - 160, h: 220 }, text: 'Episode 1' }],
  },
];

// ───────────────────────────── Stickers (original artwork) ─────────────────────────────
// Sticker lettering (POW!, BOOM) is real Bangers glyph outlines (OFL-1.1) converted with opentype.js,
// so stickers render identically everywhere — an <img> SVG cannot use the page's web fonts.

export interface StickerDef { id: string; label: string; svg: string; }

const svg = (body: string, vb = '0 0 200 200') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>`;

export const STICKERS: StickerDef[] = [
  { id: 'star', label: 'Gold star', svg: svg('<path d="M100 12l26 58 63 6-48 42 14 62-55-33-55 33 14-62-48-42 63-6z" fill="#ffd23f" stroke="#7a4b00" stroke-width="8" stroke-linejoin="round"/>') },
  { id: 'heart', label: 'Heart', svg: svg('<path d="M100 178S18 124 18 70c0-30 22-50 48-50 16 0 28 8 34 20 6-12 18-20 34-20 26 0 48 20 48 50 0 54-82 108-82 108z" fill="#ff4d6d" stroke="#6b0016" stroke-width="8"/>') },
  { id: 'pow', label: 'POW burst', svg: svg('<path d="M100 6l18 46 46-26-14 50 46 10-42 26 30 40-50-8-6 50-28-42-28 42-6-50-50 8 30-40-42-26 46-10-14-50 46 26z" fill="#ffe14d" stroke="#d0141c" stroke-width="7" stroke-linejoin="round"/><path d="M61.2 118.2L51.6 120.1Q53.2 112.5 54.8 105.3Q55.4 102.4 56 99Q56.7 95.7 57.3 92.3Q58 88.9 58.6 85.8Q59.1 82.8 59.5 80.5Q61.7 79.8 64.3 79.2Q66.9 78.7 69 78.7Q72.3 78.7 74.3 80.1Q76.3 81.5 77.1 83.9Q77.9 86.3 77.9 89.2Q77.9 92.3 76.8 95.2Q75.6 98.1 73.7 100.4Q71.8 102.7 69.3 104Q66.8 105.4 64.1 105.4L63.5 105.4Q63 107.3 62.6 109.5Q62.3 111.8 62 113.7Q61.8 114.8 61.6 115.9Q61.4 117 61.2 118.2M64.6 99.5Q65.9 99.2 67.2 97.8Q68.5 96.4 69.3 94.3Q70.2 92.2 70.2 89.6Q70.2 87.6 69.2 86.5Q68.3 85.4 67.2 85.4Q66.6 89.1 66 92.4Q65.3 95.8 64.6 99.5M83.1 120.2Q79.4 120.2 77 117.4Q74.7 114.5 74.7 108.7Q74.7 105.6 75.5 102Q76.3 98.5 77.7 95.1Q79.1 91.7 80.9 88.8Q83.9 84 87.7 81.1Q91.6 78.1 95.9 78.1Q99.2 78.1 101 79.8Q102.9 81.5 103.6 84.2Q104.3 86.8 104.3 89.7Q104.3 96.4 102.3 102.1Q100.2 107.8 97 111.8Q93.7 115.9 90.1 118.1Q86.4 120.2 83.1 120.2M86.1 111Q88.6 111 90.6 109.3Q92.5 107.6 93.8 105Q95.2 102.4 95.9 99.6Q96.5 96.7 96.5 94.4Q96.5 93.5 96.4 92.5Q96.2 91.4 95.6 90.7Q95.1 89.9 93.9 89.9Q91.3 89.9 89.2 91.7Q87.2 93.6 85.8 96.5Q84.4 99.4 83.7 102.2Q83 105 83 107.3Q83 108.5 83.9 109.7Q84.7 111 86.1 111M114.5 118.2L102.9 120.2L107.1 80.5Q108.4 80.4 109.7 80.3Q110.9 80.1 112.1 79.9Q113.2 79.7 114.4 79.5Q115.6 79.4 116.7 79.3L116.5 80.5Q116.5 81 116.3 81.7Q116.2 82.4 116.1 83.3Q115.8 85.3 115.4 87.8Q115 90.3 114.5 93.4Q114.2 95.3 113.7 98Q113.3 100.7 112.8 104.1L113.6 104.1Q114.3 101.5 115 99.4Q115.6 97.3 116 95.6Q116.5 94 116.9 92.7Q117.3 91.4 117.6 90.3Q118.8 86.2 119.5 83.5Q120.2 80.9 120.4 80.1L120.9 80.1Q122.4 80.1 124 79.9Q125.6 79.7 126.9 79.4Q126.8 79.6 126.7 81.2Q126.5 82.9 126.3 85.2Q126 87.6 125.8 90.1Q125.4 94.9 125.1 98.4Q124.8 101.9 124.6 104.1L125.6 104.1L130.9 80L134.7 79.5Q135.4 79.4 136.3 79.3Q137.1 79.2 138 79.1Q139.6 78.8 141.1 78.6Q139.4 83.3 137.7 89.6Q136.1 96 134.4 102.6Q133.5 106.2 132.6 109.8Q131.8 113.5 130.9 117.3L118.3 119.4L120.7 97.8L120 97.8L114.5 118.2M138.4 107.1Q139.3 103.6 140.1 100.2Q140.9 96.8 141.8 93.3Q142.6 89.9 143.4 86.5Q144.3 83 145.2 79.6Q148.4 79.1 151 78.8Q153.6 78.4 155.3 78.2Q152.3 85.2 149.8 92.4Q147.3 99.5 144.9 106.7Q143.2 106.7 141.6 106.8Q140 107 138.4 107.1M138.2 121.3Q136.6 121.3 135.5 120.5Q134.4 119.7 133.9 118.5Q133.3 117.3 133.3 116Q133.3 113.8 134.8 112.1Q136.3 110.5 138.9 110.5Q142.2 110.5 143.8 112Q145.4 113.6 145.4 115.5Q145.4 117.8 143.6 119.5Q141.7 121.3 138.2 121.3" fill="#d0141c" stroke="#3a0004" stroke-width="2"/>') },
  { id: 'boom', label: 'BOOM cloud', svg: svg('<path d="M40 120c-28 0-32-40-6-46-6-28 30-44 48-24 10-26 50-26 58 2 26-10 48 18 32 40 26 8 20 48-8 48-6 22-40 28-54 10-16 18-50 14-56-8-8 0-14-8-14-22z" fill="#ff8a1f" stroke="#5a1d00" stroke-width="7"/><path d="M54.7 122.2Q52.9 122.2 51.3 121.9Q53.7 113.2 55.1 104.3Q56.5 95.4 57.8 86.4Q60.4 85.8 63.2 85.4Q66 85 69 85Q70.7 85 72.5 85.6Q74.4 86.2 75.7 87.6Q76.9 89.1 76.9 91.8Q76.9 94.3 75.9 96.4Q74.8 98.5 73.3 100Q71.6 101.5 69.9 102.2Q70.6 102.5 71.6 103.4Q72.5 104.3 73.3 105.8Q73.9 107.3 73.9 109.5Q73.9 112.5 72.2 114.9Q70.4 117.3 67.4 118.9Q64.6 120.5 61.3 121.3Q58 122.2 54.7 122.2M63.6 98Q65.2 97.8 66.6 97.3Q68 96.8 68.9 96.1Q69.8 95.5 69.8 94.7Q69.8 93.8 69 93.2Q68.3 92.7 67.2 92.4Q66.1 92.2 65.3 92.2L64.8 92.2Q64.4 94.2 64.1 95.6Q63.8 97.1 63.6 98M61.1 112.1Q62.1 112 63.3 111.8Q64.5 111.5 65.6 111Q66.7 110.5 67.4 109.6Q68.1 108.7 68.1 107.5Q68.1 106.3 67.3 105.5Q66.5 104.8 65.4 104.5Q64.3 104.2 63.3 104.2L62.9 104.2Q62.6 104.2 62.5 104.3Q62.2 106.1 61.8 108.2Q61.4 110.2 61.1 112.1M81.8 122.2Q78.5 122.2 76.4 119.7Q74.3 117.1 74.3 112Q74.3 109.1 75 106Q75.7 102.8 77 99.8Q78.2 96.7 79.8 94.1Q82.5 89.9 86 87.3Q89.4 84.6 93.2 84.6Q96.2 84.6 97.8 86.1Q99.5 87.7 100.1 90Q100.8 92.4 100.8 95Q100.8 100.9 98.9 106Q97.1 111.2 94.2 114.7Q91.3 118.3 88 120.3Q84.8 122.2 81.8 122.2M84.5 114Q86.8 114 88.5 112.5Q90.2 111 91.4 108.6Q92.6 106.3 93.2 103.8Q93.8 101.2 93.8 99.2Q93.8 98.3 93.7 97.4Q93.5 96.5 93 95.8Q92.5 95.1 91.5 95.1Q89.2 95.1 87.3 96.8Q85.5 98.5 84.2 101Q83 103.6 82.3 106.1Q81.8 108.6 81.8 110.7Q81.8 111.7 82.5 112.8Q83.3 114 84.5 114M106.5 122.2Q103.2 122.2 101.1 119.7Q99 117.1 99 112Q99 109.1 99.7 106Q100.4 102.8 101.6 99.8Q102.9 96.7 104.5 94.1Q107.2 89.9 110.6 87.3Q114.1 84.6 117.9 84.6Q120.9 84.6 122.5 86.1Q124.1 87.7 124.8 90Q125.4 92.4 125.4 95Q125.4 100.9 123.6 106Q121.8 111.2 118.9 114.7Q116 118.3 112.7 120.3Q109.4 122.2 106.5 122.2M109.2 114Q111.4 114 113.1 112.5Q114.9 111 116.1 108.6Q117.3 106.3 117.9 103.8Q118.5 101.2 118.5 99.2Q118.5 98.3 118.3 97.4Q118.2 96.5 117.7 95.8Q117.2 95.1 116.1 95.1Q113.8 95.1 112 96.8Q110.1 98.5 108.9 101Q107.6 103.6 107 106.1Q106.4 108.6 106.4 110.7Q106.4 111.7 107.2 112.8Q107.9 114 109.2 114M128.5 121.2L120.2 121.7Q122.4 115 124.4 108.7Q125.3 106 126.2 103.1Q127.1 100.2 128 97.2Q128.9 94.2 129.7 91.5Q130.5 88.7 131 86.5Q133.8 86.5 136.2 86.3Q137.5 86.1 138.8 85.9Q140.1 85.8 141.5 85.7L141.2 88.2Q141.1 88.8 141 89.6Q140.9 90.3 140.8 91Q140.7 91.8 140.6 92.6Q140.4 93.3 140.3 94.2Q140.1 95.7 139.7 98.5Q139.3 101.3 138.8 104.5L139.4 104.5Q140.9 100.7 141.8 98.2Q142.8 95.7 143.4 94Q144.2 91.7 145.2 89.3Q146.2 86.9 146.9 85.6Q148.1 85.5 149.7 85.3Q151.4 85 153.1 84.8Q154.9 84.4 156.1 84.3Q155.4 88.4 154.8 92.7Q154.3 97 153.8 100.9Q153.4 104.8 153.1 107.8Q152.8 111 152.6 114Q152.3 117 152.1 120L143.4 121.5Q143.4 121.4 143.5 119.3Q143.7 117.1 144 113.9Q144.4 110.7 144.7 107.8Q145.1 105 145.4 103.1L145 103.1Q143.7 106.9 141.9 111.4Q140.2 115.9 138.5 121.3Q136.7 121.4 135.5 121.5Q134.2 121.5 132.6 121.7L134.2 103.1L133.4 103.1Q133.4 103.7 133 105.2Q132.6 106.8 132 108.8Q131.5 110.8 130.9 112.8Q128.6 120.7 128.5 121.2" fill="#fff7d6" stroke="#5a1d00" stroke-width="2"/>') },
  { id: 'zap', label: 'Lightning bolt', svg: svg('<path d="M118 8L40 112h50l-18 80 88-112h-52z" fill="#7fe3ff" stroke="#08315a" stroke-width="8" stroke-linejoin="round"/>') },
  { id: 'arrow', label: 'Arrow', svg: svg('<path d="M20 86h104V46l60 54-60 54v-40H20z" fill="#ffffff" stroke="#111" stroke-width="8" stroke-linejoin="round"/>') },
  { id: 'exclaim', label: 'Alert !', svg: svg('<circle cx="100" cy="100" r="86" fill="#ff3b3b" stroke="#4a0000" stroke-width="8"/><rect x="88" y="40" width="24" height="80" rx="10" fill="#fff"/><circle cx="100" cy="148" r="14" fill="#fff"/>') },
  { id: 'question', label: 'Question ?', svg: svg('<circle cx="100" cy="100" r="86" fill="#3b82ff" stroke="#06205a" stroke-width="8"/><path d="M70 76c0-20 14-34 32-34s32 12 32 30c0 26-30 26-30 50" fill="none" stroke="#fff" stroke-width="18" stroke-linecap="round"/><circle cx="104" cy="152" r="12" fill="#fff"/>') },
  { id: 'sparkle', label: 'Sparkle', svg: svg('<path d="M100 10c8 52 38 82 90 90-52 8-82 38-90 90-8-52-38-82-90-90 52-8 82-38 90-90z" fill="#fff3a6" stroke="#9a6a00" stroke-width="6"/>') },
  { id: 'crown', label: 'Crown', svg: svg('<path d="M24 150l-8-96 48 40 36-62 36 62 48-40-8 96z" fill="#ffd23f" stroke="#6a4300" stroke-width="8" stroke-linejoin="round"/><rect x="24" y="150" width="152" height="24" rx="6" fill="#e0a800" stroke="#6a4300" stroke-width="8"/>') },
  { id: 'fire', label: 'Flame', svg: svg('<path d="M100 190c-44 0-70-30-70-68 0-40 34-56 30-96 26 14 40 38 38 62 10-10 16-26 14-42 32 22 58 52 58 82 0 36-26 62-70 62z" fill="#ff7a1a" stroke="#5a1500" stroke-width="8"/><path d="M100 186c-20 0-32-14-32-32 0-18 16-26 18-44 22 14 46 28 46 46 0 18-12 30-32 30z" fill="#ffd23f"/>') },
  { id: 'speed', label: 'Speed lines', svg: svg('<g stroke="#111" stroke-width="10" stroke-linecap="round"><path d="M20 50h120"/><path d="M50 82h130"/><path d="M10 114h110"/><path d="M60 146h120"/></g>') },
  { id: 'skull', label: 'Skull', svg: svg('<path d="M100 18c-46 0-76 30-76 70 0 26 12 42 28 50v30h96v-30c16-8 28-24 28-50 0-40-30-70-76-70z" fill="#f3f0e8" stroke="#222" stroke-width="8"/><circle cx="72" cy="96" r="18" fill="#222"/><circle cx="128" cy="96" r="18" fill="#222"/><path d="M92 132l8-16 8 16z" fill="#222"/>') },
  { id: 'paw', label: 'Paw print', svg: svg('<g fill="#6b3b1f"><ellipse cx="100" cy="132" rx="44" ry="38"/><circle cx="52" cy="80" r="20"/><circle cx="84" cy="52" r="20"/><circle cx="118" cy="52" r="20"/><circle cx="150" cy="80" r="20"/></g>') },
];

export function stickerDataUrl(def: StickerDef): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(def.svg);
}

// ───────────────────────────── Photo looks ─────────────────────────────

export interface Adjustments { brightness: number; contrast: number; saturate: number; hue: number; blur: number; grayscale: number; sepia: number; invert: number; }

export const NEUTRAL_ADJUSTMENTS: Adjustments = { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, grayscale: 0, sepia: 0, invert: 0 };

export const LOOK_PRESETS: { id: string; label: string; adj: Adjustments }[] = [
  { id: 'none', label: 'Original', adj: NEUTRAL_ADJUSTMENTS },
  { id: 'comic-pop', label: 'Comic pop', adj: { ...NEUTRAL_ADJUSTMENTS, contrast: 135, saturate: 170, brightness: 105 } },
  { id: 'noir', label: 'Noir', adj: { ...NEUTRAL_ADJUSTMENTS, grayscale: 100, contrast: 150, brightness: 90 } },
  { id: 'vintage', label: 'Vintage', adj: { ...NEUTRAL_ADJUSTMENTS, sepia: 60, contrast: 90, saturate: 80, brightness: 105 } },
  { id: 'warm', label: 'Warm', adj: { ...NEUTRAL_ADJUSTMENTS, sepia: 20, saturate: 120, hue: -8 } },
  { id: 'cool', label: 'Cool', adj: { ...NEUTRAL_ADJUSTMENTS, saturate: 110, hue: 18, brightness: 98 } },
  { id: 'faded', label: 'Faded film', adj: { ...NEUTRAL_ADJUSTMENTS, contrast: 80, saturate: 70, brightness: 112 } },
  { id: 'dream', label: 'Dreamy', adj: { ...NEUTRAL_ADJUSTMENTS, blur: 1.5, brightness: 110, saturate: 120 } },
];

export function adjustmentsToFilter(a: Adjustments): string {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));
  return [
    `brightness(${clamp(a.brightness, 0, 300)}%)`,
    `contrast(${clamp(a.contrast, 0, 300)}%)`,
    `saturate(${clamp(a.saturate, 0, 400)}%)`,
    `hue-rotate(${clamp(a.hue, -180, 180)}deg)`,
    `blur(${clamp(a.blur, 0, 40)}px)`,
    `grayscale(${clamp(a.grayscale, 0, 100)}%)`,
    `sepia(${clamp(a.sepia, 0, 100)}%)`,
    `invert(${clamp(a.invert, 0, 100)}%)`,
  ].join(' ');
}
