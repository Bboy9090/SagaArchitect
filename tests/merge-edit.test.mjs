import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeEdit } from '../src/lib/merge-edit.ts';

test('edited values replace originals; undefined never erases; id is kept', () => {
  const original = { id: 'a', name: 'Iron Market', symbol: 'cog', faction_id: 'f1', allies: ['x'] };
  const out = mergeEdit(original, { id: 'b', name: 'Iron Market Guild', faction_id: undefined, allies: [] });
  assert.deepEqual(out, { id: 'a', name: 'Iron Market Guild', symbol: 'cog', faction_id: 'f1', allies: [] });
  assert.equal(original.name, 'Iron Market');
});
