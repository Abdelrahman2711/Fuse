import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentRun, DecisionRecord, MissionSession } from '@fuse/shared';
import { buildBrainGraph, relatedTo } from './brainGraph.ts';

const mission = (id: string, stage: MissionSession['stage'], updatedAt = 1): MissionSession => ({
  id,
  title: `Title ${id}`,
  workspacePath: 'C:/a',
  worktreePath: null,
  stage,
  status: 'active',
  createdAt: 1,
  updatedAt,
});
const decision = (missionId: string): DecisionRecord => ({ missionId, checkpointId: 'scope', decisions: ['One list'], completedAt: 2 });
const run = (id: string, missionId: string): AgentRun => ({
  id,
  missionId,
  runnerId: 'managed-api',
  stage: 'build',
  status: 'succeeded',
  startedAt: 1,
  endedAt: 2,
});
const base = { workspaces: [{ path: 'C:/a', name: 'a', branch: null }], personaName: (id: string) => id };

test('every record is on the map once, with the persona it belongs to', () => {
  const { nodes, links, hidden } = buildBrainGraph({
    ...base,
    missions: [mission('one', 'build'), mission('two', 'plan')],
    runs: [run('r1', 'one'), run('gone', 'deleted')],
    decisions: [decision('one')],
  });
  assert.equal(new Set(nodes.map(({ id }) => id)).size, nodes.length);
  const regionOf = (id: string) => nodes.find((node) => node.id === id)?.regionId;
  assert.deepEqual(
    ['mission:one', 'mission:two', 'run:r1', 'decision:one:scope', 'skill:qa-audit', 'workspace:C:/a'].map(regionOf),
    ['agent', 'mentor', 'agent', 'agent', 'bot', 'workspaces'],
  );
  assert.equal(regionOf('run:gone'), undefined);
  assert.equal(hidden, 1);
  const ids = new Set(nodes.map(({ id }) => id));
  assert.ok(links.every(([from, to]) => ids.has(from) && ids.has(to)));

  // A mission lights its own records, its workspace, and its persona, and not the other mission.
  assert.deepEqual(
    [...relatedTo('mission:one', links)].sort(),
    ['decision:one:scope', 'mission:one', 'persona:agent', 'run:r1', 'workspace:C:/a'],
  );
});

test('only the newest records fit on the map, and the rest are counted', () => {
  const missions = Array.from({ length: 70 }, (_, index) => mission(`m${index}`, 'plan', index));
  const { nodes, hidden } = buildBrainGraph({ ...base, missions, runs: [], decisions: [decision('m69'), decision('m0')] });
  assert.equal(nodes.filter(({ kind }) => kind === 'mission').length, 60);
  assert.equal(nodes.filter(({ kind }) => kind === 'decision').length, 1);
  assert.equal(hidden, 11);
});
