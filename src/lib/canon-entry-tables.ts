/** Server-only: the table and row mapper for each editable cloud canon kind. */
import { factions, locations, loreRules, storyArcs, timelineEvents } from '../db/schema';
import { mapFaction, mapLocation, mapLoreRule, mapStoryArc, mapTimelineEvent, type CanonKind } from './canon-db-mapping';

export const CANON_TABLES = {
  factions: { table: factions, map: mapFaction, entity: 'faction' },
  locations: { table: locations, map: mapLocation, entity: 'location' },
  timeline: { table: timelineEvents, map: mapTimelineEvent, entity: 'timeline_event' },
  arcs: { table: storyArcs, map: mapStoryArc, entity: 'story_arc' },
  lore: { table: loreRules, map: mapLoreRule, entity: 'lore_rule' },
} as const satisfies Record<CanonKind, unknown>;
