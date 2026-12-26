/**
 * The bundled demo (Ashen Veil) rewritten for a cloud project: every entry gets a fresh id the
 * database accepts, and ids that point at other demo entries (character faction, relationships)
 * are remapped. Name references are kept as written. Pure: data comes from `source`, ids from `newId`.
 */
import type { Character, Faction, Location, LoreRule, StoryArc, TimelineEvent, Universe } from './types';

export interface CloudDemo {
  project: Omit<Universe, 'id'>;
  factions: Faction[];
  characters: Character[];
  locations: Location[];
  timeline: TimelineEvent[];
  arcs: StoryArc[];
  lore: LoreRule[];
}

export interface DemoSource {
  universe: Universe;
  factions: Faction[];
  characters: Character[];
  locations: Location[];
  timeline: TimelineEvent[];
  arcs: StoryArc[];
  lore: LoreRule[];
}

export function cloudDemoCopy(source: DemoSource, projectId: string, newId: () => string): CloudDemo {
  const { id: _demoId, ...project } = source.universe;
  void _demoId;
  const ids = new Map<string, string>();
  const fresh = (oldId: string) => { const id = newId(); ids.set(oldId, id); return id; };
  const reassign = <T extends { id: string; universe_id: string }>(list: T[]) =>
    list.map(e => ({ ...e, id: fresh(e.id), universe_id: projectId }));

  const factions = reassign(source.factions);
  const characters = reassign(source.characters);
  const remap = (id: string | undefined) => (id ? ids.get(id) ?? id : id);
  for (const c of characters) {
    c.faction_id = remap(c.faction_id);
    c.relationships = (c.relationships ?? []).map(r => ({ ...r, character_id: remap(r.character_id) ?? r.character_id }));
  }
  return {
    project,
    factions,
    characters,
    locations: reassign(source.locations),
    timeline: reassign(source.timeline),
    arcs: reassign(source.arcs),
    lore: reassign(source.lore),
  };
}
