'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildPanelTour, sampleCamera, viewRect } from '@/lib/workbench/timeline';
import { readingHold } from '@/lib/workbench/ai';
import fixWebmDuration from 'fix-webm-duration';
import type { MotionSource } from './model';
import { startRecording, type RecordingSession } from '@/lib/workbench/recording';
import { createFramePacer, schedulePlaybackFrame } from '@/lib/workbench/frame-pacing';

const OUT_W = 1280, OUT_H = 720;

export interface RenderedClip { url: string; blob: Blob; name: string; duration: number; kind: 'video'; }

export function MotionPanel({ source, active = true, onSendToVideo }: { active?: boolean; source: MotionSource | null; onSendToVideo: (clip: RenderedClip) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const cancelFrameRef = useRef<(() => void) | null>(null);
  const lastPaintRef = useRef(0);
  const recordingRef = useRef<RecordingSession | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [time, setTime] = useState(0);
  const [hold, setHold] = useState(2.2);
  const [move, setMove] = useState(0.8);
  const [push, setPush] = useState(1.06);
  const [autoTiming, setAutoTiming] = useState(true);
  const [aspect, setAspect] = useState<'16:9' | '16:9-hd' | '9:16' | '1:1'>('16:9');
  const [status, setStatus] = useState('Build a page in the Picture tab, then press “Send to Motion”.');
  const [output, setOutput] = useState<{ url: string; size: number; duration: number; filename: string; blob: Blob } | null>(null);

  const dims = useMemo(() => (aspect === '16:9' ? [OUT_W, OUT_H] : aspect === '16:9-hd' ? [1920, 1080] : aspect === '9:16' ? [720, 1280] : [1080, 1080]), [aspect]);

  const keys = useMemo(() => {
    if (!source) return [];
    // Camera works in page space but frames at the output aspect: inflate panels to that aspect.
    const [ow, oh] = dims;
    const outAspect = ow / oh;
    const panels = (source.panels.length ? source.panels : [{ x: 0, y: 0, w: source.width, h: source.height }]).map(r => {
      const a = r.w / r.h;
      return a > outAspect ? { x: r.x, y: r.y + r.h / 2 - r.w / outAspect / 2, w: r.w, h: r.w / outAspect } : { x: r.x + r.w / 2 - r.h * outAspect / 2, y: r.y, w: r.h * outAspect, h: r.h };
    });
    const words = source.panelWords ?? [];
    const holds = autoTiming && words.some(n => n > 0) ? panels.map((_, i) => Math.max(hold, readingHold(words[i] ?? 0))) : undefined;
    return buildPanelTour(panels, source.width, source.height, { hold, move, push, holds });
  }, [source, hold, move, push, dims, autoTiming]);
  const duration = keys.length ? keys[keys.length - 1].t : 0;

  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => { if (!cancelled) { imgRef.current = img; setReady(true); setStatus(`Loaded page ${source.width}×${source.height} with ${source.panels.length || 'no'} panel${source.panels.length === 1 ? '' : 's'} — press Play.`); } };
    img.onerror = () => { if (!cancelled) setStatus('The page image could not be decoded.'); };
    img.src = source.url;
    return () => { cancelled = true; imgRef.current = null; setReady(false); };
  }, [source]);

  const drawAt = useCallback((t: number, target?: HTMLCanvasElement) => {
    const c = target ?? canvasRef.current, img = imgRef.current;
    if (!c || !img || !source || !keys.length) return;
    const [ow, oh] = dims;
    if (c.width !== ow) c.width = ow;
    if (c.height !== oh) c.height = oh;
    const ctx = c.getContext('2d')!;
    const pose = sampleCamera(keys, t);
    // Convert the page-aspect view to the output aspect around the same centre.
    const v = viewRect(pose, source.width, source.height);
    const outAspect = ow / oh;
    let w = v.w, h = v.h;
    if (w / h > outAspect) w = h * outAspect; else h = w / outAspect;
    const cx = Math.max(w / 2, Math.min(source.width - w / 2, pose.cx));
    const cy = Math.max(h / 2, Math.min(source.height - h / 2, pose.cy));
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, ow, oh);
    if (w > source.width || h > source.height) {
      // Whole page doesn't fill the output aspect: letterbox it.
      const s = Math.min(ow / source.width, oh / source.height) * pose.zoom;
      const dw = source.width * s, dh = source.height * s;
      ctx.drawImage(img, (ow - dw) / 2 - (pose.cx - source.width / 2) * s, (oh - dh) / 2 - (pose.cy - source.height / 2) * s, dw, dh);
    } else {
      ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h, 0, 0, ow, oh);
    }
  }, [keys, source, dims]);

  useEffect(() => { if (ready && !playing) drawAt(time); }, [ready, time, drawAt, playing]);

  const stop = useCallback(() => {
    cancelFrameRef.current?.();
    cancelFrameRef.current = null;
    setPlaying(false);
  }, []);

  useEffect(() => () => { recordingRef.current?.cancel(); recordingRef.current = null; stop(); }, [stop]);
  useEffect(() => { recordingRef.current?.cancel('Recording interrupted because the source page changed.'); }, [source]);
  useEffect(() => { if (!active) recordingRef.current?.cancel('Recording interrupted because the Workbench tab changed.'); }, [active]);

  const play = (onDone?: () => void, captureCanvas?: HTMLCanvasElement) => {
    stop();
    if (duration <= 0) return;
    setPlaying(true);
    const start = performance.now();
    const pacer = createFramePacer(start, 0, duration);
    let lastPreview = -Infinity;
    const step = (now: number) => {
      const frame = pacer.tick(now);
      if (frame) {
        drawAt(frame.time, captureCanvas);
        // Keep the visible preview responsive without tying the capture surface
        // to CSS scaling/compositor updates or duplicating every expensive paint.
        if (captureCanvas && (frame.done || now - lastPreview >= 250)) {
          drawAt(frame.time);
          lastPreview = now;
        }
        lastPaintRef.current = frame.time;
        if (frame.progress) setTime(frame.time);
        if (frame.done) { stop(); onDone?.(); return; }
      }
      cancelFrameRef.current = schedulePlaybackFrame(pacer, Boolean(onDone), step);
    };
    step(start);
  };

  const exportVideo = () => {
    const c = canvasRef.current;
    if (!c || recordingRef.current) return;
    try {
      const captureCanvas = document.createElement('canvas');
      captureCanvas.width = dims[0]; captureCanvas.height = dims[1];
      captureCanvas.dataset.testid = 'motion-recording-canvas';
      drawAt(0, captureCanvas);
      const session = startRecording(captureCanvas, [], dims[0] === 1920 ? 10_000_000 : 6_000_000, 'motion-comic', (blob, ms) => fixWebmDuration(blob, ms, { logger: false }), 'canvas-changes');
      recordingRef.current = session;
      setRecording(true);
      setStatus('Recording in real time — preview updates periodically; keep this tab visible…');
      void session.result.then(({ blob, mime, filename, duration: encodedDuration }) => {
        if (recordingRef.current !== session) return;
        if (output) URL.revokeObjectURL(output.url);
        setOutput({ url: URL.createObjectURL(blob), blob, size: blob.size, duration: encodedDuration, filename });
        setStatus(`Rendered ${(blob.size / 1024 / 1024).toFixed(2)} MB ${mime} · ${duration.toFixed(1)} s timeline · ${encodedDuration.toFixed(2)} s encoded · ${dims[0]}×${dims[1]}. Rendered in real time.`);
      }).catch(err => {
        if (recordingRef.current === session) { stop(); setStatus(err.message); }
      }).finally(() => {
        if (recordingRef.current === session) { recordingRef.current = null; setRecording(false); }
      });
      play(session.finish, captureCanvas);
    } catch (err) {
      recordingRef.current?.cancel();
      setStatus(err instanceof Error ? err.message : 'Could not start recording.');
    }
  };

  const btn = 'rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-40';
  const label = 'mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400';

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <section className="space-y-2">
        <div className="flex items-center justify-center rounded-2xl border border-white/10 bg-black p-3">
          <canvas ref={canvasRef} data-testid="motion-canvas" className="max-h-[64vh] max-w-full" width={dims[0]} height={dims[1]} />
        </div>
        <input aria-label="Scrub motion timeline" type="range" min={0} max={duration || 1} step={0.01} value={time} disabled={!ready || playing || recording} onChange={e => setTime(Number(e.target.value))} className="w-full" />
        <div className="flex flex-wrap items-center gap-1.5">
          <button className={btn} disabled={!ready || recording} onClick={() => { if (playing) { setTime(lastPaintRef.current); stop(); } else play(); }}>{playing ? 'Pause' : 'Play'}</button>
          <button className="rounded-lg bg-violet-500 px-3 py-1.5 text-xs font-black text-white disabled:opacity-40" disabled={!ready || recording || playing} onClick={exportVideo}>{recording ? 'Recording…' : 'Export video'}</button>
          {recording && <button className={btn} onClick={() => recordingRef.current?.cancel('Recording cancelled. No partial video was saved.')}>Cancel export</button>}
          {output && (
            <>
              <a className={btn} href={output.url} download={output.filename}>Download video</a>
              <button className={btn} onClick={() => onSendToVideo({ url: output.url, blob: output.blob, name: 'Motion comic', duration: output.duration, kind: 'video' })}>Send to Video →</button>
            </>
          )}
          <span className="text-xs text-slate-400">{time.toFixed(1)} / {duration.toFixed(1)} s</span>
        </div>
        <p role="status" aria-live="polite" data-testid="motion-status" className="text-xs text-slate-400">{status}</p>
      </section>
      <aside className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1020] p-3">
        <p className="text-xs text-slate-300">The camera opens on the full page, moves into each panel in reading order, holds with a slow push-in, then pulls back out.</p>
        <div>
          <label className={label} htmlFor="mo-aspect">Output</label>
          <select id="mo-aspect" className="w-full rounded-lg bg-white/5 p-2 text-xs text-white" value={aspect} onChange={e => setAspect(e.target.value as typeof aspect)} disabled={playing || recording}>
            <option value="16:9">Landscape 1280×720</option>
            <option value="16:9-hd">Landscape 1920×1080</option>
            <option value="9:16">Vertical 720×1280 (Shorts/Reels)</option>
            <option value="1:1">Square 1080×1080</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={autoTiming} onChange={e => setAutoTiming(e.target.checked)} disabled={playing || recording} /> Auto-time panels by their dialogue (reading speed)</label>
        <div><label className={label} htmlFor="mo-hold">{autoTiming ? 'Minimum hold' : 'Hold per panel'} {hold.toFixed(1)} s</label><input id="mo-hold" type="range" min={0.5} max={8} step={0.1} value={hold} onChange={e => setHold(Number(e.target.value))} className="w-full" disabled={playing || recording} /></div>
        <div><label className={label} htmlFor="mo-move">Camera move {move.toFixed(1)} s</label><input id="mo-move" type="range" min={0.2} max={3} step={0.1} value={move} onChange={e => setMove(Number(e.target.value))} className="w-full" disabled={playing || recording} /></div>
        <div><label className={label} htmlFor="mo-push">Push-in {Math.round((push - 1) * 100)}%</label><input id="mo-push" type="range" min={1} max={1.3} step={0.01} value={push} onChange={e => setPush(Number(e.target.value))} className="w-full" disabled={playing || recording} /></div>
        <p className="text-[11px] text-slate-500">Export records in real time in this browser (WebM or MP4, according to recorder support; frame rate is not guaranteed). For layered parallax, character swaps and audio sync use the full Motion studio.</p>
      </aside>
    </div>
  );
}
