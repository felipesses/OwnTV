// A bounded recovery policy shared by native, HLS and MPEG-TS playback.
export const START_TIMEOUT_MS = 25_000;
export const STALL_TIMEOUT_MS = 10_000;
export const RECONNECT_DELAYS_MS = [1_000, 3_000] as const;

export interface WatchdogState { position: number; lastProgressAt: number; hasStarted: boolean }
export interface WatchdogSample { now: number; position: number; wantsPlayback: boolean; seeking: boolean; ended: boolean }

export function samplePlayback(state: WatchdogState, sample: WatchdogSample): { state: WatchdogState; stalled: boolean } {
  const { now, position, wantsPlayback, seeking, ended } = sample;
  if (!wantsPlayback || seeking || ended) {
    return { state: { ...state, position, lastProgressAt: now }, stalled: false };
  }
  if (Math.abs(position - state.position) >= 0.05) {
    return { state: { position, lastProgressAt: now, hasStarted: true }, stalled: false };
  }
  return { state, stalled: now - state.lastProgressAt >= (state.hasStarted ? STALL_TIMEOUT_MS : START_TIMEOUT_MS) };
}

export function nextRecovery(attemptIndex: number, retryCount: number, attempts: number) {
  if (retryCount < RECONNECT_DELAYS_MS.length) {
    return { kind: 'retry' as const, delayMs: RECONNECT_DELAYS_MS[retryCount], attemptIndex, retryCount: retryCount + 1 };
  }
  if (attemptIndex + 1 < attempts) {
    return { kind: 'fallback' as const, delayMs: 0, attemptIndex: attemptIndex + 1, retryCount: 0 };
  }
  return { kind: 'fail' as const, delayMs: 0, attemptIndex, retryCount };
}
