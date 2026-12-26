/**
 * Map project canon rows (Drizzle camelCase) to the app's canon types (snake_case).
 * Pure: no I/O. Missing optional text becomes '' (empty, never invented); arrays default to [].
 */
import type { characters, factions, generatedStories, locations, loreRules, storyArcs, timelineEvents } from '../db/schema';
import type { ArcType, CanonStatus, Character, CharacterStatus, Faction, GeneratedStory, Location, LoreRule, StoryArc, StoryFormat, TimelineEvent } from './types';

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

/* ---------- App canon entry → database row (writes). Pure; validation errors are thrown. ---------- */

export type CanonKind = 'factions' | 'locations' | 'timeline' | 'arcs' | 'lore';
export const CANON_KINDS: readonly CanonKind[] = ['factions', 'locations', 'timeline', 'arcs', 'lore'];
export const ARC_TYPES: readonly ArcType[] = ['trilogy', 'season', 'hero', 'villain', 'redemption', 'war', 'prophecy', 'empire_fall'];
const CANON_STATUSES: readonly CanonStatus[] = ['canon', 'draft', 'alternate', 'deprecated', 'mystery'];

export class CanonEntryError extends Error {}

type Input = Record<string, unknown>;
const str = (v: unknown, max = 100_000): string | null => (typeof v === 'string' ? v.slice(0, max) : null);
const req = (v: unknown, field: string, max = 255): string => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) throw new CanonEntryError(`${field} is required`);
  return s.slice(0, max);
};
/** References to other canon entries: names or ids, kept exactly (trimmed, de-duplicated, never dropped). */
const refs = (v: unknown, field: string): string[] => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new CanonEntryError(`${field} must be a list`);
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string') throw new CanonEntryError(`${field} must contain only text`);
    const s = item.trim();
    if (s && !out.includes(s)) out.push(s.slice(0, 500));
  }
  return out;
};
const status = (v: unknown): CanonStatus => {
  if (v === undefined || v === null || v === '') return 'draft';
  if (typeof v === 'string' && (CANON_STATUSES as readonly string[]).includes(v)) return v as CanonStatus;
  throw new CanonEntryError(`canon_status must be one of ${CANON_STATUSES.join(', ')}`);
};

/** Columns to write for one canon entry (without id, project, version or timestamps). */
export function canonEntryToRow(kind: CanonKind, e: Input, opts: { existingArcType?: string } = {}): Record<string, unknown> {
  switch (kind) {
    case 'factions':
      return { name: req(e.name, 'name'), type: str(e.type, 100), ideology: str(e.ideology), leader: str(e.leader, 255), resources: str(e.resources), allies: refs(e.allies, 'allies'), enemies: refs(e.enemies, 'enemies'), territory: str(e.territory), internalConflict: str(e.internal_conflict), objective: str(e.objective), symbol: str(e.symbol, 100), canonStatus: status(e.canon_status) };
    case 'locations':
      return { name: req(e.name, 'name'), type: str(e.type, 100), region: str(e.region, 255), description: str(e.description), strategicValue: str(e.strategic_value), mythicImportance: str(e.mythic_importance), canonStatus: status(e.canon_status) };
    case 'timeline':
      return { title: req(e.title, 'title'), eraMarker: str(e.era_marker, 100), summary: str(e.summary), affectedCharacters: refs(e.affected_characters, 'affected_characters'), affectedFactions: refs(e.affected_factions, 'affected_factions'), affectedLocations: refs(e.affected_locations, 'affected_locations'), consequences: str(e.consequences), hiddenTruths: str(e.hidden_truths), canonStatus: status(e.canon_status) };
    case 'arcs': {
      const type = typeof e.type === 'string' ? e.type : '';
      // An update may keep the arc's stored type even if it predates the current list (e.g. imported data).
      const keepsStoredType = opts.existingArcType !== undefined && type === opts.existingArcType;
      if (!keepsStoredType && !(ARC_TYPES as readonly string[]).includes(type)) throw new CanonEntryError(`type must be one of ${ARC_TYPES.join(', ')}`);
      return { title: req(e.title, 'title'), type, summary: str(e.summary), startPoint: str(e.start_point), endPoint: str(e.end_point), involvedCharacters: refs(e.involved_characters, 'involved_characters'), involvedFactions: refs(e.involved_factions, 'involved_factions'), themes: refs(e.themes, 'themes'), turningPoints: refs(e.turning_points, 'turning_points'), canonStatus: status(e.canon_status) };
    }
    case 'lore':
      return { title: req(e.title, 'title'), category: str(e.category, 100), description: str(e.description), appliesTo: refs(e.applies_to, 'applies_to'), canonStatus: status(e.canon_status) };
  }
}

/* ---------- Generated stories (AI draft generator) ---------- */

export const STORY_FORMATS: readonly StoryFormat[] = ['opening_chapter', 'short_story', 'scene', 'book_outline', 'children_book'];

export function mapGeneratedStory(r: Row<typeof generatedStories>): GeneratedStory {
  return { id: r.id, universe_id: r.projectId, title: r.title, format: r.format as StoryFormat, content: r.content, featured_characters: r.featuredCharacters ?? [], featured_factions: r.featuredFactions ?? [], featured_locations: r.featuredLocations ?? [], created_at: r.createdAt.toISOString() };
}

/** Columns for a generated story. Content must be real text; references kept as written. */
export function generatedStoryToRow(e: Input): Record<string, unknown> {
  const format = typeof e.format === 'string' ? e.format : '';
  if (!(STORY_FORMATS as readonly string[]).includes(format)) throw new CanonEntryError(`format must be one of ${STORY_FORMATS.join(', ')}`);
  const content = typeof e.content === 'string' ? e.content : '';
  if (!content.trim()) throw new CanonEntryError('content is required');
  return { title: req(e.title, 'title'), format, content: content.slice(0, 2_000_000), featuredCharacters: refs(e.featured_characters, 'featured_characters'), featuredFactions: refs(e.featured_factions, 'featured_factions'), featuredLocations: refs(e.featured_locations, 'featured_locations') };
}
