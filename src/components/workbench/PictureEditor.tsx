'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildCanonBlock, formatCanonBlockAsPrompt, type CanonBlockInput } from '@/lib/lore-engine';
import { characterCardFill, fitCanonContext, type CardFill } from '@/lib/workbench/canon-cards';
import { fitFontSize, layoutPanelLettering } from '@/lib/workbench/balloon-layout';
import { inpaint, dilateMask, type InpaintMode } from '@/lib/workbench/inpaint';
import { FONT_DIALOGUE, FONT_DISPLAY, ensureWorkbenchFonts } from '@/lib/workbench/fonts';
import { IMAGE_STYLES, floodSelect, wordCount, type ImageSize, type LetteringSuggestion } from '@/lib/workbench/ai';
import {
  CARD_TEMPLATES,
  COMIC_LAYOUTS,
  LETTERING_PRESETS,
  LOOK_PRESETS,
  NEUTRAL_ADJUSTMENTS,
  STICKERS,
  adjustmentsToFilter,
  layoutPanels,
  stickerDataUrl,
  type Adjustments,
} from '@/lib/workbench/presets';
import {
  frameRects,
  hitTest,
  newId,
  renderDoc,
  type BalloonObj,
  type HitPart,
  type MotionSource,
  type TextObj,
  type WbDoc,
  type WbObject,
} from './model';

type Tool = 'select' | 'brush' | 'eraser' | 'magic' | 'wand';
type Side = 'picture' | 'ai' | 'comic' | 'letter' | 'stickers' | 'cards';
interface AiStatus { text: boolean; image: boolean; provider: string | null; }

/** POST JSON to a workbench AI route. Anything not marked as live provider output is refused, never shown. */
async function callAi<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  let data: Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* handled below */ }
  if (!res.ok) throw new Error(typeof data.error === 'string' ? `${data.error}${data.code ? ` (${data.code})` : ''}` : `Request failed (HTTP ${res.status})`);
  if (res.headers.get('x-phoenix-generation-mode') !== 'live') throw new Error('The server did not return live AI output; nothing was placed');
  return data as T;
}

function readingOrder<T extends { x: number; y: number; h: number }>(items: T[]): T[] {
  // Rows top-to-bottom (panels whose tops are within half a panel height share a row), then left-to-right.
  return [...items].sort((a, b) => (Math.abs(a.y - b.y) < Math.min(a.h, b.h) * 0.5 ? 0 : a.y - b.y) || a.x - b.x);
}

const MAX_SIDE = 4096;
const HISTORY_LIMIT = 20;
const PROJECT_FORMAT = 'phoenix-creator-workbench';
const KINDS = new Set(['frame', 'gutter', 'image', 'text', 'balloon']);

interface Snapshot { doc: WbDoc; base: ImageData | null; }

function emptyDoc(width = 1600, height = 1200): WbDoc {
  return { width, height, objects: [], adjustments: { ...NEUTRAL_ADJUSTMENTS } };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Could not read file'));
    r.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image could not be decoded'));
    img.src = src;
  });
}

function isSafeImageSrc(src: unknown): src is string {
  return typeof src === 'string' && /^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/.test(src);
}

/** Validate a loaded project file; returns a clean doc or throws with a readable reason. */
function validateDoc(raw: unknown): WbDoc {
  if (!raw || typeof raw !== 'object') throw new Error('Not a workbench document');
  const d = raw as Record<string, unknown>;
  const width = Number(d.width), height = Number(d.height);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 16 || height < 16 || width > MAX_SIDE || height > MAX_SIDE) throw new Error('Invalid canvas size');
  if (!Array.isArray(d.objects) || d.objects.length > 2000) throw new Error('Invalid object list');
  const objects: WbObject[] = [];
  for (const o of d.objects as Record<string, unknown>[]) {
    if (!o || typeof o !== 'object' || !KINDS.has(String(o.kind)) || typeof o.id !== 'string') throw new Error('Invalid object in document');
    for (const k of ['x', 'y', 'w', 'h']) if (!Number.isFinite(Number(o[k]))) throw new Error('Invalid object geometry');
    if (o.kind === 'image' && !isSafeImageSrc(o.src)) throw new Error('Image layers must be embedded images');
    if (o.kind === 'frame' && o.imageSrc !== undefined && !isSafeImageSrc(o.imageSrc)) throw new Error('Frame images must be embedded images');
    objects.push(o as unknown as WbObject);
  }
  const adj = { ...NEUTRAL_ADJUSTMENTS, ...(typeof d.adjustments === 'object' && d.adjustments ? d.adjustments as Partial<Adjustments> : {}) };
  return { width, height, objects, adjustments: adj };
}

export function PictureEditor({ projectId, onSendToMotion, canon = null, canonNote = '', canonError = '' }: { projectId: string; onSendToMotion: (src: MotionSource) => void; canon?: CanonBlockInput | null; canonNote?: string; canonError?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const maskRef = useRef<HTMLCanvasElement | null>(null);
  const imagesRef = useRef(new Map<string, HTMLImageElement | 'loading' | 'error'>());
  const historyRef = useRef<Snapshot[]>([]);
  const dragRef = useRef<null | { mode: 'move' | 'resize' | 'tail' | 'paint'; id?: string; ox: number; oy: number; start: WbObject | null; last?: { x: number; y: number } }>(null);
  const storageKey = `phoenix_workbench_v1_${projectId}`;

  const [doc, setDoc] = useState<WbDoc>(() => emptyDoc());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [side, setSide] = useState<Side>('picture');
  const [brushSize, setBrushSize] = useState(24);
  const [brushColor, setBrushColor] = useState('#111111');
  const [magicMode, setMagicMode] = useState<InpaintMode>('texture');
  const [hasMask, setHasMask] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Start with a blank canvas, open a photo, or pick a comic page or card template.');
  const [tick, setTick] = useState(0);
  const [historyCount, setHistoryCount] = useState(0);
  const [comicLayout, setComicLayout] = useState('grid-6');
  const [gutter, setGutter] = useState(24);
  const [comicPage, setComicPage] = useState<'current' | 'us-comic' | 'manga' | 'webtoon'>('us-comic');
  const [wandTolerance, setWandTolerance] = useState(32);
  const [wandContiguous, setWandContiguous] = useState(true);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiStyle, setAiStyle] = useState('comic-ink');
  const [aiSize, setAiSize] = useState<ImageSize>('1024x1024');
  const [aiTarget, setAiTarget] = useState<'layer' | 'frame' | 'picture'>('layer');
  const [aiBusy, setAiBusy] = useState<null | 'image' | 'letter'>(null);
  const [premise, setPremise] = useState('');
  const [tone, setTone] = useState('');
  const [panelNotes, setPanelNotes] = useState<Record<string, string>>({});
  const [suggestions, setSuggestions] = useState<LetteringSuggestion[] | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [aiStatusError, setAiStatusError] = useState<string | null>(null);
  const [useCanon, setUseCanon] = useState(true);
  const [cardCharacter, setCardCharacter] = useState('');
  const canonCounts = useMemo(() => ({
    characters: canon?.characters?.length ?? 0, factions: canon?.factions?.length ?? 0, locations: canon?.locations?.length ?? 0,
    timeline: canon?.timeline?.length ?? 0, rules: canon?.lore_rules?.length ?? 0, arcs: canon?.story_arcs?.length ?? 0,
  }), [canon]);
  const canonHasContent = Object.values(canonCounts).some(n => n > 0);
  const canonContext = useMemo(() => (canon && canonHasContent ? fitCanonContext(formatCanonBlockAsPrompt(buildCanonBlock(canon))) : ''), [canon, canonHasContent]);

  const ensureCanvases = useCallback((w: number, h: number, fill: string | null) => {
    if (!baseRef.current) baseRef.current = document.createElement('canvas');
    if (!maskRef.current) maskRef.current = document.createElement('canvas');
    for (const c of [baseRef.current, maskRef.current]) { c.width = w; c.height = h; }
    const ctx = baseRef.current.getContext('2d')!;
    if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, w, h); }
    setHasMask(false);
  }, []);

  const getImage = useCallback((src: string): HTMLImageElement | null => {
    const cached = imagesRef.current.get(src);
    if (cached instanceof HTMLImageElement) return cached;
    if (cached) return null;
    imagesRef.current.set(src, 'loading');
    loadImage(src)
      .then(img => { imagesRef.current.set(src, img); setTick(t => t + 1); })
      .catch(() => { imagesRef.current.set(src, 'error'); setStatus('An image layer could not be decoded and is hidden.'); });
    return null;
  }, []);

  // Redraw on any change.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    if (c.width !== doc.width) c.width = doc.width;
    if (c.height !== doc.height) c.height = doc.height;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    if (!baseRef.current) {
      // First paint: create the picture and mask layers (white canvas).
      baseRef.current = document.createElement('canvas');
      maskRef.current = document.createElement('canvas');
      for (const layer of [baseRef.current, maskRef.current]) { layer.width = doc.width; layer.height = doc.height; }
      const bctx = baseRef.current.getContext('2d')!;
      bctx.fillStyle = '#ffffff';
      bctx.fillRect(0, 0, doc.width, doc.height);
    }
    renderDoc(ctx, doc, { base: baseRef.current, mask: tool === 'magic' || tool === 'wand' ? maskRef.current : null, selectedId: tool === 'select' ? selectedId : null, images: getImage });
  }, [doc, selectedId, tick, tool, getImage]);

  // Shipped fonts must be loaded before canvas text is drawn, or the browser silently substitutes.
  useEffect(() => {
    let cancelled = false;
    ensureWorkbenchFonts().then(r => {
      if (cancelled) return;
      if (r.missing.length) setStatus(`Fonts failed to load: ${r.missing.join(', ')} — lettering will use a fallback until they load.`);
      setTick(t => t + 1);
    });
    return () => { cancelled = true; };
  }, []);

  // Real AI availability (configuration only) — fetched when the AI tab is opened.
  useEffect(() => {
    if (side !== 'ai' || aiStatus) return;
    let cancelled = false;
    fetch('/api/workbench/ai-status', { cache: 'no-store' })
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`); return j as AiStatus; })
      .then(st => { if (!cancelled) { setAiStatus(st); setAiStatusError(null); } })
      .catch(err => { if (!cancelled) setAiStatusError((err as Error).message); });
    return () => { cancelled = true; };
  }, [side, aiStatus]);

  const snapshot = useCallback((): Snapshot => {
    const b = baseRef.current;
    return { doc: structuredClone(doc), base: b ? b.getContext('2d')!.getImageData(0, 0, b.width, b.height) : null };
  }, [doc]);

  const pushHistory = useCallback(() => {
    historyRef.current.push(snapshot());
    if (historyRef.current.length > HISTORY_LIMIT) historyRef.current.shift();
    setHistoryCount(historyRef.current.length);
  }, [snapshot]);

  const undo = useCallback(() => {
    const s = historyRef.current.pop();
    setHistoryCount(historyRef.current.length);
    if (!s) return;
    if (s.base) {
      ensureCanvases(s.base.width, s.base.height, null);
      baseRef.current!.getContext('2d')!.putImageData(s.base, 0, 0);
    }
    setDoc(s.doc);
    setSelectedId(null);
    setStatus('Undone.');
  }, [ensureCanvases]);

  const patchObject = useCallback((id: string, patch: Partial<WbObject>) => {
    setDoc(d => ({ ...d, objects: d.objects.map(o => (o.id === id ? ({ ...o, ...patch } as WbObject) : o)) }));
  }, []);

  const addObject = useCallback((o: WbObject, message: string) => {
    pushHistory();
    setDoc(d => ({ ...d, objects: [...d.objects, o] }));
    setSelectedId(o.id);
    setTool('select');
    setStatus(message);
  }, [pushHistory]);

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    pushHistory();
    setDoc(d => ({ ...d, objects: d.objects.filter(o => o.id !== selectedId) }));
    setSelectedId(null);
    setStatus('Layer deleted.');
  }, [selectedId, pushHistory]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) { e.preventDefault(); deleteSelected(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, deleteSelected, selectedId]);

  // ─── Pointer interaction ───
  const toCanvas = (e: React.PointerEvent) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * doc.width, y: ((e.clientY - r.top) / r.height) * doc.height };
  };

  const paintSegment = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const target = tool === 'magic' ? maskRef.current : baseRef.current;
    if (!target) return;
    const ctx = target.getContext('2d')!;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = brushSize * (doc.width / 1000);
    if (tool === 'magic') { ctx.strokeStyle = '#ff1f6b'; }
    else if (tool === 'eraser') { ctx.strokeStyle = '#ffffff'; }
    else ctx.strokeStyle = brushColor;
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x + 0.01, to.y + 0.01); ctx.stroke();
    ctx.restore();
    setTick(t => t + 1);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toCanvas(e);
    if (tool === 'wand') { wandSelect(p.x, p.y, e.shiftKey); return; }
    if (tool !== 'select') {
      if (tool !== 'magic') pushHistory();
      dragRef.current = { mode: 'paint', ox: p.x, oy: p.y, start: null, last: p };
      paintSegment(p, p);
      if (tool === 'magic') setHasMask(true);
      return;
    }
    const hit = hitTest(doc, p.x, p.y, selectedId);
    if (!hit) { setSelectedId(null); return; }
    pushHistory();
    setSelectedId(hit.obj.id);
    const mode: Record<HitPart, 'move' | 'resize' | 'tail'> = { body: 'move', resize: 'resize', tail: 'tail' };
    dragRef.current = { mode: mode[hit.part], id: hit.obj.id, ox: p.x, oy: p.y, start: structuredClone(hit.obj) };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const p = toCanvas(e);
    if (drag.mode === 'paint') { paintSegment(drag.last ?? p, p); drag.last = p; return; }
    const s = drag.start;
    if (!s || !drag.id) return;
    const dx = p.x - drag.ox, dy = p.y - drag.oy;
    if (drag.mode === 'move') {
      const patch: Partial<WbObject> = { x: s.x + dx, y: s.y + dy };
      if (s.kind === 'balloon' && s.tail) (patch as Partial<BalloonObj>).tail = { x: s.tail.x + dx, y: s.tail.y + dy };
      patchObject(drag.id, patch);
    } else if (drag.mode === 'resize') {
      let w = Math.max(20, s.w + dx), h = Math.max(20, s.h + dy);
      if (s.kind === 'image' && !e.shiftKey) { const r = s.w / s.h; if (w / h > r) w = h * r; else h = w / r; }
      patchObject(drag.id, { w, h });
    } else if (drag.mode === 'tail' && s.kind === 'balloon') {
      patchObject(drag.id, { tail: { x: p.x, y: p.y } } as Partial<BalloonObj>);
    }
  };

  const onPointerUp = () => { dragRef.current = null; };

  // ─── Document actions ───
  const newBlank = (w: number, h: number, fill = '#ffffff') => {
    pushHistory();
    ensureCanvases(w, h, fill);
    setDoc(emptyDoc(w, h));
    setSelectedId(null);
    setStatus(`New ${w}×${h} canvas.`);
  };

  const openPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setStatus('That file is not an image.'); return; }
    try {
      const img = await loadImage(await readFileAsDataUrl(file));
      let w = img.naturalWidth, h = img.naturalHeight;
      const s = Math.min(1, MAX_SIDE / Math.max(w, h));
      w = Math.round(w * s); h = Math.round(h * s);
      pushHistory();
      ensureCanvases(w, h, '#ffffff');
      baseRef.current!.getContext('2d')!.drawImage(img, 0, 0, w, h);
      setDoc(emptyDoc(w, h));
      setSelectedId(null);
      setStatus(`Opened ${file.name} (${w}×${h}${s < 1 ? ', scaled to fit 4096 px' : ''}).`);
    } catch (err) { setStatus('Could not open image: ' + (err as Error).message); }
  };

  const placeImage = async (file: File | undefined, intoFrame: boolean) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setStatus('That file is not an image.'); return; }
    try {
      const src = await readFileAsDataUrl(file);
      const img = await loadImage(src);
      imagesRef.current.set(src, img);
      const sel = doc.objects.find(o => o.id === selectedId);
      if (intoFrame) {
        if (!sel || sel.kind !== 'frame') { setStatus('Select a panel or art frame first, then use “Fill selected frame”.'); return; }
        pushHistory();
        patchObject(sel.id, { imageSrc: src });
        setStatus('Image placed in frame (cover fit, clipped to the panel).');
        return;
      }
      const s = Math.min(1, (Math.min(doc.width, doc.height) * 0.6) / Math.max(img.naturalWidth, img.naturalHeight));
      addObject({ id: newId('img'), kind: 'image', x: doc.width * 0.2, y: doc.height * 0.2, w: img.naturalWidth * s, h: img.naturalHeight * s, src, label: file.name }, `Placed ${file.name} as a layer.`);
    } catch (err) { setStatus('Could not place image: ' + (err as Error).message); }
  };

  const applyMagicErase = () => {
    const base = baseRef.current, mask = maskRef.current;
    if (!base || !mask || !hasMask) { setStatus('Paint over the object you want removed first.'); return; }
    setBusy(true);
    setStatus('Magic Erase is working…');
    setTimeout(() => {
      try {
        const w = base.width, h = base.height;
        const md = mask.getContext('2d')!.getImageData(0, 0, w, h).data;
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (md[(y * w + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 < 0) { setStatus('Nothing painted to erase.'); return; }
        const pad = Math.max(40, Math.round(Math.max(x1 - x0, y1 - y0) * 0.8));
        const cx = Math.max(0, x0 - pad), cy = Math.max(0, y0 - pad);
        const cw = Math.min(w, x1 + pad + 1) - cx, ch = Math.min(h, y1 + pad + 1) - cy;
        let cropMask = new Uint8Array(cw * ch);
        for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (md[((y + cy) * w + x + cx) * 4 + 3] > 0) cropMask[y * cw + x] = 1;
        cropMask = dilateMask(cropMask, cw, ch, 2);
        pushHistory();
        const bctx = base.getContext('2d')!;
        const img = bctx.getImageData(cx, cy, cw, ch);
        const t0 = performance.now();
        const res = inpaint(img.data, cw, ch, cropMask, { mode: magicMode, seed: 11 });
        bctx.putImageData(new ImageData(res.data, cw, ch), cx, cy);
        mask.getContext('2d')!.clearRect(0, 0, w, h);
        setHasMask(false);
        setStatus(`Magic Erase filled ${res.filled.toLocaleString()} px (${magicMode}) in ${Math.round(performance.now() - t0)} ms. Ctrl+Z to undo.`);
      } catch (err) {
        setStatus('Magic Erase failed: ' + (err as Error).message);
      } finally {
        setBusy(false);
        setTick(t => t + 1);
      }
    }, 30);
  };

  const clearMask = () => { maskRef.current?.getContext('2d')!.clearRect(0, 0, doc.width, doc.height); setHasMask(false); setTick(t => t + 1); };

  const applyComic = () => {
    const sizes = { current: [doc.width, doc.height], 'us-comic': [1988, 3075], manga: [1500, 2250], webtoon: [800, 4000] } as const;
    const [w, h] = sizes[comicPage];
    try {
      const rects = layoutPanels(comicLayout, w, h, gutter, Math.round(Math.min(w, h) * 0.04));
      pushHistory();
      if (w !== doc.width || h !== doc.height) ensureCanvases(w, h, '#ffffff');
      const frames: WbObject[] = rects.map((r, i) => ({ id: newId('panel'), kind: 'frame', ...r, fill: 'transparent', stroke: '#111111', strokeWidth: Math.max(4, Math.round(w / 300)), radius: 0, label: `Panel ${i + 1}` }));
      setDoc(d => ({
        ...d, width: w, height: h,
        objects: [
          { id: newId('gutter'), kind: 'gutter', x: 0, y: 0, w, h, rects, color: '#ffffff' },
          ...frames,
          // Keep balloons, text and stickers only when the page size is unchanged.
          ...(w === d.width && h === d.height ? d.objects.filter(o => o.kind !== 'frame' && o.kind !== 'gutter') : []),
        ],
      }));
      setSelectedId(null);
      setStatus(`Applied “${COMIC_LAYOUTS.find(l => l.id === comicLayout)?.label}” with ${rects.length} panels. Select a panel → “Fill selected frame” to drop art in.`);
    } catch (err) { setStatus((err as Error).message); }
  };

  const addBalloon = (presetId: string) => {
    const p = LETTERING_PRESETS.find(x => x.id === presetId)!;
    const scale = doc.width / 1200;
    const w = (p.kind === 'sfx' ? 420 : 340) * scale, h = (p.kind === 'sfx' ? 160 : p.kind === 'caption' ? 110 : 190) * scale;
    // Stagger new balloons so they don't stack on top of each other.
    const n = doc.objects.filter(o => o.kind === 'balloon').length;
    const x = Math.max(0, Math.min(doc.width - w, doc.width * (0.12 + 0.22 * (n % 3)))), y = Math.max(0, Math.min(doc.height - h, doc.height * (0.08 + 0.2 * (Math.floor(n / 3) % 4))));
    const tail = p.kind === 'speech' || p.kind === 'whisper' || p.kind === 'thought' || p.kind === 'shout' || p.kind === 'radio' ? { x: x + w * 0.3, y: y + h + 110 * scale } : null;
    const o: BalloonObj = { id: newId('balloon'), kind: 'balloon', x, y, w, h, presetId, text: p.sampleText, fontSize: Math.round(p.fontSize * scale), tail };
    addObject(o, `${p.label} added — drag it, drag the pink dot to aim the tail, edit text on the right.`);
  };

  const addText = () => {
    const scale = doc.width / 1200;
    const o: TextObj = { id: newId('text'), kind: 'text', x: doc.width * 0.1, y: doc.height * 0.05, w: doc.width * 0.8, h: 140 * scale, text: 'Your title', font: FONT_DISPLAY, size: Math.round(90 * scale), color: '#ffffff', stroke: '#111111', strokeWidth: Math.round(8 * scale), bold: false, italic: false, uppercase: true, align: 'center' };
    addObject(o, 'Text added — edit it on the right.');
  };

  const addSticker = (id: string) => {
    const s = STICKERS.find(x => x.id === id)!;
    const size = Math.min(doc.width, doc.height) * 0.22;
    addObject({ id: newId('sticker'), kind: 'image', x: doc.width / 2 - size / 2, y: doc.height / 2 - size / 2, w: size, h: size, src: stickerDataUrl(s), label: s.label }, `${s.label} sticker added.`);
  };

  const applyCard = (id: string, fill?: CardFill) => {
    const t = CARD_TEMPLATES.find(c => c.id === id)!;
    pushHistory();
    ensureCanvases(t.width, t.height, t.background);
    const objects: WbObject[] = [];
    for (const r of t.regions(t.width, t.height)) {
      if (r.role === 'art' || r.role === 'border' || r.role === 'safe' || r.fill || r.stroke) {
        objects.push({ id: newId('frame'), kind: 'frame', ...r.rect, fill: r.fill ?? 'transparent', stroke: r.stroke ?? 'transparent', strokeWidth: r.stroke ? (r.role === 'safe' ? 3 : 10) : 0, radius: r.radius ?? 0, label: r.role });
      }
      // From canon: real fields only; a region whose field is empty gets no text at all.
      const text = !fill ? r.text
        : r.role === 'title' || r.role === 'headline' ? fill.headline
        : r.role === 'text' ? [fill.subtitle, fill.body].filter(Boolean).join('\n')
        : r.role === 'stats' ? fill.stats
        : r.role === 'footer' ? (canon?.universe?.name ?? '')
        : '';
      if (r.text && text) {
        const big = r.role === 'title' || r.role === 'headline';
        const size = Math.round(Math.min(r.rect.h * (big ? 0.55 : 0.42), t.width / (big ? 9 : 20)));
        objects.push({ id: newId('text'), kind: 'text', ...r.rect, text, font: big ? FONT_DISPLAY : FONT_DIALOGUE, size, color: r.fill && /^#f|^#e|^#fff/i.test(r.fill) ? '#111111' : '#ffffff', stroke: big ? '#000000' : 'transparent', strokeWidth: big ? Math.round(size / 12) : 0, bold: big, italic: false, uppercase: big, align: r.role === 'text' ? 'left' : 'center' });
      }
    }
    setDoc({ width: t.width, height: t.height, objects, adjustments: { ...NEUTRAL_ADJUSTMENTS } });
    setSelectedId(null);
    setStatus(fill ? `${t.label} filled from canon: ${fill.headline}. Empty canon fields were left off the card. Select the art frame → “Fill selected frame” or AI Image.` : `${t.label}: ${t.note} Select the art frame → “Fill selected frame”.`);
  };

  const makeCanonCard = (templateId: 'character' | 'trading') => {
    const c = canon?.characters?.find(x => x.id === cardCharacter);
    if (!c) { setStatus('Pick a character from this production first.'); return; }
    applyCard(templateId, characterCardFill(c, canon?.factions ?? []));
  };

  const setAdjust = (patch: Partial<Adjustments>) => setDoc(d => ({ ...d, adjustments: { ...d.adjustments, ...patch } }));

  const bakeAdjustments = () => {
    const base = baseRef.current;
    if (!base) return;
    pushHistory();
    const tmp = document.createElement('canvas');
    tmp.width = base.width; tmp.height = base.height;
    const tctx = tmp.getContext('2d')!;
    tctx.filter = adjustmentsToFilter(doc.adjustments);
    tctx.drawImage(base, 0, 0);
    const bctx = base.getContext('2d')!;
    bctx.clearRect(0, 0, base.width, base.height);
    bctx.drawImage(tmp, 0, 0);
    setDoc(d => ({ ...d, adjustments: { ...NEUTRAL_ADJUSTMENTS } }));
    setStatus('Adjustments applied to the picture pixels.');
  };

  const flatten = (): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = doc.width; c.height = doc.height;
    renderDoc(c.getContext('2d')!, doc, { base: baseRef.current, images: src => { const i = imagesRef.current.get(src); return i instanceof HTMLImageElement ? i : null; } });
    return c;
  };

  const exportImage = (type: 'image/png' | 'image/jpeg') => {
    flatten().toBlob(blob => {
      if (!blob) { setStatus('Export failed: the browser could not encode the image.'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `workbench-${doc.width}x${doc.height}.${type === 'image/png' ? 'png' : 'jpg'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      setStatus(`Exported ${(blob.size / 1024).toFixed(0)} KB ${type === 'image/png' ? 'PNG' : 'JPEG'} at ${doc.width}×${doc.height}.`);
    }, type, 0.92);
  };

  const projectPayload = () => JSON.stringify({ format: PROJECT_FORMAT, version: 1, doc, base: baseRef.current?.toDataURL('image/png') ?? null });

  const saveLocal = () => {
    try {
      localStorage.setItem(storageKey, projectPayload());
      setStatus('Saved in this browser for this production.');
    } catch {
      setStatus('Too large for browser storage — use “Download project” instead. Nothing was overwritten.');
    }
  };

  const restore = async (text: string, source: string) => {
    try {
      const parsed = JSON.parse(text) as { format?: string; doc?: unknown; base?: unknown };
      if (parsed.format !== PROJECT_FORMAT) throw new Error('Not a Creator Workbench project');
      const next = validateDoc(parsed.doc);
      if (parsed.base !== null && !isSafeImageSrc(parsed.base)) throw new Error('Invalid picture data');
      const baseImg = parsed.base ? await loadImage(parsed.base as string) : null;
      pushHistory();
      ensureCanvases(next.width, next.height, '#ffffff');
      if (baseImg) baseRef.current!.getContext('2d')!.drawImage(baseImg, 0, 0);
      setDoc(next);
      setSelectedId(null);
      setStatus(`Loaded project from ${source}.`);
    } catch (err) { setStatus(`Could not load from ${source}: ${(err as Error).message}. Current work kept.`); }
  };

  const loadLocal = () => {
    const text = localStorage.getItem(storageKey);
    if (!text) { setStatus('No saved workbench project in this browser yet.'); return; }
    void restore(text, 'this browser');
  };

  const downloadProject = () => {
    const blob = new Blob([projectPayload()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'creator-workbench-project.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    setStatus('Project file downloaded.');
  };

  /** Magic Wand: colour-similar selection into the Magic Erase mask (Shift adds to it). */
  const wandSelect = (x: number, y: number, add: boolean) => {
    const base = baseRef.current, mask = maskRef.current;
    if (!base || !mask) return;
    const w = base.width, h = base.height;
    const sel = floodSelect(base.getContext('2d')!.getImageData(0, 0, w, h).data, w, h, x, y, wandTolerance, wandContiguous);
    const mctx = mask.getContext('2d')!;
    const md = add ? mctx.getImageData(0, 0, w, h) : mctx.createImageData(w, h);
    let n = 0;
    for (let i = 0; i < sel.length; i++) if (sel[i]) { md.data[i * 4] = 255; md.data[i * 4 + 1] = 31; md.data[i * 4 + 2] = 107; md.data[i * 4 + 3] = 255; n++; }
    mctx.putImageData(md, 0, 0);
    setHasMask(n > 0 || add);
    setTick(t => t + 1);
    setStatus(`Magic Wand selected ${n.toLocaleString()} px (tolerance ${wandTolerance}${wandContiguous ? ', connected' : ', everywhere'}). Shift-click adds. Press Erase to remove it.`);
  };

  const framesInOrder = () => readingOrder(doc.objects.filter((o): o is Extract<WbObject, { kind: 'frame' }> => o.kind === 'frame' && (o.w < doc.width * 0.98 || o.h < doc.height * 0.98)));

  const generateImage = async () => {
    const sel = doc.objects.find(o => o.id === selectedId);
    if (aiTarget === 'frame' && (!sel || sel.kind !== 'frame')) { setStatus('Select a panel or art frame first (Layers list or click it), then generate.'); return; }
    setAiBusy('image');
    setStatus('Generating image…');
    try {
      const data = await callAi<{ image: string; provider?: string; model?: string }>('/api/generate/image', { prompt: aiPrompt, style: aiStyle, size: aiSize });
      if (typeof data.image !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(data.image)) throw new Error('No image returned');
      const img = await loadImage(data.image);
      imagesRef.current.set(data.image, img);
      pushHistory();
      if (aiTarget === 'frame' && sel && sel.kind === 'frame') patchObject(sel.id, { imageSrc: data.image });
      else if (aiTarget === 'picture') {
        const bctx = baseRef.current!.getContext('2d')!;
        const s = Math.max(doc.width / img.naturalWidth, doc.height / img.naturalHeight);
        bctx.drawImage(img, (doc.width - img.naturalWidth * s) / 2, (doc.height - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
        setTick(t => t + 1);
      } else {
        const s = Math.min(1, (Math.min(doc.width, doc.height) * 0.7) / Math.max(img.naturalWidth, img.naturalHeight));
        const o: WbObject = { id: newId('ai'), kind: 'image', x: (doc.width - img.naturalWidth * s) / 2, y: (doc.height - img.naturalHeight * s) / 2, w: img.naturalWidth * s, h: img.naturalHeight * s, src: data.image, label: `AI · ${aiPrompt.slice(0, 24)}` };
        setDoc(d => ({ ...d, objects: [...d.objects, o] }));
        setSelectedId(o.id);
      }
      setStatus(`AI image placed (${data.provider} · ${data.model}). Ctrl+Z to undo.`);
    } catch (err) {
      setStatus('AI Image failed: ' + (err as Error).message + '. Nothing was changed.');
    } finally { setAiBusy(null); }
  };

  const generateLettering = async () => {
    const frames = framesInOrder();
    const panels = frames.length ? frames.map(f => ({ description: panelNotes[f.id] ?? '' })) : [{ description: panelNotes.page ?? '' }];
    setAiBusy('letter');
    setStatus('Writing lettering…');
    try {
      const data = await callAi<{ lettering: LetteringSuggestion[] }>('/api/generate/lettering', { panels, premise, tone, ...(useCanon && canonContext ? { canonContext } : {}) });
      if (!Array.isArray(data.lettering)) throw new Error('No lettering returned');
      setSuggestions(data.lettering);
      setStatus(`AI wrote ${data.lettering.length} lettering items — review, then Place all.`);
    } catch (err) {
      setStatus('AI Letterer failed: ' + (err as Error).message);
    } finally { setAiBusy(null); }
  };

  const placeSuggestions = () => {
    if (!suggestions) return;
    const frames = framesInOrder();
    const panelRect = (n: number) => frames[n - 1] ?? { x: 0, y: 0, w: doc.width, h: doc.height };
    const presetFor: Record<string, string> = { speech: 'speech', thought: 'thought', shout: 'shout', whisper: 'whisper', caption: 'caption', radio: 'radio', sfx: 'sfx-pow' };
    // Measure with the same shipped fonts the canvas draws with, so fitted text really fits.
    const mctx = document.createElement('canvas').getContext('2d')!;
    const byPanel = new Map<number, LetteringSuggestion[]>();
    for (const sgg of suggestions) byPanel.set(sgg.panel, [...(byPanel.get(sgg.panel) ?? []), sgg]);
    const objs: WbObject[] = [];
    for (const [panelNo, items] of byPanel) {
      const r = panelRect(panelNo);
      const placed = layoutPanelLettering(r, items.map(i => i.kind));
      placed.forEach(pl => {
        const item = items[pl.index];
        const preset = LETTERING_PRESETS.find(x => x.id === (presetFor[item.kind] ?? 'speech')) ?? LETTERING_PRESETS[0];
        const isSfx = pl.kind === 'sfx', isCap = pl.kind === 'caption';
        const weight = isSfx || pl.kind === 'shout' ? 400 : 700;
        const text = preset.uppercase ? item.text.toUpperCase() : item.text;
        const fontSize = fitFontSize(text, pl.rect, (str, size) => { mctx.font = `${preset.italic ? 'italic ' : ''}${weight} ${size}px ${preset.font}`; return mctx.measureText(str).width; }, {
          max: Math.round(pl.rect.h * (isSfx ? 0.8 : isCap ? 0.5 : 0.4)), min: 9,
          widthShare: isSfx ? 0.98 : isCap ? 0.84 : 0.6, heightShare: isSfx || isCap ? 0.9 : 0.62,
        });
        objs.push({ id: newId('balloon'), kind: 'balloon', ...pl.rect, presetId: preset.id, text: item.text, fontSize, tail: pl.tail });
      });
    }
    pushHistory();
    setDoc(d => ({ ...d, objects: [...d.objects, ...objs] }));
    setStatus(`Placed ${objs.length} balloons without overlaps (text sized to fit). Drag to adjust; edit text on the right.`);
    setSuggestions(null);
  };

  const sendToMotion = () => {
    const url = flatten().toDataURL('image/jpeg', 0.92);
    onSendToMotion({ url, width: doc.width, height: doc.height, panels: readingOrder(frameRects(doc).filter(r => r.w < doc.width * 0.98 || r.h < doc.height * 0.98)).map(r => ({ x: r.x, y: r.y, w: r.w, h: r.h })), title: 'Workbench page',
      panelWords: readingOrder(frameRects(doc).filter(r => r.w < doc.width * 0.98 || r.h < doc.height * 0.98)).map(r => doc.objects.reduce((n, o) => {
        if (o.kind !== 'balloon') return n;
        const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
        return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h ? n + wordCount(o.text) : n;
      }, 0)) });
  };

  const selected = doc.objects.find(o => o.id === selectedId) ?? null;
  const btn = 'rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-40';
  const btnOn = 'rounded-lg border border-blue-400/50 bg-blue-500/20 px-3 py-1.5 text-xs font-bold text-blue-100';
  const label = 'mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400';

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)_280px]">
      {/* Left: tools and libraries */}
      <aside className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1020] p-3" aria-label="Tools">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {(['picture', 'ai', 'comic', 'letter', 'stickers', 'cards'] as Side[]).map(s => (
            <button key={s} role="tab" aria-selected={side === s} className={side === s ? btnOn : btn} onClick={() => setSide(s)}>
              {{ picture: 'Picture', ai: 'AI', comic: 'Comic', letter: 'Lettering', stickers: 'Stickers', cards: 'Cards' }[s]}
            </button>
          ))}
        </div>

        {side === 'picture' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(['select', 'brush', 'eraser', 'magic', 'wand'] as Tool[]).map(t => (
                <button key={t} className={tool === t ? btnOn : btn} onClick={() => setTool(t)} aria-pressed={tool === t}>
                  {{ select: 'Select / move', brush: 'Brush', eraser: 'Eraser', magic: 'Magic Erase', wand: 'Magic Wand' }[t]}
                </button>
              ))}
            </div>
            {tool !== 'select' && tool !== 'wand' && (
              <div>
                <label className={label} htmlFor="wb-brush">Brush size {brushSize}</label>
                <input id="wb-brush" type="range" min={2} max={160} value={brushSize} onChange={e => setBrushSize(Number(e.target.value))} className="w-full" />
                {tool === 'brush' && <input aria-label="Brush colour" type="color" value={brushColor} onChange={e => setBrushColor(e.target.value)} className="mt-2 h-8 w-full" />}
              </div>
            )}
            {tool === 'wand' && (
              <div className="space-y-2 rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-2.5 text-xs text-cyan-100">
                <p>Click an area to select similar colours (on-device, colour-based). Shift-click adds.</p>
                <label className={label} htmlFor="wb-tol">Tolerance {wandTolerance}</label>
                <input id="wb-tol" type="range" min={0} max={120} value={wandTolerance} onChange={e => setWandTolerance(Number(e.target.value))} className="w-full" />
                <label className="flex items-center gap-2"><input type="checkbox" checked={wandContiguous} onChange={e => setWandContiguous(e.target.checked)} /> Connected area only</label>
              </div>
            )}
            {(tool === 'magic' || tool === 'wand') && (
              <div className="rounded-xl border border-fuchsia-400/30 bg-fuchsia-500/10 p-2.5 text-xs text-fuchsia-100">
                <p className="mb-2">{tool === 'wand' ? 'Selection shows in pink.' : 'Paint over what you want gone.'} Then press Erase. Runs on this device; no upload.</p>
                <div className="mb-2 flex gap-1.5">
                  <button className={magicMode === 'texture' ? btnOn : btn} onClick={() => setMagicMode('texture')}>Texture</button>
                  <button className={magicMode === 'smooth' ? btnOn : btn} onClick={() => setMagicMode('smooth')}>Smooth</button>
                </div>
                <div className="flex gap-1.5">
                  <button className="rounded-lg bg-fuchsia-500 px-3 py-1.5 text-xs font-black text-white disabled:opacity-40" disabled={!hasMask || busy} onClick={applyMagicErase}>{busy ? 'Working…' : 'Erase'}</button>
                  <button className={btn} disabled={!hasMask || busy} onClick={clearMask}>Clear mask</button>
                </div>
                <p className="mt-2 text-[11px] text-fuchsia-200/70">Texture copies nearby patterns; Smooth blends from the edges. Best on skies, walls and simple backgrounds — it can’t invent detail that isn’t elsewhere in the picture.</p>
              </div>
            )}
            <div>
              <p className={label}>Looks</p>
              <div className="flex flex-wrap gap-1.5">
                {LOOK_PRESETS.map(l => <button key={l.id} className={btn} onClick={() => setAdjust(l.adj)}>{l.label}</button>)}
              </div>
            </div>
            {([['brightness', 0, 200], ['contrast', 0, 200], ['saturate', 0, 300], ['hue', -180, 180], ['blur', 0, 20], ['grayscale', 0, 100], ['sepia', 0, 100]] as [keyof Adjustments, number, number][]).map(([k, lo, hi]) => (
              <div key={k}>
                <label className={label} htmlFor={`wb-${k}`}>{k} {doc.adjustments[k]}</label>
                <input id={`wb-${k}`} type="range" min={lo} max={hi} step={k === 'blur' ? 0.5 : 1} value={doc.adjustments[k]} onChange={e => setAdjust({ [k]: Number(e.target.value) })} className="w-full" />
              </div>
            ))}
            <button className={btn} onClick={bakeAdjustments}>Apply adjustments to pixels</button>
          </div>
        )}

        {side === 'comic' && (
          <div className="space-y-3">
            <div>
              <label className={label} htmlFor="wb-page">Page size</label>
              <select id="wb-page" className="w-full rounded-lg bg-white/5 p-2 text-xs text-white" value={comicPage} onChange={e => setComicPage(e.target.value as typeof comicPage)}>
                <option value="us-comic">US comic page (6.625×10.25 in)</option>
                <option value="manga">Manga / digest page</option>
                <option value="webtoon">Vertical webtoon (800×4000)</option>
                <option value="current">Keep current canvas</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {COMIC_LAYOUTS.map(l => (
                <button key={l.id} className={comicLayout === l.id ? btnOn : btn} onClick={() => setComicLayout(l.id)}>{l.label}</button>
              ))}
            </div>
            <div>
              <label className={label} htmlFor="wb-gutter">Gutter {gutter}px</label>
              <input id="wb-gutter" type="range" min={0} max={80} value={gutter} onChange={e => setGutter(Number(e.target.value))} className="w-full" />
            </div>
            <button className="w-full rounded-lg bg-blue-500 px-3 py-2 text-xs font-black text-white" onClick={applyComic}>Apply page layout</button>
            <label className={btn + ' block cursor-pointer text-center'}>
              Fill selected frame…
              <input type="file" accept="image/*" className="hidden" onChange={e => { void placeImage(e.target.files?.[0], true); e.target.value = ''; }} />
            </label>
          </div>
        )}

        {side === 'letter' && (
          <div className="grid grid-cols-1 gap-1.5">
            {LETTERING_PRESETS.map(p => <button key={p.id} className={btn + ' text-left'} onClick={() => addBalloon(p.id)}>{p.label}</button>)}
            <button className={btn + ' text-left'} onClick={addText}>Title / free text</button>
          </div>
        )}

        {side === 'stickers' && (
          <div className="grid grid-cols-4 gap-1.5">
            {STICKERS.map(s => (
              <button key={s.id} title={s.label} aria-label={`Add ${s.label} sticker`} className="rounded-lg border border-white/10 bg-white/5 p-1.5 hover:bg-white/10" onClick={() => addSticker(s.id)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={stickerDataUrl(s)} alt="" className="h-10 w-10" />
              </button>
            ))}
          </div>
        )}

        {side === 'ai' && (
          <div className="space-y-4 text-xs">
            <p data-testid="ai-availability" role="status" className={`rounded-lg p-2 font-bold ${aiStatus?.text ? 'bg-emerald-500/10 text-emerald-200' : 'bg-rose-500/10 text-rose-200'}`}>
              {aiStatusError ? `AI status unavailable: ${aiStatusError}`
                : !aiStatus ? 'Checking AI setup…'
                : !aiStatus.text ? 'AI is not set up for this workspace — an administrator must configure an AI provider. AI tools are off; nothing will be faked.'
                : `AI provider: ${aiStatus.provider}. Lettering available. ${aiStatus.image ? 'Image generation available.' : 'Image generation needs OpenAI or Gemini.'}`}
            </p>
            <div className="space-y-2 rounded-xl border border-violet-400/30 bg-violet-500/10 p-2.5">
              <p className="font-black text-violet-100">AI Image</p>
              <textarea aria-label="Image prompt" rows={3} maxLength={1000} placeholder="A rain-soaked rooftop at night, neon signs, a hooded figure looking down…" value={aiPrompt} onChange={e => setAiPrompt(e.target.value)} className="w-full rounded-lg bg-white/5 p-2 text-sm text-white" />
              <div className="flex flex-wrap gap-1">
                {IMAGE_STYLES.map(st => <button key={st.id} className={aiStyle === st.id ? btnOn : btn} onClick={() => setAiStyle(st.id)}>{st.label}</button>)}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <select aria-label="Image shape" value={aiSize} onChange={e => setAiSize(e.target.value as ImageSize)} className="rounded-lg bg-white/5 p-1.5 text-white">
                  <option value="1024x1024">Square</option><option value="1536x1024">Landscape</option><option value="1024x1536">Portrait</option>
                </select>
                <select aria-label="Place generated image" value={aiTarget} onChange={e => setAiTarget(e.target.value as typeof aiTarget)} className="rounded-lg bg-white/5 p-1.5 text-white">
                  <option value="layer">New layer</option><option value="frame">Selected frame</option><option value="picture">Whole picture</option>
                </select>
              </div>
              <button className="w-full rounded-lg bg-violet-500 px-3 py-2 font-black text-white disabled:opacity-40" disabled={aiBusy !== null || aiPrompt.trim().length < 3 || !aiStatus?.image} onClick={() => void generateImage()}>{aiBusy === 'image' ? 'Generating…' : 'Generate image'}</button>
            </div>
            <div className="space-y-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-2.5">
              <p className="font-black text-amber-100">AI Letterer</p>
              <textarea aria-label="Scene premise" rows={2} maxLength={2000} placeholder="What happens on this page?" value={premise} onChange={e => setPremise(e.target.value)} className="w-full rounded-lg bg-white/5 p-2 text-sm text-white" />
              <input aria-label="Tone" placeholder="Tone (e.g. tense, funny, noir)" value={tone} onChange={e => setTone(e.target.value)} className="w-full rounded-lg bg-white/5 p-1.5 text-white" />
              {(framesInOrder().length ? framesInOrder().map((f, i) => ({ id: f.id, n: i + 1 })) : [{ id: 'page', n: 1 }]).map(({ id, n }) => (
                <input key={id} aria-label={`Panel ${n} description`} placeholder={`Panel ${n}: what's shown?`} value={panelNotes[id] ?? ''} onChange={e => setPanelNotes(pn => ({ ...pn, [id]: e.target.value }))} className="w-full rounded-lg bg-white/5 p-1.5 text-white" />
              ))}
              {canonHasContent ? (
                <label className="flex items-start gap-2 text-amber-50/90"><input type="checkbox" checked={useCanon} onChange={e => setUseCanon(e.target.checked)} className="mt-0.5" />
                  <span>Use project canon ({canonCounts.characters} characters, {canonCounts.factions} factions, {canonCounts.locations} locations, {canonCounts.rules} lore rules{canonNote ? ` · ${canonNote}` : ''})</span></label>
              ) : canonError ? <p data-testid="canon-error" className="font-bold text-rose-200">{canonError}. Lettering will use only what you type here.</p>
              : <p className="text-amber-50/70">No canon recorded for this production yet — lettering will use only what you type here.</p>}
              <button className="w-full rounded-lg bg-amber-500 px-3 py-2 font-black text-black disabled:opacity-40" disabled={aiBusy !== null || !aiStatus?.text} onClick={() => void generateLettering()}>{aiBusy === 'letter' ? 'Writing…' : 'Write lettering'}</button>
              {suggestions && (
                <div className="space-y-1">
                  <ol className="max-h-40 space-y-1 overflow-auto">
                    {suggestions.map((sg, i) => <li key={i} className="text-amber-50/90"><b>P{sg.panel}</b> · {sg.kind}{sg.speaker ? ` · ${sg.speaker}` : ''}: {sg.text}</li>)}
                  </ol>
                  <div className="flex gap-1.5"><button className={btnOn} onClick={placeSuggestions}>Place all</button><button className={btn} onClick={() => setSuggestions(null)}>Discard</button></div>
                </div>
              )}
            </div>
            <p className="text-[11px] text-slate-500">AI tools use this workspace&apos;s configured AI provider, need you signed in, and are rate-limited (20 images / 60 lettering requests per hour). If the provider fails, nothing is placed.</p>
          </div>
        )}

        {side === 'cards' && (
          <div className="grid grid-cols-1 gap-1.5">
            <div className="space-y-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-2.5 text-xs" data-testid="canon-cards">
              <p className="font-black text-emerald-100">From your canon</p>
              {canonCounts.characters ? (
                <>
                  <select aria-label="Character for card" value={cardCharacter} onChange={e => setCardCharacter(e.target.value)} className="w-full rounded-lg bg-white/5 p-1.5 text-white">
                    <option value="">Choose a character…</option>
                    {canon!.characters!.map(c => <option key={c.id} value={c.id}>{c.name}{c.title ? ` — ${c.title}` : ''}</option>)}
                  </select>
                  <div className="flex gap-1.5">
                    <button className={btn} disabled={!cardCharacter} onClick={() => makeCanonCard('character')}>Character card</button>
                    <button className={btn} disabled={!cardCharacter} onClick={() => makeCanonCard('trading')}>Trading card</button>
                  </div>
                </>
              ) : canonError ? <p className="font-bold text-rose-200">{canonError}.</p>
              : <p className="text-emerald-100/80">No characters in this production yet. Add them under Characters to build cards from real canon.</p>}
            </div>
            <p className={label}>Blank templates</p>
            {CARD_TEMPLATES.map(t => <button key={t.id} className={btn + ' text-left'} onClick={() => applyCard(t.id)}>{t.label}</button>)}
          </div>
        )}
      </aside>

      {/* Centre: canvas */}
      <section className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button className={btn} onClick={() => newBlank(1600, 1200)}>New blank</button>
          <label className={btn + ' cursor-pointer'}>Open photo…<input type="file" accept="image/*" className="hidden" onChange={e => { void openPhoto(e.target.files?.[0]); e.target.value = ''; }} /></label>
          <label className={btn + ' cursor-pointer'}>Place image…<input type="file" accept="image/*" className="hidden" onChange={e => { void placeImage(e.target.files?.[0], false); e.target.value = ''; }} /></label>
          <button className={btn} disabled={!historyCount} onClick={undo}>Undo</button>
          <span className="mx-1 h-5 w-px bg-white/10" />
          <button className={btn} onClick={() => exportImage('image/png')}>Export PNG</button>
          <button className={btn} onClick={() => exportImage('image/jpeg')}>Export JPEG</button>
          <button className={btn} onClick={saveLocal}>Save</button>
          <button className={btn} onClick={loadLocal}>Load</button>
          <button className={btn} onClick={downloadProject}>Download project</button>
          <label className={btn + ' cursor-pointer'}>Open project…<input type="file" accept="application/json,.json" className="hidden" onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restore(await f.text(), f.name); }} /></label>
          <button className="rounded-lg bg-violet-500 px-3 py-1.5 text-xs font-black text-white" onClick={sendToMotion}>Send to Motion →</button>
        </div>
        <div className="flex max-h-[72vh] items-center justify-center overflow-auto rounded-2xl border border-white/10 bg-[repeating-conic-gradient(#1a1f33_0%_25%,#141829_0%_50%)] bg-[length:24px_24px] p-3">
          <canvas
            ref={canvasRef}
            data-testid="wb-canvas"
            className="max-h-[68vh] max-w-full touch-none shadow-2xl"
            style={{ cursor: tool === 'select' ? 'default' : 'crosshair', aspectRatio: `${doc.width} / ${doc.height}` }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />
        </div>
        <p role="status" aria-live="polite" data-testid="wb-status" className="text-xs text-slate-400">{status}</p>
      </section>

      {/* Right: layers + properties */}
      <aside className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1020] p-3" aria-label="Layers and properties">
        <p className={label}>Canvas {doc.width}×{doc.height}</p>
        <div className="max-h-56 space-y-1 overflow-auto">
          {[...doc.objects].reverse().filter(o => o.kind !== 'gutter').map(o => (
            <button key={o.id} onClick={() => { setSelectedId(o.id); setTool('select'); }} className={`block w-full truncate rounded-md px-2 py-1 text-left text-xs ${o.id === selectedId ? 'bg-blue-500/20 text-blue-100' : 'text-slate-300 hover:bg-white/5'}`}>
              {o.kind === 'balloon' ? `Balloon · ${o.text.slice(0, 18)}` : o.kind === 'text' ? `Text · ${o.text.slice(0, 18)}` : o.kind === 'image' ? `Image · ${o.label}` : o.kind === 'frame' ? `Frame · ${o.label ?? ''}${o.imageSrc ? ' (art)' : ''}` : 'Layer'}
            </button>
          ))}
          <p className="px-2 py-1 text-xs text-slate-500">Picture (paint, photo, Magic Erase)</p>
        </div>
        {selected && selected.kind !== 'gutter' && (
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex flex-wrap gap-1.5">
              <button className={btn} onClick={() => { pushHistory(); setDoc(d => { const i = d.objects.findIndex(o => o.id === selected.id); const arr = d.objects.slice(); if (i < arr.length - 1) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]]; return { ...d, objects: arr }; }); }}>Forward</button>
              <button className={btn} onClick={() => { pushHistory(); setDoc(d => { const i = d.objects.findIndex(o => o.id === selected.id); const arr = d.objects.slice(); if (i > 0 && arr[i - 1].kind !== 'gutter') [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]]; return { ...d, objects: arr }; }); }}>Back</button>
              <button className={btn} onClick={() => { const copy = { ...structuredClone(selected), id: newId(selected.kind), x: selected.x + 30, y: selected.y + 30 } as WbObject; if (copy.kind === 'balloon' && copy.tail) copy.tail = { x: copy.tail.x + 30, y: copy.tail.y + 30 }; addObject(copy, 'Duplicated.'); }}>Duplicate</button>
              <button className={btn} onClick={deleteSelected}>Delete</button>
            </div>
            {(selected.kind === 'text' || selected.kind === 'balloon') && (
              <>
                <label className={label} htmlFor="wb-text">Text</label>
                <textarea id="wb-text" rows={3} className="w-full rounded-lg bg-white/5 p-2 text-sm text-white" value={selected.text} onChange={e => patchObject(selected.id, { text: e.target.value })} />
                <label className={label} htmlFor="wb-size">Font size</label>
                <input id="wb-size" type="number" min={6} max={600} className="w-full rounded-lg bg-white/5 p-1.5 text-sm text-white" value={selected.kind === 'text' ? selected.size : selected.fontSize} onChange={e => patchObject(selected.id, selected.kind === 'text' ? { size: Number(e.target.value) || 12 } : { fontSize: Number(e.target.value) || 12 } as Partial<WbObject>)} />
              </>
            )}
            {selected.kind === 'balloon' && (
              <>
                <label className={label} htmlFor="wb-style">Balloon style</label>
                <select id="wb-style" className="w-full rounded-lg bg-white/5 p-2 text-xs text-white" value={selected.presetId} onChange={e => patchObject(selected.id, { presetId: e.target.value } as Partial<WbObject>)}>
                  {LETTERING_PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
                <button className={btn} onClick={() => patchObject(selected.id, { tail: selected.tail ? null : { x: selected.x + selected.w * 0.3, y: selected.y + selected.h * 1.5 } } as Partial<WbObject>)}>{selected.tail ? 'Remove tail' : 'Add tail'}</button>
              </>
            )}
            {selected.kind === 'text' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-300">Fill <input type="color" value={selected.color} onChange={e => patchObject(selected.id, { color: e.target.value } as Partial<WbObject>)} className="ml-1 h-6 w-10 align-middle" /></label>
                <label className="text-xs text-slate-300">Outline <input type="color" value={selected.stroke === 'transparent' ? '#000000' : selected.stroke} onChange={e => patchObject(selected.id, { stroke: e.target.value } as Partial<WbObject>)} className="ml-1 h-6 w-10 align-middle" /></label>
                <label className="col-span-2 text-xs text-slate-300">Outline width <input type="number" min={0} max={60} value={selected.strokeWidth} onChange={e => patchObject(selected.id, { strokeWidth: Number(e.target.value) || 0 } as Partial<WbObject>)} className="ml-1 w-16 rounded bg-white/5 p-1" /></label>
              </div>
            )}
            {selected.kind === 'frame' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-300">Border <input type="color" value={selected.stroke === 'transparent' ? '#000000' : selected.stroke} onChange={e => patchObject(selected.id, { stroke: e.target.value } as Partial<WbObject>)} className="ml-1 h-6 w-10 align-middle" /></label>
                <label className="text-xs text-slate-300">Width <input type="number" min={0} max={80} value={selected.strokeWidth} onChange={e => patchObject(selected.id, { strokeWidth: Number(e.target.value) || 0 } as Partial<WbObject>)} className="ml-1 w-14 rounded bg-white/5 p-1" /></label>
                {selected.imageSrc && <button className={btn + ' col-span-2'} onClick={() => { pushHistory(); patchObject(selected.id, { imageSrc: undefined } as Partial<WbObject>); }}>Remove frame art</button>}
              </div>
            )}
            <p className="text-[11px] text-slate-500">Drag to move · drag the blue corner to resize{selected.kind === 'image' ? ' (Shift = free)' : ''} · Delete key removes.</p>
          </div>
        )}
      </aside>
    </div>
  );
}

