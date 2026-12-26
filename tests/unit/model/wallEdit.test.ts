import { expect, test } from 'vitest';
import { clampDelta, cornerAt, slideOpening } from '../../../src/model/wallEdit';
import type { Vec2, Wall, WallKind } from '../../../src/model/types';

const wall = (pts: [number, number][], kinds: WallKind[], id = 'w'): Wall => ({ id, points: pts.map(([x, y]) => ({ x, y })), kinds });
const xy = (w: Pick<Wall, 'points'>) => w.points.map((p) => [p.x, p.y]);

test('a door slides along its wall by whole squares, keeping its width', () => {
  const w = wall([[0, 0], [2, 0], [3, 0], [6, 0]], ['wall', 'door', 'wall']);
  const r = slideOpening(w, 1, { x: 1.4, y: 0.3 }, false);
  expect(xy(r)).toEqual([[0, 0], [3, 0], [4, 0], [6, 0]]);
  expect(r.kinds).toEqual(['wall', 'door', 'wall']);
});

test('a door stops at the end of its wall', () => {
  const w = wall([[0, 0], [2, 0], [3, 0], [6, 0]], ['wall', 'door', 'wall']);
  const r = slideOpening(w, 1, { x: 10, y: 0 }, false);
  expect(xy(r)).toEqual([[0, 0], [5, 0], [6, 0]]);
  expect(r.kinds).toEqual(['wall', 'door']);
});

test('a door stops at another opening', () => {
  const w = wall([[0, 0], [1, 0], [2, 0], [4, 0], [5, 0], [6, 0]], ['wall', 'door', 'wall', 'window', 'wall']);
  const r = slideOpening(w, 1, { x: 5, y: 0 }, false);
  expect(xy(r)).toEqual([[0, 0], [3, 0], [4, 0], [5, 0], [6, 0]]);
  expect(r.kinds).toEqual(['wall', 'door', 'window', 'wall']);
});

test('a door stays on its straight stretch: corners stop it', () => {
  const w = wall([[0, 0], [1, 0], [2, 0], [4, 0], [4, 4]], ['wall', 'window', 'wall', 'wall']);
  const r = slideOpening(w, 1, { x: 5, y: 3 }, false);
  expect(xy(r)).toEqual([[0, 0], [3, 0], [4, 0], [4, 4]]);
  expect(r.kinds).toEqual(['wall', 'window', 'wall']);
});

test('free sliding (Alt) does not snap', () => {
  const w = wall([[0, 0], [2, 0], [3, 0], [6, 0]], ['wall', 'door', 'wall']);
  const r = slideOpening(w, 1, { x: 0.4, y: 0 }, true);
  expect(xy(r)).toEqual([[0, 0], [2.4, 0], [3.4, 0], [6, 0]]);
});

test('sliding follows the wall direction, whichever way it was drawn', () => {
  const w = wall([[6, 0], [4, 0], [3, 0], [0, 0]], ['wall', 'door', 'wall']);
  const r = slideOpening(w, 1, { x: -1, y: 0 }, false);
  expect(xy(r)).toEqual([[6, 0], [3, 0], [2, 0], [0, 0]]);
  expect(r.kinds).toEqual(['wall', 'door', 'wall']);
});

test('joins along the stretch are kept, except the moved opening\'s old ends', () => {
  const w = wall([[0, 0], [1, 0], [2, 0], [3, 0], [6, 0]], ['wall', 'door', 'wall', 'wall']);
  const r = slideOpening(w, 1, { x: 3, y: 0 }, false);
  expect(xy(r)).toEqual([[0, 0], [3, 0], [4, 0], [5, 0], [6, 0]]);
  expect(r.kinds).toEqual(['wall', 'wall', 'door', 'wall']);
});

test('a plain wall segment does not slide', () => {
  const w = wall([[0, 0], [6, 0]], ['wall']);
  expect(xy(slideOpening(w, 0, { x: 2, y: 0 }, false))).toEqual([[0, 0], [6, 0]]);
});

test('cornerAt finds joined corners and skips door and window ends', () => {
  const a = wall([[1, 1], [5, 1]], ['wall'], 'a');
  const b = wall([[5, 1], [5, 3], [5, 4], [5, 6]], ['wall', 'door', 'wall'], 'b');
  const c = cornerAt([a, b], { x: 5.05, y: 1.02 }, 0.12);
  expect(c?.pos).toEqual({ x: 5, y: 1 });
  expect(c?.refs).toEqual([{ wallId: 'a', index: 1 }, { wallId: 'b', index: 0 }]);
  expect(cornerAt([a, b], { x: 5, y: 3 }, 0.12)).toBe(null);
  expect(cornerAt([a, b], { x: 3, y: 1 }, 0.12)).toBe(null);
});

test('clampDelta keeps every point on the map', () => {
  const pts: Vec2[] = [{ x: 1, y: 1 }, { x: 8, y: 2 }];
  expect(clampDelta(pts, { x: 5, y: -3 }, 10, 10)).toEqual({ x: 2, y: -1 });
  expect(clampDelta(pts, { x: -1, y: 1 }, 10, 10)).toEqual({ x: -1, y: 1 });
});

test('an opening slides like a door and stops at one', () => {
  const w = wall([[0, 0], [1, 0], [2, 0], [4, 0], [5, 0], [6, 0]], ['wall', 'opening', 'wall', 'door', 'wall']);
  const r = slideOpening(w, 1, { x: 5, y: 0 }, false);
  expect(xy(r)).toEqual([[0, 0], [3, 0], [4, 0], [5, 0], [6, 0]]);
  expect(r.kinds).toEqual(['wall', 'opening', 'door', 'wall']);
});

test('a point inside the new place of an opening goes; one at its edge or past it stays', () => {
  const w = wall([[0, 0], [2, 0], [4, 0], [5, 0], [9, 0]], ['wall', 'window', 'wall', 'wall']);
  const to = (x: number, free = false) => { const r = slideOpening(w, 1, { x, y: 0 }, free); return [xy(r).map(([v]) => v), r.kinds]; };
  expect(to(2)).toEqual([[0, 4, 6, 9], ['wall', 'window', 'wall']]);
  expect(to(1)).toEqual([[0, 3, 5, 9], ['wall', 'window', 'wall']]);
  expect(to(3)).toEqual([[0, 5, 7, 9], ['wall', 'window', 'wall']]);
  expect(to(4)).toEqual([[0, 5, 6, 8, 9], ['wall', 'wall', 'window', 'wall']]);
  expect(to(1.5, true)).toEqual([[0, 3.5, 5.5, 9], ['wall', 'window', 'wall']]);
});
