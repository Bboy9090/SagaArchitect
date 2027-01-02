import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedRecording, detectRecordingMime, pickRecorderMime, assertAudioCoverage, repairReservedWebmDuration } from '../src/lib/workbench/recording.ts';

// Header fixtures only; real encoded/playable files are exercised in e2e.
const webmHeader = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x87, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]);
const mp4Header = Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0, 105, 115, 111, 50, 109, 112, 52, 49]);
test('both stems derive extension and MIME from matching actual container bytes', async () => {
  for (const stem of ['motion-comic', 'workbench-edit']) {
    for (const [bytes, mime, ext] of [[webmHeader, 'video/webm', 'webm'], [mp4Header, 'video/mp4', 'mp4']]) {
      const output = await checkedRecording([new Blob([bytes], { type: mime + ';codecs=test' })], mime, stem);
      assert.equal(output.filename, stem + '.' + ext);
      assert.equal(output.blob.type, mime);
      assert.deepEqual(new Uint8Array(await output.blob.arrayBuffer()), bytes);
    }
  }
});
test('MP4 fallback and unavailable recorder are negotiated rather than assumed', () => {
  const previous = globalThis.MediaRecorder;
  try {
    globalThis.MediaRecorder = { isTypeSupported: value => value === 'video/mp4' };
    assert.equal(pickRecorderMime(false), 'video/mp4');
    assert.equal(pickRecorderMime(true), 'video/mp4');
    globalThis.MediaRecorder = { isTypeSupported: () => false };
    assert.equal(pickRecorderMime(), null);
  } finally {
    if (previous === undefined) delete globalThis.MediaRecorder;
    else globalThis.MediaRecorder = previous;
  }
});
test('MP4 fallback prefers native AVC/AAC when advertised, retaining generic MP4 otherwise', () => {
  const previous = globalThis.MediaRecorder;
  try {
    globalThis.MediaRecorder = { isTypeSupported: value => value.startsWith('video/mp4') };
    assert.equal(pickRecorderMime(false), 'video/mp4;codecs=avc1');
    assert.equal(pickRecorderMime(true), 'video/mp4;codecs=avc1,mp4a.40.2');
    globalThis.MediaRecorder = { isTypeSupported: value => value === 'video/webm' || value.startsWith('video/mp4') };
    assert.equal(pickRecorderMime(true), 'video/webm');
  } finally {
    if (previous === undefined) delete globalThis.MediaRecorder;
    else globalThis.MediaRecorder = previous;
  }
});
test('empty, corrupt, mismatched, non-WebM EBML and non-MP4 ISO media are refused', async () => {
  await assert.rejects(checkedRecording([], 'video/mp4', 'motion'), /no data/);
  await assert.rejects(checkedRecording([new Blob(['garbage'])], 'video/mp4', 'motion'), /invalid video container/);
  await assert.rejects(checkedRecording([new Blob([mp4Header])], 'video/webm', 'motion'), /does not match/);
  await assert.rejects(checkedRecording([new Blob([webmHeader], { type: 'video/mp4' })], 'video/webm', 'motion'), /does not match/);
  const matroska = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x8b, 0x42, 0x82, 0x88, ...Buffer.from('matroska')]);
  assert.equal(await detectRecordingMime(new Blob([matroska])), null);
  const avif = Uint8Array.from(mp4Header); avif.set(Buffer.from('avif'), 8); avif.set(Buffer.from('avifmif1'), 16);
  assert.equal(await detectRecordingMime(new Blob([avif])), null);
  assert.equal(await detectRecordingMime(new Blob([mp4Header.subarray(0, 16)])), null);
  assert.equal(await detectRecordingMime(new Blob([webmHeader.subarray(0, 8)])), null);
});
test('missing metadata can safely use detected type, and chunk boundaries are irrelevant', async () => {
  const output = await checkedRecording([new Blob([mp4Header.subarray(0, 7)]), new Blob([mp4Header.subarray(7)])], '', 'edit');
  assert.equal(output.filename, 'edit.mp4');
  assert.equal(output.blob.type, 'video/mp4');
});

test('recorder cancellation and unexpected stop never resolve a partial download (synthetic recorder)', async () => {
  const { startRecording } = await import('../src/lib/workbench/recording.ts');
  const previous = Object.fromEntries(['MediaRecorder', 'MediaStream', 'document'].map(key => [key, globalThis[key]]));
  class Track extends EventTarget { stopped = false; stop() { this.stopped = true; } }
  class Stream { constructor(tracks) { this.tracks = tracks; } getTracks() { return this.tracks; } }
  class Recorder {
    static instances = [];
    static isTypeSupported() { return true; }
    state = 'inactive';
    mimeType = 'video/webm';
    constructor() { Recorder.instances.push(this); }
    start(timeslice) { this.timeslice = timeslice; this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.onstop?.(); }
  }
  try {
    globalThis.document = Object.assign(new EventTarget(), { hidden: false });
    globalThis.MediaStream = Stream;
    globalThis.MediaRecorder = Recorder;
    for (const reason of ['cancel', 'unexpected-stop', 'visibility', 'encoder-error']) {
      const video = new Track(), audio = new Track();
      let captureArgs;
      const session = startRecording({ captureStream: (...args) => {captureArgs=args;return {getVideoTracks: () => [video]};} }, [audio], 100, 'edit', async blob => blob, reason === 'cancel' ? 'canvas-changes' : 'fixed-30');
      assert.deepEqual(captureArgs, reason === 'cancel' ? [] : [30], 'explicit capture mode controls sampling');
      const rejected = assert.rejects(session.result, /interrupted|recorder failed/i);
      const recorder = Recorder.instances.at(-1);
      assert.equal(recorder.timeslice, 1000, 'one-second recorder chunk request retains native capture');
      recorder.ondataavailable({ data: new Blob([webmHeader], { type: 'video/webm' }) });
      if (reason === 'cancel') session.cancel();
      if (reason === 'unexpected-stop') recorder.stop();
      if (reason === 'visibility') {
        globalThis.document.hidden = true;
        globalThis.document.dispatchEvent(new Event('visibilitychange'));
        globalThis.document.hidden = false;
      }
      if (reason === 'encoder-error') recorder.onerror();
      await rejected;
      assert.equal(video.stopped, true, reason + ': canvas track cleaned');
      assert.equal(audio.stopped, false, reason + ': mixer track preserved');
    }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
});

test('decoded seeks never treat metadata or a timer as a successful frame', async () => {
  const { seekDecodedFrame } = await import('../src/lib/workbench/recording.ts');
  class Media extends EventTarget {
    readyState = 1; videoWidth = 1920; videoHeight = 1080; currentTime = 0; seeking = false; error = null;
    pause() {}
  }
  const neverReady = new Media();
  await assert.rejects(seekDecodedFrame(neverReady, 1, undefined, 30), /timed out/);
  assert.equal(neverReady.currentTime, 0, 'seek not attempted on metadata alone');
  const stalled = new Media();
  stalled.readyState = 2;
  Object.defineProperty(stalled, 'currentTime', {get: () => 0, set: () => { stalled.seeking = true; }});
  await assert.rejects(seekDecodedFrame(stalled, 1, undefined, 30), /timed out/);
  const media = new Media();
  media.readyState = 2;
  let t=0;
  Object.defineProperty(media, 'currentTime', {get:()=>t,set:value=>{
    t=value; media.seeking=true; media.readyState=1; media.dispatchEvent(new Event('seeked'));
    setTimeout(()=>{media.seeking=false;media.readyState=2;media.dispatchEvent(new Event('loadeddata'));}, 15);
  }});
  await seekDecodedFrame(media, 1.25, undefined, 100);
  assert.equal(media.currentTime, 1.25);
  assert.equal(media.readyState, 2);
  const controller = new AbortController();
  const interrupted = seekDecodedFrame(new Media(), 1, controller.signal, 100);
  controller.abort('superseded preview');
  await assert.rejects(interrupted, /superseded preview/);
});


test('decoded audio coverage rejects truncated, excessive, zero and non-finite durations', () => {
  assert.doesNotThrow(() => assertAudioCoverage(3.95, 4.02));
  assert.throws(() => assertAudioCoverage(3.7135, 4.015), /audio duration/);
  assert.throws(() => assertAudioCoverage(4.5, 4.015), /audio duration/);
  for (const invalid of [0, NaN, Infinity, -1]) assert.throws(() => assertAudioCoverage(invalid, 4), /audio duration/);
});

// Deliberately constructed streaming-header fixture, not playable media.
// This detects the structural regression without relying on the same rewriter.
test('reserved WebM duration update preserves unknown-size segment and every cluster byte', async () => {
  const scale = [0x2a,0xd7,0xb1,0x83,0x0f,0x42,0x40];
  const duration = [0x44,0x89,0x88,0,0,0,0,0,0,0,0];
  const unknown = [0x01,0xff,0xff,0xff,0xff,0xff,0xff,0xff];
  const clusters = [0x1f,0x43,0xb6,0x75,...unknown,0xe7,0x81,0,0x1f,0x43,0xb6,0x75,...unknown,0xe7,0x81,1];
  const info = [0x15,0x49,0xa9,0x66,0x80 | (scale.length+duration.length),...scale,...duration];
  const raw = Uint8Array.from([...webmHeader,0x18,0x53,0x80,0x67,...unknown,...info,...clusters]);
  const field=webmHeader.length+4+unknown.length+5+scale.length+3;
  const result = await repairReservedWebmDuration(new Blob([raw]), 12345);
  assert.ok(result);
  const actual = new Uint8Array(await result.arrayBuffer());
  const expected=raw.slice();
  new DataView(expected.buffer).setFloat64(field,12345);
  assert.deepEqual(actual,expected);
  assert.equal(result.type,'video/webm');
  assert.equal(await repairReservedWebmDuration(result,12345),null,'nonzero duration is not overwritten');
  assert.equal(await repairReservedWebmDuration(new Blob([webmHeader]),12345),null,'no invented duration field');
  const crcInfo = [0x15,0x49,0xa9,0x66,0x80|(scale.length+duration.length+6),...scale,...duration,0xbf,0x84,0,0,0,0];
  assert.equal(await repairReservedWebmDuration(new Blob([Uint8Array.from([...webmHeader,0x18,0x53,0x80,0x67,...unknown,...crcInfo,...clusters])]),12345),null,'no mutation of CRC-bearing Info');
  await assert.rejects(repairReservedWebmDuration(new Blob([raw]),NaN),/Invalid WebM duration/);
});
