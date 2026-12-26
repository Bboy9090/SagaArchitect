'use client';

import { useState, use } from 'react';
import { Navigation } from '@/components/layout/Navigation';
import { Header } from '@/components/layout/Header';
import { TimelineEventItem } from '@/components/timeline/TimelineEvent';
import { TimelineForm } from '@/components/timeline/TimelineForm';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import type { TimelineEvent } from '@/lib/types';
import { useCanonSection } from '@/lib/use-canon-section';
import { LoadErrorBanner } from '@/components/ui/LoadErrorBanner';
import { GenerationErrorBanner, generationErrorMessage } from '@/components/ui/GenerationErrorBanner';
import { requestGeneration, pickArray } from '@/lib/generation-client';
import { mergeEdit } from '@/lib/merge-edit';

interface TimelinePageProps {
  params: Promise<{ id: string }>;
}

export default function TimelinePage({ params }: TimelinePageProps) {
  const { id } = use(params);
  // Local projects: this browser. Cloud projects: the cloud database.
  const { items: events, loading, loadError, actionError, add, update, remove, addGenerated, generationContext } = useCanonSection(id, 'timeline');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<TimelineEvent | null>(null);

  const handleDelete = (eventId: string) => { void remove(eventId); };

  const handleSave = async (data: Omit<TimelineEvent, 'id'>) => {
    if (await add({ ...data, id: crypto.randomUUID() })) setShowForm(false);
  };

  // Edit in place: form output is merged over the original so fields the form does not show are kept.
  const handleEditSave = async (data: Omit<TimelineEvent, 'id'>) => {
    if (!editing) return;
    if (await update(mergeEdit(editing, data))) setEditing(null);
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setGenError('');
    try {
      const generated = await requestGeneration(
        '/api/generate/timeline',
        await generationContext(),
        pickArray<Omit<TimelineEvent, 'id' | 'universe_id'>>('events'),
        'timeline events',
      );
      await addGenerated(generated.map(e => ({ ...e, id: crypto.randomUUID(), universe_id: id })));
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

  if (loadError) return (
    <Navigation>
      <LoadErrorBanner message={loadError} />
    </Navigation>
  );

  return (
    <Navigation>
      <Header
        title="Timeline Engine"
        subtitle={`${events.length} historical event${events.length !== 1 ? 's' : ''}`}
        actions={(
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
      {actionError && <LoadErrorBanner message={actionError} note="Nothing was changed." />}
      <GenerationErrorBanner message={genError} onDismiss={() => setGenError('')} />

      <div className="px-6 py-6 max-w-3xl">
        {events.length === 0 ? (
          <div className="text-center py-20">
            <div className="text-5xl mb-4">⏳</div>
            <h3 className="text-xl font-bold text-white mb-2">No Timeline Events Yet</h3>
            <p className="text-gray-500 mb-6">History is written by those who survive. Start writing yours.</p>
            <div className="flex items-center justify-center gap-3">
              <Button variant="gold" onClick={() => setShowForm(true)}>+ Add Event</Button>
              <Button variant="secondary" loading={generating} onClick={handleGenerate}>✨ Generate with AI</Button>
            </div>
          </div>
        ) : (
          <div className="relative">
            {events.map((event, idx) => (
              <TimelineEventItem
                key={event.id}
                event={event}
                index={idx}
                onDelete={handleDelete}
                onEdit={setEditing}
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

      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Edit Timeline Event" size="lg">
        {editing && (
          <TimelineForm
            key={editing.id}
            universeId={id}
            initial={editing}
            onSave={handleEditSave}
            onCancel={() => setEditing(null)}
          />
        )}
      </Modal>
    </Navigation>
  );
}
