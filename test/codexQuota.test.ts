import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCodexQuota, quotaRotationState, quotaState } from '../src/core/codexQuota';

test('Codex rotation uses both thresholds and requires confirmed quota for a candidate', () => {
  const quota = parseCodexQuota({
    rateLimits: {
      primary: { usedPercent: 85, windowDurationMins: 300 },
      secondary: { usedPercent: 75, windowDurationMins: 10_080 },
    },
  });
  const result = { state: 'available' as const, quota };
  assert.equal(quotaRotationState(result, 85, 100), 'blocked');
  assert.equal(quotaRotationState(result, 100, 75), 'blocked');
  assert.equal(quotaRotationState(result, 86, 76), 'available');
  assert.equal(quotaRotationState({ state: 'exhausted' }, 100, 100), 'blocked');
  assert.equal(quotaRotationState({}, 100, 100), 'unknown');
});

test('Codex account quota preserves percentages and converts reset timestamps', () => {
  const quota = parseCodexQuota({
    rateLimitsByLimitId: {
      codex: {
        planType: 'plus',
        primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: 1_800_000_000 },
        secondary: { usedPercent: 82, windowDurationMins: 10_080 },
      },
    },
  }, 123);
  assert.equal(quota?.plan, 'plus');
  assert.equal(quota?.updatedAt, 123);
  assert.deepEqual(quota?.windows.map(window => [window.label, window.usedPercent, window.resetsAt]), [
    ['5h', 0, 1_800_000_000_000],
    ['7d', 82, undefined],
  ]);
  assert.equal(parseCodexQuota({ rateLimits: { primary: { usedPercent: null } } }), undefined);
});

test('Codex quota requires usable data and checks both windows', () => {
  assert.equal(quotaState({}), undefined);
  assert.equal(quotaState({ rateLimits: { primary: { usedPercent: 55 }, secondary: {} } }), undefined);
  assert.equal(quotaState({ rateLimits: { primary: { usedPercent: 55 }, secondary: null } }), 'available');
  assert.equal(quotaState({ rateLimits: { primary: { usedPercent: 55 }, secondary: { usedPercent: 100 } } }), 'exhausted');
  assert.equal(quotaState({ rateLimits: { rateLimitReachedType: 'codexRateLimits' } }), 'exhausted');
});

test('Codex quota uses the Codex bucket when multiple buckets are returned', () => {
  assert.equal(quotaState({
    rateLimits: { primary: { usedPercent: 100 } },
    rateLimitsByLimitId: { codex: { primary: { usedPercent: 25 } } },
  }), 'available');
});
