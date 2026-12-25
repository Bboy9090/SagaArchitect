'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { inpaint, dilateMask, type InpaintMode } from '@/lib/workbench/inpaint';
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

type Tool = 'select' | 'brush' | 'eraser' | 'magic';
type Side = 'picture' | 'comic' | 'letter' | 'stickers' | 'cards';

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

export function PictureEditor({ projectId, onSendToMotion }: { projectId: string; onSendToMotion: (src: MotionSource) => void }) {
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
    renderDoc(ctx, doc, { base: baseRef.current, mask: tool === 'magic' ? maskRef.current : null, selectedId: tool === 'select' ? selectedId : null, images: getImage });
  }, [doc, selectedId, tick, tool, getImage]);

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
    const o: TextObj = { id: newId('text'), kind: 'text', x: doc.width * 0.1, y: doc.height * 0.05, w: doc.width * 0.8, h: 140 * scale, text: 'Your title', font: 'Impact, "Arial Black", sans-serif', size: Math.round(90 * scale), color: '#ffffff', stroke: '#111111', strokeWidth: Math.round(8 * scale), bold: false, italic: false, uppercase: true, align: 'center' };
    addObject(o, 'Text added — edit it on the right.');
  };

  const addSticker = (id: string) => {
    const s = STICKERS.find(x => x.id === id)!;
    const size = Math.min(doc.width, doc.height) * 0.22;
    addObject({ id: newId('sticker'), kind: 'image', x: doc.width / 2 - size / 2, y: doc.height / 2 - size / 2, w: size, h: size, src: stickerDataUrl(s), label: s.label }, `${s.label} sticker added.`);
  };

  const applyCard = (id: string) => {
    const t = CARD_TEMPLATES.find(c => c.id === id)!;
    pushHistory();
    ensureCanvases(t.width, t.height, t.background);
    const objects: WbObject[] = [];
    for (const r of t.regions(t.width, t.height)) {
      if (r.role === 'art' || r.role === 'border' || r.role === 'safe' || r.fill || r.stroke) {
        objects.push({ id: newId('frame'), kind: 'frame', ...r.rect, fill: r.fill ?? 'transparent', stroke: r.stroke ?? 'transparent', strokeWidth: r.stroke ? (r.role === 'safe' ? 3 : 10) : 0, radius: r.radius ?? 0, label: r.role });
      }
      if (r.text) {
        const big = r.role === 'title' || r.role === 'headline';
        const size = Math.round(Math.min(r.rect.h * (big ? 0.55 : 0.42), t.width / (big ? 9 : 20)));
        objects.push({ id: newId('text'), kind: 'text', ...r.rect, text: r.text, font: big ? 'Impact, "Arial Black", sans-serif' : 'Georgia, serif', size, color: r.fill && /^#f|^#e|^#fff/i.test(r.fill) ? '#111111' : '#ffffff', stroke: big ? '#000000' : 'transparent', strokeWidth: big ? Math.round(size / 12) : 0, bold: big, italic: false, uppercase: big, align: r.role === 'text' ? 'left' : 'center' });
      }
    }
    setDoc({ width: t.width, height: t.height, objects, adjustments: { ...NEUTRAL_ADJUSTMENTS } });
    setSelectedId(null);
    setStatus(`${t.label}: ${t.note} Select the art frame → “Fill selected frame”.`);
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

  const sendToMotion = () => {
    const url = flatten().toDataURL('image/jpeg', 0.92);
    onSendToMotion({ url, width: doc.width, height: doc.height, panels: frameRects(doc).filter(r => r.w < doc.width * 0.98 || r.h < doc.height * 0.98), title: 'Workbench page' });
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
          {(['picture', 'comic', 'letter', 'stickers', 'cards'] as Side[]).map(s => (
            <button key={s} role="tab" aria-selected={side === s} className={side === s ? btnOn : btn} onClick={() => setSide(s)}>
              {{ picture: 'Picture', comic: 'Comic', letter: 'Lettering', stickers: 'Stickers', cards: 'Cards' }[s]}
            </button>
          ))}
        </div>

        {side === 'picture' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(['select', 'brush', 'eraser', 'magic'] as Tool[]).map(t => (
                <button key={t} className={tool === t ? btnOn : btn} onClick={() => setTool(t)} aria-pressed={tool === t}>
                  {{ select: 'Select / move', brush: 'Brush', eraser: 'Eraser', magic: 'Magic Erase' }[t]}
                </button>
              ))}
            </div>
            {tool !== 'select' && (
              <div>
                <label className={label} htmlFor="wb-brush">Brush size {brushSize}</label>
                <input id="wb-brush" type="range" min={2} max={160} value={brushSize} onChange={e => setBrushSize(Number(e.target.value))} className="w-full" />
                {tool === 'brush' && <input aria-label="Brush colour" type="color" value={brushColor} onChange={e => setBrushColor(e.target.value)} className="mt-2 h-8 w-full" />}
              </div>
            )}
            {tool === 'magic' && (
              <div className="rounded-xl border border-fuchsia-400/30 bg-fuchsia-500/10 p-2.5 text-xs text-fuchsia-100">
                <p className="mb-2">Paint over what you want gone, then press Erase. Runs on this device; no upload.</p>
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

        {side === 'cards' && (
          <div className="grid grid-cols-1 gap-1.5">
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

