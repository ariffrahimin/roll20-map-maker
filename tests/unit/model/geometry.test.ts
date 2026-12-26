import { expect, test } from 'vitest';
import { clampToMap, segmentsOf, snapPoint } from '../../../src/model/geometry';
import { createMap } from '../../../src/model/mapDoc';
import type { WallKind } from '../../../src/model/types';

test('snaps near a vertex to the vertex', () => {
  expect(snapPoint({ x: 3.1, y: 4.15 }, { free: false })).toEqual({ x: 3, y: 4 });
  expect(snapPoint({ x: 2.85, y: 4.9 }, { free: false })).toEqual({ x: 3, y: 5 });
});

test('snaps to the nearest grid crossing from anywhere', () => {
  expect(snapPoint({ x: 2.4, y: 3.6 }, { free: false })).toEqual({ x: 2, y: 4 });
  expect(snapPoint({ x: 3.4, y: 4.3 }, { free: false })).toEqual({ x: 3, y: 4 });
  expect(snapPoint({ x: 6.6, y: 2.45 }, { free: false })).toEqual({ x: 7, y: 2 });
});

test('free mode leaves point alone', () => {
  expect(snapPoint({ x: 3.5, y: 4.3 }, { free: true })).toEqual({ x: 3.5, y: 4.3 });
  expect(snapPoint({ x: 2.4, y: 3.6 }, { free: true })).toEqual({ x: 2.4, y: 3.6 });
});

test('clampToMap clamps outside points to the edge', () => {
  const d = createMap({ width: 10, height: 5 });
  expect(clampToMap({ x: -2, y: 7 }, d)).toEqual({ x: 0, y: 5 });
  expect(clampToMap({ x: 12, y: 3 }, d)).toEqual({ x: 10, y: 3 });
  expect(clampToMap({ x: 4, y: 2 }, d)).toEqual({ x: 4, y: 2 });
});

test('segmentsOf pairs points with kinds', () => {
  const w = { id: 'w', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], kinds: ['wall', 'door'] as WallKind[] };
  const segs = segmentsOf(w);
  expect(segs.map((s) => s.kind)).toEqual(['wall', 'door']);
  expect(segs[1]).toEqual({ a: { x: 1, y: 0 }, b: { x: 1, y: 1 }, kind: 'door' });
});
