'use client';

/**
 * One canon section (factions, locations, timeline, arcs, lore) for a project, stored either in
 * this browser (local projects) or in the cloud database (cloud projects). Loads, adds, deletes
 * and appends generated entries in the right store and reports failures instead of hiding them.
 */
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  getArcs, getCharacters, getFactions, getLocations, getLoreRules, getTimeline, getUniverseById,
  saveArc, saveArcs, saveFaction, saveFactions, saveLocation, saveLocations, saveLoreRule, saveLoreRules,
  saveTimelineEvent, saveTimelineEvents, deleteArc, deleteFaction, deleteLocation, deleteLoreRule, deleteTimelineEvent,
} from './storage';
import { resolveCanonAccess } from './canon-access';
import { dbDeleteCanonEntry, dbGetCanon, dbGetProject, dbSaveCanonEntries, dbSaveCanonEntry, type CanonEntryTypes, type CanonSection } from './db-client';
import type { ProjectCanon } from './canon-db-mapping';
import type { Universe } from './types';

interface LocalStore<T> {
  get: (projectId: string) => T[];
  saveOne: (entry: T) => void;
  saveAll: (projectId: string, entries: T[]) => void;
  deleteOne: (projectId: string, entryId: string) => void;
  fromCanon: (canon: ProjectCanon) => T[];
}

const STORES: { [K in CanonSection]: LocalStore<CanonEntryTypes[K]> } = {
  factions: { get: getFactions, saveOne: saveFaction, saveAll: saveFactions, deleteOne: deleteFaction, fromCanon: c => c.factions },
  locations: { get: getLocations, saveOne: saveLocation, saveAll: saveLocations, deleteOne: deleteLocation, fromCanon: c => c.locations },
  timeline: { get: getTimeline, saveOne: saveTimelineEvent, saveAll: saveTimelineEvents, deleteOne: deleteTimelineEvent, fromCanon: c => c.timeline },
  arcs: { get: getArcs, saveOne: saveArc, saveAll: saveArcs, deleteOne: deleteArc, fromCanon: c => c.story_arcs },
  lore: { get: getLoreRules, saveOne: saveLoreRule, saveAll: saveLoreRules, deleteOne: deleteLoreRule, fromCanon: c => c.lore_rules },
};

/** This browser's full canon for a local project. */
export function localProjectCanon(projectId: string): ProjectCanon {
  return {
    characters: getCharacters(projectId), factions: getFactions(projectId), locations: getLocations(projectId),
    timeline: getTimeline(projectId), story_arcs: getArcs(projectId), lore_rules: getLoreRules(projectId),
  };
}

const message = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

export function useCanonSection<K extends CanonSection>(projectId: string, section: K) {
  type T = CanonEntryTypes[K];
  const store = STORES[section] as LocalStore<T>;
  const router = useRouter();
  const [items, setItems] = useState<T[]>([]);
  const [canon, setCanon] = useState<ProjectCanon | null>(null);
  const [loading, setLoading] = useState(true);
  const [cloud, setCloud] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    const timer = setTimeout(async () => {
      const access = await resolveCanonAccess(projectId);
      if (access.kind === 'missing') { router.push('/dashboard'); return; }
      if (access.kind === 'error') { setLoadError(access.message); setLoading(false); return; }
      const loaded = access.kind === 'cloud' ? access.canon : localProjectCanon(projectId);
      setCloud(access.kind === 'cloud');
      setCanon(loaded);
      setItems(store.fromCanon(loaded));
      setLoading(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [projectId, router, store]);

  /** Add one entry. Returns false (and sets actionError) when it could not be saved. */
  const add = useCallback(async (entry: T): Promise<boolean> => {
    setActionError('');
    try {
      if (cloud) {
        const saved = await dbSaveCanonEntry(projectId, section, entry);
        setItems(prev => [...prev, saved as T]);
      } else {
        store.saveOne(entry);
        setItems(prev => [...prev, entry]);
      }
      return true;
    } catch (err) {
      setActionError(message(err, `Could not save the ${section} entry`));
      return false;
    }
  }, [cloud, projectId, section, store]);

  /**
   * Replace an existing entry (same id). Callers merge form output over the original so fields
   * the form does not show are kept. Returns false (and sets actionError) when it was not saved.
   */
  const update = useCallback(async (entry: T): Promise<boolean> => {
    setActionError('');
    const entryId = (entry as { id: string }).id;
    try {
      const stored = cloud ? ((await dbSaveCanonEntry(projectId, section, entry)) as T) : entry;
      if (!cloud) store.saveOne(entry);
      setItems(prev => prev.map(e => ((e as { id: string }).id === entryId ? stored : e)));
      return true;
    } catch (err) {
      setActionError(message(err, `Could not save the ${section} entry`));
      return false;
    }
  }, [cloud, projectId, section, store]);

  const remove = useCallback(async (entryId: string) => {
    setActionError('');
    try {
      if (cloud) await dbDeleteCanonEntry(projectId, section, entryId);
      else store.deleteOne(projectId, entryId);
      setItems(prev => prev.filter(e => (e as { id: string }).id !== entryId));
    } catch (err) {
      setActionError(message(err, `Could not delete the ${section} entry`));
    }
  }, [cloud, projectId, section, store]);

  /**
   * Append generated entries after the existing ones. On a partial cloud save the saved entries are
   * shown and the error is rethrown so the caller reports it.
   */
  const addGenerated = useCallback(async (entries: T[]) => {
    if (cloud) {
      try {
        const saved = await dbSaveCanonEntries(projectId, section, entries);
        setItems(prev => [...prev, ...(saved as T[])]);
      } catch (err) {
        const saved = (err as { saved?: T[] }).saved ?? [];
        if (saved.length) setItems(prev => [...prev, ...saved]);
        throw err;
      }
    } else {
      store.saveAll(projectId, [...store.get(projectId), ...entries]);
      setItems(prev => [...prev, ...entries]);
    }
  }, [cloud, projectId, section, store]);

  /** Project + full canon to send as AI generation context, from the store the project lives in. */
  const generationContext = useCallback(async (): Promise<{ universe: Universe | undefined } & ProjectCanon> => {
    if (cloud) return { universe: await dbGetProject(projectId), ...(await dbGetCanon(projectId)) };
    return { universe: getUniverseById(projectId), ...localProjectCanon(projectId) };
  }, [cloud, projectId]);

  return { items, canon, loading, cloud, loadError, actionError, setActionError, add, update, remove, addGenerated, generationContext };
}
