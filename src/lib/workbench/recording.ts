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


// The recorder wall clock estimates WebM header duration, but the actual
// finalized clip must expose finite, positive media metadata before handoff.
function readDuration(blob: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const media = document.createElement('video');
    const url = URL.createObjectURL(blob);
    const done = (error?: Error) => {
      clearTimeout(timer);
      const duration = media.duration;
      media.onloadedmetadata = null; media.ondurationchange = null; media.onerror = null;
      media.removeAttribute('src'); media.load();
      URL.revokeObjectURL(url);
      if (error) reject(error); else resolve(duration);
    };
    const check = () => { if (Number.isFinite(media.duration) && media.duration > 0) done(); };
    const timer = setTimeout(() => done(new Error('Could not verify the recorded video duration. No video was saved.')), 10000);
    media.preload = 'metadata';
    media.onloadedmetadata = check; media.ondurationchange = check;
    media.onerror = () => done(new Error('The finalized video could not be decoded. No video was saved.'));
    media.src = url;
  });
}

// Audio tracks can belong to the reusable audio mixer; stop only the canvas
// tracks owned by this export. Unexpected stops must never publish partial clips.
export function startRecording(canvas: HTMLCanvasElement, audioTracks: MediaStreamTrack[], bitrate: number, basename: string, repairWebm: WebmRepair, captureMode: 'fixed-30' | 'canvas-changes' = 'fixed-30'): RecordingSession {
  const mime = pickRecorderMime(audioTracks.length > 0);
  if (!mime || typeof canvas.captureStream !== 'function') throw new Error('This browser cannot record canvas video (MediaRecorder unavailable).');
  if (document.hidden) throw new Error('Keep this tab visible to record video.');
  // Motion export has an independent deadline scheduler budgeting 30 paints/s.
  // Capture on actual canvas changes instead of running a second independent
  // 30 Hz sampler: Firefox can otherwise miss changed frames between samples.
  // Video editing retains its tested fixed sampler; neither mode guarantees CFR.
  const videoTracks = (captureMode === 'canvas-changes' ? canvas.captureStream() : canvas.captureStream(30)).getVideoTracks();
  const stream = new MediaStream([...videoTracks, ...audioTracks]);
  let rec: MediaRecorder;
  try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate }); }
  catch (err) { videoTracks.forEach(track => track.stop()); throw err; }
  const chunks: Blob[] = [];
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
      const blob = checked.mime === 'video/webm' ? await repairWebm(checked.blob, elapsedMs) : checked.blob;
      if (!blob.size || await detectRecordingMime(blob) !== checked.mime) throw new Error('Video finalization produced an invalid container.');
      const typed = new Blob([blob], { type: checked.mime });
      const duration = await readDuration(typed);
      if (settled) return;
      settled = true;
      resolveResult({ ...checked, blob: typed, duration });
    } catch (err) { cancel(err instanceof Error ? err.message : 'Video finalization failed.'); }
  };
  document.addEventListener('visibilitychange', visibility);
  stream.getTracks().forEach(track => track.addEventListener('ended', trackEnded));
  try { rec.start(250); startedAt = performance.now(); }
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
