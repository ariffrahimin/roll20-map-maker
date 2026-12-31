import { describe, expect, test } from 'vitest';
import { baseGround } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import { resizeMap } from '../../../src/model/mapSize';
import { emptyFloor, FLOORBOARDS, floorAbove, floorBelow } from '../../../src/model/newFloor';
import { applyEdgeChanges } from '../../../src/model/roomWalls';
import { planRoomChange } from '../../../src/model/rooms';
import { floorSlotFor } from '../../../src/model/floorSlot';
import { rectSquares, solidSlot, type Square } from '../../../src/model/squares';
import { name } from './items';
import type { MapDoc, Wall, WallKind } from '../../../src/model/types';
import { mapEntries, readMapEntries } from '../../../src/project/projectFile';
import { TEMPLATES } from '../../../src/templates/templates';

const ids = (stem = 'n') => { let n = 0; return () => `${stem}${n++}`; };
const newId = ids();
const box = (x: number, y: number, w: number, h: number) => rectSquares({ x, y }, { x: x + w - 1, y: y + h - 1 });
const masonry = { style: 'masonry', thickness: 'standard' } as const;

/** Draws a room of these squares, as the Rooms tool does; `walls: false` leaves out what goes around it. */
function room(doc: MapDoc, squares: Square[], look: Pick<Wall, 'style' | 'thickness'> = masonry, own = true): void {
  const { next, added, removed } = planRoomChange(doc, squares, 'add', 'thatch');
  doc.rooms = next;
  if (own) doc.walls = applyEdgeChanges(doc.walls, added, removed, newId, { ...masonry, ...look });
}
/** Two rooms that share a wall, which joining them would take away. */
function twoRooms(doc: MapDoc, a: Square[], b: Square[]): void {
  room(doc, a);
  room(doc, b);
  const other = Math.max(...doc.rooms!.ids) + 1;
  for (const s of b) doc.rooms!.ids[s.y * doc.width + s.x] = other;
}
const squaresOf = (doc: MapDoc) => [...(doc.rooms?.ids ?? [])].flatMap((id, i) => (id ? [`${i % doc.width},${Math.floor(i / doc.width)}`] : []));
const pieces = (doc: MapDoc) => doc.walls.flatMap((w) => w.kinds.map((kind, i) => {
  const [a, b] = [w.points[i], w.points[i + 1]].sort((p, q) => p.x - q.x || p.y - q.y);
  return { kind, a, b, long: Math.hypot(b.x - a.x, b.y - a.y), style: w.style, thickness: w.thickness };
}));
const long = (doc: MapDoc, kind?: WallKind) => pieces(doc).filter((p) => !kind || p.kind === kind).reduce((n, p) => n + p.long, 0);
const kindsIn = (doc: MapDoc) => new Set(pieces(doc).map((p) => p.kind));
const put = (doc: MapDoc, a: [number, number], b: [number, number], kind: WallKind) => {
  const [p, q] = [a, b].map(([x, y]) => ({ x, y }));
  const w = doc.walls.find((x) => x.points.length === 2 && (p.y === q.y ? x.points.every((o) => o.y === p.y) && x.points[0].x <= p.x && x.points[1].x >= q.x : x.points.every((o) => o.x === p.x) && x.points[0].y <= p.y && x.points[1].y >= q.y))!;
  w.points = [w.points[0], p, q, w.points[1]];
  w.kinds = ['wall', kind, 'wall'];
};

describe('the floor above', () => {
  test('is one room with the outer walls and windows of the house', () => {
    const doc = createMap({ width: 14, height: 10 });
    twoRooms(doc, box(2, 2, 4, 4), box(6, 2, 4, 4));
    put(doc, [6, 3], [6, 4], 'door');
    put(doc, [3, 6], [4, 6], 'door');
    put(doc, [3, 2], [4, 2], 'window');
    put(doc, [10, 3], [10, 4], 'secret');
    const before = structuredClone(doc), up = floorAbove(doc, [], newId);
    expect(doc).toEqual(before);
    expect(squaresOf(up)).toEqual(squaresOf(doc));
    expect(new Set(up.rooms!.ids)).toEqual(new Set([0, 1]));
    expect(long(up)).toBe(24);
    expect(kindsIn(up)).toEqual(new Set(['wall', 'window']));
    expect(pieces(up).filter((p) => p.kind === 'window')).toEqual([{ kind: 'window', a: { x: 3, y: 2 }, b: { x: 4, y: 2 }, long: 1, ...masonry }]);
    expect(up.walls.every((w) => w.room && w.style === 'masonry' && w.thickness === 'standard')).toBe(true);
    expect(new Set(up.walls.map((w) => w.id)).size).toBe(up.walls.length);
  });

  test('is a room as the Rooms tool draws it', () => {
    const doc = createMap({ width: 12, height: 10 });
    room(doc, [...box(2, 2, 6, 3), ...box(2, 5, 3, 3)]);
    const up = floorAbove(doc, [], newId), { roofs: _r, ...rooms } = doc.rooms!;
    expect(up.rooms).toEqual(rooms);
    const plain = (d: MapDoc) => d.walls.map(({ id: _id, ...w }) => w).map((w) => JSON.stringify(w)).sort();
    expect(plain(up)).toEqual(plain(doc));
  });

  test('a window at half a square stays there, and side by side they stay two', () => {
    const doc = createMap({ width: 12, height: 10 });
    room(doc, box(2, 2, 6, 4));
    put(doc, [3.5, 2], [4.5, 2], 'window');
    const top = doc.walls.find((w) => w.kinds.length === 3)!;
    top.points.splice(3, 0, { x: 5.5, y: 2 });
    top.kinds.splice(2, 0, 'window');
    expect(pieces(floorAbove(doc, [], newId)).filter((p) => p.kind === 'window').map((p) => [p.a.x, p.b.x])).toEqual([[3.5, 4.5], [4.5, 5.5]]);
  });

  test('each part of the wall keeps its look', () => {
    const doc = createMap({ width: 12, height: 10 });
    room(doc, box(2, 2, 6, 4));
    doc.walls = doc.walls.flatMap((w): Wall[] => (w.points.every((p) => p.y === 2) ? [
      { id: 'a', room: true, points: [{ x: 2, y: 2 }, { x: 5, y: 2 }], kinds: ['wall'], ...masonry },
      { id: 'b', room: true, points: [{ x: 5, y: 2 }, { x: 8, y: 2 }], kinds: ['wall'], style: 'wood', thickness: 'thin' },
    ] : [w]));
    const up = floorAbove(doc, [], newId);
    expect(pieces(up).filter((p) => p.a.y === 2 && p.b.y === 2).map((p) => [p.a.x, p.b.x, p.style, p.thickness])).toEqual([[2, 5, 'masonry', 'standard'], [5, 8, 'wood', 'thin']]);
  });

  test('a hand-drawn wall on the outside counts too, one across a room does not', () => {
    const doc = createMap({ width: 12, height: 10 });
    room(doc, box(2, 2, 4, 4), masonry, false);
    doc.walls.push({ id: 'h', points: [{ x: 1, y: 2 }, { x: 9, y: 2 }], kinds: ['wall'], style: 'rough', thickness: 'thick' }, { id: 'x', points: [{ x: 2, y: 4 }, { x: 6, y: 4 }], kinds: ['wall'] }, { id: 's', points: [{ x: 1, y: 1 }, { x: 7, y: 7 }], kinds: ['wall'] });
    const up = floorAbove(doc, [], newId);
    expect(long(up)).toBe(16);
    expect(pieces(up).every((p) => p.style === 'rough' && p.thickness === 'thick')).toBe(true);
  });

  test('a courtyard has walls around it and is no room, and two houses stay two', () => {
    const doc = createMap({ width: 20, height: 12 });
    room(doc, box(1, 1, 5, 5).filter((s) => s.x !== 3 || s.y !== 3));
    room(doc, box(6, 6, 3, 3));
    room(doc, box(12, 2, 3, 3));
    const up = floorAbove(doc, [], newId);
    expect(squaresOf(up)).not.toContain('3,3');
    expect(long(up)).toBe(20 + 4 + 12 + 12);
    // The first two touch at a corner only.
    expect(new Set(up.rooms!.ids).size - 1).toBe(3);
  });

  test('a side without a wall gets one, in the look most of the house has', () => {
    const doc = createMap({ width: 12, height: 10 });
    room(doc, box(2, 2, 6, 4), { style: 'wood', thickness: 'thick' });
    doc.walls = doc.walls.filter((w) => !w.points.every((p) => p.x === 2));
    doc.walls.find((w) => w.points.every((p) => p.x === 8))!.style = 'rough';
    const up = floorAbove(doc, [], newId);
    expect(long(up)).toBe(20);
    expect(pieces(up).filter((p) => p.a.x === 2 && p.b.x === 2)).toEqual([{ kind: 'wall', a: { x: 2, y: 2 }, b: { x: 2, y: 6 }, long: 4, style: 'wood', thickness: 'thick' }]);
    doc.walls = [];
    expect(pieces(floorAbove(doc, [], newId)).every((p) => p.style === 'masonry' && p.thickness === 'standard')).toBe(true);
  });

  test('with rooms selected only their houses go up, whole', () => {
    const doc = createMap({ width: 20, height: 10 });
    twoRooms(doc, box(1, 1, 3, 3), box(4, 1, 3, 3));
    room(doc, box(12, 2, 3, 3));
    doc.objects.push({ id: 'o', asset: 'starter:crate', pos: { x: 13, y: 3 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    const around = doc.walls.filter((w) => w.points.every((p) => p.x <= 4)).map((w) => w.id);
    expect(squaresOf(floorAbove(doc, around, newId))).toHaveLength(18);
    expect(squaresOf(floorAbove(doc, ['o'], newId))).toHaveLength(27);
  });

  test('has boards in the house, rock older versions show around it, and nothing else', () => {
    const doc = TEMPLATES.find((t) => t.id === 'crossing-inn')!.build();
    doc.origin = { x: 2, y: -1 };
    doc.names = { items: [name('n', 3, 3)] };
    const up = floorAbove(doc, [], newId), fresh = createMap({ width: doc.width, height: doc.height });
    expect(baseGround(up).slots.slice(0, 3)).toEqual(['starter:solid-rock', FLOORBOARDS, null]);
    for (const s of box(0, 0, up.width, up.height)) expect(solidSlot(up, s)).toBe(up.rooms!.ids[s.y * up.width + s.x] ? 1 : 0);
    const { rooms, walls: _w, origin, ...rest } = up, { walls: _f, ...bare } = fresh;
    expect(rooms!.roofs).toBeUndefined();
    expect(origin).toEqual(doc.origin);
    expect({ ...rest, layers: rest.layers.slice(1) }).toEqual({ ...bare, layers: bare.layers.slice(1) });
  });

  test('without a house is open everywhere', () => {
    const doc = createMap({ width: 8, height: 6 });
    doc.walls.push({ id: 'h', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'] });
    const up = floorAbove(doc, [], newId);
    expect([up.walls, squaresOf(up)]).toEqual([[], []]);
    expect(box(0, 0, 8, 6).every((s) => solidSlot(up, s) === 0)).toBe(true);
  });
});

test('the floor below is solid rock', () => {
  const doc = createMap({ width: 9, height: 7 });
  doc.origin = { x: 1, y: 1 };
  room(doc, box(2, 2, 3, 3));
  const down = floorBelow(doc);
  expect(down.cave!.fill).toBe(true);
  expect(down.cave!.mask.some((c) => c)).toBe(false);
  expect(down.cave!.mask).toHaveLength(9 * 7 * 64);
  expect([down.width, down.height, down.origin, down.rooms, down.walls, down.objects]).toEqual([9, 7, { x: 1, y: 1 }, undefined, [], []]);
  expect(baseGround(down).slots[0]).toBe('starter:cave-rock');
  expect(floorSlotFor(down, 'starter:flagstone')).toEqual({ slot: 1, assign: true });
});

test('an empty floor has the size and first corner of the map: open to be above, rock below', () => {
  const doc = createMap({ width: 9, height: 7 });
  doc.origin = { x: 1, y: 1 };
  room(doc, box(2, 2, 3, 3));
  const up = emptyFloor(doc, 'above');
  expect([up.width, up.height, up.origin, up.rooms, up.walls, up.cave]).toEqual([9, 7, { x: 1, y: 1 }, undefined, [], undefined]);
  expect(baseGround(up).slots).toEqual(['starter:solid-rock', ...Array(7).fill(null)]);
  expect(rectSquares({ x: 0, y: 0 }, { x: 8, y: 6 }).every((s) => solidSlot(up, s) === 0)).toBe(true);
  expect(emptyFloor(doc, 'below')).toEqual(floorBelow(doc));
});

describe.each(TEMPLATES.map((t) => [t.id, t] as const))('%s', (_id, t) => {
  test('has a floor above that can be saved, resized and built on', () => {
    const doc = t.build(), up = floorAbove(doc, [], newId);
    expect(squaresOf(up)).toEqual(squaresOf(doc));
    expect([...kindsIn(up)].every((k) => k === 'wall' || k === 'window')).toBe(true);
    up.floor = { building: 'b', level: 1, open: true };
    expect(readMapEntries(mapEntries(up))).toEqual(up);
    const at = squaresOf(up)[0];
    if (at) {
      const [x, y] = at.split(',').map(Number), d = structuredClone(up), of = up.rooms!.ids[y * up.width + x];
      const { next, added, removed } = planRoomChange(d, [{ x, y }], 'add');
      expect(added).toEqual([]);
      d.rooms = next;
      d.walls = applyEdgeChanges(d.walls, added, removed, newId, masonry);
      expect(of).toBeGreaterThan(0);
      expect(long(d)).toBeCloseTo(long(up));
      expect(long(d, 'window')).toBeCloseTo(long(up, 'window'));
    }
    const grown = structuredClone(up);
    resizeMap(grown, { width: up.width + 3, height: up.height + 2, keepX: 2, keepY: 2 }, newId)!.do(grown);
    expect(long(grown)).toBeCloseTo(long(up));
    expect(solidSlot(grown, { x: 0, y: 0 })).toBe(0);
  });
});
