import {
  LETTERING_PRESETS,
  adjustmentsToFilter,
  balloonPath,
  wrapText,
  type Adjustments,
  type Rect,
} from '@/lib/workbench/presets';

export interface FrameObj { id: string; kind: 'frame'; x: number; y: number; w: number; h: number; fill: string; stroke: string; strokeWidth: number; radius: number; imageSrc?: string; label?: string; }
export interface GutterObj { id: string; kind: 'gutter'; x: number; y: number; w: number; h: number; rects: Rect[]; color: string; }
export interface ImageObj { id: string; kind: 'image'; x: number; y: number; w: number; h: number; src: string; label: string; }
export interface TextObj { id: string; kind: 'text'; x: number; y: number; w: number; h: number; text: string; font: string; size: number; color: string; stroke: string; strokeWidth: number; bold: boolean; italic: boolean; uppercase: boolean; align: 'left' | 'center'; }
export interface BalloonObj { id: string; kind: 'balloon'; x: number; y: number; w: number; h: number; presetId: string; text: string; fontSize: number; tail: { x: number; y: number } | null; }

export type WbObject = FrameObj | GutterObj | ImageObj | TextObj | BalloonObj;

export interface WbDoc { width: number; height: number; objects: WbObject[]; adjustments: Adjustments; }

export interface MotionSource { url: string; width: number; height: number; panels: Rect[]; title: string; panelWords?: number[]; }

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}

export function frameRects(doc: WbDoc): Rect[] {
  return doc.objects.filter((o): o is FrameObj => o.kind === 'frame').map(o => ({ x: o.x, y: o.y, w: o.w, h: o.h }));
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const s = Math.max(w / iw, h / ih);
  const dw = iw * s, dh = ih * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function drawLines(ctx: CanvasRenderingContext2D, lines: string[], cx: number, top: number, lh: number, align: 'left' | 'center', left: number, stroke?: { color: string; width: number }) {
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  lines.forEach((line, i) => {
    const x = align === 'center' ? cx : left;
    const y = top + i * lh;
    if (stroke && stroke.width > 0 && stroke.color !== 'transparent') {
      ctx.lineJoin = 'round';
      ctx.lineWidth = stroke.width;
      ctx.strokeStyle = stroke.color;
      ctx.strokeText(line, x, y);
    }
    ctx.fillText(line, x, y);
  });
}

export type ImageLookup = (src: string) => HTMLImageElement | null;

export function drawObject(ctx: CanvasRenderingContext2D, o: WbObject, images: ImageLookup) {
  ctx.save();
  if (o.kind === 'gutter') {
    ctx.beginPath();
    ctx.rect(o.x, o.y, o.w, o.h);
    for (const r of o.rects) ctx.rect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = o.color;
    ctx.fill('evenodd');
  } else if (o.kind === 'frame') {
    roundRect(ctx, o.x, o.y, o.w, o.h, o.radius);
    if (o.fill && o.fill !== 'transparent') { ctx.fillStyle = o.fill; ctx.fill(); }
    if (o.imageSrc) {
      const img = images(o.imageSrc);
      if (img) { ctx.save(); roundRect(ctx, o.x, o.y, o.w, o.h, o.radius); ctx.clip(); drawCover(ctx, img, o.x, o.y, o.w, o.h); ctx.restore(); }
    }
    if (o.strokeWidth > 0 && o.stroke !== 'transparent') {
      roundRect(ctx, o.x, o.y, o.w, o.h, o.radius);
      ctx.lineWidth = o.strokeWidth; ctx.strokeStyle = o.stroke; ctx.stroke();
    }
  } else if (o.kind === 'image') {
    const img = images(o.src);
    if (img) ctx.drawImage(img, o.x, o.y, o.w, o.h);
  } else if (o.kind === 'text') {
    const text = o.uppercase ? o.text.toUpperCase() : o.text;
    ctx.font = `${o.italic ? 'italic ' : ''}${o.bold ? '800 ' : '400 '}${o.size}px ${o.font}`;
    ctx.fillStyle = o.color;
    const pad = o.align === 'left' ? o.size * 0.5 : 0;
    const lines = wrapText(text, o.w - pad * 2, s => ctx.measureText(s).width);
    const lh = o.size * 1.15;
    const top = o.y + Math.max(0, (o.h - lines.length * lh) / 2);
    drawLines(ctx, lines, o.x + o.w / 2, top, lh, o.align, o.x + pad, { color: o.stroke, width: o.strokeWidth });
  } else if (o.kind === 'balloon') {
    const p = LETTERING_PRESETS.find(x => x.id === o.presetId) ?? LETTERING_PRESETS[0];
    const d = balloonPath(p.kind, { x: o.x, y: o.y, w: o.w, h: o.h }, o.tail);
    if (d) {
      const path = new Path2D(d);
      if (p.fill !== 'transparent') { ctx.fillStyle = p.fill; ctx.fill(path, 'nonzero'); }
      if (p.strokeWidth > 0) {
        ctx.lineWidth = p.strokeWidth; ctx.strokeStyle = p.stroke; ctx.lineJoin = 'round';
        if (p.dashed) ctx.setLineDash([10, 7]);
        ctx.stroke(path);
        ctx.setLineDash([]);
        // Re-fill so tail seams inside the balloon disappear.
        if (p.fill !== 'transparent') { ctx.fillStyle = p.fill; ctx.fill(path, 'nonzero'); }
      }
    }
    const text = p.uppercase ? o.text.toUpperCase() : o.text;
    ctx.font = `${p.italic ? 'italic ' : ''}${p.kind === 'sfx' || p.kind === 'shout' ? '400 ' : '700 '}${o.fontSize}px ${p.font}`;
    ctx.fillStyle = p.textColor;
    const pad = p.kind === 'caption' ? 0.08 : p.kind === 'sfx' ? 0 : 0.2;
    const maxW = o.w * (1 - pad * 2);
    const lines = wrapText(text, maxW, s => ctx.measureText(s).width);
    const lh = o.fontSize * 1.12;
    const top = o.y + (o.h - lines.length * lh) / 2;
    if (p.kind === 'caption') drawLines(ctx, lines, 0, top, lh, 'left', o.x + o.w * pad);
    else drawLines(ctx, lines, o.x + o.w / 2, top, lh, 'center', o.x, p.textStroke ? { color: p.textStroke, width: Math.max(3, o.fontSize / 10) } : undefined);
  }
  ctx.restore();
}

export interface RenderOptions {
  base: HTMLCanvasElement | null;
  mask?: HTMLCanvasElement | null;
  selectedId?: string | null;
  images: ImageLookup;
}

export const HANDLE = 18;

export function renderDoc(ctx: CanvasRenderingContext2D, doc: WbDoc, opts: RenderOptions) {
  ctx.save();
  ctx.clearRect(0, 0, doc.width, doc.height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, doc.width, doc.height);
  if (opts.base) {
    ctx.filter = adjustmentsToFilter(doc.adjustments);
    ctx.drawImage(opts.base, 0, 0);
    ctx.filter = 'none';
  }
  for (const o of doc.objects) drawObject(ctx, o, opts.images);
  if (opts.mask) { ctx.globalAlpha = 0.45; ctx.drawImage(opts.mask, 0, 0); ctx.globalAlpha = 1; }
  const sel = doc.objects.find(o => o.id === opts.selectedId);
  if (sel && sel.kind !== 'gutter') {
    const lw = Math.max(2, doc.width / 500);
    ctx.lineWidth = lw; ctx.setLineDash([lw * 4, lw * 3]); ctx.strokeStyle = '#3b82ff';
    ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
    ctx.setLineDash([]);
    const hs = handleSize(doc);
    ctx.fillStyle = '#3b82ff';
    ctx.fillRect(sel.x + sel.w - hs / 2, sel.y + sel.h - hs / 2, hs, hs);
    if (sel.kind === 'balloon' && sel.tail) {
      ctx.beginPath(); ctx.arc(sel.tail.x, sel.tail.y, hs / 2, 0, Math.PI * 2); ctx.fillStyle = '#ff3b8b'; ctx.fill();
    }
  }
  ctx.restore();
}

export function handleSize(doc: Pick<WbDoc, 'width'>): number {
  return Math.max(HANDLE, doc.width / 45);
}

export type HitPart = 'body' | 'resize' | 'tail';

export function hitTest(doc: WbDoc, x: number, y: number, selectedId: string | null): { obj: WbObject; part: HitPart } | null {
  const hs = handleSize(doc);
  const sel = doc.objects.find(o => o.id === selectedId);
  if (sel && sel.kind !== 'gutter') {
    if (sel.kind === 'balloon' && sel.tail && Math.hypot(x - sel.tail.x, y - sel.tail.y) <= hs) return { obj: sel, part: 'tail' };
    if (Math.abs(x - (sel.x + sel.w)) <= hs && Math.abs(y - (sel.y + sel.h)) <= hs) return { obj: sel, part: 'resize' };
  }
  for (let i = doc.objects.length - 1; i >= 0; i--) {
    const o = doc.objects[i];
    if (o.kind === 'gutter') continue;
    if (x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h) return { obj: o, part: 'body' };
  }
  return null;
}
