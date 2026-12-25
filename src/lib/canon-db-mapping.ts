/**
 * Map project canon rows (Drizzle camelCase) to the app's canon types (snake_case).
 * Pure: no I/O. Missing optional text becomes '' (empty, never invented); arrays default to [].
 */
import type { characters, factions, locations, loreRules, storyArcs, timelineEvents } from '../db/schema';
import type { ArcType, CanonStatus, Character, CharacterStatus, Faction, Location, LoreRule, StoryArc, TimelineEvent } from './types';

type Row<T extends { $inferSelect: unknown }> = T['$inferSelect'];
const t = (v: string | null | undefined) => v ?? '';
const canon = (v: string | null | undefined) => (v || 'draft') as CanonStatus;

export function mapFaction(r: Row<typeof factions>): Faction {
  return { id: r.id, universe_id: r.projectId, name: r.name, type: t(r.type), ideology: t(r.ideology), leader: t(r.leader), resources: t(r.resources), allies: r.allies ?? [], enemies: r.enemies ?? [], territory: t(r.territory), internal_conflict: t(r.internalConflict), objective: t(r.objective), symbol: r.symbol ?? undefined, canon_status: canon(r.canonStatus) };
}

export function mapCharacter(r: Row<typeof characters>): Character {
  return { id: r.id, universe_id: r.projectId, faction_id: r.factionId ?? undefined, name: r.name, title: t(r.title), role: t(r.role), motivations: t(r.motivations), fears: t(r.fears), powers: t(r.powers), weaknesses: t(r.weaknesses), relationships: Array.isArray(r.relationships) ? (r.relationships as Character['relationships']) : [], arc_potential: t(r.arcPotential), status: (r.status || 'alive') as CharacterStatus, canon_status: canon(r.canonStatus), appearance: t(r.appearance), speech_style: t(r.speechStyle) };
}

export function mapLocation(r: Row<typeof locations>): Location {
  return { id: r.id, universe_id: r.projectId, name: r.name, type: t(r.type), region: t(r.region), description: t(r.description), strategic_value: t(r.strategicValue), mythic_importance: t(r.mythicImportance), canon_status: canon(r.canonStatus) };
}

export function mapTimelineEvent(r: Row<typeof timelineEvents>): TimelineEvent {
  return { id: r.id, universe_id: r.projectId, title: r.title, era_marker: t(r.eraMarker), summary: t(r.summary), affected_characters: r.affectedCharacters ?? [], affected_factions: r.affectedFactions ?? [], affected_locations: r.affectedLocations ?? [], consequences: t(r.consequences), hidden_truths: r.hiddenTruths ?? undefined, canon_status: canon(r.canonStatus) };
}

export function mapStoryArc(r: Row<typeof storyArcs>): StoryArc {
  return { id: r.id, universe_id: r.projectId, title: r.title, type: r.type as ArcType, summary: t(r.summary), start_point: t(r.startPoint), end_point: t(r.endPoint), involved_characters: r.involvedCharacters ?? [], involved_factions: r.involvedFactions ?? [], themes: r.themes ?? [], turning_points: r.turningPoints ?? [], canon_status: canon(r.canonStatus) };
}

export function mapLoreRule(r: Row<typeof loreRules>): LoreRule {
  return { id: r.id, universe_id: r.projectId, category: t(r.category), title: r.title, description: t(r.description), applies_to: r.appliesTo ?? [], canon_status: canon(r.canonStatus) };
}

export interface ProjectCanon {
  characters: Character[];
  factions: Faction[];
  locations: Location[];
  timeline: TimelineEvent[];
  story_arcs: StoryArc[];
  lore_rules: LoreRule[];
}
