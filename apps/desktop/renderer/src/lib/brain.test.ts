import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBrainShape, layoutBrain } from './brain.ts';

const shape = buildBrainShape();
const region = (id: string, count: number, lower = false) => ({
  id,
  lower,
  color: [0.1, 0.2, 0.3] as const,
  itemIds: Array.from({ length: count }, (_, index) => `${id}-${index}`),
});

test('the surface is whole numbers of triangles over finite points', () => {
  assert.ok(shape.positions.every(Number.isFinite) && shape.normals.every(Number.isFinite));
  assert.equal(shape.triangles.length % 3, 0);
  assert.ok(shape.triangles.every((index) => index < shape.positions.length / 3));
  assert.equal(shape.dots.length, shape.parts.length * 3);
});

test('every item gets its own place, and every region a name', () => {
  const { items, anchors, owners } = layoutBrain(shape, [region('a', 20), region('b', 3), region('c', 2, true)]);
  assert.equal(items.length, 25);
  assert.equal(new Set(items.map(({ position }) => position.join())).size, 25);
  assert.deepEqual([...new Set(anchors.map(({ regionId }) => regionId))], ['a', 'b', 'c']);
  // The items of the lower region are behind and below, and own no dot of the cerebrum.
  assert.ok(items.slice(23).every(({ position }) => position[1] < 0 && position[2] < 0));
  owners.forEach((owner, dot) => assert.equal(owner >= 23, shape.parts[dot] !== 0));
});

test('a brain without items still draws', () => {
  const { items, anchors, owners, colors } = layoutBrain(shape, [region('a', 0), region('b', 0, true)]);
  assert.deepEqual([items, anchors], [[], []]);
  assert.ok(owners.every((owner) => owner === -1));
  assert.ok(colors.every((value) => value > 0));
});
