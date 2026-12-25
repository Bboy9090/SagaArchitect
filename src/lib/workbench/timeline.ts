/**
 * Creator Workbench timing engines.
 *  - Motion comic: a virtual camera (centre + zoom) keyframed over a still page, with easing.
 *  - Video: an ordered list of trimmed clips plus title overlays on a single sequence.
 * Pure functions, unit tested; rendering lives in the page component.
 */

import type { Rect } from './presets';

export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'hold';

export interface CameraKey { t: number; cx: number; cy: number; zoom: number; easing: Easing; }
export interface CameraPose { cx: number; cy: number; zoom: number; }

export function ease(kind: Easing, p: number): number {
  p = Math.max(0, Math.min(1, p));
  switch (kind) {
    case 'linear': return p;
    case 'easeIn': return p * p * p;
    case 'easeOut': return 1 - Math.pow(1 - p, 3);
    case 'easeInOut': return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    case 'hold': return 0;
  }
}

/** Camera pose at time t. Keys must be sorted by t; the easing of a key shapes the move that leaves it. */
export function sampleCamera(keys: CameraKey[], t: number): CameraPose {
  if (!keys.length) throw new Error('No camera keys');
  if (t <= keys[0].t) return { cx: keys[0].cx, cy: keys[0].cy, zoom: keys[0].zoom };
  const last = keys[keys.length - 1];
  if (t >= last.t) return { cx: last.cx, cy: last.cy, zoom: last.zoom };
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1].t <= t) i++;
  const a = keys[i], b = keys[i + 1];
  const span = b.t - a.t;
  const p = span > 0 ? ease(a.easing, (t - a.t) / span) : 1;
  // Interpolate zoom in log space so zoom-in and zoom-out feel symmetrical.
  const zoom = Math.exp(Math.log(a.zoom) + (Math.log(b.zoom) - Math.log(a.zoom)) * p);
  return { cx: a.cx + (b.cx - a.cx) * p, cy: a.cy + (b.cy - a.cy) * p, zoom };
}

/** Zoom that fits `rect` inside a frame of the page's aspect, with padding. */
export function fitZoom(rect: Rect, pageW: number, pageH: number, padding = 0.06): number {
  const zx = pageW / (rect.w * (1 + padding * 2));
  const zy = pageH / (rect.h * (1 + padding * 2));
  return Math.max(1, Math.min(zx, zy));
}

/**
 * Auto-direct a motion comic: establish the full page, then for each panel move in,
 * hold, and drift slightly (a gentle Ken Burns push), ending on the full page.
 */
export function buildPanelTour(panels: Rect[], pageW: number, pageH: number, opts: { establish?: number; move?: number; hold?: number; push?: number; holds?: number[] } = {}): CameraKey[] {
  const establish = opts.establish ?? 1.5, move = opts.move ?? 0.8, hold = opts.hold ?? 2.2, push = opts.push ?? 1.06;
  const keys: CameraKey[] = [];
  let t = 0;
  const full = { cx: pageW / 2, cy: pageH / 2, zoom: 1 };
  keys.push({ t, ...full, easing: 'hold' });
  t += establish;
  keys.push({ t, ...full, easing: 'easeInOut' });
  for (const [i, r] of panels.entries()) {
    const z = fitZoom(r, pageW, pageH);
    const panelHold = opts.holds && Number.isFinite(opts.holds[i]) && opts.holds[i] > 0 ? opts.holds[i] : hold;
    t += move;
    keys.push({ t, cx: r.x + r.w / 2, cy: r.y + r.h / 2, zoom: z, easing: 'linear' });
    t += panelHold;
    keys.push({ t, cx: r.x + r.w / 2, cy: r.y + r.h / 2, zoom: z * push, easing: 'easeInOut' });
  }
  t += move;
  keys.push({ t, ...full, easing: 'hold' });
  t += 1;
  keys.push({ t, ...full, easing: 'hold' });
  return keys;
}

/** Source rectangle (in page pixels) visible for a pose, clamped to the page. */
export function viewRect(pose: CameraPose, pageW: number, pageH: number): Rect {
  const w = pageW / pose.zoom, h = pageH / pose.zoom;
  const x = Math.max(0, Math.min(pageW - w, pose.cx - w / 2));
  const y = Math.max(0, Math.min(pageH - h, pose.cy - h / 2));
  return { x, y, w, h };
}

// ───────────────────────────── Video sequence ─────────────────────────────

export interface SequenceClip { id: string; name: string; duration: number; inPoint: number; outPoint: number; }
export interface TitleOverlay { id: string; text: string; start: number; end: number; position: 'top' | 'center' | 'bottom'; }

export function clipLength(c: SequenceClip): number {
  return Math.max(0, Math.min(c.outPoint, c.duration) - Math.max(0, c.inPoint));
}

export function sequenceDuration(clips: SequenceClip[]): number {
  return clips.reduce((a, c) => a + clipLength(c), 0);
}

/** Which clip plays at sequence time t, and the time inside that clip's source. */
export function locate(clips: SequenceClip[], t: number): { index: number; sourceTime: number; clipStart: number } | null {
  let start = 0;
  for (let i = 0; i < clips.length; i++) {
    const len = clipLength(clips[i]);
    if (len <= 0) continue;
    if (t < start + len) return { index: i, sourceTime: Math.max(0, clips[i].inPoint) + (t - start), clipStart: start };
    start += len;
  }
  return null;
}

/** Validate and normalise a trim; keeps at least 0.1 s. */
export function trimClip(c: SequenceClip, inPoint: number, outPoint: number): SequenceClip {
  const minLen = 0.1;
  let i = Math.max(0, Math.min(Number.isFinite(inPoint) ? inPoint : 0, c.duration - minLen));
  let o = Math.max(i + minLen, Math.min(Number.isFinite(outPoint) ? outPoint : c.duration, c.duration));
  if (o > c.duration) { o = c.duration; i = Math.max(0, o - minLen); }
  return { ...c, inPoint: i, outPoint: o };
}

/** Split clip at a source time, returning two clips (or the original if the split is too close to an edge). */
export function splitClip(c: SequenceClip, sourceTime: number, newId: string): SequenceClip[] {
  if (sourceTime <= c.inPoint + 0.1 || sourceTime >= c.outPoint - 0.1) return [c];
  return [{ ...c, outPoint: sourceTime }, { ...c, id: newId, inPoint: sourceTime }];
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return list.slice();
  const out = list.slice();
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}

export function activeTitles(titles: TitleOverlay[], t: number): TitleOverlay[] {
  return titles.filter(o => t >= o.start && t < o.end && o.text.trim());
}
