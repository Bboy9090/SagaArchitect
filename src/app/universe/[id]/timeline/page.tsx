'use client';

import { useState, useEffect, use } from 'react';
import { useRouter } from 'next/navigation';
import { Navigation } from '@/components/layout/Navigation';
import { Header } from '@/components/layout/Header';
import { TimelineEventItem } from '@/components/timeline/TimelineEvent';
import { TimelineForm } from '@/components/timeline/TimelineForm';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import { getTimeline, saveTimelineEvent, deleteTimelineEvent, saveTimelineEvents, getUniverseById } from '@/lib/storage';
import type { TimelineEvent } from '@/lib/types';
import { resolveCanonAccess } from '@/lib/canon-access';
import { CloudReadOnlyNotice } from '@/components/ui/CloudReadOnlyNotice';
import { LoadErrorBanner } from '@/components/ui/LoadErrorBanner';
import { GenerationErrorBanner, generationErrorMessage } from '@/components/ui/GenerationErrorBanner';
import { requestGeneration, pickArray, appendGenerated } from '@/lib/generation-client';

interface TimelinePageProps {
  params: Promise<{ id: string }>;
}

export default function TimelinePage({ params }: TimelinePageProps) {
  const { id } = use(params);
  const router = useRouter();
  const [cloudError, setCloudError] = useState('');
  // Cloud projects: sections are shown read-only from the cloud canon.
  const [readOnly, setReadOnly] = useState(false);
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    const timer = setTimeout(async () => {
      const access = await resolveCanonAccess(id);
      if (access.kind === 'missing') { router.push('/dashboard'); return; }
      if (access.kind === 'error') { setCloudError(access.message); setLoading(false); return; }
      if (access.kind === 'cloud') { setReadOnly(true); setEvents(access.canon.timeline); setLoading(false); return; }
      setEvents(getTimeline(id));
      setLoading(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [id, router]);

  const handleDelete = (eventId: string) => {
    deleteTimelineEvent(id, eventId);
    setEvents(prev => prev.filter(e => e.id !== eventId));
  };

  const handleSave = (data: Omit<TimelineEvent, 'id'>) => {
    const event: TimelineEvent = { ...data, id: crypto.randomUUID() };
    saveTimelineEvent(event);
    setEvents(prev => [...prev, event]);
    setShowForm(false);
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setGenError('');
    try {
      const universe = getUniverseById(id);
      const generated = await requestGeneration(
        '/api/generate/timeline',
        { universe },
        pickArray<Omit<TimelineEvent, 'id' | 'universe_id'>>('events'),
        'timeline events',
      );
      const newEvents: TimelineEvent[] = generated.map(e => ({ ...e, id: crypto.randomUUID(), universe_id: id }));
      saveTimelineEvents(id, appendGenerated(getTimeline(id), newEvents));
      setEvents(prev => appendGenerated(prev, newEvents));
    } catch (err) {
      setGenError(generationErrorMessage(err));
    } finally {
      setGenerating(false);
    }
  };

  if (loading) return (
    <Navigation>
      <div className="flex items-center justify-center h-64">
        <Spinner text="Loading timeline..." />
      </div>
    </Navigation>
  );

  if (cloudError) return (
    <Navigation>
      <LoadErrorBanner message={cloudError} />
    </Navigation>
  );

  return (
    <Navigation>
      <Header
        title="Timeline Engine"
        subtitle={`${events.length} historical event${events.length !== 1 ? 's' : ''}`}
        actions={readOnly ? undefined : (
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" loading={generating} onClick={handleGenerate}>
              ✨ Generate Timeline
            </Button>
            <Button variant="gold" size="sm" onClick={() => setShowForm(true)}>
              + Add Event
            </Button>
          </div>
        )}
      />
      {readOnly && <CloudReadOnlyNotice section="Timeline events" />}
      <GenerationErrorBanner message={genError} onDismiss={() => setGenError('')} />

      <div className="px-6 py-6 max-w-3xl">
        {events.length === 0 ? (
          <div className="text-center py-20">
            <div className="text-5xl mb-4">⏳</div>
            <h3 className="text-xl font-bold text-white mb-2">No Timeline Events Yet</h3>
            <p className="text-gray-500 mb-6">History is written by those who survive. Start writing yours.</p>
            {!readOnly && <div className="flex items-center justify-center gap-3">
              <Button variant="gold" onClick={() => setShowForm(true)}>+ Add Event</Button>
              <Button variant="secondary" loading={generating} onClick={handleGenerate}>✨ Generate with AI</Button>
            </div>}
          </div>
        ) : (
          <div className="relative">
            {events.map((event, idx) => (
              <TimelineEventItem
                key={event.id}
                event={event}
                index={idx}
                onDelete={readOnly ? undefined : handleDelete}
              />
            ))}
          </div>
        )}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="Add Timeline Event" size="lg">
        <TimelineForm
          universeId={id}
          onSave={handleSave}
          onCancel={() => setShowForm(false)}
        />
      </Modal>
    </Navigation>
  );
}
