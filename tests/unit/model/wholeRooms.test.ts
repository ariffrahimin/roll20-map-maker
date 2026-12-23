import { expect, test } from 'vitest';
import { itemsInBox } from '../../../src/model/boxSelect';
import { wholeRooms } from '../../../src/model/wholeRooms';
import { MapBuilder } from '../../../src/templates/builder';
import { house } from './items';

const allWalls = (doc: ReturnType<typeof house>) => doc.walls.map((w) => w.id);

test('a room is whole when all its walls are picked', () => {
  const doc = house(), all = allWalls(doc);
  expect(wholeRooms(doc, all)!.rooms).toEqual([1, 2]);
  expect(wholeRooms(doc, all)!.squares).toHaveLength(25 + 20);
  expect(new Set(wholeRooms(doc, all)!.walls)).toEqual(new Set(all));
  const left = itemsInBox(doc, { x: 1.5, y: 1.5, w: 6, h: 6 });
  expect(wholeRooms(doc, left)!.rooms).toEqual([1]);
  expect(wholeRooms(doc, left)!.squares[0]).toEqual({ x: 2, y: 2 });
  for (const id of left) expect(wholeRooms(doc, left.filter((x) => x !== id))).toBeNull();
  expect(wholeRooms(doc, [])).toBeNull();
});

test('rooms that touch are told apart, and a box inside a room makes none whole', () => {
  const doc = house();
  const right = itemsInBox(doc, { x: 6.5, y: 1.5, w: 6, h: 6 });
  expect(wholeRooms(doc, right)!.rooms).toEqual([2]);
  expect(wholeRooms(doc, itemsInBox(doc, { x: 2.2, y: 2.2, w: 4.6, h: 4.6 }))).toBeNull();
});

test('a room is whole by the walls it still has, if there are two or more', () => {
  const doc = new MapBuilder('R', 20, 16, 'grass').room(2, 2, 6, 6).doc;
  doc.walls.shift();
  expect(wholeRooms(doc, allWalls(doc))!.rooms).toEqual([1]);
  doc.walls.length = 1;
  expect(wholeRooms(doc, allWalls(doc))).toBeNull();
  doc.walls.length = 0;
  expect(wholeRooms(doc, [])).toBeNull();
});

test('a wall dragged off its room no longer counts for it', () => {
  const doc = new MapBuilder('R', 20, 16, 'grass').room(2, 2, 6, 6).doc;
  const { room: _r, ...free } = doc.walls[0];
  doc.walls[0] = { ...free, points: free.points.map((p) => ({ x: p.x, y: p.y + 9 })) };
  const rest = allWalls(doc).slice(1);
  expect(wholeRooms(doc, rest)!.rooms).toEqual([1]);
  expect(wholeRooms(doc, rest)!.walls).toEqual(rest);
});

test('nothing is whole while the walls layer is closed; a closed roofs layer does not matter', () => {
  const doc = house(), all = allWalls(doc);
  doc.layers.find((l) => l.kind === 'roofs')!.hidden = true;
  expect(wholeRooms(doc, all)!.rooms).toEqual([1, 2]);
  doc.layers.find((l) => l.kind === 'walls')!.locked = true;
  expect(wholeRooms(doc, all)).toBeNull();
});
