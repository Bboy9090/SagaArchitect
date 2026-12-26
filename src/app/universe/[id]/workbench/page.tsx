'use client';

import Link from 'next/link';
// Shipped OFL fonts used by the Workbench canvas (see src/lib/workbench/fonts.ts).
import '@fontsource/bangers/400.css';
import '@fontsource/comic-neue/400.css';
import '@fontsource/comic-neue/700.css';
import '@fontsource/comic-neue/400-italic.css';
import '@fontsource/comic-neue/700-italic.css';
import { use, useEffect, useState } from 'react';
import { Navigation } from '@/components/layout/Navigation';
import { Header } from '@/components/layout/Header';
import { Spinner } from '@/components/ui/Spinner';
import { getArcs, getCharacters, getFactions, getLocations, getLoreRules, getTimeline, getUniverseById } from '@/lib/storage';
import type { CanonBlockInput } from '@/lib/lore-engine';
import { isDbMode } from '@/lib/storage-mode';
import { dbGetCanon, dbGetProject } from '@/lib/db-client';
import type { Universe } from '@/lib/types';
import { PictureEditor } from '@/components/workbench/PictureEditor';
import { MotionPanel, type RenderedClip } from '@/components/workbench/MotionPanel';
import { VideoPanel } from '@/components/workbench/VideoPanel';
import type { MotionSource } from '@/components/workbench/model';

type Tab = 'picture' | 'motion' | 'video';

export default function CreatorWorkbenchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [project, setProject] = useState<Universe | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('picture');
  const [motionSource, setMotionSource] = useState<MotionSource | null>(null);
  const [videoIncoming, setVideoIncoming] = useState<RenderedClip | null>(null);
  const [canon, setCanon] = useState<CanonBlockInput | null>(null);
  const [canonNote, setCanonNote] = useState('');
  const [canonError, setCanonError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const db = isDbMode();
        const next = db ? await dbGetProject(id) : getUniverseById(id) || null;
        if (cancelled) return;
        setProject(next);
        if (next) {
          // Real canon only: the full bible from the cloud database or this browser's local store.
          if (db) {
            try {
              const cloud = await dbGetCanon(id);
              if (cancelled) return;
              setCanon({ universe: next, ...cloud });
              setCanonNote('from cloud');
            } catch (err) {
              if (cancelled) return;
              setCanon({ universe: next });
              setCanonNote('');
              setCanonError(`Cloud canon could not be loaded: ${(err as Error).message}`);
            }
          } else {
            setCanon({ universe: next, characters: getCharacters(id), factions: getFactions(id), locations: getLocations(id), timeline: getTimeline(id), lore_rules: getLoreRules(id), story_arcs: getArcs(id) });
            setCanonNote('');
          }
        }
      } catch {
        if (!cancelled) setProject(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  if (loading) {
    return <Navigation><div className="flex min-h-[50vh] items-center justify-center"><Spinner text="Opening Creator Workbench..." /></div></Navigation>;
  }
  if (!project) {
    return (
      <Navigation>
        <div className="mx-auto max-w-3xl px-6 py-16 text-center">
          <h1 className="text-2xl font-black text-white">Production not found</h1>
          <Link href="/dashboard" className="mt-5 inline-flex text-sm font-bold text-blue-300 hover:text-blue-200">Return to Studio Home</Link>
        </div>
      </Navigation>
    );
  }

  const tabBtn = (t: Tab, text: string) => (
    <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-xl px-4 py-2 text-sm font-black ${tab === t ? 'bg-blue-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}>{text}</button>
  );

  return (
    <Navigation>
      <Header
        title="Creator Workbench"
        subtitle={`Picture, comic, lettering, stickers, cards, motion comic and video — one place for ${project.name}`}
        actions={<Link href={`/universe/${id}/studio`} className="text-xs font-bold text-blue-300 hover:text-blue-200">All studios →</Link>}
      />
      <div className="mx-auto max-w-[1600px] px-4 py-5">
        <div className="mb-4 flex flex-wrap items-center gap-2" role="tablist" aria-label="Workbench mode">
          {tabBtn('picture', 'Picture · Comic · Cards')}
          {tabBtn('motion', 'Motion Comic')}
          {tabBtn('video', 'Video')}
          <span className="ml-auto text-[11px] text-slate-500">Everything runs in this browser. Deeper tools: <Link className="text-blue-300" href={`/universe/${id}/image`}>Image</Link> · <Link className="text-blue-300" href={`/universe/${id}/comic`}>Comic</Link> · <Link className="text-blue-300" href={`/universe/${id}/motion`}>Motion</Link> · <Link className="text-blue-300" href={`/universe/${id}/video`}>Video</Link></span>
        </div>
        {/* Keep all three mounted so work isn't lost when switching tabs. */}
        <div hidden={tab !== 'picture'}>
          <PictureEditor projectId={id} canon={canon} canonNote={canonNote} canonError={canonError} onSendToMotion={src => { setMotionSource(src); setTab('motion'); }} />
        </div>
        <div hidden={tab !== 'motion'}>
          <MotionPanel active={tab === 'motion'} source={motionSource} onSendToVideo={clip => { setVideoIncoming(clip); setTab('video'); }} />
        </div>
        <div hidden={tab !== 'video'}>
          <VideoPanel active={tab === 'video'} incoming={videoIncoming} />
        </div>
      </div>
    </Navigation>
  );
}
