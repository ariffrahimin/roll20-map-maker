import { expect, test } from 'vitest';
import { clipWall } from '../../../src/model/wallClip';
import type { Wall, WallKind } from '../../../src/model/types';
import { wall } from './items';

const clip = (w: Wall) => { let n = 0; return clipWall(w, 10, 8, () => `new${n++}`); };
const kinds = (w: Wall, ...k: WallKind[]): Wall => ({ ...w, kinds: k });

test('a wall inside comes back as it is, also when it lies along the edge', () => {
  for (const w of [wall('a', [1, 1], [5, 1], [5, 6]), wall('b', [0, 0], [10, 0], [10, 8], [0, 8], [0, 0])]) {
    const out = clip(w);
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(w);
  }
});

test('a wall crossing one side ends there and keeps its id and look', () => {
  const w: Wall = { ...wall('a', [4, 2], [13, 2], [13, 5]), room: true, style: 'wood', thickness: 'thick' };
  expect(clip(w)).toEqual([{ ...w, points: [{ x: 4, y: 2 }, { x: 10, y: 2 }], kinds: ['wall'] }]);
  expect(w.points).toHaveLength(3);
});

test('a slanted wall crossing two sides is cut at both, exactly on the edges', () => {
  const [w, ...more] = clip(wall('a', [-2, 3], [4, 10]));
  expect(more).toEqual([]);
  expect(w.points[0]).toEqual({ x: 0, y: 5.333333 });
  expect(w.points[1]).toEqual({ x: 2.285714, y: 8 });
});

test('a wall that leaves and comes back becomes two', () => {
  const out = clip(kinds(wall('a', [8, 1], [12, 1], [12, 4], [7, 4], [7, 6]), 'wall', 'wall', 'window', 'wall'));
  expect(out).toEqual([
    wall('a', [8, 1], [10, 1]),
    kinds(wall('new0', [10, 4], [7, 4], [7, 6]), 'window', 'wall'),
  ]);
});

test('nothing is left of a wall outside, or of one that only touches the edge', () => {
  expect(clip(wall('a', [11, 1], [14, 5]))).toEqual([]);
  expect(clip(wall('a', [-1, -1], [12, -1]))).toEqual([]);
  expect(clip(wall('a', [10, 3], [12, 3]))).toEqual([]);
  // Passes the corner without entering.
  expect(clip(wall('a', [-1, 1], [1, -1]))).toEqual([]);
});

test('a part along the edge stays when the rest goes', () => {
  expect(clip(wall('a', [10, 1], [10, 5], [13, 5]))).toEqual([wall('a', [10, 1], [10, 5])]);
});

test('a door cut in half stays a door', () => {
  const w = kinds(wall('a', [7, 3], [9, 3], [11, 3], [12, 3]), 'wall', 'door', 'wall');
  expect(clip(w)).toEqual([kinds(wall('a', [7, 3], [9, 3], [10, 3]), 'wall', 'door')]);
});
