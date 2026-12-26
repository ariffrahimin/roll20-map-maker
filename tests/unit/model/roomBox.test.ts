import { expect, test } from 'vitest';
import { roomBox } from '../../../src/model/roomBox';
import { createMap } from '../../../src/model/mapDoc';
import { MapBuilder } from '../../../src/templates/builder';
import type { MapDoc } from '../../../src/model/types';

type P = [number, number];
const at = ([x, y]: P) => ({ x, y });
/** A room on squares 1..3, 1..3: its walls stand at x = 1 and 4, y = 1 and 4. */
const roomTo4 = () => new MapBuilder('R', 14, 14, 'grass').room(1, 1, 3, 3).doc;
/** The first and last column, then the first and last row, of the box. */
const box = (doc: MapDoc, a: P, b: P): [P, P] => {
  const { from, to } = roomBox(doc, at(a), at(b));
  return [[Math.min(from.x, to.x), Math.max(from.x, to.x)], [Math.min(from.y, to.y), Math.max(from.y, to.y)]];
};

test.each([
  [[4.2, 1.5], [7.5, 3.5], [4, 7]], [[3.8, 1.5], [7.5, 3.5], [4, 7]], // just inside and just outside the old room: a neighbour
  [[3.5, 1.5], [7.5, 3.5], [3, 7]], // clearly inside: joins
  [[7.5, 1.5], [3.7, 3.5], [4, 7]], [[7.5, 1.5], [4.3, 3.5], [4, 7]], // ending at the wall
  [[3.6, 1.5], [7.5, 3.5], [4, 7]], [[7.5, 1.5], [3.6, 3.5], [4, 7]], // 0.4 still counts
  [[4.2, 1.5], [1.3, 3.5], [1, 3]], [[0.7, 1.5], [4.3, 3.5], [1, 3]], // over the room itself, from wall to wall
] as [P, P, P][])('a box from %j to %j beside a room that ends at x = 4 covers columns %j', (a, b, columns) => {
  expect(box(roomTo4(), a, b)[0]).toEqual(columns);
  // The same with rows, on the room's lower wall.
  expect(box(roomTo4(), [a[1], a[0]], [b[1], b[0]])[1]).toEqual(columns);
});

test('a start above a taller neighbour still snaps to its wall; one that never comes beside it does not', () => {
  expect(box(roomTo4(), [3.8, 0.5], [7.5, 2.5])).toEqual([[4, 7], [0, 2]]);
  expect(box(roomTo4(), [3.8, 6.5], [7.5, 8.5])).toEqual([[3, 7], [6, 8]]);
});

test('a start at a corner, on both its lines, begins at the corner wherever round it the press is', () => {
  for (const x of [3.8, 4.2]) for (const y of [3.8, 4.2]) expect(box(roomTo4(), [x, y], [7.5, 7.5]), `${x}, ${y}`).toEqual([[4, 7], [4, 7]]);
});

test('a box along a wall is one square wide, on the side it ends', () => {
  for (const [x0, x1, column] of [[4.2, 4.3, 4], [4.3, 4.2, 4], [3.8, 4.1, 4], [4.1, 3.8, 3], [3.7, 3.8, 3], [4.2, 4.2, 4]]) {
    expect(box(roomTo4(), [x0, 1.5], [x1, 3.5]), `${x0} to ${x1}`).toEqual([[column, column], [1, 3]]);
  }
});

test('without rooms, and on lines where no room ends, it is the squares under the pointer, also off the map', () => {
  for (const [a, b, want] of [[[2.9, 2.1], [6.1, 4.9], [[2, 6], [2, 4]]], [[6.1, 4.9], [2.9, 2.1], [[2, 6], [2, 4]]], [[-1.5, 3.2], [2.2, 15.5], [[-2, 2], [3, 15]]]] as [P, P, [P, P]][]) {
    expect(box(createMap({ width: 14, height: 14 }), a, b)).toEqual(want);
  }
  expect(box(roomTo4(), [6.9, 1.5], [9.1, 3.5])).toEqual([[6, 9], [1, 3]]);
});

test('from 0.3 outside a finished house to 0.3 outside is that house, its inner walls left out', () => {
  const house = new MapBuilder('H', 14, 14, 'grass').room(2, 2, 6, 6).room(7, 2, 10, 6).doc;
  expect(box(house, [1.7, 1.7], [11.3, 7.3])).toEqual([[2, 10], [2, 6]]);
  expect(box(house, [11.3, 7.3], [1.7, 1.7])).toEqual([[2, 10], [2, 6]]);
});

test('a room at the map’s edge, and a box that leaves the map', () => {
  const doc = new MapBuilder('E', 8, 8, 'grass').room(0, 0, 3, 3).doc;
  expect(box(doc, [-0.3, 4.2], [3.7, 6.5])).toEqual([[0, 3], [4, 6]]);
  expect(box(doc, [3.8, 1.5], [9.5, 9.5])).toEqual([[4, 9], [1, 9]]);
});

test('an end on a wall at the map’s edge stays on the map, however shallow the box', () => {
  const doc = new MapBuilder('E', 14, 14, 'grass').room(0, 0, 3, 3).room(10, 0, 13, 3).room(0, 10, 3, 13).doc;
  for (const [a, b, want] of [
    [[0.2, 4.2], [-0.1, 8.5], [[0, 0], [4, 8]]],
    [[-0.1, 4.2], [0.2, 8.5], [[0, 0], [4, 8]]],
    [[13.8, 4.2], [14.1, 8.5], [[13, 13], [4, 8]]],
    [[14.1, 4.2], [13.8, 8.5], [[13, 13], [4, 8]]],
    [[13.7, 4.2], [14, 8.5], [[13, 13], [4, 8]]],
    [[4.3, 0.3], [9.5, -0.2], [[4, 9], [0, 0]]],
    [[4.3, 13.8], [9.5, 14.2], [[4, 9], [13, 13]]],
    // From the edge outwards: still the squares along it.
    [[0.3, 4.2], [-0.6, 8.5], [[-1, 0], [4, 8]]],
    // All of it off the map: nothing on the map, whatever stands at the edge.
    [[-0.3, 0.5], [-3, 3.4], [[-3, -1], [0, 3]]],
    [[-0.3, 4.2], [-0.35, 8.5], [[-1, -1], [4, 8]]],
    [[14.3, 4.2], [14.35, 8.5], [[14, 14], [4, 8]]],
  ] as [P, P, [P, P]][]) expect.soft(box(doc, a, b), `${a} to ${b}`).toEqual(want);
});
