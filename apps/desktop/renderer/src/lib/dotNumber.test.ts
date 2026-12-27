import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DOT_ROWS, layoutDots } from './dotNumber.ts';
import { formatNumber } from './format.ts';

/** The dots as they look, one string per row. */
function draw(value: number): string[] {
  const { columns, dots } = layoutDots(formatNumber(value));
  const lit = new Set(dots.map(([x, y]) => `${x},${y}`));
  return Array.from({ length: DOT_ROWS }, (_, y) =>
    Array.from({ length: columns }, (_, x) => (lit.has(`${x},${y}`) ? '#' : '.')).join(''),
  );
}

test('zero is one digit', () => {
  assert.deepEqual(draw(0), ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.']);
});

test('thousands get a comma', () => {
  assert.deepEqual(draw(1234), [
    '..#.......###..#####....#.',
    '.##......#...#....#....##.',
    '..#..........#...#....#.#.',
    '..#.........#.....#..#..#.',
    '..#....#...#.......#.#####',
    '..#....#..#....#...#....#.',
    '.###..#..#####..###.....#.',
  ]);
});

test('a number that is too wide for its card stays whole, so the drawing can shrink to fit', () => {
  const { columns, dots } = layoutDots(formatNumber(Number.MAX_SAFE_INTEGER - 1));
  // 16 digits and 5 commas, with a gap between each two.
  assert.equal(columns, 16 * 5 + 5 * 2 + 20);
  assert.ok(dots.every(([x, y]) => x >= 0 && x < columns && y >= 0 && y < DOT_ROWS));
  assert.equal(Math.max(...dots.map(([x]) => x)), columns - 1, 'the last digit reaches the edge');
});
