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
    // A single render quantum or short burst is not proof that the graph can
    // sustain real-time recording. Observe a bounded, real-time interval.
    const observationMs = 250;
    const toleranceSeconds = 0.075;
    let observedAt: number | undefined;
    let observedAudio: number | undefined;
    let bestAdvance = 0;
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
      const now = performance.now();
      const audio = context.currentTime;
      if (context.state !== 'running' || !Number.isFinite(audio)) {
        observedAt = undefined; observedAudio = undefined; return;
      }
      if (observedAt === undefined || observedAudio === undefined || audio < observedAudio) {
        observedAt = now; observedAudio = audio; return;
      }
      const wall = (now - observedAt) / 1000;
      if (wall < observationMs / 1000) return;
      const advance = audio - observedAudio;
      bestAdvance = Math.max(bestAdvance, advance);
      if (Math.abs(advance - wall) <= toleranceSeconds) { finish(); return; }
      // Permit recovery from a transient startup stall, but do not admit a
      // burst followed by a stationary graph.
      observedAt = now; observedAudio = audio;
    };
    const deadline = setTimeout(() => finish(new Error(`Audio mixer could not start a sustained real-time clock (best observed advance: ${bestAdvance.toFixed(3)} s). No unverified silent export was saved; check the browser audio output and retry.`)), timeoutMs);
    const poll = setInterval(check, 25);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      // Call resume synchronously in the user's activation, not after a seek.
      void context.resume().then(check, () => finish(new Error('Audio mixer was blocked by the browser. No unverified silent export was saved.')));
    } catch { finish(new Error('Audio mixer could not resume.')); }
    check();
  });
}
