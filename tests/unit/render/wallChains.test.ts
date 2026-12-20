import { expect, test } from 'vitest';
import { joinRuns } from '../../../src/render/wallChains';

const P = (x: number, y: number) => ({ x, y });

test('two walls meeting at a corner become one line through the corner', () => {
  const chains = joinRuns([[P(1, 1), P(4, 1)], [P(1, 1), P(1, 4)]]);
  expect(chains).toEqual([{ points: [P(4, 1), P(1, 1), P(1, 4)], closed: false }]);
});

test('the four sides of a room become one closed loop', () => {
  const chains = joinRuns([
    [P(1, 1), P(3, 1)],
    [P(1, 3), P(3, 3)],
    [P(1, 1), P(1, 3)],
    [P(3, 1), P(3, 3)],
  ]);
  expect(chains).toHaveLength(1);
  expect(chains[0].closed).toBe(true);
  expect(chains[0].points).toHaveLength(4);
  expect(new Set(chains[0].points.map((p) => `${p.x},${p.y}`))).toEqual(new Set(['1,1', '3,1', '3,3', '1,3']));
});

test('a wall that ends where it started is closed, without repeating its first point', () => {
  const chains = joinRuns([[P(0, 0), P(2, 0), P(2, 2), P(0, 0)]]);
  expect(chains).toEqual([{ points: [P(0, 0), P(2, 0), P(2, 2)], closed: true }]);
});

test('ends that meet three or more walls, and loose ends, are left as they are', () => {
  const t = [[P(0, 0), P(2, 0)], [P(2, 0), P(4, 0)], [P(2, 0), P(2, 3)]];
  expect(joinRuns(t)).toEqual(t.map((points) => ({ points, closed: false })));
  expect(joinRuns([[P(0, 0), P(5, 0)]])).toEqual([{ points: [P(0, 0), P(5, 0)], closed: false }]);
});

test('ends a hair apart (floating point) still join; ends a step apart do not', () => {
  expect(joinRuns([[P(0, 0), P(1, 0)], [P(1 + 1e-9, 0), P(1, 1)]])).toHaveLength(1);
  expect(joinRuns([[P(0, 0), P(1, 0)], [P(1.1, 0), P(1.1, 1)]])).toHaveLength(2);
});
