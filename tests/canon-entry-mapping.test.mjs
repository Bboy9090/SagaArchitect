import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { canonEntryToRow, CanonEntryError } from '../src/lib/canon-db-mapping.ts';

test('references are kept exactly as written (names), trimmed and de-duplicated, never dropped', () => {
  const row = canonEntryToRow('factions', { name: ' Glass Choir ', allies: ['Iron Market', ' Iron Market ', 'The Ash Storm', ''], enemies: [] });
  assert.equal(row.name, 'Glass Choir');
  assert.deepEqual(row.allies, ['Iron Market', 'The Ash Storm']);
  assert.equal(row.canonStatus, 'draft');
});

test('required fields, arc type, canon status and list shapes are validated with a reason', () => {
  assert.throws(() => canonEntryToRow('factions', { name: '   ' }), (e) => e instanceof CanonEntryError && /name is required/.test(e.message));
  assert.throws(() => canonEntryToRow('arcs', { title: 'x', type: 'space-opera' }), /type must be one of/);
  assert.throws(() => canonEntryToRow('lore', { title: 'x', canon_status: 'gospel' }), /canon_status must be one of/);
  assert.throws(() => canonEntryToRow('timeline', { title: 'x', affected_factions: 'Iron Market' }), /must be a list/);
  assert.throws(() => canonEntryToRow('timeline', { title: 'x', affected_factions: [3] }), /only text/);
});

test('each section maps app fields to its columns', () => {
  assert.deepEqual(Object.keys(canonEntryToRow('locations', { name: 'Ashblock', strategic_value: 'high' })).sort(),
    ['canonStatus', 'description', 'mythicImportance', 'name', 'region', 'strategicValue', 'type']);
  const arc = canonEntryToRow('arcs', { title: 'Sister Search', type: 'hero', involved_characters: ['Kai Jax'], turning_points: ['the fall'] });
  assert.deepEqual([arc.involvedCharacters, arc.turningPoints], [['Kai Jax'], ['the fall']]);
  assert.deepEqual(canonEntryToRow('lore', { title: 'Storm debt', applies_to: ['Kai Jax'], canon_status: 'deprecated' }).appliesTo, ['Kai Jax']);
});

test('reference columns are text in the schema and the migration converts them', () => {
  const schema = readFileSync('src/db/schema.ts', 'utf8');
  for (const col of ['allies', 'enemies', 'affected_characters', 'affected_factions', 'affected_locations', 'involved_characters', 'involved_factions', 'applies_to', 'featured_characters', 'featured_factions', 'featured_locations']) {
    assert.match(schema, new RegExp(`text\\('${col}'\\)\\.array\\(\\)`), `${col} must be text[]`);
  }
  const migration = readFileSync('src/db/migrations/0008_canon_reference_text.sql', 'utf8');
  assert.equal((migration.match(/SET DATA TYPE text\[\]/g) || []).length, 11);
});

test('local-to-cloud import keeps name references instead of dropping them', () => {
  const src = readFileSync('src/app/api/migration/import/route.ts', 'utf8');
  assert.match(src, /map\.get\(value\) \?\? value/);
  assert.doesNotMatch(src, /map\(\(oldId\) => map\.get\(oldId\)\)\.filter/);
});

test('an arc update may keep its stored (legacy) type; new arcs must use a known type', () => {
  assert.equal(canonEntryToRow('arcs', { title: 'Sister Search', type: 'main' }, { existingArcType: 'main' }).type, 'main');
  assert.throws(() => canonEntryToRow('arcs', { title: 'Sister Search', type: 'main' }), /type must be one of/);
  assert.throws(() => canonEntryToRow('arcs', { title: 'x', type: 'other' }, { existingArcType: 'main' }), /type must be one of/);
});
