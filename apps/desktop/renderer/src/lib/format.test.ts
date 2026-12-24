import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AgentRun, LIFECYCLE_STAGES, type MissionSession } from '@fuse/shared';
import { formatBytes, missionTitle, shortCpuName, shortGpuName, stageState } from './format.ts';

test('CPU names lose the marketing words but keep the model', () => {
  const cases: [string, string][] = [
    ['13th Gen Intel(R) Core(TM) i7-1355U', 'i7-1355U'],
    ['Intel(R) Core(TM) i3-10110U CPU @ 2.10GHz', 'i3-10110U'],
    ['Intel(R) Core(TM) Ultra 7 155H', 'Core Ultra 7 155H'],
    ['Intel(R) Xeon(R) CPU E5-2680 v4 @ 2.40GHz', 'Xeon E5-2680 v4'],
    ['AMD Ryzen 9 7900X 12-Core Processor', 'Ryzen 9 7900X'],
    ['AMD Ryzen 7 7840HS w/ Radeon 780M Graphics', 'Ryzen 7 7840HS'],
    ['AMD Ryzen Threadripper PRO 7995WX 96-Cores', 'Ryzen Threadripper PRO 7995WX'],
    ['Apple M3 Pro', 'Apple M3 Pro'],
    ['AMD Processor', 'AMD Processor'],
  ];
  for (const [full, short] of cases) assert.equal(shortCpuName(full), short);
});

test('GPU names lose the marketing words but keep the model', () => {
  const cases: [string, string][] = [
    ['Intel(R) Iris(R) Xe Graphics', 'Intel Iris Xe'],
    ['Intel(R) UHD Graphics 620', 'Intel UHD Graphics 620'],
    ['NVIDIA GeForce RTX 4070', 'RTX 4070'],
    ['NVIDIA GeForce RTX 5090 Laptop GPU', 'RTX 5090 Laptop'],
    ['AMD Radeon(TM) Graphics', 'AMD Radeon'],
    ['Apple M3 Pro', 'Apple M3 Pro'],
  ];
  for (const [full, short] of cases) assert.equal(shortGpuName(full), short);
});

test('sizes use one decimal from 1 GB up', () => {
  assert.equal(formatBytes(3.32e9), '3.1 GB');
  assert.equal(formatBytes(31.7 * 1024 ** 3), '31.7 GB');
  assert.equal(formatBytes(512 * 1024 ** 2), '512 MB');
});

test('a mission is named after the first line of its idea, cut between words', () => {
  assert.equal(missionTitle('  Add   dark mode\nwith a switch'), 'Add dark mode');
  const long = missionTitle(`Let people export, filter, ${'and share '.repeat(12)}`);
  assert.ok(long.length <= 81 && long.endsWith('share…'), long);
  assert.equal(missionTitle('x'.repeat(300)).length, 81);
});

test('earlier stages can be read, later ones are locked, and a spec that never ran was skipped', () => {
  const mission: MissionSession = {
    id: 'm', title: 't', workspacePath: '/w', worktreePath: null, stage: 'build', status: 'active', createdAt: 1, updatedAt: 1,
  };
  const run: AgentRun = {
    id: 'r', missionId: 'm', runnerId: 'claude', stage: 'plan', status: 'succeeded', startedAt: 1, endedAt: 2,
  };
  const states = (runs: AgentRun[]) => LIFECYCLE_STAGES.map((stage) => stageState(stage, mission, runs));
  assert.deepEqual(states([run]), ['done', 'skipped', 'current', 'locked', 'locked']);
  assert.deepEqual(states([run, { ...run, stage: 'spec' }]), ['done', 'done', 'current', 'locked', 'locked']);
});
