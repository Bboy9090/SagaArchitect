'use client';

import { useState, useEffect, use, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Navigation } from '@/components/layout/Navigation';
import { Header } from '@/components/layout/Header';
import { CharacterCard } from '@/components/character/CharacterCard';
import { CharacterForm } from '@/components/character/CharacterForm';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import { getCharacters, saveCharacter, deleteCharacter, saveCharacters, getUniverseById, getFactions, getLocations, getTimeline, getLoreRules, getArcs } from '@/lib/storage';
import type { Character } from '@/lib/types';

// Storage mode helper & client
import { isDbMode } from '@/lib/storage-mode';
import { dbGetCanon, dbGetCharacters, dbGetProject, dbSaveCharacter, dbDeleteCharacter } from '@/lib/db-client';
import { LoadErrorBanner, loadErrorMessage } from '@/components/ui/LoadErrorBanner';
import { GenerationErrorBanner, generationErrorMessage } from '@/components/ui/GenerationErrorBanner';
import { requestGeneration, pickArray, appendGenerated } from '@/lib/generation-client';
import { mergeEdit } from '@/lib/merge-edit';

interface CharactersPageProps {
  params: Promise<{ id: string }>;
}

export default function CharactersPage({ params }: CharactersPageProps) {
  const { id } = use(params);
  const [loadError, setLoadError] = useState('');
  const [genError, setGenError] = useState('');
  const [actionError, setActionError] = useState('');
  const [editing, setEditing] = useState<Character | null>(null);
  const router = useRouter();
  const [characters, setCharacters] = useState<Character[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const fetchCharacters = useCallback(async () => {
    try {
      if (isDbMode()) {
        setCharacters(await dbGetCharacters(id));
        setLoadError('');
      } else {
        setCharacters(getCharacters(id));
      }
    } catch (err) {
      setLoadError(loadErrorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      // Cloud projects live in the database, not this browser's local store.
      let u = null;
      try { u = isDbMode() ? await dbGetProject(id) : getUniverseById(id) || null; }
      catch (err) { setLoadError(loadErrorMessage(err)); setLoading(false); return; }
      if (!u) { router.push('/dashboard'); return; }
      await fetchCharacters();
      setLoading(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [id, router, fetchCharacters]);

  const handleDelete = async (charId: string) => {
    try {
      if (isDbMode()) {
        await dbDeleteCharacter(charId);
      } else {
        deleteCharacter(id, charId);
      }
      setCharacters(prev => prev.filter(c => c.id !== charId));
    } catch (err) {
      setActionError(loadErrorMessage(err));
    }
  };

  const handleSave = async (data: Omit<Character, 'id'>) => {
    const character: Character = { ...data, id: crypto.randomUUID() };
    try {
      if (isDbMode()) {
        await dbSaveCharacter(id, character);
      } else {
        saveCharacter(character);
      }
      setCharacters(prev => [...prev, character]);
      setShowForm(false);
    } catch (err) {
      setActionError(loadErrorMessage(err));
    }
  };

  // Edit in place: form output is merged over the original so fields the form does not show
  // (relationships, appearance, speech style, faction) are kept.
  const handleEditSave = async (data: Omit<Character, 'id'>) => {
    if (!editing) return;
    const updated: Character = mergeEdit(editing, data);
    setActionError('');
    try {
      if (isDbMode()) await dbSaveCharacter(id, updated);
      else saveCharacter(updated);
      setCharacters(prev => prev.map(c => (c.id === updated.id ? updated : c)));
      setEditing(null);
    } catch (err) {
      setActionError(loadErrorMessage(err));
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setGenError('');
    try {
      // Cloud projects: the project and its canon come from the database, not this browser.
      const cloud = isDbMode();
      const universe = cloud ? await dbGetProject(id) : getUniverseById(id);
      const canon = cloud
        ? await dbGetCanon(id)
        : { characters, factions: getFactions(id), locations: getLocations(id), timeline: getTimeline(id), lore_rules: getLoreRules(id), story_arcs: getArcs(id) };
      const generated = await requestGeneration(
        '/api/generate/characters',
        { universe, ...canon },
        pickArray<Omit<Character, 'id' | 'universe_id'>>('characters'),
        'characters',
      );
      const newChars: Character[] = generated.map(c => ({ ...c, id: crypto.randomUUID(), universe_id: id }));
      if (isDbMode()) {
        const saved: Character[] = [];
        for (const char of newChars) {
          try {
            await dbSaveCharacter(id, char);
          } catch (err) {
            setCharacters(prev => appendGenerated(prev, saved));
            throw new Error(`Saved ${saved.length} of ${newChars.length} generated characters; saving the rest failed: ${loadErrorMessage(err)}`);
          }
          saved.push(char);
        }
      } else {
        saveCharacters(id, appendGenerated(getCharacters(id), newChars));
      }
      setCharacters(prev => appendGenerated(prev, newChars));
    } catch (err) {
      setGenError(generationErrorMessage(err));
    } finally {
      setGenerating(false);
    }
  };

  if (loading) return (
    <Navigation>
      <div className="flex items-center justify-center h-64">
        <Spinner text="Loading characters..." />
      </div>
    </Navigation>
  );

  return (
    <Navigation>
      <Header
        title="Character Engine"
        subtitle={`${characters.length} character${characters.length !== 1 ? 's' : ''} in this universe`}
        actions={
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" loading={generating} onClick={handleGenerate}>
              ✨ Generate Characters
            </Button>
            <Button variant="gold" size="sm" onClick={() => setShowForm(true)}>
              + Add Character
            </Button>
          </div>
        }
      />
      {loadError && <LoadErrorBanner message={loadError} />}
      {actionError && <LoadErrorBanner message={actionError} note="Nothing was changed." />}
      <GenerationErrorBanner message={genError} onDismiss={() => setGenError('')} />

      <div className="px-6 py-6">
        {characters.length === 0 ? (
          <div className="text-center py-20">
            <div className="text-5xl mb-4">👤</div>
            <h3 className="text-xl font-bold text-white mb-2">No Characters Yet</h3>
            <p className="text-gray-500 mb-6">Every story needs heroes, villains, and everyone in between.</p>
            <div className="flex items-center justify-center gap-3">
              <Button variant="gold" onClick={() => setShowForm(true)}>+ Add Manually</Button>
              <Button variant="secondary" loading={generating} onClick={handleGenerate}>✨ Generate with AI</Button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {characters.map(char => (
              <CharacterCard key={char.id} character={char} onDelete={handleDelete} onEdit={setEditing} />
            ))}
          </div>
        )}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="Add Character" size="lg">
        <CharacterForm
          universeId={id}
          onSave={handleSave}
          onCancel={() => setShowForm(false)}
        />
      </Modal>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Edit Character" size="lg">
        {editing && (
          <CharacterForm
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
