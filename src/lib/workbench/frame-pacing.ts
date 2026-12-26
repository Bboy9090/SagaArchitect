// Wall-clock presentation scheduler. A paint slot is not an encoded frame:
// MediaRecorder and the compositor may still drop, duplicate or vary frames.
export function createFramePacer(startMs: number, from: number, until: number, fps = 30) {
  if (![startMs, from, until, fps].every(Number.isFinite) || from < 0 || until <= from || fps <= 0)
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
      const progress = done || nowMs - lastProgress >= 100 - 1e-7;
      if (progress) lastProgress = nowMs;
      finished = done;
      return { time, progress, done };
    },
    stats: () => ({ paints, missedSlots }),
  };
}
