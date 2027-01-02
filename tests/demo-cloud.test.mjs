import assert from 'node:assert/strict';
import test from 'node:test';
import { cloudDemoCopy } from '../src/lib/demo-cloud.ts';
import { demoUniverse, demoFactions, demoCharacters, demoLocations, demoTimeline, demoArcs, demoLoreRules } from '../src/lib/demo-universe.ts';
const source = { universe: demoUniverse, factions: demoFactions, characters: demoCharacters, locations: demoLocations, timeline: demoTimeline, arcs: demoArcs, lore: demoLoreRules };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test('cloud demo: no demo ids reach the database; faction and relationship ids are remapped', () => {
  const demo = cloudDemoCopy(source, '11111111-1111-4111-8111-111111111111', () => crypto.randomUUID());
  assert.equal('id' in demo.project, false, 'the server picks the project id');
  for (const list of [demo.factions, demo.characters, demo.locations, demo.timeline, demo.arcs, demo.lore]) {
    assert.ok(list.length > 0);
    for (const e of list) { assert.match(e.id, UUID); assert.equal(e.universe_id, '11111111-1111-4111-8111-111111111111'); }
  }
  const factionIds = new Set(demo.factions.map(f => f.id));
  const characterIds = new Set(demo.characters.map(c => c.id));
  for (const c of demo.characters) {
    if (c.faction_id) assert.ok(factionIds.has(c.faction_id), `${c.name} faction remapped`);
    for (const r of c.relationships) assert.ok(characterIds.has(r.character_id), `${c.name} relationship remapped`);
  }
  // Name references stay as written.
  assert.ok(demo.factions.some(f => f.enemies.includes('The Shattered Crown')));
});
