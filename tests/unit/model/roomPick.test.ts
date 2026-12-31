import { expect, test } from 'vitest';
import { itemsInBox } from '../../../src/model/boxSelect';
import { pickRooms, roomsAt, roomsBeside } from '../../../src/model/roomPick';
import type { Layer, MapDoc } from '../../../src/model/types';
import { wholeRooms } from '../../../src/model/wholeRooms';
import { MapBuilder } from '../../../src/templates/builder';
import { crate, house, light, path, wall } from './items';
import { grove } from './woods';

const plain = (width = 24, height = 20) => new MapBuilder('R', width, height, 'grass');
const layer = (doc: MapDoc, kind: Layer['kind'], patch: Partial<Layer>) => { for (const l of doc.layers) if (l.kind === kind) Object.assign(l, patch); };
/** The room at a square. */
const roomOf = (doc: MapDoc, x: number, y: number) => doc.rooms!.ids[y * doc.width + x];

test('the rooms at a place: all under one roof, else the one of the square, else none', () => {
  const doc = house();
  expect(roomsAt(doc, { x: 3, y: 3 })).toEqual([1, 2]);
  // The roof reaches past the walls.
  expect(roomsAt(doc, { x: 1.8, y: 3 })).toEqual([1, 2]);
  expect(roomsAt(doc, { x: 15, y: 3 })).toEqual([]);
  layer(doc, 'roofs', { hidden: true });
  expect(roomsAt(doc, { x: 3, y: 3 })).toEqual([1]);
  expect(roomsAt(doc, { x: 7.1, y: 3 })).toEqual([2]);
  for (const p of [{ x: 1.8, y: 3 }, { x: -0.1, y: 3 }, { x: 24.1, y: 3 }, { x: 3, y: 20 }]) expect(roomsAt(doc, p)).toEqual([]);
  expect(roomsAt(plain().doc, { x: 3, y: 3 })).toEqual([]);
});

test('beside a wall it is the room behind it, also past a corner and at the edge of the map', () => {
  const doc = plain(10, 10).room(0, 0, 3, 3).room(6, 0, 9, 3).doc;
  expect(roomsBeside(doc, { x: 4.15, y: 2 })).toEqual([1]);
  expect(roomsBeside(doc, { x: 5.85, y: 2 })).toEqual([2]);
  expect(roomsBeside(doc, { x: 4.1, y: 4.1 })).toEqual([1]);
  expect(roomsBeside(doc, { x: -0.15, y: 2 })).toEqual([1]);
  expect(roomsBeside(doc, { x: 10.15, y: 2 })).toEqual([2]);
  expect(roomsBeside(doc, { x: 2, y: 8 })).toEqual([]);
});

test('a room is picked as a box round it would, less what lies outside', () => {
  const doc = house();
  // On a chair, on the walls, and on the line between the rooms; outside the room, but in the box.
  doc.objects.push(crate('in', 3.5, 3.5), crate('on wall', 2, 4), crate('between', 7, 3), crate('out', 1.7, 4), crate('far', 8.5, 3.5));
  doc.lights.push(light('lamp', 4.5, 4.5), light('torch', 4.5, 7), light('lantern', 4.5, 7.3));
  doc.paths = [path('rug', [3, 3], [5, 5]), path('road', [4.5, 5], [4.5, 7.4])];
  const box = { x: 1.5, y: 1.5, w: 6, h: 6 }, outside = ['out', 'lantern', 'road'];
  expect(itemsInBox(doc, box)).toEqual(expect.arrayContaining(outside));
  expect(pickRooms(doc, [1])).toEqual(itemsInBox(doc, box).filter((id) => !outside.includes(id)));
  expect(pickRooms(doc, [1, 2])).toEqual(itemsInBox(doc, { ...box, w: 10 }).filter((id) => !outside.includes(id)));
  expect(pickRooms(doc, [])).toEqual([]);
  expect(wholeRooms(doc, pickRooms(doc, [1]))!.rooms).toEqual([1]);
  expect(wholeRooms(doc, pickRooms(doc, [2]))!.rooms).toEqual([2]);
  expect(wholeRooms(doc, pickRooms(doc, [1, 2]))!.rooms).toEqual([1, 2]);
});

test('a room that shares walls on three sides is picked alone', () => {
  // Rooms to the left, above and to the right, wider or taller than the one in the middle.
  const doc = plain().room(6, 6, 9, 9).room(2, 4, 5, 12).room(6, 2, 14, 5).room(10, 6, 13, 9).doc, middle = roomOf(doc, 6, 6);
  expect(new Set([middle, roomOf(doc, 2, 4), roomOf(doc, 6, 2), roomOf(doc, 10, 6)]).size).toBe(4);
  expect(wholeRooms(doc, pickRooms(doc, [middle]))!.rooms).toEqual([middle]);
});

test('an L-shaped room leaves what lies in its corner', () => {
  const doc = plain().room(2, 2, 3, 9).room(2, 8, 9, 9).doc;
  doc.objects.push(crate('in', 8.5, 8.5), crate('out', 7, 4));
  doc.paths = [path('along', [3, 3], [3, 9], [9, 9]), path('across', [3, 3], [9, 9])];
  const ids = pickRooms(doc, [1]);
  expect(ids).toEqual(expect.arrayContaining(['in', 'along']));
  expect(ids).not.toContain('out');
  // Both its ends lie in the room, the way between them doesn't.
  expect(ids).not.toContain('across');
});

test('a room that stands wholly inside another comes along with what is in it', () => {
  // A ring two squares wide round a room of 4 by 4: all the walls of that one are the ring's, too.
  const doc = plain().room(2, 2, 9, 3).room(2, 2, 3, 9).room(8, 2, 9, 9).room(2, 8, 9, 9).room(4, 4, 7, 7).doc;
  const ring = roomOf(doc, 2, 2), inner = roomOf(doc, 5, 5);
  doc.objects.push(crate('chair', 5.5, 5.5));
  const ids = pickRooms(doc, [ring]);
  expect(wholeRooms(doc, ids)!.rooms).toEqual([ring, inner].sort((a, b) => a - b));
  expect(ids).toContain('chair');
  expect(wholeRooms(doc, pickRooms(doc, [inner]))!.rooms).toEqual([inner]);
});

test('all rooms that the picked ones enclose come along, however many; not one that has a way out', () => {
  const ring = (open: boolean) => {
    const b = plain().room(2, 2, 11, 3).room(2, 2, 3, 9).room(2, 8, 11, 9);
    return open ? b : b.room(10, 2, 11, 9);
  };
  const things = [crate('one', 5.5, 5.5), crate('two', 8.5, 5.5), crate('yard', 8.5, 4.5)];
  const all = (doc: MapDoc, picked: number[]) => { doc.objects.push(...things); const ids = pickRooms(doc, picked); return [wholeRooms(doc, ids)!.rooms, things.map((o) => o.id).filter((id) => ids.includes(id))]; };
  const sorted = (...ids: number[]) => ids.sort((a, b) => a - b);

  // Two side by side fill the ring: the wall between them is not the ring's.
  const two = ring(false).room(4, 4, 6, 7).room(7, 4, 9, 7).doc;
  expect(all(two, [roomOf(two, 2, 2)])).toEqual([sorted(roomOf(two, 2, 2), roomOf(two, 5, 5), roomOf(two, 8, 5)), ['one', 'two', 'yard']]);
  // One stands free in the ring's yard, which is no room itself.
  const free = ring(false).room(5, 5, 6, 6).doc;
  expect(all(free, [roomOf(free, 2, 2)])).toEqual([sorted(roomOf(free, 2, 2), roomOf(free, 5, 5)), ['one']]);
  const out = ring(true).room(4, 4, 6, 7).room(7, 4, 9, 7).doc;
  expect(all(out, [roomOf(out, 2, 2)])).toEqual([[roomOf(out, 2, 2)], []]);
  // In the corner of the map a room still has the map's edge.
  const inCorner = plain(10, 10).room(3, 0, 3, 3).room(0, 3, 3, 3).room(0, 0, 2, 2).doc;
  expect(all(inCorner, [roomOf(inCorner, 3, 3)])[0]).toEqual([roomOf(inCorner, 3, 3)]);
});

test('a room wall with a door off the grid is picked; a roof is not', () => {
  const doc = plain().room(2, 2, 6, 6, { roof: 'slate' }).doc, top = doc.walls.find((w) => w.points.every((p) => p.y === 2))!;
  Object.assign(top, { points: [2, 3.3, 4.3, 7].map((x) => ({ x, y: 2 })), kinds: ['wall', 'door', 'wall'] });
  expect(pickRooms(doc, [1]).sort()).toEqual(doc.walls.map((w) => w.id).sort());
});

test('hand-drawn walls that lie wholly on the room come along: a partition, one from wall to wall, one in place of a side', () => {
  const doc = house(), before = doc.walls.length;
  doc.walls.push(wall('partition', [3, 4], [5, 4], [5, 5.5]), wall('across', [2, 5], [7, 5]), wall('slanted', [2, 2], [5, 6]), wall('side', [2, 2], [7, 2]), wall('round', [2, 2], [7, 2], [7, 7], [2, 7], [2, 2]));
  // From the house outwards, along its front and on, touching a corner only, in the other room, and through both.
  doc.walls.push(wall('fence', [2, 4], [0, 4]), wall('on', [2, 7], [14, 7]), wall('corner', [2, 2], [0, 0]), wall('far', [8, 3], [9, 3]), wall('through', [3, 3], [9, 3]));
  const hand = (rooms: number[]) => pickRooms(doc, rooms).filter((id) => doc.walls.findIndex((w) => w.id === id) >= before);
  expect(hand([1])).toEqual(['partition', 'across', 'slanted', 'side', 'round']);
  expect(hand([2])).toEqual(['far']);
  expect(hand([1, 2])).toEqual(['partition', 'across', 'slanted', 'side', 'round', 'far', 'through']);
  expect(wholeRooms(doc, pickRooms(doc, [1]))!.rooms).toEqual([1]);
  // The room's own wall there is gone, as where a wall was drawn first and the room along it.
  doc.walls = doc.walls.filter((w) => !w.room || !w.points.every((p) => p.y === 2 && p.x <= 7));
  expect(hand([1])).toContain('side');
  expect(wholeRooms(doc, pickRooms(doc, [1]))!.rooms).toEqual([1]);
});

test('a hand-drawn wall round the corner of an L-shaped room, outside it, stays', () => {
  const doc = plain().room(2, 2, 3, 9).room(2, 8, 9, 9).doc;
  doc.walls.push(wall('shortcut', [3, 3], [9, 9]), wall('inside', [3, 3], [3, 9], [9, 9]));
  const ids = pickRooms(doc, [1]);
  expect(ids).toContain('inside');
  expect(ids).not.toContain('shortcut');
});

test('what is on hidden or locked layers stays unpicked', () => {
  const doc = house();
  doc.objects.push(crate('in', 3.5, 3.5));
  doc.lights.push(light('lamp', 4.5, 4.5));
  doc.paths = [path('rug', [3, 3], [5, 5])];
  layer(doc, 'walls', { locked: true });
  expect(pickRooms(doc, [1])).toEqual(['in', 'rug', 'lamp']);
  layer(doc, 'objects', { hidden: true });
  expect(pickRooms(doc, [1])).toEqual(['lamp']);
  layer(doc, 'lights', { locked: true });
  expect(pickRooms(doc, [1])).toEqual([]);
});

test('a scatter area is picked with the rooms when all of it lies on their squares', () => {
  const doc = house();
  // The rooms are on 2..6 and 7..10, both on 2..6; the door to the south is at 4.5.
  doc.scatter = [
    grove(doc, 'rubble', 3, 3, 5, 5), grove(doc, 'to the walls', 2, 2, 7, 7), grove(doc, 'both', 5, 3, 9, 5),
    grove(doc, 'out of the door', 4, 5, 5, 7.125), grove(doc, 'outside', 14, 3, 16, 5),
  ];
  const areas = (rooms: number[]) => pickRooms(doc, rooms).filter((id) => doc.scatter!.some((a) => a.id === id));
  expect(areas([1])).toEqual(['rubble', 'to the walls']);
  expect(areas([2])).toEqual([]);
  expect(areas([1, 2])).toEqual(['rubble', 'to the walls', 'both']);
  // It is no reason to call the room whole or not.
  expect(wholeRooms(doc, pickRooms(doc, [1]))!.rooms).toEqual([1]);
  layer(doc, 'objects', { locked: true });
  expect(areas([1, 2])).toEqual([]);
});

test('an area with a hole over a room next door is judged by its cells, not by the box around it', () => {
  const doc = plain().room(2, 2, 4, 9).room(5, 2, 12, 4).room(5, 5, 12, 9).doc, l = grove(doc, 'l', 3, 3, 4, 9), top = grove(doc, 'top', 3, 3, 12, 4);
  const mask = l.mask.map((v, i) => v | top.mask[i]);
  doc.scatter = [{ ...l, mask }];
  expect(pickRooms(doc, [roomOf(doc, 2, 2), roomOf(doc, 5, 2)])).toContain('l');
  expect(pickRooms(doc, [roomOf(doc, 2, 2), roomOf(doc, 5, 5)])).not.toContain('l');
});
