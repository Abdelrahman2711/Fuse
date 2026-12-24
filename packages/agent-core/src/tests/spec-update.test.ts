import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySpecUpdate, isReadyToLock, readSpecUpdate, SPEC_CHECKPOINTS, type SpecUpdate, specProgress } from '@fuse/shared';
import { createMissionSpec, lockMissionSpec } from '../mentor/spec-state.ts';

const start = () => createMissionSpec({ missionId: 'm', title: 'New mission', idea: '' });
const update = (value: object): SpecUpdate => {
  const read = readSpecUpdate(value);
  assert.ok(read);
  return read;
};

test('reads only what fits and drops the rest', () => {
  assert.equal(readSpecUpdate(null), null);
  assert.equal(readSpecUpdate('hi'), null);
  assert.equal(readSpecUpdate({}), null);
  assert.equal(readSpecUpdate({ title: ' ', checkpoints: [{ id: 'nope', decisions: ['x'] }, { id: 'pitch', decisions: [] }, 3] }), null);
  assert.deepEqual(update({ title: 'A\n b', checkpoints: [{ id: 'pitch', decisions: [' One ', 7, ''], complete: 'yes' }], milestones: [{ tasks: ['x'] }, { title: 'M' }] }), {
    title: 'A b',
    idea: null,
    checkpoints: [{ id: 'pitch', decisions: ['One'], complete: false }],
    mustHaves: [],
    cutList: [],
    milestones: [{ title: 'M', tasks: [] }],
  });
});

test('checkpoints complete in any order, and only with something in them', () => {
  let spec = applySpecUpdate(start(), update({ title: 'Plant app', idea: 'Water plants', checkpoints: [{ id: 'stack', decisions: ['Electron'], complete: true }] }), 5);
  assert.equal(spec.title, 'Plant app');
  assert.equal(spec.currentCheckpoint, 'problem');
  assert.deepEqual(specProgress(spec).completedCheckpoints, [6]);

  spec = applySpecUpdate(spec, update({ checkpoints: [{ id: 'scope', decisions: ['Small'], complete: true }, { id: 'review', decisions: ['Blue'], complete: true }] }), 6);
  assert.equal(spec.checkpoints.scope.completedAt, null, 'a scope needs a must-have');
  assert.equal(spec.checkpoints.review.completedAt, null, 'only the lock completes the review');

  spec = applySpecUpdate(spec, update({ checkpoints: [{ id: 'stack', decisions: ['Tauri'], complete: false }] }), 7);
  assert.deepEqual(spec.checkpoints.stack, { decisions: ['Tauri'], completedAt: 5 }, 'a correction keeps it done');
});

test('a finished spec can be locked, and never changes after that', () => {
  const spec = applySpecUpdate(
    start(),
    update({
      title: 'Plant app',
      idea: 'Water plants',
      checkpoints: SPEC_CHECKPOINTS.map(({ id }) => ({ id, decisions: ['Decided'], complete: true })),
      mustHaves: ['Reminders'],
      milestones: [{ title: 'First', tasks: ['Remind'] }],
    }),
    1,
  );
  assert.equal(spec.currentCheckpoint, 'review');
  assert.ok(isReadyToLock(spec));
  assert.deepEqual([specProgress(spec).completedCheckpoints.length, specProgress(spec).readyToComplete], [10, true]);
  const locked = lockMissionSpec(spec, 2);
  assert.equal(applySpecUpdate(locked, update({ title: 'Other' }), 3), locked);
});
