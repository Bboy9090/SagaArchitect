// Wait for an observable decoded-frame postcondition, not a timer firing or
// metadata alone. Polling also handles browsers which coalesce media events.
const FRAME_EVENTS = ['loadedmetadata', 'loadeddata', 'canplay', 'seeked', 'timeupdate', 'durationchange'];

export function waitForDecodedMedia(
  media: HTMLVideoElement,
  ready: () => boolean,
  signal?: AbortSignal,
  timeoutMs = 10000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let done = false;
    const settle = (error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(poll);
      for (const event of FRAME_EVENTS) media.removeEventListener(event, check);
      media.removeEventListener('error', fail);
      signal?.removeEventListener('abort', abort);
      if (error) reject(error); else resolve();
    };
    const fail = () => settle(new Error('Video frame could not be decoded.'));
    const abort = () => settle(new Error(String(signal?.reason || 'Video preparation interrupted.')));
    const check = () => {
      if (signal?.aborted) { abort(); return; }
      if (media.error) { fail(); return; }
      if (ready()) settle();
    };
    const timer = setTimeout(() => settle(new Error('Decoded video frame timed out. No unverified frame was accepted.')), timeoutMs);
    const poll = setInterval(check, 50);
    for (const event of FRAME_EVENTS) media.addEventListener(event, check);
    media.addEventListener('error', fail);
    signal?.addEventListener('abort', abort, { once: true });
    check();
  });
}

function hasFrame(media: HTMLVideoElement) {
  return !media.seeking && media.readyState >= 2 && media.videoWidth > 0 && media.videoHeight > 0;
}

/** Pause, wait for initial decoded media, then seek and verify the target. */
export async function seekDecodedFrame(media: HTMLVideoElement, target: number, signal?: AbortSignal, timeoutMs = 10000): Promise<void> {
  if (!Number.isFinite(target) || target < 0) throw new Error('Invalid video seek target.');
  media.pause();
  // Seeking before initial current data is available can stall in Firefox.
  await waitForDecodedMedia(media, () => hasFrame(media), signal, timeoutMs);
  if (signal?.aborted) throw new Error(String(signal.reason || 'Video preparation interrupted.'));
  if (Math.abs(media.currentTime - target) > 0.04) media.currentTime = target;
  await waitForDecodedMedia(media, () => hasFrame(media) && Math.abs(media.currentTime - target) <= 0.04, signal, timeoutMs);
}

/** Never admit a download based on a valid header and finite duration alone. */
export async function verifyRecordedMedia(blob: Blob, signal?: AbortSignal): Promise<number> {
  const media = document.createElement('video');
  const url = URL.createObjectURL(blob);
  media.preload = 'auto';
  media.muted = true;
  media.playsInline = true;
  try {
    media.src = url;
    await waitForDecodedMedia(media, () => hasFrame(media) && Number.isFinite(media.duration) && media.duration > 0, signal);
    const duration = media.duration;
    await seekDecodedFrame(media, duration / 2, signal);
    // A seek event/metadata on its own does not prove current decoded data.
    await seekDecodedFrame(media, 0, signal);
    return duration;
  } finally {
    media.removeAttribute('src');
    media.load();
    URL.revokeObjectURL(url);
  }
}

// Browser MediaRecorder may produce a valid video and apparently live audio
// track with truncated audio packets. Decode the actual muxed output via an
// offline context (no speaker/output device required) before admitting it.
export function assertAudioCoverage(decodedAudioSeconds: number, decodedVideoSeconds: number, maxSkewSeconds = 0.15): void {
  if (!Number.isFinite(decodedAudioSeconds) || !Number.isFinite(decodedVideoSeconds) ||
    !Number.isFinite(maxSkewSeconds) || maxSkewSeconds < 0 || decodedAudioSeconds <= 0 || decodedVideoSeconds <= 0 ||
    Math.abs(decodedAudioSeconds - decodedVideoSeconds) > maxSkewSeconds) {
    throw new Error(`Recorded audio duration does not match the video (decoded audio ${decodedAudioSeconds.toFixed(3)} s; video ${decodedVideoSeconds.toFixed(3)} s). No partial audio export was saved.`);
  }
}

export async function verifyRecordedAudio(blob: Blob, videoSeconds: number, signal: AbortSignal): Promise<void> {
  if (typeof OfflineAudioContext === 'undefined') throw new Error('This browser cannot verify recorded audio. No unverified export was saved.');
  const context = new OfflineAudioContext(1, 1, 48000);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  const interrupted = new Promise<never>((_, reject) => {
    abort = () => reject(new Error(String(signal.reason || 'Audio verification interrupted.')));
    signal.addEventListener('abort', abort, { once: true });
    timeout = setTimeout(() => reject(new Error('Recorded audio verification timed out.')), 30000);
    if (signal.aborted) abort();
  });
  try {
    const decoded = await Promise.race([
      blob.arrayBuffer().then(bytes => context.decodeAudioData(bytes)),
      interrupted,
    ]);
    if (!decoded.numberOfChannels || !decoded.length || !Number.isFinite(decoded.sampleRate) || decoded.sampleRate <= 0)
      throw new Error('Recorded audio could not be decoded.');
    assertAudioCoverage(decoded.duration, videoSeconds);
  } finally {
    clearTimeout(timeout);
    if (abort) signal.removeEventListener('abort', abort);
  }
}

// Shared Workbench recording contract. The requested MIME is only a negotiation
// hint: never name a downloadable file until its recorded container is checked.
export type RecordingMime = 'video/webm' | 'video/mp4';

export function pickRecorderMime(hasAudio = false): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = hasAudio
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4']
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4;codecs=avc1', 'video/mp4'];
  return candidates.find(m => MediaRecorder.isTypeSupported(m)) ?? null;
}

function baseMime(value: string): string {
  return value.split(';')[0].trim().toLowerCase();
}

// EBML variable-length integer, retaining the marker for element IDs.
function vint(bytes: Uint8Array, offset: number, keepMarker = false): [number, number] | null {
  const first = bytes[offset];
  if (!first) return null;
  let length = 1, marker = 128;
  while (!(first & marker)) { length++; marker >>= 1; }
  if (length > (keepMarker ? 4 : 8) || offset + length > bytes.length) return null;
  let value = keepMarker ? first : first & (marker - 1);
  for (let i = 1; i < length; i++) value = value * 256 + bytes[offset + i];
  return Number.isSafeInteger(value) ? [value, length] : null;
}

export async function detectRecordingMime(blob: Blob): Promise<RecordingMime | null> {
  const bytes = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
  const ascii = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  // An EBML signature alone is not WebM (Matroska uses it too). Read DocType.
  if (bytes.length >= 5 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    const header = vint(bytes, 4);
    if (!header) return null;
    let offset = 4 + header[1];
    const end = offset + header[0];
    if (end > bytes.length) return null;
    while (offset < end) {
      const id = vint(bytes, offset, true);
      if (!id) return null;
      offset += id[1];
      const size = vint(bytes, offset);
      if (!size) return null;
      offset += size[1];
      if (offset + size[0] > end) return null;
      if (id[0] === 0x4282) return ascii(offset, size[0]) === 'webm' ? 'video/webm' : null;
      offset += size[0];
    }
    return null;
  }
  // MediaRecorder MP4 starts with an ISO BMFF File Type box. Reject other
  // ISO BMFF families (such as AVIF/HEIF) and truncated/unknown boxes.
  if (bytes.length >= 16 && ascii(4, 4) === 'ftyp') {
    const size = new DataView(bytes.buffer).getUint32(0);
    if (size < 16 || size > bytes.length || (size - 16) % 4) return null;
    const brands = [ascii(8, 4)];
    for (let i = 16; i < size; i += 4) brands.push(ascii(i, 4));
    if (brands.some(brand => /^(isom|iso[2-9]|mp4[12]|avc1|dash|M4V |cmfc|cmfs)$/.test(brand))) return 'video/mp4';
  }
  return null;
}

export async function checkedRecording(chunks: Blob[], recorderMime: string, basename: string) {
  const raw = new Blob(chunks);
  if (!raw.size) throw new Error('Recording produced no data.');
  const mime = await detectRecordingMime(raw);
  if (!mime) throw new Error('Recording produced an unsupported or invalid video container.');
  // Metadata may be empty on some implementations. When present, it must agree
  // with the container; do not disguise contradictory or corrupt output.
  for (const reported of [recorderMime, ...chunks.map(chunk => chunk.type)]) {
    if (reported && baseMime(reported) !== mime) throw new Error('Recorded video container does not match its reported MIME type.');
  }
  const extension = mime === 'video/mp4' ? 'mp4' : 'webm';
  return { blob: new Blob([raw], { type: mime }), mime, filename: `${basename}.${extension}` };
}

/**
 * Firefox's streaming WebM already reserves an eight-byte Duration field.
 * Updating that float in place avoids reserializing unknown-size Clusters:
 * generic duration repair can wrap all later clusters inside the first one.
 * Only use this path for a structurally bounded Info with an explicit scale
 * and an existing zero Duration. Leave other muxer shapes to the prior path.
 */
export async function repairReservedWebmDuration(blob: Blob, durationMs: number): Promise<Blob | null> {
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error('Invalid WebM duration.');
  const bytes = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
  const element = (offset: number, limit: number) => {
    const id = vint(bytes, offset, true);
    if (!id) return null;
    const sizeOffset = offset + id[1];
    const first = bytes[sizeOffset];
    if (!first) return null;
    let width = 1, marker = 128;
    while (!(first & marker)) { width++; marker >>= 1; }
    const data = sizeOffset + width;
    if (width > 8 || data > limit) return null;
    const unknown = (first & (marker - 1)) === marker - 1 &&
      bytes.subarray(sizeOffset + 1, data).every(value => value === 255);
    if (unknown) return { id: id[0], data, end: limit, unknown };
    const size = vint(bytes, sizeOffset);
    if (!size || data + size[0] > limit) return null;
    return { id: id[0], data, end: data + size[0], unknown };
  };
  const header = element(0, bytes.length);
  if (!header || header.id !== 0x1a45dfa3 || header.unknown) return null;
  const segment = element(header.end, bytes.length);
  if (!segment || segment.id !== 0x18538067 || !segment.unknown) return null;
  let info: ReturnType<typeof element> = null;
  for (let p = segment.data; p < segment.end;) {
    const child = element(p, segment.end);
    if (!child || child.unknown) return null;
    if (child.id === 0x1549a966) { info = child; break; }
    if (child.id === 0x1f43b675) return null;
    p = child.end;
  }
  if (!info) return null;
  const view = new DataView(bytes.buffer);
  let scale: number | undefined;
  let durationOffset: number | undefined;
  for (let p = info.data; p < info.end;) {
    const child = element(p, info.end);
    if (!child || child.unknown || child.id === 0xbf) return null; // do not invalidate CRC-32
    const length = child.end - child.data;
    if (child.id === 0x2ad7b1) {
      if (scale !== undefined || length < 1 || length > 6) return null;
      scale = 0;
      for (let i = child.data; i < child.end; i++) scale = scale * 256 + bytes[i];
    } else if (child.id === 0x4489) {
      if (durationOffset !== undefined || length !== 8 || view.getFloat64(child.data) !== 0) return null;
      durationOffset = child.data;
    }
    p = child.end;
  }
  if (!scale || durationOffset === undefined) return null;
  const durationTicks = durationMs * 1000000 / scale;
  if (!Number.isFinite(durationTicks) || durationTicks <= 0) return null;
  const replacement = new Uint8Array(8);
  new DataView(replacement.buffer).setFloat64(0, durationTicks);
  // Byte-for-byte identical beyond the reserved field, including all cluster
  // sizes, timestamps, encoded media, metadata offsets and actual packet data.
  return new Blob([blob.slice(0, durationOffset), replacement, blob.slice(durationOffset + 8)], { type: 'video/webm' });
}

type WebmRepair = (blob: Blob, durationMs: number) => Promise<Blob>;
export interface RecordingResult {
  blob: Blob;
  mime: RecordingMime;
  filename: string;
  duration: number;
}

export interface RecordingSession {
  result: Promise<RecordingResult>;
  finish: () => void;
  cancel: (reason?: string) => void;
}


// Audio tracks can belong to the reusable audio mixer; stop only the canvas
// tracks owned by this export. Unexpected stops must never publish partial clips.
export function startRecording(canvas: HTMLCanvasElement, audioTracks: MediaStreamTrack[], bitrate: number, basename: string, repairWebm: WebmRepair, captureMode: 'fixed-30' | 'canvas-changes' = 'fixed-30'): RecordingSession {
  const mime = pickRecorderMime(audioTracks.length > 0);
  if (!mime || typeof canvas.captureStream !== 'function') throw new Error('This browser cannot record canvas video (MediaRecorder unavailable).');
  if (document.hidden) throw new Error('Keep this tab visible to record video.');
  // Motion uses deadline-paced paints; edited video uses compositor-paced
  // decoded-media paints. Both can record changes on detached canvases rather
  // than running a second independent 30 Hz sampler (which can miss frames
  // in Firefox). Neither capture mode guarantees CFR.
  const videoTracks = (captureMode === 'canvas-changes' ? canvas.captureStream() : canvas.captureStream(30)).getVideoTracks();
  const stream = new MediaStream([...videoTracks, ...audioTracks]);
  let rec: MediaRecorder;
  try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate }); }
  catch (err) { videoTracks.forEach(track => track.stop()); throw err; }
  const chunks: Blob[] = [];
  const verification = new AbortController();
  let settled = false, finished = false, elapsedMs = 0;
  let startedAt = 0;
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  let resolveResult!: (value: RecordingResult) => void;
  let rejectResult!: (reason: Error) => void;
  const result = new Promise<RecordingResult>((resolve, reject) => { resolveResult = resolve; rejectResult = reject; });
  const cleanup = () => {
    clearTimeout(stopTimer);
    document.removeEventListener('visibilitychange', visibility);
    stream.getTracks().forEach(track => track.removeEventListener('ended', trackEnded));
    videoTracks.forEach(track => track.stop());
    rec.ondataavailable = null; rec.onstop = null; rec.onerror = null;
  };
  const cancel = (reason = 'Recording interrupted. No partial video was saved.') => {
    if (settled) return;
    settled = true;
    verification.abort(reason);
    cleanup();
    if (rec.state !== 'inactive') { try { rec.stop(); } catch { /* already failed */ } }
    rejectResult(new Error(reason));
  };
  const visibility = () => { if (document.hidden && !finished) cancel('Recording interrupted because the tab was hidden. No partial video was saved.'); };
  const trackEnded = () => { if (!finished) cancel(); };
  rec.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  rec.onerror = () => cancel('Video recorder failed. No partial video was saved.');
  rec.onstop = async () => {
    if (!finished) { cancel(); return; }
    cleanup();
    try {
      const checked = await checkedRecording(chunks, rec.mimeType, basename);
      const blob = checked.mime === 'video/webm'
        ? (await repairReservedWebmDuration(checked.blob, elapsedMs) ?? await repairWebm(checked.blob, elapsedMs))
        : checked.blob;
      if (!blob.size || await detectRecordingMime(blob) !== checked.mime) throw new Error('Video finalization produced an invalid container.');
      const typed = new Blob([blob], { type: checked.mime });
      const duration = await verifyRecordedMedia(typed, verification.signal);
      if (audioTracks.length) await verifyRecordedAudio(typed, duration, verification.signal);
      if (settled) return;
      settled = true;
      resolveResult({ ...checked, blob: typed, duration });
    } catch (err) { cancel(err instanceof Error ? err.message : 'Video finalization failed.'); }
  };
  document.addEventListener('visibilitychange', visibility);
  stream.getTracks().forEach(track => track.addEventListener('ended', trackEnded));
  // Request periodic delivery rather than frequent chunk flushing while the
  // native encoder is busy. The final dataavailable/stop and admission checks
  // still govern the complete output; this does not set an encoded frame rate.
  try { rec.start(1000); startedAt = performance.now(); }
  catch (err) { cleanup(); throw err; }
  return {
    result,
    cancel,
    finish: () => {
      if (settled || finished) return;
      if (rec.state !== 'recording') { cancel(); return; }
      elapsedMs = Math.round(performance.now() - startedAt);
      finished = true;
      try { rec.stop(); stopTimer = setTimeout(() => cancel('Video recording did not finalize in time.'), 10000); } catch { cancel('Could not finalize video recording.'); }
    },
  };
}
