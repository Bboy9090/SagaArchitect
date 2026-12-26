'use client';

import { useState, use } from 'react';
import { Navigation } from '@/components/layout/Navigation';
import { Header } from '@/components/layout/Header';
import { LocationCard } from '@/components/location/LocationCard';
import { LocationForm } from '@/components/location/LocationForm';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import type { Location } from '@/lib/types';
import { useCanonSection } from '@/lib/use-canon-section';
import { LoadErrorBanner } from '@/components/ui/LoadErrorBanner';
import { GenerationErrorBanner, generationErrorMessage } from '@/components/ui/GenerationErrorBanner';
import { requestGeneration, pickArray } from '@/lib/generation-client';
import { mergeEdit } from '@/lib/merge-edit';

interface LocationsPageProps {
  params: Promise<{ id: string }>;
}

export default function LocationsPage({ params }: LocationsPageProps) {
  const { id } = use(params);
  // Local projects: this browser. Cloud projects: the cloud database.
  const { items: locations, loading, loadError, actionError, add, update, remove, addGenerated, generationContext } = useCanonSection(id, 'locations');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Location | null>(null);

  const handleDelete = (locationId: string) => { void remove(locationId); };

  const handleSave = async (data: Omit<Location, 'id'>) => {
    if (await add({ ...data, id: crypto.randomUUID() })) setShowForm(false);
  };

  // Edit in place: form output is merged over the original so nothing the form does not show is lost.
  const handleEditSave = async (data: Omit<Location, 'id'>) => {
    if (!editing) return;
    if (await update(mergeEdit(editing, data))) setEditing(null);
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setGenError('');
    try {
      const generated = await requestGeneration(
        '/api/generate/locations',
        await generationContext(),
        pickArray<Omit<Location, 'id' | 'universe_id'>>('locations'),
        'locations',
      );
      await addGenerated(generated.map(l => ({ ...l, id: crypto.randomUUID(), universe_id: id })));
    } catch (err) {
      setGenError(generationErrorMessage(err));
    } finally {
      setGenerating(false);
    }
  };

  if (loading) return (
    <Navigation>
      <div className="flex items-center justify-center h-64">
        <Spinner text="Loading locations..." />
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
        title="Locations"
        subtitle={`${locations.length} location${locations.length !== 1 ? 's' : ''} in this world`}
        actions={(
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" loading={generating} onClick={handleGenerate}>
              ✨ Generate Locations
            </Button>
            <Button variant="gold" size="sm" onClick={() => setShowForm(true)}>
              + Add Location
            </Button>
          </div>
        )}
      />
      {actionError && <LoadErrorBanner message={actionError} note="Nothing was changed." />}
      <GenerationErrorBanner message={genError} onDismiss={() => setGenError('')} />

      <div className="px-6 py-6">
        {locations.length === 0 ? (
          <div className="text-center py-20">
            <div className="text-5xl mb-4">📍</div>
            <h3 className="text-xl font-bold text-white mb-2">No Locations Yet</h3>
            <p className="text-gray-500 mb-6">Where does your story happen?</p>
            <div className="flex items-center justify-center gap-3">
              <Button variant="gold" onClick={() => setShowForm(true)}>+ Add Manually</Button>
              <Button variant="secondary" loading={generating} onClick={handleGenerate}>✨ Generate with AI</Button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {locations.map(location => (
              <LocationCard key={location.id} location={location} onDelete={handleDelete} onEdit={setEditing} />
            ))}
          </div>
        )}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="Add Location" size="lg">
        <LocationForm universeId={id} onSave={handleSave} onCancel={() => setShowForm(false)} />
      </Modal>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Edit Location" size="lg">
        {editing && (
          <LocationForm key={editing.id} universeId={id} initial={editing} onSave={handleEditSave} onCancel={() => setEditing(null)} />
        )}
      </Modal>
    </Navigation>
  );
}
