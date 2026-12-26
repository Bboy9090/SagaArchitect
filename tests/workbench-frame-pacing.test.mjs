import test from 'node:test';
import assert from 'node:assert/strict';
import { createFramePacer } from '../src/lib/workbench/frame-pacing.ts';

test('60/120/144 Hz callbacks paint at a 30 Hz wall-clock budget instead of display refresh', () => {
  for (const hz of [60, 120, 144]) {
    const p = createFramePacer(100, 0, 2);
    const frames = [];
    for (let i = 0; i <= hz * 2; i++) {
      const f = p.tick(100 + i * 1000 / hz);
      if (f) frames.push(f);
    }
    assert.equal(frames.length, 61);
    assert.equal(frames[0].time, 0);
    assert.equal(frames.at(-1).time, 2);
    assert.equal(frames.filter(f => f.done).length, 1);
    assert.ok(frames.filter(f => f.progress).length <= 21);
    assert.equal(p.stats().missedSlots, 0);
    assert.equal(p.tick(3000), null);
  }
});

test('stall skips missed paint slots, avoids catch-up burst, and maintains timeline endpoint', () => {
  const p = createFramePacer(1000, 4, 5);
  assert.equal(p.tick(1000).time, 4);
  assert.equal(p.tick(1500).time, 4.5);
  assert.deepEqual(p.stats(), { paints: 2, missedSlots: 14 });
  assert.equal(p.tick(1501), null);
  assert.equal(p.tick(1490), null);
  assert.equal(p.tick(NaN), null);
  assert.deepEqual(p.tick(2100), { time: 5, progress: true, done: true });
  assert.equal(p.tick(2200), null);
});

test('invalid and empty ranges fail closed', () => {
  for (const range of [[NaN,0,1],[0,1,1],[0,-1,1],[0,0,2,0]]) {
    assert.throws(() => createFramePacer(...range), /Invalid/);
  }
});
