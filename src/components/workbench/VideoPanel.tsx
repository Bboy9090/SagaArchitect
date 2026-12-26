'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  activeTitles,
  clipLength,
  locate,
  moveItem,
  sequenceDuration,
  splitClip,
  trimClip,
  type SequenceClip,
  type TitleOverlay,
} from '@/lib/workbench/timeline';
import { newId } from './model';
import { FONT_DISPLAY } from '@/lib/workbench/fonts';
import fixWebmDuration from 'fix-webm-duration';
import type { RenderedClip } from './MotionPanel';
import { startRecording, seekDecodedFrame, type RecordingSession } from '@/lib/workbench/recording';
import { createFramePacer } from '@/lib/workbench/frame-pacing';
import { waitForRunningAudioMixer } from '@/lib/workbench/audio-mixer';
import { createSourceCaptureGuard } from '@/lib/workbench/source-capture-guard';

interface MediaClip extends SequenceClip { kind: 'video' | 'image'; url: string; owned: boolean; }

export function VideoPanel({ incoming, active = true }: { active?: boolean; incoming: RenderedClip | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mediaRef = useRef(new Map<string, HTMLVideoElement | HTMLImageElement>());
  const audioRef = useRef<{ ctx: AudioContext; dest: MediaStreamAudioDestinationNode; sources: Map<string, MediaElementAudioSourceNode> } | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastPaintRef = useRef(0);
  const recordingRef = useRef<RecordingSession | null>(null);
  const preparingRef = useRef<AbortController | null>(null);
  const previewSeekRef = useRef<AbortController | null>(null);
  const previewAudioRef = useRef<AbortController | null>(null);
  const activeRef = useRef<string | null>(null);
  const lastIncoming = useRef<string | null>(null);
  const [clips, setClips] = useState<MediaClip[]>([]);
  const [titles, setTitles] = useState<TitleOverlay[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [fullHD, setFullHD] = useState(false);
  const W = fullHD ? 1920 : 1280, H = fullHD ? 1080 : 720;
  const scale = H / 720;
  const [status, setStatus] = useState('Add video clips or images, trim them, add titles, then export.');
  const [output, setOutput] = useState<{ url: string; size: number; filename: string } | null>(null);
  const total = sequenceDuration(clips);

  const registerMedia = useCallback((c: MediaClip): Promise<number> => new Promise((resolve, reject) => {
    if (c.kind === 'image') {
      const img = new Image();
      img.onload = () => { mediaRef.current.set(c.id, img); resolve(c.duration); };
      img.onerror = () => reject(new Error('Image could not be decoded'));
      img.src = c.url;
      return;
    }
    const v = document.createElement('video');
    v.preload = 'auto'; v.playsInline = true; v.crossOrigin = 'anonymous';
    v.onloadedmetadata = () => {
      mediaRef.current.set(c.id, v);
      // WebM from MediaRecorder can report Infinity until seeked to the end.
      if (Number.isFinite(v.duration) && v.duration > 0) { resolve(v.duration); return; }
      v.currentTime = 1e7;
      v.ontimeupdate = () => { v.ontimeupdate = null; const d = v.duration; v.currentTime = 0; resolve(Number.isFinite(d) && d > 0 ? d : c.duration); };
    };
    v.onerror = () => reject(new Error('This video format cannot be played by the browser'));
    v.src = c.url;
  }), []);

  const addClip = useCallback(async (c: MediaClip) => {
    try {
      const d = await registerMedia(c);
      const clip = { ...c, duration: d, outPoint: d };
      setClips(list => [...list, clip]);
      setStatus(`Added ${c.name} (${d.toFixed(1)} s).`);
    } catch (err) {
      if (c.owned) URL.revokeObjectURL(c.url);
      setStatus(`${c.name}: ${(err as Error).message}`);
    }
  }, [registerMedia]);

  useEffect(() => {
    if (!incoming || lastIncoming.current === incoming.url) return;
    lastIncoming.current = incoming.url;
    void addClip({ id: newId('clip'), name: incoming.name, kind: 'video', url: URL.createObjectURL(incoming.blob), owned: true, duration: incoming.duration, inPoint: 0, outPoint: incoming.duration });
  }, [incoming, addClip]);

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files).slice(0, 30)) {
      const kind = f.type.startsWith('video/') ? 'video' : f.type.startsWith('image/') ? 'image' : null;
      if (!kind) { setStatus(`${f.name}: not a video or image.`); continue; }
      await addClip({ id: newId('clip'), name: f.name, kind, url: URL.createObjectURL(f), owned: true, duration: kind === 'image' ? 3 : 0, inPoint: 0, outPoint: kind === 'image' ? 3 : 0 });
    }
  };

  const drawFrame = useCallback((t: number, target?: HTMLCanvasElement) => {
    const c = target ?? canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    const at = locate(clips, t);
    if (at) {
      const clip = clips[at.index];
      const m = mediaRef.current.get(clip.id);
      if (m) {
        const mw = m instanceof HTMLVideoElement ? m.videoWidth : m.naturalWidth;
        const mh = m instanceof HTMLVideoElement ? m.videoHeight : m.naturalHeight;
        if (mw && mh) {
          const s = Math.min(W / mw, H / mh);
          ctx.drawImage(m, (W - mw * s) / 2, (H - mh * s) / 2, mw * s, mh * s);
        }
      }
    }
    for (const o of activeTitles(titles, t)) {
      ctx.font = `400 ${72 * scale}px ${FONT_DISPLAY}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const y = o.position === 'top' ? 90 * scale : o.position === 'center' ? H / 2 : H - 90 * scale;
      ctx.lineWidth = 8 * scale; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineJoin = 'round';
      ctx.strokeText(o.text, W / 2, y);
      ctx.fillStyle = '#ffffff'; ctx.fillText(o.text, W / 2, y);
    }
  }, [clips, titles, W, H, scale]);

  const seekTo = useCallback(async (t: number, signal: AbortSignal) => {
    const at = locate(clips, t);
    if (at) {
      const m = mediaRef.current.get(clips[at.index].id);
      if (m instanceof HTMLVideoElement) await seekDecodedFrame(m, at.sourceTime, signal);
      else if (!m?.complete || !m.naturalWidth) throw new Error('The selected clip is not ready.');
    }
    if (!signal.aborted) drawFrame(t);
  }, [clips, drawFrame]);

  useEffect(() => {
    if (playing || recording || !active) return;
    const controller = new AbortController();
    previewSeekRef.current = controller;
    void seekTo(Math.min(time, Math.max(0, total - 0.001)), controller.signal).catch(err => {
      if (!controller.signal.aborted) setStatus(err instanceof Error ? err.message : 'Preview seek failed.');
    });
    return () => { controller.abort(); if (previewSeekRef.current === controller) previewSeekRef.current = null; };
  }, [time, playing, recording, active, seekTo, total]);

  const pauseAll = () => { mediaRef.current.forEach(m => { if (m instanceof HTMLVideoElement) m.pause(); }); };

  const stop = useCallback(() => {
    previewAudioRef.current?.abort();
    previewAudioRef.current = null;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    activeRef.current = null;
    mediaRef.current.forEach(m => { if (m instanceof HTMLVideoElement) m.pause(); });
    setPlaying(false);
  }, []);

  const cancelExport = (reason: string) => {
    preparingRef.current?.abort(reason);
    recordingRef.current?.cancel(reason);
  };
  useEffect(() => () => { preparingRef.current?.abort('Recording interrupted.'); preparingRef.current = null; recordingRef.current?.cancel(); recordingRef.current = null; stop(); }, [stop]);
  useEffect(() => {
    if (!active) {
      preparingRef.current?.abort('Recording interrupted because the Workbench tab changed.');
      recordingRef.current?.cancel('Recording interrupted because the Workbench tab changed.');
    }
  }, [active]);

  const ensureAudio = () => {
    if (!audioRef.current) {
      // This mixer supports long real-time media playback and capture, not
      // interactive musical input. Prefer buffering headroom over low latency.
      const ctx = new AudioContext({ latencyHint: 'playback' });
      audioRef.current = { ctx, dest: ctx.createMediaStreamDestination(), sources: new Map() };
    }
    const a = audioRef.current;
    for (const c of clips) {
      const m = mediaRef.current.get(c.id);
      if (m instanceof HTMLVideoElement && !a.sources.has(c.id)) {
        const src = a.ctx.createMediaElementSource(m);
        src.connect(a.dest); src.connect(a.ctx.destination);
        a.sources.set(c.id, src);
      }
    }
    return a;
  };

  const play = (from: number, onDone?: () => void, captureCanvas?: HTMLCanvasElement) => {
    if (!clips.length || total <= from) return;
    previewSeekRef.current?.abort();
    stop();
    // The export preflights a running audio graph before starting capture.
    // Ordinary preview resumes in the click gesture and reports a blocked mixer.
    if (!captureCanvas && clips.some(clip => clip.kind === 'video')) {
      const controller = new AbortController();
      previewAudioRef.current = controller;
      try {
        const a = ensureAudio();
        void waitForRunningAudioMixer(a.ctx, controller.signal).catch(err => {
          if (previewAudioRef.current !== controller || controller.signal.aborted) return;
          stop();
          setStatus(err instanceof Error ? err.message : 'Audio playback was blocked.');
        });
      } catch (err) {
        stop();
        setStatus(err instanceof Error ? err.message : 'Audio playback was blocked.');
        return;
      }
    }
    setPlaying(true);
    const start = performance.now();
    const pacer = createFramePacer(start, from, total, 30, captureCanvas ? 250 : 100);
    let lastPreview = -Infinity;
    let sourceGuard: ReturnType<typeof createSourceCaptureGuard> | undefined;
    const completedSources = new Set<string>();
    const completeSource = () => {
      if (!sourceGuard) return;
      sourceGuard.assertComplete();
      if (activeRef.current) completedSources.add(activeRef.current);
      sourceGuard = undefined;
    };
    const failCapture = (error: unknown) => {
      recordingRef.current?.cancel(error instanceof Error ? error.message : 'Source playback failed. No partial video was saved.');
      stop();
    };
    const paint = (t: number, now: number, done = false) => {
      // Keep decoded video draws synchronized with the compositor. Recording
      // happens on a separate full-resolution surface; the visible preview
      // copies only occasional frames instead of recompositing every paint.
      drawFrame(t, captureCanvas);
      if (captureCanvas && (done || now - lastPreview >= 250)) {
        canvasRef.current?.getContext('2d')?.drawImage(captureCanvas, 0, 0, W, H);
        lastPreview = now;
      }
    };
    const step = (now: number) => {
      const frame = pacer.tick(now);
      if (!frame) { rafRef.current = requestAnimationFrame(step); return; }
      const t = frame.time;
      lastPaintRef.current = t;
      if (frame.done) {
        if (captureCanvas) {
          try {
            completeSource();
            if (clips.some(clip => clip.kind === 'video' && clipLength(clip) > 0 && !completedSources.has(clip.id)))
              throw new Error('A video source was skipped during capture. No partial video was saved.');
          } catch (err) { failCapture(err); return; }
        }
        pauseAll(); paint(Math.max(0, total - 0.001), now, true);
        setTime(total); stop(); onDone?.(); return;
      }
      const at = locate(clips, t);
      let readyToPaint = true;
      if (at) {
        const clip = clips[at.index];
        const m = mediaRef.current.get(clip.id);
        if (captureCanvas && clip.kind === 'video' && !(m instanceof HTMLVideoElement)) {
          failCapture(new Error(clip.name + ': source unavailable. No partial video was saved.')); return;
        }
        if (activeRef.current !== clip.id) {
          if (captureCanvas) {
            try { completeSource(); } catch (err) { failCapture(err); return; }
          }
          pauseAll();
          activeRef.current = clip.id;
          if (m instanceof HTMLVideoElement) {
            if (captureCanvas) {
              // All video in-points were decoded before recording. Do not
              // repeatedly seek an already-stalling decoder during capture.
              sourceGuard = createSourceCaptureGuard(clip.name, clip.inPoint, clip.outPoint, now);
            } else if (Math.abs(m.currentTime - at.sourceTime) > 0.04) m.currentTime = at.sourceTime;
            void m.play().catch(() => { if (recordingRef.current) recordingRef.current.cancel('Clip playback failed. No partial video was saved.'); else setStatus('Playback was blocked by the browser.'); });
          }
        } else if (!captureCanvas && m instanceof HTMLVideoElement && Math.abs(m.currentTime - at.sourceTime) > 0.35) {
          m.currentTime = at.sourceTime;
        }
        if (captureCanvas && m instanceof HTMLVideoElement && sourceGuard) {
          try { readyToPaint = sourceGuard.inspect(m, at.sourceTime, now); }
          catch (err) { failCapture(err); return; }
        }
      }
      if (readyToPaint) paint(t, now);
      if (frame.progress) setTime(t);
      rafRef.current = requestAnimationFrame(step);
    };
    step(start);
  };

  const exportVideo = async () => {
    const c = canvasRef.current;
    if (!c || recordingRef.current || preparingRef.current || !clips.length) return;
    previewSeekRef.current?.abort();
    const controller = new AbortController();
    preparingRef.current = controller;
    setRecording(true);
    setStatus('Preparing clip frames…');
    try {
      // Resume the audio mixer within the original user gesture.
      const a = clips.some(clip => clip.kind === 'video') ? ensureAudio() : null;
      // Start the mixer within the original click, then require a live audio
      // render clock. An audio track object alone does not prove real samples.
      await Promise.all([a ? waitForRunningAudioMixer(a.ctx, controller.signal) : Promise.resolve(), ...clips.map(async clip => {
        const media = mediaRef.current.get(clip.id);
        if (media instanceof HTMLVideoElement) await seekDecodedFrame(media, clip.inPoint, controller.signal);
        else if (!media?.complete || !media.naturalWidth) throw new Error(clip.name + ': source frame is unavailable.');
      })]);
      // Decoding and seeking can contend with startup on some engines. Check
      // sustained audio clock health again after all source seeks have completed.
      if (a) await waitForRunningAudioMixer(a.ctx, controller.signal);
      if (controller.signal.aborted) throw new Error(String(controller.signal.reason));
      const captureCanvas = document.createElement('canvas');
      captureCanvas.width = W; captureCanvas.height = H;
      captureCanvas.dataset.testid = 'video-recording-canvas';
      // The timeline is composited on black; an opaque capture surface avoids
      // unused alpha storage/processing while preserving source composition.
      if (!captureCanvas.getContext('2d', { alpha: false })) throw new Error('Could not create recording canvas.');
      drawFrame(0, captureCanvas);
      const session = startRecording(captureCanvas, a?.dest.stream.getAudioTracks() ?? [], fullHD ? 12_000_000 : 8_000_000, 'workbench-edit', (blob, ms) => fixWebmDuration(blob, ms, { logger: false }), 'canvas-changes');
      recordingRef.current = session;
      setStatus('Recording in real time — preview updates periodically; keep this tab visible…');
      void session.result.then(({ blob, mime, filename, duration: encodedDuration }) => {
        if (recordingRef.current !== session) return;
        if (output) URL.revokeObjectURL(output.url);
        setOutput({ url: URL.createObjectURL(blob), size: blob.size, filename });
        setStatus(`Exported ${(blob.size / 1024 / 1024).toFixed(2)} MB ${mime} · ${total.toFixed(1)} s timeline · ${encodedDuration.toFixed(2)} s encoded · ${W}×${H}. Rendered in real time${a ? ' · audio mixer active' : ' · no source video audio'}.`);
      }).catch(err => {
        if (recordingRef.current === session) { stop(); setStatus(err.message); }
      }).finally(() => {
        if (recordingRef.current === session) { recordingRef.current = null; setRecording(false); }
      });
      const audioClockStart = a?.ctx.currentTime;
      const wallClockStart = performance.now();
      play(0, () => {
        // Reject a mixer interrupted during export as well as a stalled start.
        if (a) {
          const advance = audioClockStart === undefined ? NaN : a.ctx.currentTime - audioClockStart;
          const wall = (performance.now() - wallClockStart) / 1000;
          if (a.ctx.state !== 'running' || !Number.isFinite(advance) || advance < Math.max(0.02, total - 0.12)) {
            session.cancel(`Audio mixer stalled during recording (audio clock ${advance.toFixed(3)} s; wall ${wall.toFixed(3)} s; timeline ${total.toFixed(3)} s; state ${a.ctx.state}). No partial video was saved.`);
            return;
          }
        }
        session.finish();
      }, captureCanvas);
    } catch (err) {
      controller.abort();
      recordingRef.current?.cancel();
      if (preparingRef.current === controller) {
        setStatus(err instanceof Error ? err.message : 'Could not start recording.');
      }
    } finally {
      if (preparingRef.current === controller) {
        preparingRef.current = null;
        if (!recordingRef.current) setRecording(false);
      }
    }
  };

  const update = (id: string, f: (c: MediaClip) => MediaClip) => setClips(list => list.map(c => (c.id === id ? f(c) : c)));

  const splitAtPlayhead = () => {
    const at = locate(clips, time);
    if (!at) return;
    const c = clips[at.index];
    const parts = splitClip(c, at.sourceTime, newId('clip'));
    if (parts.length === 1) { setStatus('Move the playhead further from the clip edge to split.'); return; }
    const m = mediaRef.current.get(c.id);
    if (m instanceof HTMLVideoElement) {
      // Each part needs its own element so both can be on the timeline.
      void registerMedia({ ...(parts[1] as MediaClip), kind: c.kind, url: c.url, owned: false });
    } else if (m) mediaRef.current.set(parts[1].id, m);
    setClips(list => { const out = list.slice(); out.splice(at.index, 1, { ...c, ...parts[0] }, { ...c, ...parts[1] }); return out; });
    setStatus(`Split ${c.name} at ${at.sourceTime.toFixed(2)} s.`);
  };

  const removeClip = (id: string) => {
    const c = clips.find(x => x.id === id);
    setClips(list => list.filter(x => x.id !== id));
    mediaRef.current.delete(id);
    if (c?.owned && !clips.some(x => x.id !== id && x.url === c.url)) URL.revokeObjectURL(c.url);
  };

  const btn = 'rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-40';
  const busy = playing || recording;
  const offsets = clips.map((_, i) => clips.slice(0, i).reduce((a, c) => a + clipLength(c), 0));

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="space-y-2">
        <div className="flex items-center justify-center rounded-2xl border border-white/10 bg-black p-3">
          <canvas ref={canvasRef} data-testid="video-canvas" width={W} height={H} className="max-h-[56vh] max-w-full" />
        </div>
        <input aria-label="Video playhead" type="range" min={0} max={total || 1} step={0.01} value={Math.min(time, total)} disabled={!clips.length || busy} onChange={e => setTime(Number(e.target.value))} className="w-full" />
        {/* Timeline strip */}
        <div className="flex h-12 overflow-hidden rounded-lg border border-white/10 bg-white/5" aria-label="Timeline">
          {clips.map((c, i) => {
            const len = clipLength(c);
            const left = offsets[i];
            return (
              <button key={c.id} title={`${c.name} · ${len.toFixed(1)} s`} disabled={busy} onClick={() => { setSelected(c.id); setTime(left); }} style={{ width: `${total ? (len / total) * 100 : 0}%` }} className={`truncate border-r border-black/50 px-1 text-left text-[10px] font-bold ${c.id === selected ? 'bg-blue-500/50 text-white' : c.kind === 'image' ? 'bg-amber-500/25 text-amber-100' : 'bg-violet-500/25 text-violet-100'}`}>
                {c.name}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <label className={btn + ' cursor-pointer'}>Add clips / images…<input type="file" accept="video/*,image/*" multiple disabled={busy} className="hidden" onChange={e => { void onFiles(e.target.files); e.target.value = ''; }} /></label>
          <button className={btn} disabled={!clips.length || recording} onClick={() => { if (playing) { setTime(lastPaintRef.current); stop(); } else play(time >= total ? 0 : time); }}>{playing ? 'Pause' : 'Play'}</button>
          <button className={btn} disabled={!clips.length || busy} onClick={splitAtPlayhead}>Split at playhead</button>
          <button className="rounded-lg bg-violet-500 px-3 py-1.5 text-xs font-black text-white disabled:opacity-40" disabled={!clips.length || busy} onClick={exportVideo}>{recording ? 'Recording…' : 'Export video'}</button>
          {recording && <button className={btn} onClick={() => cancelExport('Recording cancelled. No partial video was saved.')}>Cancel export</button>}
          {output && <a className={btn} href={output.url} download={output.filename}>Download video</a>}
          <span className="text-xs text-slate-400">{Math.min(time, total).toFixed(1)} / {total.toFixed(1)} s</span>
        </div>
        <p role="status" aria-live="polite" data-testid="video-status" className="text-xs text-slate-400">{status}</p>
      </section>
      <aside className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1020] p-3">
        <label className="block text-xs font-bold text-slate-300" htmlFor="video-resolution">Output resolution</label>
        <select id="video-resolution" className="w-full rounded-lg border border-white/10 bg-[#0b1020] p-2 text-xs text-white" value={fullHD ? '1080' : '720'} disabled={busy} onChange={e => setFullHD(e.target.value === '1080')}>
          <option value="720">1280×720</option>
          <option value="1080">1920×1080</option>
        </select>
        <p className="text-[11px] text-slate-500">Real-time browser recording; constant frame rate is not guaranteed.</p>
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Clips ({clips.length})</p>
        <div className="max-h-72 space-y-2 overflow-auto">
          {clips.map((c, i) => (
            <div key={c.id} className={`rounded-lg border p-2 text-xs ${c.id === selected ? 'border-blue-400/50 bg-blue-500/10' : 'border-white/10'}`}>
              <div className="mb-1 flex items-center justify-between gap-1"><span className="truncate font-bold text-slate-200">{i + 1}. {c.name}</span><span className="text-slate-500">{clipLength(c).toFixed(1)} s</span></div>
              {c.kind === 'video' ? (
                <div className="grid grid-cols-2 gap-1">
                  <label className="text-slate-400">In <input aria-label={`In point for ${c.name}`} type="number" step={0.1} min={0} value={Number(c.inPoint.toFixed(2))} disabled={busy} onChange={e => update(c.id, x => ({ ...x, ...trimClip(x, Number(e.target.value), x.outPoint) }))} className="w-full rounded bg-white/5 p-1 text-white" /></label>
                  <label className="text-slate-400">Out <input aria-label={`Out point for ${c.name}`} type="number" step={0.1} min={0} value={Number(c.outPoint.toFixed(2))} disabled={busy} onChange={e => update(c.id, x => ({ ...x, ...trimClip(x, x.inPoint, Number(e.target.value)) }))} className="w-full rounded bg-white/5 p-1 text-white" /></label>
                </div>
              ) : (
                <label className="text-slate-400">Seconds <input aria-label={`Duration for ${c.name}`} type="number" step={0.5} min={0.5} max={60} value={c.duration} disabled={busy} onChange={e => { const d = Math.max(0.5, Math.min(60, Number(e.target.value) || 3)); update(c.id, x => ({ ...x, duration: d, inPoint: 0, outPoint: d })); }} className="w-full rounded bg-white/5 p-1 text-white" /></label>
              )}
              <div className="mt-1 flex gap-1">
                <button className={btn} disabled={busy || i === 0} onClick={() => setClips(l => moveItem(l, i, i - 1))} aria-label={`Move ${c.name} earlier`}>↑</button>
                <button className={btn} disabled={busy || i === clips.length - 1} onClick={() => setClips(l => moveItem(l, i, i + 1))} aria-label={`Move ${c.name} later`}>↓</button>
                <button className={btn} disabled={busy} onClick={() => removeClip(c.id)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
        <div className="border-t border-white/10 pt-3">
          <div className="mb-2 flex items-center justify-between"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Titles</p><button className={btn} disabled={busy} onClick={() => setTitles(t => [...t, { id: newId('title'), text: 'Title', start: Math.min(time, Math.max(0, total - 1)), end: Math.min(time, Math.max(0, total - 1)) + 2.5, position: 'bottom' }])}>+ Title</button></div>
          <div className="space-y-2">
            {titles.map(o => (
              <div key={o.id} className="space-y-1 rounded-lg border border-white/10 p-2 text-xs">
                <input aria-label="Title text" disabled={busy} value={o.text} onChange={e => setTitles(ts => ts.map(x => (x.id === o.id ? { ...x, text: e.target.value } : x)))} className="w-full rounded bg-white/5 p-1 text-white" />
                <div className="grid grid-cols-3 gap-1">
                  <input aria-label="Title start" disabled={busy} type="number" step={0.1} min={0} value={o.start} onChange={e => setTitles(ts => ts.map(x => (x.id === o.id ? { ...x, start: Math.max(0, Number(e.target.value) || 0) } : x)))} className="rounded bg-white/5 p-1 text-white" />
                  <input aria-label="Title end" disabled={busy} type="number" step={0.1} min={0} value={o.end} onChange={e => setTitles(ts => ts.map(x => (x.id === o.id ? { ...x, end: Math.max(x.start + 0.1, Number(e.target.value) || 0) } : x)))} className="rounded bg-white/5 p-1 text-white" />
                  <select aria-label="Title position" disabled={busy} value={o.position} onChange={e => setTitles(ts => ts.map(x => (x.id === o.id ? { ...x, position: e.target.value as TitleOverlay['position'] } : x)))} className="rounded bg-white/5 p-1 text-white"><option value="top">Top</option><option value="center">Center</option><option value="bottom">Bottom</option></select>
                </div>
                <button className={btn} disabled={busy} onClick={() => setTitles(ts => ts.filter(x => x.id !== o.id))}>Remove</button>
              </div>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-slate-500">Single-track editor for quick cuts. Multitrack compositing, keyframes, effects and audio automation are in the full Video studio.</p>
      </aside>
    </div>
  );
}
