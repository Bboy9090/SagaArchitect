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

test('recording deadlines are absolute, skip elapsed slots, and include a fractional final frame', () => {
  const p = createFramePacer(1000, 0.2, 0.25, 30);
  assert.equal(p.tick(1000).time, 0.2);
  assert.equal(p.nextDelayMs(1000), 34);
  // Draws consume 22 ms: delay is remaining wall-clock budget, not a new 33 ms interval.
  assert.equal(p.nextDelayMs(1022), 12);
  const f = p.tick(1034);
  assert.ok(f && !f.done);
  assert.equal(p.nextDelayMs(1034), 16);
  assert.ok(p.tick(1051).done);
  assert.equal(p.nextDelayMs(1051), null);
  const stalled = createFramePacer(1000, 0, 1);
  stalled.tick(1000);
  assert.equal(stalled.nextDelayMs(1200), 1);
  assert.equal(stalled.tick(1201).time, 0.201);
  assert.equal(stalled.stats().missedSlots, 5);
  assert.equal(stalled.nextDelayMs(1201), 33);
});

test('recording progress can be decimated without dropping draw slots or final progress', () => {
  const p = createFramePacer(0, 0, 2, 30, 250);
  const frames = [];
  for (let i = 0; i <= 120; i++) {
    const f = p.tick(i * 1000 / 60);
    if (f) frames.push(f);
  }
  assert.equal(frames.length, 61);
  assert.ok(frames.filter(f=>f.progress).length <= 9);
  assert.equal(frames.at(-1).progress, true);
  assert.equal(frames.at(-1).time, 2);
  assert.throws(()=>createFramePacer(0,0,1,30,0), /Invalid/);
});
