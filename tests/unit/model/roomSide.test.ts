import { describe, expect, test } from 'vitest';
import { stampCave } from '../../../src/model/caves';
import { addWall, deleteWall, placeOpening, setCave, setRooms, setSegmentKind } from '../../../src/model/commands';
import { History, type Command } from '../../../src/model/history';
import { baseGround, ensureGround } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import type { Placed } from '../../../src/model/placeItems';
import { withRoofs } from '../../../src/model/roofs';
import { emptyRooms, planRoomChange, type Edge } from '../../../src/model/rooms';
import { applyEdgeChanges, unitEdges, type WallEdge } from '../../../src/model/roomWalls';
import { moveSide, sideOf, sideRange, sideShape, type RoomSide } from '../../../src/model/roomSide';
import { CELLS_PER_SQUARE, emptyMask } from '../../../src/model/scatterMask';
import { fillSquares, rectSquares, solidSlot, type Square } from '../../../src/model/squares';
import type { MapDoc, PaintLayer, Wall, WallKind } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';
import { checkRooms, edgeName, roomEdges, snapshot, wall } from './items';

type Done = Exclude<Placed, { notice: string }>;
let n = 0;
const id = () => `new${++n}`;

const ownerAt = (doc: MapDoc, x: number, y: number) => (x < 0 || y < 0 || x >= doc.width || y >= doc.height ? 0 : doc.rooms!.ids[y * doc.width + x]);
const sides = (doc: MapDoc, e: Edge): [number, number] => [e.dir === 'h' ? ownerAt(doc, e.x, e.y - 1) : ownerAt(doc, e.x - 1, e.y), ownerAt(doc, e.x, e.y)];
const isOutline = (doc: MapDoc, e: Edge) => sides(doc, e)[0] !== sides(doc, e)[1];
const allEdges = (doc: MapDoc): Edge[] => {
  const out: Edge[] = [];
  for (let y = 0; y <= doc.height; y++) for (let x = 0; x <= doc.width; x++) {
    if (x < doc.width) out.push({ dir: 'h', x, y });
    if (y < doc.height) out.push({ dir: 'v', x, y });
  }
  return out;
};

/** The room wall with this unit edge. */
const wallAt = (doc: MapDoc, dir: 'h' | 'v', x: number, y: number): Wall => doc.walls.find((w) => w.room && unitEdges(w)?.some((e) => e.dir === dir && e.x === x && e.y === y))!;
const edgeAt = (doc: MapDoc, dir: 'h' | 'v', x: number, y: number): WallEdge | undefined => roomEdges(doc).find((e) => e.dir === dir && e.x === x && e.y === y);
const sizeOf = (doc: MapDoc, room: number) => {
  const own = [...doc.rooms!.ids].flatMap((r, i) => (r === room ? [{ x: i % doc.width, y: Math.floor(i / doc.width) }] : []));
  const xs = own.map((s) => s.x), ys = own.map((s) => s.y);
  return { w: Math.max(...xs) - Math.min(...xs) + 1, h: Math.max(...ys) - Math.min(...ys) + 1 };
};
/** Makes the edge a door, window or opening, as a click on it does. */
function open(doc: MapDoc, dir: 'h' | 'v', x: number, y: number, kind: WallKind = 'door'): void {
  const w = wallAt(doc, dir, x, y), i = w.points.findIndex((a, k) => k < w.kinds.length && unitEdges({ ...w, points: [a, w.points[k + 1]], kinds: [w.kinds[k]] })!.some((e) => e.x === x && e.y === y));
  placeOpening(w.id, i, { x, y }, dir === 'h' ? { x: x + 1, y } : { x, y: y + 1 }, kind).do(doc);
}
/** Takes one edge out of the room walls. */
const gap = (doc: MapDoc, dir: 'h' | 'v', x: number, y: number) => void (doc.walls = applyEdgeChanges(doc.walls, [], [{ dir, x, y }], id));

const LOOK = { style: 'masonry', thickness: 'thick' } as const, WOOD = { style: 'wood', thickness: 'thin' } as const;
/** A map from a picture: a letter is a room (A is 1), a dot is ground. Each room has a floor of its own: slot 1 for A. */
function drawn(...rows: string[]): MapDoc {
  const doc = createMap({ width: rows[0].length, height: rows.length }), g = baseGround(doc);
  doc.rooms = emptyRooms(doc);
  rows.forEach((row, y) => [...row].forEach((c, x) => {
    const room = c === '.' ? 0 : c.charCodeAt(0) - 64;
    doc.rooms!.ids[y * doc.width + x] = room;
    if (!room) return;
    g.slots[room] = `starter:floor-${c}`;
    fillSquares(doc, [{ x, y }], room);
  }));
  const edges = allEdges(doc).filter((e) => isOutline(doc, e));
  for (const e of edges) { if (e.dir === 'h') doc.rooms.h[e.y * doc.width + e.x] = 1; else doc.rooms.v[e.y * (doc.width + 1) + e.x] = 1; }
  doc.walls = applyEdgeChanges([], edges, [], id, LOOK);
  return doc;
}
const letters = (doc: MapDoc, at: (s: Square) => number) =>
  Array.from({ length: doc.height }, (_, y) => Array.from({ length: doc.width }, (_x, x) => at({ x, y })).map((k) => (k ? String.fromCharCode(64 + k) : '.')).join(''));
const picture = (doc: MapDoc) => letters(doc, (s) => ownerAt(doc, s.x, s.y));
const floors = (doc: MapDoc) => letters(doc, (s) => solidSlot(doc, s));
const roofs = (doc: MapDoc) => letters(doc, (s) => doc.rooms!.roofs?.[s.y * doc.width + s.x] ?? 0);

/** Moves the side that has this edge, and checks that Undo and Redo give back exactly the maps before and after. */
function move(doc: MapDoc, dir: 'h' | 'v', x: number, y: number, by: number): Done {
  const p = moveSide(doc, sideOf(doc, wallAt(doc, dir, x, y).id)!, by, id, dir === 'v' ? y : x);
  if ('notice' in p) throw new Error(p.notice);
  return apply(doc, p);
}
function apply(doc: MapDoc, p: Done): Done {
  const before = snapshot(doc), h = new History(doc);
  h.apply(p.command);
  const after = snapshot(doc);
  h.undo();
  expect(snapshot(doc)).toEqual(before);
  h.redo();
  expect(snapshot(doc)).toEqual(after);
  return p;
}
const range = (doc: MapDoc, dir: 'h' | 'v', x: number, y: number) => sideRange(doc, sideOf(doc, wallAt(doc, dir, x, y).id)!);

const twoRooms = () => new MapBuilder('T', 12, 10, 'grass').room(0, 0, 3, 4, { floor: 'wood-planks' }).room(4, 0, 7, 4).opening('door', 4, 2.5).doc;

test('a shared wall moves: one room grows, the other shrinks, and the door goes along', () => {
  const doc = twoRooms(); // hall 0..4 × 0..5, bedroom 4..8 × 0..5, a door at x 4, y 2..3
  const side = sideOf(doc, wallAt(doc, 'v', 4, 0).id)!;
  expect(side).toEqual({ dir: 'v', at: 4, from: 0, to: 5 });
  expect(sideRange(doc, side)).toEqual({ min: -3, max: 3 });
  const before = snapshot(doc), h = new History(doc), p = moveSide(doc, side, 2, id, 1) as Done;
  h.apply(p.command);
  expect(sizeOf(doc, 1)).toEqual({ w: 6, h: 5 });
  expect(sizeOf(doc, 2)).toEqual({ w: 2, h: 5 });
  expect(roomEdges(doc).find((e) => e.kind === 'door')).toMatchObject({ dir: 'v', x: 6, y: 2 });
  checkRooms(doc);
  expect(p.ids.map((i) => doc.walls.find((w) => w.id === i)!.points.map((q) => q.x))).toEqual([[6, 6]]);
  h.undo();
  expect(snapshot(doc)).toEqual(before);
});

describe('the side', () => {
  test('of a wall that is no room wall, is off the grid, turns a corner or stands inside a room: none', () => {
    const doc = drawn('....', '.AA.', '.AA.', '....');
    doc.walls.push(wall('hand', [1, 1], [3, 1]), { ...wall('off', [1.5, 1], [2.5, 1]), room: true }, { ...wall('corner', [1, 2], [1, 1], [2, 1]), room: true }, { ...wall('inside', [2, 1], [2, 3]), room: true });
    for (const w of ['hand', 'off', 'corner', 'inside', 'gone']) expect(sideOf(doc, w), w).toBeNull();
    delete doc.rooms;
    expect(sideOf(doc, doc.walls[0].id)).toBeNull();
  });
  test('is whole where a door, a gap or a crossing wall cuts it, and wherever it is taken hold of', () => {
    const doc = drawn('AAB', 'AAB', 'AAC', 'AAC', '..C', '..D'), whole = { dir: 'v', at: 2, from: 0, to: 5 };
    open(doc, 'v', 2, 0);
    gap(doc, 'v', 2, 2);
    for (const y of [0, 1, 3, 4]) expect(sideOf(doc, wallAt(doc, 'v', 2, y).id)).toEqual(whole);
    // The room below C has a wall of its own.
    expect(sideOf(doc, wallAt(doc, 'v', 2, 5).id)).toEqual({ dir: 'v', at: 2, from: 5, to: 6 });
  });
  test('ends where the outline turns, also when the room comes back to the line', () => {
    const doc = drawn('AA.', 'A..', 'AA.');
    expect(sideOf(doc, wallAt(doc, 'v', 2, 0).id)).toEqual({ dir: 'v', at: 2, from: 0, to: 1 });
    expect(sideOf(doc, wallAt(doc, 'v', 1, 1).id)).toEqual({ dir: 'v', at: 1, from: 1, to: 2 });
  });
  test('a wall drawn from right to left has the same side', () => {
    const doc = drawn('....', '.AA.', '....'), w = wallAt(doc, 'h', 1, 1);
    w.points.reverse();
    expect(sideOf(doc, w.id)).toEqual({ dir: 'h', at: 1, from: 1, to: 3 });
  });
});

describe('an outer side', () => {
  const house = () => {
    const doc = drawn('......', '.AA...', '.AA...', '.AA...', '......');
    doc.rooms = withRoofs(doc.rooms!, [7, 8, 13, 14, 19, 20], 1);
    return doc;
  };
  test('grows: floor, roof, and side walls with the look they had', () => {
    const doc = house();
    doc.walls = applyEdgeChanges(doc.walls, [{ dir: 'h', x: 2, y: 1, kind: 'window', look: WOOD }], [], id);
    move(doc, 'v', 3, 1, 2);
    checkRooms(doc);
    const shape = ['......', '.AAAA.', '.AAAA.', '.AAAA.', '......'];
    expect([picture(doc), floors(doc), roofs(doc)]).toEqual([shape, shape, shape]);
    for (const x of [3, 4]) {
      expect(edgeAt(doc, 'h', x, 1)).toMatchObject({ kind: 'wall', look: WOOD });
      expect(edgeAt(doc, 'h', x, 4)).toMatchObject({ kind: 'wall', look: LOOK });
    }
    expect(edgeAt(doc, 'h', 2, 1)!.kind).toBe('window');
  });
  test.each([['v', 1, 1, 1], ['h', 1, 1, 1], ['v', 3, 1, -1], ['h', 1, 4, -2]] as const)('shrinks (%s %i,%i by %i): the ground outside comes in', (dir, x, y, by) => {
    const doc = house();
    move(doc, dir, x, y, by);
    checkRooms(doc);
    expect(floors(doc)).toEqual(picture(doc));
    expect(roofs(doc)).toEqual(picture(doc));
    expect(picture(doc).join('').match(/A/g)).toHaveLength(dir === 'v' ? 3 : 6 - 2 * Math.abs(by));
  });
  test('a door in a side wall goes when its stretch goes, and stays gone', () => {
    const doc = house();
    open(doc, 'h', 2, 1);
    move(doc, 'v', 3, 1, -1);
    expect(roomEdges(doc).some((e) => e.kind === 'door')).toBe(false);
    move(doc, 'v', 2, 1, 1);
    expect(edgeAt(doc, 'h', 2, 1)).toMatchObject({ kind: 'wall', look: LOOK });
  });
  test('all four ways give the same room, turned', () => {
    const grown = ([['v', 3, 2, 1], ['v', 1, 2, -1], ['h', 2, 3, 1], ['h', 2, 1, -1]] as const).map(([dir, x, y, by]) => {
      const doc = drawn('.....', '.AA..', '.AA..', '.....', '.....');
      open(doc, dir, x, y, 'window');
      move(doc, dir, x, y, by);
      checkRooms(doc);
      return [picture(doc).join('').match(/A/g)!.length, edgeAt(doc, dir, dir === 'v' ? x + by : x, dir === 'h' ? y + by : y)?.kind];
    });
    expect(grown).toEqual([[6, 'window'], [6, 'window'], [6, 'window'], [6, 'window']]);
  });
});

describe('how far', () => {
  test('to the next room, the edge of the map, and one square', () => {
    const doc = drawn('.......', '.AAA..B', '.AAA..B', '.......');
    expect(range(doc, 'v', 4, 1)).toEqual({ min: -2, max: 2 });
    expect(range(doc, 'v', 1, 1)).toEqual({ min: -1, max: 2 });
    expect(range(doc, 'h', 1, 1)).toEqual({ min: -1, max: 1 });
    expect(range(doc, 'v', 7, 1)).toEqual({ min: 0, max: 0 });
  });
  test('beyond it the side stops there, and against the next room its wall is the one that stays', () => {
    const doc = drawn('AA..B', 'AA..B'), b = wallAt(doc, 'v', 4, 0);
    b.style = 'rough';
    move(doc, 'v', 2, 0, 99);
    checkRooms(doc);
    expect(picture(doc)).toEqual(['AAAAB', 'AAAAB']);
    expect(edgeAt(doc, 'v', 4, 0)!.look.style).toBe('rough');
    const same = drawn('AA..B', 'AA..B');
    move(same, 'v', 2, 0, -99);
    expect(picture(same)).toEqual(['A...B', 'A...B']);
  });
  test('0, or a side that can go no further, changes nothing', () => {
    const doc = drawn('AAB', 'AAB'), before = snapshot(doc);
    doc.layers.forEach((l) => { l.locked = true; });
    for (const [x, by] of [[2, 0], [2, 1], [0, -3], [3, 5]]) {
      const w = wallAt(doc, 'v', x, 0), p = moveSide(doc, sideOf(doc, w.id)!, by, id, 0) as Done;
      doc.layers.forEach((l) => { delete l.locked; });
      expect(p.ids).toEqual([w.id]);
      expect(p.ground).toEqual([]);
      apply(doc, p);
      expect(snapshot(doc)).toEqual(before);
      doc.layers.forEach((l) => { l.locked = true; });
    }
  });
  test('one square deep: it can grow but not shrink', () => {
    const doc = drawn('.....', '.AAA.', '.....', '.....');
    expect(range(doc, 'h', 1, 1)).toEqual({ min: -1, max: 0 });
    expect(range(doc, 'h', 1, 2)).toEqual({ min: 0, max: 2 });
  });
  test('a staircase room stops before it splits', () => {
    // The top side could take two squares of each column it is over, but then only a corner would hold the room together.
    const doc = drawn('......', 'AAA...', 'AAA...', 'AAAAAA', '...AAA');
    expect(range(doc, 'h', 0, 1)).toEqual({ min: -1, max: 2 });
    const stairs = drawn('AAA...', 'AAAAA.', '..AAA.', '......');
    // Up from below: columns 2 to 4 lie one deep under the top row's end.
    expect(range(stairs, 'h', 2, 3)).toEqual({ min: -1, max: 1 });
    const step = drawn('AA...', 'AA...', 'AAAA.', '..AA.', '..AA.');
    expect(range(step, 'v', 0, 0)).toEqual({ min: 0, max: 1 });
    // A corner that hangs on by one square, above the side and below it.
    expect(range(drawn('.A...', 'AAAAA', 'AAAAA'), 'v', 0, 1)).toEqual({ min: 0, max: 1 });
    expect(range(drawn('AAAAA', 'AAAAA', '.A...'), 'v', 0, 0)).toEqual({ min: 0, max: 1 });
    const thin = drawn('AAA.', 'A...', 'AAA.');
    expect(range(thin, 'v', 0, 0)).toEqual({ min: 0, max: 0 });
    // From the right the arms are sides of their own.
    expect(range(thin, 'v', 3, 0)).toEqual({ min: -2, max: 1 });
  });
  test('a room already in two pieces can still be moved, but not into more', () => {
    const doc = drawn('AAA.A', 'AAA.A', '....A');
    expect(range(doc, 'v', 3, 0)).toEqual({ min: -2, max: 1 });
    expect(sideShape(doc, sideOf(doc, wallAt(doc, 'v', 0, 0).id)!, 1).size).toEqual({ w: 2, h: 2 });
  });
});

describe('several rooms on one side', () => {
  test('a side along two neighbours moves whole', () => {
    const doc = drawn('AABBB', 'AABBB', 'AACCC', 'AACCC');
    open(doc, 'h', 2, 2, 'door');
    open(doc, 'h', 4, 2, 'window');
    expect(move(doc, 'v', 2, 3, 1).ids).toEqual([wallAt(doc, 'v', 3, 3).id]);
    checkRooms(doc);
    expect(picture(doc)).toEqual(['AAABB', 'AAABB', 'AAACC', 'AAACC']);
    expect(floors(doc)).toEqual(picture(doc));
    expect(roomEdges(doc).filter((e) => e.kind !== 'wall').map(edgeName)).toEqual(['h4,2']);
    move(doc, 'v', 3, 0, -2);
    checkRooms(doc);
    expect(picture(doc)).toEqual(['ABBBB', 'ABBBB', 'ACCCC', 'ACCCC']);
    // The wall between B and C runs on, without the door that went.
    expect([1, 2, 3, 4].map((x) => edgeAt(doc, 'h', x, 2)!.kind)).toEqual(['wall', 'wall', 'wall', 'window']);
  });
  test('a neighbour longer than the room: the ground outside gains or loses too', () => {
    const doc = drawn('...BB', 'AAABB', '...BB', '.....');
    expect(range(doc, 'v', 3, 1)).toEqual({ min: -2, max: 1 });
    const back = drawn('...BB', 'AAABB', '...BB', '.....');
    move(doc, 'v', 3, 1, 1);
    checkRooms(doc);
    expect(picture(doc)).toEqual(['....B', 'AAAAB', '....B', '.....']);
    expect(floors(doc)).toEqual(picture(doc));
    move(back, 'v', 3, 1, -2);
    checkRooms(back);
    expect(picture(back)).toEqual(['.BBBB', 'ABBBB', '.BBBB', '.....']);
    expect(floors(back)).toEqual(picture(back));
  });
  test('three in a row along one long room, and the wall between two of them left out', () => {
    const doc = drawn('ABC', 'ABC', 'DDD', 'DDD', 'DDD');
    gap(doc, 'v', 1, 1);
    move(doc, 'h', 0, 2, 2);
    expect(picture(doc)).toEqual(['ABC', 'ABC', 'ABC', 'ABC', 'DDD']);
    expect([1, 2, 3].map((y) => edgeAt(doc, 'v', 1, y))).toEqual([undefined, undefined, undefined]);
    expect([2, 3].map((y) => edgeAt(doc, 'v', 2, y)?.kind)).toEqual(['wall', 'wall']);
  });
});

describe('odd rooms', () => {
  test('the inner side of an L fills its corner, and beyond it gets a wall that looks like the side', () => {
    const doc = drawn('A....', 'A....', 'AAA..', '.....');
    doc.walls = applyEdgeChanges(doc.walls, [{ dir: 'v', x: 1, y: 0, kind: 'door', look: WOOD }], [], id);
    move(doc, 'v', 1, 1, 3);
    checkRooms(doc);
    expect(picture(doc)).toEqual(['AAAA.', 'AAAA.', 'AAA..', '.....']);
    expect(edgeAt(doc, 'v', 4, 0)).toMatchObject({ kind: 'door', look: WOOD });
    // Along the foot of the L the edge one step behind is no outline.
    expect(edgeAt(doc, 'h', 3, 2)).toMatchObject({ kind: 'wall', look: WOOD });
    expect(edgeAt(doc, 'h', 3, 0)).toMatchObject({ kind: 'wall', look: LOOK });
  });
  test('a U closes to a block', () => {
    const doc = drawn('A..A', 'A..A', 'AAAA');
    expect(range(doc, 'v', 1, 0)).toEqual({ min: 0, max: 2 });
    open(doc, 'v', 1, 0);
    expect(move(doc, 'v', 1, 0, 2).ids).toEqual([]);
    checkRooms(doc);
    expect(picture(doc)).toEqual(['AAAA', 'AAAA', 'AAAA']);
    expect(roomEdges(doc)).toHaveLength(14);
  });
  test('a room round a courtyard closes it without a wall in the middle', () => {
    const doc = drawn('.....', '.AAAA', '.A..A', '.AAAA', '.....');
    doc.rooms = withRoofs(doc.rooms!, doc.rooms!.ids.reduce<number[]>((l, r, i) => (r ? [...l, i] : l), []), 2);
    expect(range(doc, 'v', 2, 2)).toEqual({ min: 0, max: 2 });
    const half = structuredClone(doc);
    move(half, 'v', 2, 2, 1);
    checkRooms(half);
    expect(picture(half)[2]).toBe('.AA.A');
    move(doc, 'v', 2, 2, 5);
    checkRooms(doc);
    expect([picture(doc)[2], floors(doc)[2], roofs(doc)[2]]).toEqual(['.AAAA', '.AAAA', '.BBBB']);
    expect(roomEdges(doc)).toHaveLength(14);
  });
  test('at the edge of the map there is no ground behind the wall: the ground beside it comes in', () => {
    const doc = drawn('....', 'AAA.', 'AAA.', '....');
    move(doc, 'v', 0, 1, 1);
    checkRooms(doc);
    expect([picture(doc)[1], floors(doc)[1], floors(doc)[2]]).toEqual(['.AA.', '.AA.', '.AA.']);
    move(doc, 'v', 1, 1, -1);
    expect(floors(doc)).toEqual(['....', 'AAA.', 'AAA.', '....']);
    for (const [rows, y] of [[['...', 'AA.'], 1], [['AA.', '...'], 0]] as const) {
      const corner = drawn(...rows);
      move(corner, 'v', 0, y, 1);
      expect(floors(corner)[y]).toBe('.A.');
    }
  });
  test('at the edge of the map without ground beside the side, the nearest ground comes in', () => {
    // The hall's top side runs from the corner of the map to the bedroom: the nearest grass is below the hall.
    const house = twoRooms(), planks = solidSlot(house, { x: 0, y: 1 }), grass = solidSlot(house, { x: 0, y: 6 });
    expect(planks).not.toBe(grass);
    move(house, 'h', 0, 0, 2);
    checkRooms(house);
    expect([0, 1, 2].map((y) => [0, 1, 2, 3].map((x) => solidSlot(house, { x, y })))).toEqual([grass, grass, planks].map((k) => [k, k, k, k]));
    // Each square on its own: the nearest to it, and of two the first in reading order.
    const each = drawn('AAA.', 'AAA.'), paint = (doc: MapDoc, x: number, y: number, slot: number) => void fillSquares(doc, [{ x, y }], slot);
    paint(each, 3, 0, 5);
    paint(each, 3, 1, 6);
    move(each, 'v', 0, 0, 1);
    expect(floors(each)).toEqual(['EAAE', 'FAAF']);
    const tie = drawn('AAA.', 'BBBB', 'BBBB', '.BBB');
    paint(tie, 3, 0, 5);
    paint(tie, 0, 3, 6);
    move(tie, 'v', 0, 0, 1);
    expect(floors(tie)[0]).toBe('EAAE');
    // No ground anywhere: the floor stays.
    const full = drawn('AAA', 'AAA');
    move(full, 'v', 0, 0, 1);
    checkRooms(full);
    expect([picture(full), floors(full)]).toEqual([['.AA', '.AA'], ['AAA', 'AAA']]);
  });
  test('a wall left inside a room that was joined goes with the squares that change hands', () => {
    const doc = drawn('....', 'AABB', '....');
    // As when a box is drawn over both: one room, with the old wall still in it.
    doc.rooms = { ...doc.rooms!, ids: doc.rooms!.ids.map((r) => (r ? 1 : 0)) };
    expect(sideOf(doc, wallAt(doc, 'v', 2, 1).id)).toBeNull();
    move(doc, 'v', 4, 1, -1);
    expect(edgeAt(doc, 'v', 2, 1)).toBeDefined();
    expect(edgeAt(doc, 'v', 3, 1)).toBeDefined();
    move(doc, 'v', 3, 1, -2);
    checkRooms(doc);
    expect(roomEdges(doc)).toHaveLength(4);
  });
  test('a door in such a wall stays where that wall comes to stand on the outline', () => {
    const doc = drawn('BBB', '.CC');
    doc.rooms = { ...doc.rooms!, ids: doc.rooms!.ids.map((r) => (r ? 2 : 0)) };
    open(doc, 'h', 1, 1);
    move(doc, 'v', 1, 1, 1);
    expect(picture(doc)).toEqual(['BBB', '..B']);
    expect([0, 1, 2].map((x) => edgeAt(doc, 'h', x, 1)?.kind)).toEqual(['wall', 'door', 'wall']);
  });
});

describe('what the walls are', () => {
  test('a removed wall stays open, on the side and beside it', () => {
    const doc = drawn('.....', '.AA..', '.AA..', '.....');
    gap(doc, 'v', 3, 2);
    gap(doc, 'h', 2, 3);
    move(doc, 'v', 3, 1, 2);
    expect(edgeAt(doc, 'v', 5, 1)).toBeDefined();
    expect(edgeAt(doc, 'v', 5, 2)).toBeUndefined();
    expect([3, 4].map((x) => [!!edgeAt(doc, 'h', x, 1), !!edgeAt(doc, 'h', x, 3)])).toEqual([[true, false], [true, false]]);
  });
  test('an open edge between two rooms does not run on as a hole to the outside', () => {
    const doc = drawn('C.', 'A.');
    doc.walls = applyEdgeChanges(doc.walls, [{ dir: 'v', x: 1, y: 1, kind: 'door', look: WOOD }], [{ dir: 'h', x: 0, y: 1 }], id);
    move(doc, 'v', 1, 1, 1);
    expect(picture(doc)).toEqual(['C.', 'AA']);
    expect(edgeAt(doc, 'h', 0, 1)).toBeUndefined();
    expect(edgeAt(doc, 'h', 1, 1)).toMatchObject({ kind: 'wall', look: WOOD });
    // Where the same two rooms meet further on, it stays open.
    const on = drawn('CCC', 'ACC');
    gap(on, 'h', 0, 1);
    move(on, 'v', 1, 1, 1);
    expect([0, 1].map((x) => edgeAt(on, 'h', x, 1))).toEqual([undefined, undefined]);
  });
  test('an open edge that stays an outline is closed when the ground outside comes to one side of it', () => {
    const doc = drawn('....', 'BBB.', 'DDDD');
    gap(doc, 'h', 2, 2);
    doc.walls = applyEdgeChanges(doc.walls, [{ dir: 'h', x: 3, y: 2, kind: 'door', look: WOOD }], [], id);
    move(doc, 'v', 3, 1, -1);
    checkRooms(doc);
    expect(edgeAt(doc, 'h', 2, 2)).toMatchObject({ kind: 'wall', look: WOOD });
    // Between two rooms it stays open, and so does one that was open to the outside before.
    const other = drawn('....', 'BBC.', 'DDDD');
    gap(other, 'h', 1, 2);
    gap(other, 'h', 3, 2);
    move(other, 'v', 2, 1, -1);
    move(other, 'v', 3, 1, 1);
    expect([1, 2, 3].map((x) => !!edgeAt(other, 'h', x, 2))).toEqual([false, true, false]);
    // Also where the ground changes sides: A comes in above, and B goes below.
    const swap = drawn('AA..', '..BB');
    swap.walls = [...applyEdgeChanges(swap.walls, [], [0, 1, 2, 3].map((x) => ({ dir: 'h' as const, x, y: 1 })), id), wall('hand', [0, 1], [2, 1])];
    move(swap, 'v', 2, 0, 1);
    expect(picture(swap)).toEqual(['AAA.', '...B']);
    expect(edgeAt(swap, 'h', 2, 1)).toBeUndefined();
  });
  test('against another room a door takes the place of plain wall, and nothing takes the place of a door', () => {
    const doc = drawn('A.B', 'A.B', 'A.B');
    doc.walls.find((w) => w.id === wallAt(doc, 'v', 2, 0).id)!.style = 'rough';
    open(doc, 'v', 1, 0);
    open(doc, 'v', 1, 1, 'window');
    open(doc, 'v', 2, 1, 'opening');
    move(doc, 'v', 1, 0, 1);
    checkRooms(doc);
    expect([0, 1, 2].map((y) => [edgeAt(doc, 'v', 2, y)!.kind, edgeAt(doc, 'v', 2, y)!.look.style])).toEqual([['door', 'masonry'], ['opening', 'rough'], ['wall', 'rough']]);
  });
  test('doors side by side stay as many as they were, and a wide one stays one', () => {
    /** The openings, each with where it starts and ends along the side. */
    const openings = (doc: MapDoc) => doc.walls.filter((w) => w.kinds[0] !== 'wall').map((w) => [w.kinds[0], ...w.points.map((q) => q.y)]);
    const two = drawn('AA..', 'AA..', 'AA..', 'AA..');
    open(two, 'v', 2, 1);
    open(two, 'v', 2, 2);
    move(two, 'v', 2, 0, 1);
    expect(edgeAt(two, 'v', 3, 1)).toMatchObject({ kind: 'door' });
    expect(openings(two)).toEqual([['door', 1, 2], ['door', 2, 3]]);
    const wide = drawn('AA..', 'AA..', 'AA..', 'AA..'), w = wallAt(wide, 'v', 2, 0);
    placeOpening(w.id, 0, { x: 2, y: 1 }, { x: 2, y: 3 }, 'door').do(wide);
    move(wide, 'v', 2, 0, 1);
    expect(edgeAt(wide, 'v', 3, 1)).toMatchObject({ kind: 'door' });
    expect(openings(wide)).toEqual([['door', 1, 3]]);
  });
  test('a wall comes to stand where the next room had none', () => {
    const doc = drawn('A.B');
    gap(doc, 'v', 2, 0);
    move(doc, 'v', 1, 0, 1);
    checkRooms(doc);
  });
  test('where a hand-drawn wall closes the side, the moved side gets one like it, and the hand-drawn one stays', () => {
    const doc = drawn('....', 'AA..', 'AA..', '....'), hand: Wall = { ...wall('hand', [2, 1], [2, 2]), ...WOOD, kinds: ['window'] };
    gap(doc, 'v', 2, 1);
    gap(doc, 'h', 1, 1);
    doc.walls.push(hand, { ...wall('top', [0, 1], [2, 1]), ...WOOD });
    move(doc, 'v', 2, 2, 1);
    checkRooms(doc);
    expect(doc.walls).toContain(hand);
    expect(edgeAt(doc, 'v', 3, 1)).toMatchObject({ kind: 'window', look: WOOD });
    expect(edgeAt(doc, 'v', 3, 2)).toMatchObject({ kind: 'wall', look: LOOK });
    expect(edgeAt(doc, 'h', 2, 1)).toMatchObject({ kind: 'wall', look: WOOD });
  });
  test('a hand-drawn wall where the side lands stays the only one there', () => {
    const doc = drawn('AA..', 'AA..'), hand = wall('hand', [3, 0], [3, 2]);
    doc.walls.push(hand);
    open(doc, 'v', 2, 0);
    const p = move(doc, 'v', 2, 1, 1);
    checkRooms(doc);
    expect(doc.walls).toContain(hand);
    expect(edgeAt(doc, 'v', 3, 0)).toBeUndefined();
    expect(p.ids).toEqual([]);
  });
  test('of the walls on the new line only the one in the given row is named', () => {
    const doc = drawn('AA.', 'AA.', 'AA.');
    open(doc, 'v', 2, 1);
    for (const [row, x] of [[0, 3], [1, 2], [2, 3]]) expect(move(doc, 'v', 5 - x, row, x === 3 ? 1 : -1).ids).toEqual([wallAt(doc, 'v', x, row).id]);
  });
  test('where the side closes up in that row, the nearest wall on the new line is named', () => {
    const c = () => drawn('AAAAA', 'A..A.', 'A....', 'A....');
    for (const row of [1, 2, 3]) {
      const doc = c();
      open(doc, 'v', 1, 3);
      const p = move(doc, 'v', 1, row, 2);
      expect(picture(doc)).toEqual(['AAAAA', 'AAAA.', 'AAA..', 'AAA..']);
      expect(p.ids).toEqual([wallAt(doc, 'v', 3, Math.max(2, row)).id]);
    }
  });
  test('walls elsewhere stay the same objects', () => {
    const doc = drawn('AA...', 'AA...', '.....', 'CCC..'), far = [wallAt(doc, 'h', 0, 3), wallAt(doc, 'v', 0, 0)];
    move(doc, 'v', 2, 0, 1);
    for (const w of far) expect(doc.walls).toContain(w);
  });
});

test('a cave gives way where the room grows, and stays filled where it shrinks', () => {
  const doc = drawn('....', 'AA..', '....'), mask = emptyMask(doc);
  stampCave(doc, mask, { x: 0, y: 1.5 }, { x: 4, y: 1.5 }, 2, 1);
  setCave({ mask }).do(doc);
  const dug = (x: number, y: number) => doc.cave!.mask[(y * CELLS_PER_SQUARE + 4) * doc.width * CELLS_PER_SQUARE + x * CELLS_PER_SQUARE + 4];
  expect([1, 2, 3].map((x) => dug(x, 1))).toEqual([0, 1, 1]);
  move(doc, 'v', 2, 1, 1);
  expect([1, 2, 3].map((x) => dug(x, 1))).toEqual([0, 0, 1]);
  const cave = doc.cave;
  move(doc, 'v', 3, 1, -2);
  expect(doc.cave).toBe(cave);
});

describe('layers', () => {
  const try1 = (doc: MapDoc, by = 1) => moveSide(doc, sideOf(doc, wallAt(doc, 'v', 2, 0).id)!, by, id, 0);
  test.each(['locked', 'hidden'] as const)('a %s paint layer or walls layer stops it, when its paint would change', (how) => {
    const doc = drawn('AA..', 'AA..'), two: PaintLayer = { id: 'two', kind: 'paint', name: 'Paint layer 2' }, before = snapshot(doc);
    doc.layers[0][how] = true;
    expect(try1(doc)).toEqual({ notice: `Base ground is ${how}`, blocked: 'base' });
    delete doc.layers[0][how];
    doc.layers.find((l) => l.kind === 'walls')![how] = true;
    expect(try1(doc)).toEqual({ notice: `Walls is ${how}`, blocked: 'walls' });
    delete doc.layers.find((l) => l.kind === 'walls')![how];
    expect(snapshot(doc)).toEqual(before);
    // An upper layer that is empty here, never painted or painted elsewhere, isn't in the way.
    doc.layers.splice(1, 0, two);
    two[how] = true;
    expect(try1(doc)).toHaveProperty('command');
    const g = ensureGround(doc, two);
    fillSquares(doc, [{ x: 3, y: 0 }], 2, g);
    expect(try1(doc)).toHaveProperty('command');
    fillSquares(doc, [{ x: 1, y: 1 }], 2, g);
    expect(try1(doc)).toMatchObject({ notice: `Paint layer 2 is ${how}` });
  });
  test('every paint layer goes along, and only the ones that change are painted', () => {
    const doc = drawn('AA..', 'AA..'), two: PaintLayer = { id: 'two', kind: 'paint', name: 'Paint layer 2' }, three: PaintLayer = { id: 'three', kind: 'paint', name: 'Paint layer 3' };
    doc.layers.splice(1, 0, two, three);
    fillSquares(doc, [{ x: 1, y: 1 }], 2, ensureGround(doc, two));
    ensureGround(doc, three);
    const p = apply(doc, try1(doc, 2) as Done);
    expect(letters(doc, (s) => Math.max(0, solidSlot(doc, s, two.ground)))).toEqual(['....', '.BBB']);
    expect(p.ground).toEqual(['base', 'two'].map((layer) => ({ layer, rect: { mx: 32, my: 0, w: 32, h: 32 } })));
  });
  test('locked Roofs stop it and hidden ones are told, when a roof changes', () => {
    const doc = drawn('AABB', 'AABB'), layer = doc.layers.find((l) => l.kind === 'roofs')!;
    layer.locked = layer.hidden = true;
    expect(try1(doc)).toHaveProperty('command');
    expect(try1(doc)).not.toHaveProperty('roofsHidden');
    doc.rooms = withRoofs(doc.rooms!, [0, 1, 2, 3, 4, 5, 6, 7], 3);
    expect(try1(doc)).toHaveProperty('command');
    expect(try1(doc)).not.toHaveProperty('roofsHidden');
    doc.rooms = withRoofs(doc.rooms!, [2, 3, 6, 7], 0);
    expect(try1(doc)).toEqual({ notice: `${layer.name} is locked`, blocked: layer.id });
    delete layer.locked;
    expect(try1(doc)).toHaveProperty('roofsHidden', true);
    delete layer.hidden;
    expect(try1(doc)).not.toHaveProperty('roofsHidden');
  });
});

describe('the shape while it is dragged', () => {
  test('is both rooms as they would be, with the size of the one that grows, and changes nothing', () => {
    const doc = twoRooms(), before = snapshot(doc), side = sideOf(doc, wallAt(doc, 'v', 4, 0).id)!;
    expect(sideShape(doc, side, 2).size).toEqual({ w: 6, h: 5 });
    expect(sideShape(doc, side, -1).size).toEqual({ w: 5, h: 5 });
    expect(sideShape(doc, side, 99).size).toEqual({ w: 7, h: 5 });
    const { boxes, lines } = sideShape(doc, side, 2).outline;
    expect(boxes).toEqual([0, 1, 2, 3, 4].map((y) => ({ x: 0, y, w: 8, h: 1 })));
    expect(lines.filter(([x0, , x1]) => x0 === x1).map((l) => l.join(' ')).sort()).toEqual(['0 0 0 5', '6 0 6 5', '8 0 8 5']);
    expect(snapshot(doc)).toEqual(before);
  });
  test('an outer side that shrinks has the size of its room, and rooms elsewhere stay out of it', () => {
    const doc = drawn('AAA.B', 'AAA.B'), s = sideShape(doc, sideOf(doc, wallAt(doc, 'v', 3, 0).id)!, -2);
    expect(s.size).toEqual({ w: 1, h: 2 });
    expect(s.outline.boxes).toEqual([{ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 1, w: 1, h: 1 }]);
    expect(s.outline.lines).toHaveLength(4);
  });
  test('shows only rooms that change: not the next one, which the side comes to touch', () => {
    const doc = drawn('AA..B', 'AA..B'), s = sideShape(doc, sideOf(doc, wallAt(doc, 'v', 2, 0).id)!, 2);
    expect(s.outline.boxes).toEqual([{ x: 0, y: 0, w: 4, h: 1 }, { x: 0, y: 1, w: 4, h: 1 }]);
    const two = drawn('AABBB', 'AA.CC');
    expect(sideShape(two, sideOf(two, wallAt(two, 'v', 2, 0).id)!, 1).outline.boxes).toEqual([{ x: 0, y: 0, w: 5, h: 1 }, { x: 0, y: 1, w: 3, h: 1 }]);
  });
  test('of a step known to be in range it is worked out without looking how far the side can go', () => {
    const doc = twoRooms(), side = sideOf(doc, wallAt(doc, 'v', 4, 0).id)!, width = doc.width;
    let count = 0;
    Object.defineProperty(doc, 'width', { enumerable: true, get: () => { count++; return width; } });
    for (const by of [2, -3, 0]) {
      count = 0;
      const all = sideShape(doc, side, by), looks = count;
      count = 0;
      expect(sideShape(doc, side, by, true)).toEqual(all);
      if (by) expect(count).toBeLessThan(looks);
    }
  });
  test('a small move looks no further than it goes, however far the side could go', () => {
    const looks = (next: number) => {
      const doc = drawn(`AA${'.'.repeat(next)}B${'.'.repeat(60 - next)}`), side = sideOf(doc, wallAt(doc, 'v', 2, 0).id)!, width = doc.width;
      let count = 0;
      Object.defineProperty(doc, 'width', { enumerable: true, get: () => { count++; return width; } });
      sideShape(doc, side, 1);
      moveSide(doc, side, 1, id, 0);
      return count;
    };
    expect(looks(50)).toBe(looks(3));
  });
});

/** How many pieces each room is in. */
function pieces(doc: MapDoc): Map<number, number> {
  const seen = new Set<string>(), out = new Map<number, number>();
  for (let y = 0; y < doc.height; y++) for (let x = 0; x < doc.width; x++) {
    const room = ownerAt(doc, x, y), todo = [[x, y]];
    if (!room || seen.has(`${x},${y}`)) continue;
    out.set(room, (out.get(room) ?? 0) + 1);
    while (todo.length) {
      const [a, b] = todo.pop()!;
      if (ownerAt(doc, a, b) !== room || seen.has(`${a},${b}`)) continue;
      seen.add(`${a},${b}`);
      todo.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]);
    }
  }
  return out;
}

function random(seed: number): (below: number) => number {
  let s = seed * 7919 + 1;
  return (below) => { s = (s * 48271) % 2147483647; return s % below; };
}

const SEEDS = Number(process.env.SEEDS ?? 25), SIZE = 14;

/** What a moved side did, worked out from the rules in another way than the code does. */
function checkMove(old: MapDoc, doc: MapDoc, side: RoomSide, by: number): void {
  const { min, max } = sideRange(old, side), step = Math.sign(by), far = Math.abs(Math.min(max, Math.max(min, by))), v = side.dir === 'v';
  expect(min <= 0 && max >= 0).toBe(true);
  /** Column (or row) of square k beyond the line; -1 is the one behind it. */
  const col = (k: number) => (step > 0 ? side.at + k : side.at - 1 - k), sq = (row: number, k: number): Square => (v ? { x: col(k), y: row } : { x: row, y: col(k) });
  const own = (d: MapDoc, s: Square) => ownerAt(d, s.x, s.y), key = (s: Square) => `${s.x},${s.y}`;
  const from = new Map<string, Square>();
  for (let r = side.from; r < side.to; r++) for (let k = 0; k < far; k++) from.set(key(sq(r, k)), sq(r, -1));
  const have = new Set(roomEdges(doc).map(edgeName)), hand = new Set(doc.walls.filter((w) => !w.room).flatMap((w) => unitEdges(w)!).map(edgeName));
  const had = new Map(roomEdges(old).map((e) => [edgeName(e), e])), now = new Map(roomEdges(doc).map((e) => [edgeName(e), e]));
  expect(have.size).toBe(roomEdges(doc).length);
  const onMap = (s: Square) => s.x >= 0 && s.y >= 0 && s.x < SIZE && s.y < SIZE;
  const src = (s: Square) => from.get(key(s)) ?? s, roof = (d: MapDoc, s: Square) => (onMap(s) ? d.rooms!.roofs?.[s.y * SIZE + s.x] ?? 0 : 0);
  expect(picture(doc)).toEqual(letters(doc, (s) => own(old, src(s))));
  expect(roofs(doc)).toEqual(letters(doc, (s) => roof(old, src(s))));
  // With nothing behind the line: the ground at an end of the side, else the nearest, else the floor that was there.
  const all = rectSquares({ x: 0, y: 0 }, { x: SIZE - 1, y: SIZE - 1 }), free = all.filter((s) => own(old, s) === 0);
  const end = [sq(side.from - 1, 0), sq(side.to, 0)].find((s) => free.some((f) => key(f) === key(s)));
  const near = (s: Square) => { const d = free.map((f) => Math.hypot(f.x - s.x, f.y - s.y)); return free[d.indexOf(Math.min(...d))] ?? s; };
  expect(floors(doc)).toEqual(letters(doc, (s) => solidSlot(old, onMap(src(s)) ? src(s) : end ?? near(s))));
  // One more step breaks a rule.
  if (by && far < Math.abs(by)) {
    const rows = Array.from({ length: side.to - side.from }, (_, k) => k + side.from), next = rows.map((r) => sq(r, far)), first = rows.map((r) => own(old, sq(r, 0)));
    const blocked = next.some((s, k) => !onMap(s) || own(old, s) !== first[k] || (first[k] > 0 && (!onMap(sq(rows[k], far + 1)) || own(old, sq(rows[k], far + 1)) !== first[k])));
    if (!blocked) {
      const more = { ...doc, rooms: { ...doc.rooms!, ids: doc.rooms!.ids.slice() } };
      rows.forEach((r, k) => { more.rooms.ids[next[k].y * SIZE + next[k].x] = own(old, sq(r, -1)); });
      expect(Math.max(...pieces(more).values())).toBeGreaterThan(1);
    }
  }
  const line = (r: number, k: number): Edge => (v ? { dir: 'v', x: step > 0 ? side.at + k : side.at - k, y: r } : { dir: 'h', x: r, y: step > 0 ? side.at + k : side.at - k });
  const newLine = new Map<string, Edge>();
  if (far) for (let r = side.from; r < side.to; r++) newLine.set(edgeName(line(r, far)), line(r, 0));
  for (const e of allEdges(doc)) {
    const name = edgeName(e), was = newLine.get(name), a = had.get(name), b = now.get(name);
    const back = v ? { ...e, x: e.x - step } : { ...e, y: e.y - step }, open = (d: MapDoc, x: Edge) => isOutline(d, x) && !hand.has(edgeName(x)) && !(d === doc ? now : had).has(edgeName(x));
    /** The edge one step behind is open and parts the same two owners. */
    const runsOn = () => open(doc, back) && sides(doc, back).join() === sides(doc, e).join();
    /** It was open between two rooms, and now the ground outside is on one side. */
    const holed = open(old, e) && !sides(old, e).includes(0) && sides(doc, e).includes(0);
    if (!isOutline(doc, e)) { if (b) expect.fail(`wall inside at ${name}`); continue; }
    if (was) {
      const m = had.get(edgeName(was));
      if (m && m.kind !== 'wall' && !hand.has(name) && (!a || a.kind === 'wall')) expect(b, `moved to ${name}`).toMatchObject({ kind: m.kind, look: m.look });
      else if (a) expect(b, `stays at ${name}`).toEqual(a);
    } else if (isOutline(old, e) && !holed) { if (a || b) expect(b, `kept at ${name}`).toEqual(a); }
    else if (b) { expect(b.kind).toBe('wall'); expect(runsOn(), `left open at ${name}`).toBe(false); }
    if (b || hand.has(name)) continue;
    // Open: as it was before, as the old side was in this row, or as the edge one step behind it is between the same two.
    expect((isOutline(old, e) && !a && !holed) || (was ? open(old, was) : runsOn()), `closed at ${name}`).toBe(true);
  }
}

function play(seed: number, deletes: boolean): number {
  const next = random(seed), doc = createMap({ width: SIZE, height: SIZE }), g = baseGround(doc), h = new History(doc);
  doc.rooms = emptyRooms(doc);
  for (let k = 1; k < 6; k++) g.slots[k] = `starter:floor-${k}`;
  let moves = 0;
  const step = (c: Command, check?: (old: MapDoc) => void) => {
    const before = snapshot(doc), old: MapDoc = { ...doc, layers: structuredClone(doc.layers), walls: structuredClone(doc.walls) };
    h.apply(c);
    if (!deletes) checkRooms(doc);
    for (const [room, many] of pieces(doc)) expect(many, `pieces of room ${room}`).toBe(1);
    check?.(old);
    const after = snapshot(doc);
    h.undo();
    expect(snapshot(doc)).toEqual(before);
    h.redo();
    expect(snapshot(doc)).toEqual(after);
  };
  for (let i = 0; i < 30; i++) {
    const what = i < 3 ? 0 : next(20), room = doc.walls.filter((w) => w.room);
    if (what < 5) {
      const x = next(SIZE - 1), y = next(SIZE - 1), box = rectSquares({ x, y }, { x: Math.min(SIZE - 1, x + 1 + next(6)), y: Math.min(SIZE - 1, y + 1 + next(6)) });
      const { next: rooms, added, removed } = planRoomChange(doc, box, what < 4 ? 'add' : 'erase');
      const then: MapDoc = { ...doc, rooms };
      // Joining rooms that touch leaves a wall inside them, and erasing can split one: both have a test of their own.
      if (Math.max(0, ...pieces(then).values()) > 1 || allEdges(doc).some((e) => (e.dir === 'h' ? rooms.h[e.y * SIZE + e.x] : rooms.v[e.y * (SIZE + 1) + e.x]) !== +isOutline(then, e))) continue;
      step(setRooms(rooms, applyEdgeChanges(doc.walls, added, removed, id, next(2) ? LOOK : WOOD)));
      if (what < 4) fillSquares(doc, box, 1 + next(5));
    } else if (what === 5) {
      const pick = 1 + next(4), squares = [...doc.rooms.ids].flatMap((r, k) => (r === pick ? [k] : []));
      if (squares.length) step(setRooms(withRoofs(doc.rooms, squares, next(5)), doc.walls));
    } else if (what === 6) {
      const x = next(SIZE - 4), y = next(SIZE);
      step(addWall(next(2) ? wall(id(), [x, y], [x + 4, y]) : wall(id(), [y, x], [y, x + 4])));
    } else if (!room.length) continue;
    else if (what < 9) {
      const w = room[next(room.length)], k = next(w.kinds.length), a = w.points[k], b = w.points[k + 1], kind = (['door', 'window', 'opening'] as const)[next(3)];
      const d = { x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) }, at = next(Math.abs(b.x - a.x) + Math.abs(b.y - a.y)), start = { x: a.x + d.x * at, y: a.y + d.y * at };
      step(w.kinds[k] === 'wall' ? placeOpening(w.id, k, start, { x: start.x + d.x, y: start.y + d.y }, kind) : setSegmentKind(w.id, k, 'wall'));
    } else if (what === 9 && deletes) step(deleteWall(room[next(room.length)].id));
    else {
      const side = sideOf(doc, room[next(room.length)].id), by = next(9) - 4;
      expect(side).not.toBeNull();
      const row = side!.from + (i % (side!.to - side!.from)), p = moveSide(doc, side!, by, id, row) as Done, shape = sideShape(doc, side!, by);
      step(p.command, (old) => {
        checkMove(old, doc, side!, by);
        const { min, max } = sideRange(old, side!), to = side!.at + Math.min(max, Math.max(min, by)), v = side!.dir === 'v';
        /** How far from the row each room wall on the new line is. */
        const there = doc.walls.filter((w) => w.room).flatMap((w) => unitEdges(w)!.filter((e) => e.dir === side!.dir && (v ? e.x : e.y) === to && (v ? e.y : e.x) >= side!.from && (v ? e.y : e.x) < side!.to).map((e) => ({ id: w.id, far: Math.abs((v ? e.y : e.x) - row) })));
        const nearest = Math.min(...there.map((t) => t.far));
        expect(p.ids).toHaveLength(there.length ? 1 : 0);
        if (there.length) expect(there.filter((t) => t.far === nearest).map((t) => t.id)).toContain(p.ids[0]);
        const sizes = [...new Set(doc.rooms!.ids)].filter((r) => r).map((r) => sizeOf(doc, r));
        expect(sizes).toContainEqual(shape.size);
      });
      moves++;
    }
  }
  return moves;
}

test('random maps: moved sides keep every rule, and Undo gives back the same map', () => {
  let moves = 0;
  for (let seed = 1; seed <= SEEDS; seed++) moves += play(seed, false);
  expect(moves).toBeGreaterThan(SEEDS * 5);
}, 600_000);

test('random maps with walls deleted: an edge is open only where one was, or where it runs on from one', () => {
  for (let seed = 1; seed <= SEEDS; seed++) play(seed + 1000, true);
}, 600_000);
