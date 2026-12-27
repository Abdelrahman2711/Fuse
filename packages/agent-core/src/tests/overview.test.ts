import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AttentionFacts, attentionOf, recentDays } from '@fuse/shared';

/** A mission that is ready to ship. Each test changes what its rule is about. */
const READY: AttentionFacts = {
  stage: 'ship',
  status: 'active',
  specLocked: true,
  readyToLock: false,
  lastSpeaker: 'mentor',
  buildAllowed: true,
  lastRun: 'succeeded',
  built: true,
  checks: 'passed',
};
const attention = (change: Partial<AttentionFacts>) => attentionOf({ ...READY, ...change });

test('a mission that is not active needs nothing', () => {
  for (const status of ['paused', 'completed', 'failed'] as const) assert.equal(attention({ status }), null);
});

test('nothing is needed while a build runs', () => {
  assert.equal(attention({ lastRun: 'running' }), null);
});

test('before the lock, the user locks the spec or answers the mentor', () => {
  assert.equal(attention({ specLocked: false, readyToLock: true }), 'lock-spec');
  assert.equal(attention({ specLocked: false, lastSpeaker: 'mentor' }), 'answer-mentor');
  assert.equal(attention({ specLocked: false, lastSpeaker: 'user' }), null);
  assert.equal(attention({ specLocked: false, lastSpeaker: null }), null);
});

test('a locked spec needs the permission to build', () => {
  assert.equal(attention({ buildAllowed: false }), 'allow-build');
});

test('a failed build is named, also when an earlier one finished', () => {
  assert.equal(attention({ lastRun: 'failed', built: true }), 'build-failed');
});

test('a mission without a finished build needs one', () => {
  assert.equal(attention({ lastRun: null, built: false }), 'start-build');
  assert.equal(attention({ lastRun: 'cancelled', built: false }), 'start-build');
});

test('a finished build needs its checks, then the merge', () => {
  assert.equal(attention({ checks: 'none' }), 'run-checks');
  assert.equal(attention({ checks: 'failed' }), 'checks-failed');
  assert.equal(attention({ checks: 'passed' }), 'ship');
});

test('the rules apply in order', () => {
  // Every rule fits at first. Taking one away at a time shows the next.
  const facts: AttentionFacts = {
    stage: 'plan',
    status: 'completed',
    specLocked: false,
    readyToLock: true,
    lastSpeaker: 'mentor',
    buildAllowed: false,
    lastRun: 'running',
    built: false,
    checks: 'none',
  };
  const steps: [Partial<AttentionFacts>, ReturnType<typeof attentionOf>][] = [
    [{}, null],
    [{ status: 'active' }, null],
    [{ lastRun: 'failed' }, 'lock-spec'],
    [{ readyToLock: false }, 'answer-mentor'],
    [{ specLocked: true }, 'allow-build'],
    [{ buildAllowed: true }, 'build-failed'],
    [{ lastRun: 'cancelled' }, 'start-build'],
    [{ built: true }, 'run-checks'],
  ];
  for (const [change, expected] of steps) assert.equal(attentionOf(Object.assign(facts, change)), expected);
});

test('days start at local midnight, and a clock change makes one shorter or longer', () => {
  const before = process.env.TZ;
  process.env.TZ = 'Europe/Berlin';
  try {
    const hours = (days: number[]) => days.slice(1).map((day, index) => (day - (days[index] ?? 0)) / 3_600_000);
    // The clocks went forward on 29 March 2026, and back on 25 October 2026.
    assert.deepEqual(hours(recentDays(3, new Date(2026, 2, 30, 0, 0).getTime())), [24, 23, 24]);
    assert.deepEqual(hours(recentDays(3, new Date(2026, 9, 26, 23, 59).getTime())), [24, 25, 24]);
    const days = recentDays(7, new Date(2026, 0, 3, 12).getTime());
    assert.equal(days.length, 8);
    assert.equal(days[0], new Date(2025, 11, 28).getTime(), 'also across a year');
    assert.equal(days[7], new Date(2026, 0, 4).getTime());
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});
