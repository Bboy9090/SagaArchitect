'use client';

import { useState, use } from 'react';
import { Navigation } from '@/components/layout/Navigation';
import { Header } from '@/components/layout/Header';
import { FactionCard } from '@/components/faction/FactionCard';
import { FactionForm } from '@/components/faction/FactionForm';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import type { Faction } from '@/lib/types';
import { useCanonSection } from '@/lib/use-canon-section';
import { LoadErrorBanner } from '@/components/ui/LoadErrorBanner';
import { GenerationErrorBanner, generationErrorMessage } from '@/components/ui/GenerationErrorBanner';
import { requestGeneration, pickArray } from '@/lib/generation-client';
import { mergeEdit } from '@/lib/merge-edit';

interface FactionsPageProps {
  params: Promise<{ id: string }>;
}

export default function FactionsPage({ params }: FactionsPageProps) {
  const { id } = use(params);
  // Local projects: this browser. Cloud projects: the cloud database.
  const { items: factions, loading, loadError, actionError, add, update, remove, addGenerated, generationContext } = useCanonSection(id, 'factions');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Faction | null>(null);

  const handleDelete = (factionId: string) => { void remove(factionId); };

  const handleSave = async (data: Omit<Faction, 'id'>) => {
    if (await add({ ...data, id: crypto.randomUUID() })) setShowForm(false);
  };

  // Edit in place: form output is merged over the original so fields the form does not show are kept.
  const handleEditSave = async (data: Omit<Faction, 'id'>) => {
    if (!editing) return;
    if (await update(mergeEdit(editing, data))) setEditing(null);
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setGenError('');
    try {
      const generated = await requestGeneration(
        '/api/generate/factions',
        await generationContext(),
        pickArray<Omit<Faction, 'id' | 'universe_id'>>('factions'),
        'factions',
      );
      await addGenerated(generated.map(f => ({ ...f, id: crypto.randomUUID(), universe_id: id })));
    } catch (err) {
      setGenError(generationErrorMessage(err));
    } finally {
      setGenerating(false);
    }
  };

  if (loading) return (
    <Navigation>
      <div className="flex items-center justify-center h-64">
        <Spinner text="Loading factions..." />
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
        title="Faction Builder"
        subtitle={`${factions.length} faction${factions.length !== 1 ? 's' : ''} shaping this world`}
        actions={(
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" loading={generating} onClick={handleGenerate}>
              ✨ Generate Factions
            </Button>
            <Button variant="gold" size="sm" onClick={() => setShowForm(true)}>
              + Add Faction
            </Button>
          </div>
        )}
      />
      {actionError && <LoadErrorBanner message={actionError} note="Nothing was changed." />}
      <GenerationErrorBanner message={genError} onDismiss={() => setGenError('')} />

      <div className="px-6 py-6">
        {factions.length === 0 ? (
          <div className="text-center py-20">
            <div className="text-5xl mb-4">🏛️</div>
            <h3 className="text-xl font-bold text-white mb-2">No Factions Yet</h3>
            <p className="text-gray-500 mb-6">Power vacuums invite factions. Who will rise to fill them?</p>
            <div className="flex items-center justify-center gap-3">
              <Button variant="gold" onClick={() => setShowForm(true)}>+ Add Manually</Button>
              <Button variant="secondary" loading={generating} onClick={handleGenerate}>✨ Generate with AI</Button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {factions.map(faction => (
              <FactionCard key={faction.id} faction={faction} onDelete={handleDelete} onEdit={setEditing} />
            ))}
          </div>
        )}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="Add Faction" size="lg">
        <FactionForm
          universeId={id}
          onSave={handleSave}
          onCancel={() => setShowForm(false)}
        />
      </Modal>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Edit Faction" size="lg">
        {editing && (
          <FactionForm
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
