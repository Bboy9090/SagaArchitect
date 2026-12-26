// A decoded frame at an in-point is only preflight. During capture, every
// video source must actually play, deliver current data and cover its trim.
export interface SourcePlaybackSnapshot {
  currentTime: number;
  readyState: number;
  seeking: boolean;
  paused: boolean;
  ended: boolean;
  videoWidth: number;
  videoHeight: number;
  error: unknown;
}
const startupGraceMs = 250, coverageToleranceSeconds = 0.20, maxDriftSeconds = 0.35;

export function createSourceCaptureGuard(name: string, inPoint: number, outPoint: number, nowMs: number) {
  let lastAdvanceAt = nowMs;
  let lastTime = inPoint;
  let lastDecoded: number | undefined;
  let unavailableSince: number | undefined;
  const fail = (reason: string) => new Error(`${name}: ${reason}. No partial video was saved.`);
  return {
    inspect(source: SourcePlaybackSnapshot, expectedTime: number, now: number): boolean {
      if (source.error || !Number.isFinite(source.currentTime)) throw fail('source playback failed');
      if (source.currentTime > lastTime + 0.005) {
        lastTime = source.currentTime;
        lastAdvanceAt = now;
      }
      // Decoder reported current data, is not seeking, and is actually playing.
      // Do not draw a black/stale frame just because metadata is available.
      const ready = source.readyState >= 2 && !source.seeking && !source.paused &&
        source.videoWidth > 0 && source.videoHeight > 0 &&
        Math.abs(source.currentTime - expectedTime) <= maxDriftSeconds;
      if (source.ended && expectedTime < outPoint - coverageToleranceSeconds)
        throw fail('source ended before its trim endpoint');
      if (now - lastAdvanceAt > startupGraceMs && expectedTime < outPoint - 0.01)
        throw fail('source playback clock stalled');
      if (!ready) {
        unavailableSince ??= now;
        if (now - unavailableSince > startupGraceMs) throw fail('source frame unavailable or out of sync');
        return false;
      }
      unavailableSince = undefined;
      lastDecoded = source.currentTime;
      return true;
    },
    assertComplete() {
      if (lastDecoded === undefined || lastDecoded < outPoint - coverageToleranceSeconds)
        throw fail('source trim endpoint was not covered by decoded playback');
    },
  };
}
