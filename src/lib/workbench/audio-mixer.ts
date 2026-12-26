// An audio track existing on a MediaStream is not evidence that WebAudio is
// running. Some engines expose a suspended/stalled mixer with a silent track.
// Resume in the original user gesture and require a real advancing render clock.
export function waitForRunningAudioMixer(
  context: Pick<AudioContext, 'state' | 'currentTime' | 'resume'>,
  signal?: AbortSignal,
  timeoutMs = 3000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error(String(signal.reason || 'Audio preparation interrupted.'))); return; }
    if (context.state === 'closed') { reject(new Error('Audio mixer is closed.')); return; }
    const initialTime = context.currentTime;
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      clearInterval(poll);
      signal?.removeEventListener('abort', abort);
      if (error) reject(error); else resolve();
    };
    const abort = () => finish(new Error(String(signal?.reason || 'Audio preparation interrupted.')));
    const check = () => {
      if (signal?.aborted) { abort(); return; }
      if (context.state === 'closed') { finish(new Error('Audio mixer closed before playback.')); return; }
      if (context.state === 'running' && Number.isFinite(context.currentTime) && context.currentTime - initialTime >= 0.02) finish();
    };
    const deadline = setTimeout(() => finish(new Error('Audio mixer could not start. No unverified silent export was saved; check the browser audio output and retry.')), timeoutMs);
    const poll = setInterval(check, 25);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      // Call resume synchronously in the user's activation, not after a seek.
      void context.resume().then(check, () => finish(new Error('Audio mixer was blocked by the browser. No unverified silent export was saved.')));
    } catch { finish(new Error('Audio mixer could not resume.')); }
    check();
  });
}
