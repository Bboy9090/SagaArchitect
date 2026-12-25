/**
 * Non-overlapping auto-placement of lettering inside a comic panel, plus text fitting.
 *
 * Zones inside the panel (all with an inner margin):
 *  - captions: a strip along the top, one per row
 *  - sfx: a strip along the bottom, side by side
 *  - dialogue (speech / thought / shout / whisper / radio): a two-column grid in between,
 *    reading order left→right, top→bottom
 * Each balloon is shrunk inside its cell by the shape's real drawn extent (thought bumps reach
 * 1.18× the box, shout spikes 1.12×), so the drawn outlines — not just the boxes — never overlap.
 * Pure geometry; unit tested.
 */
import type { BalloonKind, Rect } from './presets';

/** How far each balloon shape is drawn beyond its box (see balloonPath in presets.ts). */
export const DRAWN_EXTENT: Record<BalloonKind, number> = { speech: 1, whisper: 1, caption: 1, sfx: 1, radio: 1.04, shout: 1.12, thought: 1.18 };

export interface PlacedBalloon { index: number; kind: BalloonKind; rect: Rect; tail: { x: number; y: number } | null; }

const shrink = (cell: Rect, factor: number, pad: number): Rect => {
  const w = Math.max(8, (cell.w - pad * 2) / factor), h = Math.max(8, (cell.h - pad * 2) / factor);
  return { x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2, w, h };
};

/** Drawn outline bounds of a placed balloon (box expanded by its shape's extent). */
export function drawnBounds(kind: BalloonKind, r: Rect): Rect {
  const e = DRAWN_EXTENT[kind] ?? 1;
  return { x: r.x + r.w / 2 - (r.w * e) / 2, y: r.y + r.h / 2 - (r.h * e) / 2, w: r.w * e, h: r.h * e };
}

export function layoutPanelLettering(panel: Rect, kinds: BalloonKind[]): PlacedBalloon[] {
  const m = Math.max(4, Math.min(panel.w, panel.h) * 0.03);
  const inner: Rect = { x: panel.x + m, y: panel.y + m, w: panel.w - m * 2, h: panel.h - m * 2 };
  const idx = kinds.map((k, i) => ({ k, i }));
  const caps = idx.filter(o => o.k === 'caption');
  const sfx = idx.filter(o => o.k === 'sfx');
  const talk = idx.filter(o => o.k !== 'caption' && o.k !== 'sfx');

  // Zone heights: captions take a fixed share per caption, sfx a bottom strip; dialogue gets the rest.
  const capH = caps.length ? Math.min(inner.h * 0.16, inner.h * 0.3 / caps.length) : 0;
  const capZone = capH * caps.length;
  const sfxZone = sfx.length ? inner.h * (talk.length ? 0.22 : 0.4) : 0;
  const talkTop = inner.y + capZone;
  const talkH = Math.max(0, inner.h - capZone - sfxZone);
  const gap = m * 0.6;
  const out: PlacedBalloon[] = [];

  caps.forEach((o, row) => {
    const cell = { x: inner.x, y: inner.y + row * capH, w: inner.w * 0.66, h: capH };
    out.push({ index: o.i, kind: 'caption', rect: shrink(cell, 1, gap / 2), tail: null });
  });

  if (talk.length) {
    const cols = talk.length === 1 ? 1 : 2;
    const rows = Math.ceil(talk.length / cols);
    const cellW = inner.w / cols, cellH = talkH / rows;
    // Leave room below each balloon for its tail: the balloon uses ~72% of the cell height.
    talk.forEach((o, n) => {
      const col = n % cols, row = Math.floor(n / cols);
      const cell = { x: inner.x + col * cellW, y: talkTop + row * cellH, w: cellW, h: cellH * 0.72 };
      const rect = shrink(cell, DRAWN_EXTENT[o.k] ?? 1, gap / 2);
      const tailRoom = cellH * 0.28;
      const tail = { x: rect.x + rect.w * (col === 0 ? 0.35 : 0.65), y: Math.min(panel.y + panel.h - m, rect.y + rect.h + tailRoom * 0.85 + (rect.h * ((DRAWN_EXTENT[o.k] ?? 1) - 1)) / 2) };
      out.push({ index: o.i, kind: o.k, rect, tail });
    });
  }

  if (sfx.length) {
    const cellW = inner.w / sfx.length;
    sfx.forEach((o, n) => {
      const cell = { x: inner.x + n * cellW, y: inner.y + inner.h - sfxZone, w: cellW, h: sfxZone };
      out.push({ index: o.i, kind: 'sfx', rect: shrink(cell, 1, gap / 2), tail: null });
    });
  }
  return out.sort((a, b) => a.index - b.index);
}

/**
 * Largest font size (≤ max) whose wrapped text fits the box. `measure(text, size)` returns the
 * rendered width. `widthShare`/`heightShare` describe the usable interior of the balloon shape.
 */
export function fitFontSize(text: string, box: { w: number; h: number }, measure: (s: string, size: number) => number, opts: { max: number; min?: number; widthShare?: number; heightShare?: number; lineHeight?: number }): number {
  const min = opts.min ?? 8, wS = opts.widthShare ?? 0.6, hS = opts.heightShare ?? 0.62, lh = opts.lineHeight ?? 1.12;
  const fits = (size: number) => {
    const maxW = box.w * wS;
    const words = text.split(/\s+/).filter(Boolean);
    let lines = 1, line = '';
    for (const w of words) {
      if (measure(w, size) > maxW) return false;
      const test = line ? `${line} ${w}` : w;
      if (measure(test, size) <= maxW) line = test; else { lines++; line = w; }
    }
    return lines * size * lh <= box.h * hS;
  };
  let lo = min, hi = Math.max(min, Math.floor(opts.max));
  if (!fits(lo)) return lo;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1; }
  return lo;
}
