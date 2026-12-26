import test from 'node:test';
import assert from 'node:assert/strict';
import { waitForRunningAudioMixer } from '../src/lib/workbench/audio-mixer.ts';

// These isolated states simulate the browser contract, not audio rendering.
test('audio admission requires a real advancing running clock, not resume alone', async () => {
  const mixer = { state: 'suspended', currentTime: 0, resume() { this.state = 'running'; return Promise.resolve(); } };
  const ready = waitForRunningAudioMixer(mixer, undefined, 250);
  setTimeout(() => { mixer.currentTime = 0.05; }, 40);
  await ready;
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
