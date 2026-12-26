import test from 'node:test';
import assert from 'node:assert/strict';
import { createSourceCaptureGuard } from '../src/lib/workbench/source-capture-guard.ts';

// Synthetic browser state snapshots: these tests are not media qualification.
const playing = (currentTime, extra = {}) => ({ currentTime, readyState:4, seeking:false, paused:false, ended:false, videoWidth:640, videoHeight:360, error:null, ...extra });
test('every admitted source must decode and advance through its actual trim', () => {
  const guard = createSourceCaptureGuard('clip', .4, 2.4, 0);
  for (let i=0;i<20;i++) assert.equal(guard.inspect(playing(.4+i*.1), .4+i*.1, i*100), true);
  guard.assertComplete();
});
test('pending play or stalled decoder cannot silently output a blank source', () => {
  const guard = createSourceCaptureGuard('second clip', .4, 2.4, 0);
  assert.equal(guard.inspect(playing(.4, {paused:true}), .4, 0), false);
  assert.equal(guard.inspect(playing(.4, {paused:true}), .55, 150), false);
  assert.throws(() => guard.inspect(playing(.4, {paused:true}), .7, 300), /second clip: source playback clock stalled/);
  assert.throws(() => guard.assertComplete(), /trim endpoint was not covered/);
});
test('a valid decoded frame at the initial seek does not prove complete coverage', () => {
  const guard = createSourceCaptureGuard('clip', .4, 2.4, 0);
  assert.equal(guard.inspect(playing(.4), .4, 0), true);
  assert.throws(() => guard.assertComplete(), /trim endpoint was not covered/);
});
test('seeking, missing decoded frames and drift must not be painted', () => {
  const guard = createSourceCaptureGuard('clip', .4, 2.4, 0);
  assert.equal(guard.inspect(playing(.4, {seeking:true}), .4, 0), false);
  assert.equal(guard.inspect(playing(.5, {readyState:1}), .5, 100), false);
  assert.equal(guard.inspect(playing(.6), 1.1, 200), false);
  assert.throws(() => guard.inspect(playing(.7), 1.2, 300), /source frame unavailable or out of sync/);
});
