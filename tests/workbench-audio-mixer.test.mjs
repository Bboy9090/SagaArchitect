import test from 'node:test';
import assert from 'node:assert/strict';
import { waitForRunningAudioMixer } from '../src/lib/workbench/audio-mixer.ts';

// These isolated states simulate the browser contract, not audio rendering.
test('audio admission requires a real advancing running clock, not resume alone', async () => {
  let startedAt;
  const mixer = {
    state: 'suspended',
    get currentTime() { return startedAt === undefined ? 0 : (performance.now() - startedAt) / 1000; },
    resume() { startedAt = performance.now(); this.state = 'running'; return Promise.resolve(); },
  };
  await waitForRunningAudioMixer(mixer, undefined, 1000);
  assert.ok(mixer.currentTime >= 0.2);
});
test('running metadata and a resolved resume cannot admit an unchanged clock', async () => {
  const mixer = { state: 'running', currentTime: 20, resume: async () => {} };
  await assert.rejects(waitForRunningAudioMixer(mixer, undefined, 70), /Audio mixer could not start/);
});
test('a never-settling audio resume fails within the admission deadline', async () => {
  const mixer = { state: 'suspended', currentTime: 0, resume: () => new Promise(() => {}) };
  await assert.rejects(waitForRunningAudioMixer(mixer, undefined, 70), /Audio mixer could not start/);
});
test('browser-denied resume and cancel both reject rather than publishing silent output', async () => {
  const blocked = { state: 'suspended', currentTime: 0, resume: async () => { throw Error('blocked'); } };
  await assert.rejects(waitForRunningAudioMixer(blocked), /blocked by the browser/);
  const controller = new AbortController();
  const stalled = { state: 'suspended', currentTime: 0, resume: () => new Promise(() => {}) };
  const ready = waitForRunningAudioMixer(stalled, controller.signal);
  controller.abort('Recording cancelled.');
  await assert.rejects(ready, /Recording cancelled/);
});

test('a brief startup burst followed by a stall cannot admit recording', async () => {
  const mixer = { state: 'running', currentTime: 0, resume: async () => {} };
  const ready = waitForRunningAudioMixer(mixer, undefined, 650);
  setTimeout(() => { mixer.currentTime = 0.05; }, 40);
  await assert.rejects(ready, /sustained real-time clock/);
});
test('a transient stalled startup can recover within the bounded deadline', async () => {
  const start = performance.now();
  const mixer = {
    state: 'running',
    get currentTime() { return Math.max(0, (performance.now() - start - 300) / 1000); },
    resume: async () => {},
  };
  await waitForRunningAudioMixer(mixer, undefined, 1600);
  assert.ok(mixer.currentTime >= 0.2);
});
