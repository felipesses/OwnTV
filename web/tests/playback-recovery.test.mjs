import test from 'node:test';
import assert from 'node:assert/strict';
import { samplePlayback, nextRecovery, START_TIMEOUT_MS, STALL_TIMEOUT_MS } from '../src/lib/playbackRecovery.ts';
const initial = () => ({ position: 0, lastProgressAt: 0, hasStarted: false });
const sample = (state, now, position, options = {}) => samplePlayback(state, { now, position, wantsPlayback: true, seeking: false, ended: false, ...options });
test('startup stalls at bounded deadline', () => {
  assert.equal(sample(initial(), START_TIMEOUT_MS - 1, 0).stalled, false);
  assert.equal(sample(initial(), START_TIMEOUT_MS, 0).stalled, true);
});
test('progress renews deadline; playback stall is detected', () => {
  const state = sample(initial(), 1000, 1).state;
  assert.equal(state.hasStarted, true);
  assert.equal(sample(state, 1000 + STALL_TIMEOUT_MS - 1, 1).stalled, false);
  assert.equal(sample(state, 1000 + STALL_TIMEOUT_MS, 1).stalled, true);
  const renewed = sample(state, 1000 + STALL_TIMEOUT_MS, 2);
  assert.equal(renewed.stalled, false);
  assert.equal(renewed.state.lastProgressAt, 1000 + STALL_TIMEOUT_MS);
});
test('paused, seeking and ended playback do not trigger recovery', () => {
  for (const flag of [{ wantsPlayback: false }, { seeking: true }, { ended: true }]) {
    const result = sample(initial(), 60_000, 0, flag);
    assert.equal(result.stalled, false);
    assert.equal(sample(result.state, 60_001, 0).stalled, false);
  }
});
test('retry same candidate twice with increasing delay, then fallback, then fail', () => {
  assert.deepEqual(nextRecovery(0, 0, 2), { kind: 'retry', delayMs: 1000, attemptIndex: 0, retryCount: 1 });
  assert.deepEqual(nextRecovery(0, 1, 2), { kind: 'retry', delayMs: 3000, attemptIndex: 0, retryCount: 2 });
  assert.deepEqual(nextRecovery(0, 2, 2), { kind: 'fallback', delayMs: 0, attemptIndex: 1, retryCount: 0 });
  assert.equal(nextRecovery(1, 2, 2).kind, 'fail');
});
