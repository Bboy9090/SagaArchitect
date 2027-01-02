// Wall-clock presentation scheduler. A paint slot is not an encoded frame:
// MediaRecorder and the compositor may still drop, duplicate or vary frames.
export function createFramePacer(startMs: number, from: number, until: number, fps = 30, progressIntervalMs = 100) {
  if (![startMs, from, until, fps, progressIntervalMs].every(Number.isFinite) || from < 0 || until <= from || fps <= 0 || progressIntervalMs <= 0)
    throw new Error('Invalid frame pacing interval.');
  let lastSlot = -1, lastProgress = -Infinity, lastClock = startMs, finished = false;
  let paints = 0, missedSlots = 0;
  return {
    tick(nowMs: number) {
      if (finished || !Number.isFinite(nowMs) || nowMs < lastClock) return null;
      lastClock = nowMs;
      const elapsed = (nowMs - startMs) / 1000;
      const time = Math.min(until, from + elapsed);
      const done = time >= until;
      // Tiny tolerance avoids floating-point rejection of an exact boundary.
      const slot = Math.floor(elapsed * fps + 1e-7);
      if (!done && slot <= lastSlot) return null;
      missedSlots += Math.max(0, slot - lastSlot - 1);
      lastSlot = slot;
      paints++;
      const progress = done || nowMs - lastProgress >= progressIntervalMs - 1e-7;
      if (progress) lastProgress = nowMs;
      finished = done;
      return { time, progress, done };
    },
    // Schedule against an absolute deadline (including a fractional final slot),
    // never the duration of the previous draw. Late callbacks skip old slots.
    nextDelayMs(nowMs: number) {
      if (finished || !Number.isFinite(nowMs)) return null;
      const next = startMs + Math.min((until - from) * 1000, (lastSlot + 1) * 1000 / fps);
      return Math.max(1, Math.ceil(next - nowMs));
    },
    stats: () => ({ paints, missedSlots }),
  };
}

// Preview remains synchronized to the compositor. During recording, request
// canvas paints on wall-clock deadlines independently of display refresh.
// This is a scheduling request, not a guarantee that the encoder emits frames.
export function schedulePlaybackFrame(pacer: ReturnType<typeof createFramePacer>, recording: boolean, step: (now: number) => void) {
  if (recording) {
    const delay = pacer.nextDelayMs(performance.now());
    if (delay === null) return () => {};
    const timer = setTimeout(() => step(performance.now()), delay);
    return () => clearTimeout(timer);
  }
  const raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
