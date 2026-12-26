import { describe, expect, test } from 'vitest';
import { placeOpening } from '../../../src/model/commands';
import { segmentsOf } from '../../../src/model/geometry';
import { History } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import { placeItems } from '../../../src/model/placeItems';
import { moveBy, type Placement } from '../../../src/model/placement';
import { landShape, roomShape } from '../../../src/model/roomClip';
import { planRoomChange } from '../../../src/model/rooms';
import { applyEdgeChanges } from '../../../src/model/roomWalls';
import type { MapDoc, Wall } from '../../../src/model/types';
import { wholeRooms } from '../../../src/model/wholeRooms';

const box = (x0: number, y0: number, x1: number, y1: number) => {
  const out: { x: number; y: number }[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};
const ids = () => { let n = 0; return () => `r${++n}`; };

/** Make a room in `doc` (updating doc.rooms and doc.walls) the way the tool will. */
function make(doc: MapDoc, sq: { x: number; y: number }[], newId = ids()): void {
  const { next, added, removed } = planRoomChange(doc, sq, 'add');
  doc.walls = applyEdgeChanges(doc.walls, added, removed, newId);
  doc.rooms = next;
}
const kindAt = (walls: Wall[], pred: (a: { x: number; y: number }, b: { x: number; y: number }) => boolean) =>
  walls.flatMap(segmentsOf).filter((s) => pred(s.a, s.b));

test('a box outline becomes four walls, one per side', () => {
  const doc = createMap({ width: 10, height: 10 });
  const { added, removed } = planRoomChange(doc, box(2, 1, 4, 2), 'add');
  const walls = applyEdgeChanges([], added, removed, ids());
  expect(walls).toHaveLength(4);
  expect(walls.every((w) => w.room === true && w.kinds.length === 1 && w.kinds[0] === 'wall' && w.points.length === 2)).toBe(true);
  const sides = walls.map((w) => `${w.points[0].x},${w.points[0].y}-${w.points[1].x},${w.points[1].y}`).sort();
  expect(sides).toEqual(['2,1-5,1', '2,1-2,3', '2,3-5,3', '5,1-5,3'].sort());
});

test('a shared side between two rooms is one wall', () => {
  const doc = createMap({ width: 10, height: 10 });
  make(doc, box(2, 2, 3, 3));
  make(doc, box(4, 2, 5, 3));
  const onX4 = doc.walls.filter((w) => w.points.every((p) => p.x === 4));
  expect(onX4).toHaveLength(1);
  expect(onX4[0].points.map((p) => p.y).sort()).toEqual([2, 4]);
});

test('a door on an untouched edge survives', () => {
  const doc = createMap({ width: 10, height: 10 });
  make(doc, box(2, 2, 4, 4));
  const top = doc.walls.find((w) => w.points.every((p) => p.y === 2) && w.room)!;
  const h = new History(doc);
  h.apply(placeOpening(top.id, 0, { x: 3, y: 2 }, { x: 4, y: 2 }, 'door'));
  make(doc, box(5, 2, 6, 4));
  const topSegs = kindAt(doc.walls, (a, b) => a.y === 2 && b.y === 2 && Math.max(a.x, b.x) <= 5);
  expect(topSegs.map((s) => s.kind)).toEqual(['wall', 'door', 'wall']);
  const door = topSegs.find((s) => s.kind === 'door')!;
  expect([door.a.x, door.b.x].sort()).toEqual([3, 4]);
});

test('an opening on an untouched edge survives', () => {
  const doc = createMap({ width: 10, height: 10 });
  make(doc, box(2, 2, 4, 4));
  const top = doc.walls.find((w) => w.points.every((p) => p.y === 2) && w.room)!;
  const h = new History(doc);
  h.apply(placeOpening(top.id, 0, { x: 3, y: 2 }, { x: 4, y: 2 }, 'opening'));
  make(doc, box(5, 2, 6, 4));
  const topSegs = kindAt(doc.walls, (a, b) => a.y === 2 && b.y === 2 && Math.max(a.x, b.x) <= 5);
  expect(topSegs.map((s) => s.kind)).toEqual(['wall', 'opening', 'wall']);
  const door = topSegs.find((s) => s.kind === 'opening')!;
  expect([door.a.x, door.b.x].sort()).toEqual([3, 4]);
});

test('a deleted side stays deleted', () => {
  const doc = createMap({ width: 10, height: 10 });
  make(doc, box(2, 2, 3, 3));
  doc.walls = doc.walls.filter((w) => !w.points.every((p) => p.x === 2));
  make(doc, box(4, 2, 5, 3));
  expect(doc.walls.some((w) => w.points.every((p) => p.x === 2))).toBe(false);
});

test('hand-drawn walls are kept and not doubled', () => {
  const doc = createMap({ width: 10, height: 10 });
  const h1: Wall = { id: 'h1', points: [{ x: 2, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'] };
  const { added, removed } = planRoomChange(doc, box(2, 1, 4, 2), 'add');
  const walls = applyEdgeChanges([h1], added, removed, ids());
  expect(walls[0]).toBe(h1);
  expect(h1).toEqual({ id: 'h1', points: [{ x: 2, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'] });
  expect(walls.filter((w) => w.room && w.points.every((p) => p.y === 1))).toHaveLength(0);
  expect(walls).toHaveLength(4);
});

test('off-grid room wall is kept and no longer counted as a room wall', () => {
  const doc = createMap({ width: 10, height: 10 });
  make(doc, box(2, 2, 3, 3));
  const moved = doc.walls[0];
  const before = doc.walls[0] = { ...moved, points: moved.points.map((p) => ({ x: p.x + 0.3, y: p.y + 0.3 })) };
  expect(() => make(doc, box(6, 6, 7, 7))).not.toThrow();
  const kept = doc.walls.find((w) => w.id === moved.id)!;
  expect(kept).toBeDefined();
  expect(kept.room).toBeUndefined();
  // Undo holds the wall as it was: a change to this one must not reach it.
  expect(kept.points).not.toBe(before.points);
  expect(kept.kinds).not.toBe(before.kinds);
  expect(doc.walls.filter((w) => w.room)).toHaveLength(3 + 4);
});

test("applying a 100x100 room's edges takes under 1000 ms", () => {
  const doc = createMap({ width: 100, height: 100 });
  const { added, removed } = planRoomChange(doc, box(0, 0, 99, 99), 'add');
  const t = performance.now();
  const walls = applyEdgeChanges([], added, removed, ids());
  expect(performance.now() - t).toBeLessThan(1000);
  expect(walls).toHaveLength(4);
});

test('a hand-drawn wall with a vertex mid-edge still covers the edge', () => {
  const doc = createMap({ width: 10, height: 10 });
  const h1: Wall = { id: 'h1', points: [{ x: 2, y: 1 }, { x: 3.5, y: 1 }, { x: 5, y: 1 }], kinds: ['wall', 'wall'] };
  const { added, removed } = planRoomChange(doc, box(2, 1, 4, 2), 'add');
  const walls = applyEdgeChanges([h1], added, removed, ids());
  expect(walls.filter((w) => w.room && w.points.every((p) => p.y === 1))).toHaveLength(0);
});

test('a hand-drawn wall with an off-grid door covers the room side', () => {
  const doc = createMap({ width: 10, height: 10 });
  const h1: Wall = { id: 'h1', points: [{ x: 1.6, y: 1 }, { x: 2.6, y: 1 }, { x: 3.6, y: 1 }, { x: 5, y: 1 }], kinds: ['wall', 'door', 'wall'] };
  const { added, removed } = planRoomChange(doc, box(2, 1, 4, 2), 'add');
  const walls = applyEdgeChanges([h1], added, removed, ids());
  expect(walls.filter((w) => w.room && w.points.every((p) => p.y === 1))).toHaveLength(0);
});

test("erasing a 100x100 room's edges takes under 1000 ms", () => {
  const doc = createMap({ width: 100, height: 100 });
  make(doc, box(0, 0, 99, 99));
  const { added, removed } = planRoomChange(doc, box(0, 0, 99, 99), 'erase');
  const t = performance.now();
  const walls = applyEdgeChanges(doc.walls, added, removed, ids());
  expect(performance.now() - t).toBeLessThan(1000);
  expect(walls).toHaveLength(0);
});

test('rebuilt room walls keep each edge look; walls made before styles stay without one', () => {
  const doc = createMap({ width: 10, height: 10 });
  const { next, added, removed } = planRoomChange(doc, box(1, 1, 2, 1), 'add');
  doc.walls = applyEdgeChanges([], added, removed, ids(), { style: 'rough', thickness: 'thick' });
  doc.rooms = next;
  expect(doc.walls.every((w) => w.style === 'rough' && w.thickness === 'thick')).toBe(true);
  const r = planRoomChange(doc, box(3, 1, 3, 1), 'add');
  doc.walls = applyEdgeChanges(doc.walls, r.added, r.removed, ids());
  const top = doc.walls.filter((w) => w.points.every((p) => p.y === 1));
  expect(top.map((w) => [w.points[0].x, w.points[1].x, w.style ?? null]).sort()).toEqual([[1, 3, 'rough'], [3, 4, null]]);
  expect(top.find((w) => w.style === undefined)).not.toHaveProperty('thickness');
});

test('an added edge can bring its own kind and look, and replaces the plain edge under it', () => {
  const doc = createMap({ width: 10, height: 10 });
  make(doc, box(2, 2, 4, 4));
  const look = { style: 'wood', thickness: 'thick' } as const;
  const walls = applyEdgeChanges(doc.walls, [{ dir: 'v', x: 5, y: 3, kind: 'door', look }], [], ids());
  const right = walls.filter((w) => w.points.every((p) => p.x === 5));
  expect(right.map((w) => [w.points[0].y, w.points[1].y, w.kinds[0], w.style])).toEqual([[2, 3, 'wall', undefined], [3, 4, 'door', 'wood'], [4, 5, 'wall', undefined]]);
});

const byLine = (doc: MapDoc, f: (p: { x: number; y: number }) => boolean) => doc.walls.filter((w) => w.points.every(f));

test('walls that a change does not touch stay the same objects, in whichever direction they run', () => {
  const doc = createMap({ width: 12, height: 12 }), newId = ids();
  make(doc, box(1, 1, 3, 3), newId);
  doc.walls[0] = { ...doc.walls[0], points: [...doc.walls[0].points].reverse() };
  // A door makes three pieces of a wall, still one wall.
  new History(doc).apply(placeOpening(byLine(doc, (p) => p.x === 1)[0].id, 0, { x: 1, y: 2 }, { x: 1, y: 3 }, 'door'));
  const first = [...doc.walls];
  make(doc, box(7, 7, 9, 9), newId);
  expect(doc.walls).toHaveLength(8);
  for (const w of first) expect(doc.walls).toContain(w);
  expect(new Set(doc.walls.map((w) => w.id)).size).toBe(8);
});

test('a room that shares a side changes only the walls it touches', () => {
  const doc = createMap({ width: 12, height: 12 }), newId = ids();
  make(doc, box(1, 1, 3, 3), newId);
  const first = [...doc.walls], side = byLine(doc, (p) => p.x === 4)[0];
  make(doc, box(4, 1, 6, 3), newId); // as high as the first: even the side stays
  for (const w of first) expect(doc.walls).toContain(w);
  const both = [...doc.walls];
  make(doc, box(2, 4, 2, 5), newId); // under the first room: its bottom wall is cut in three
  const bottom = both.find((w) => w.points.every((p) => p.y === 4) && w.points.some((p) => p.x === 1))!;
  expect(both.filter((w) => !doc.walls.includes(w))).toEqual([bottom]);
  expect(doc.walls).toContain(side);
  expect(byLine(doc, (p) => p.y === 4 && p.x <= 4).map((w) => w.points.map((p) => p.x))).toEqual([[1, 2], [2, 3], [3, 4]]);
  expect(doc.walls.some((w) => w.id === bottom.id)).toBe(false);
});

test('two walls left end to end by a deleted wall stay two while a room is made elsewhere', () => {
  const doc = createMap({ width: 12, height: 12 }), newId = ids();
  make(doc, box(1, 1, 3, 3), newId);
  make(doc, box(4, 1, 6, 3), newId);
  doc.walls = doc.walls.filter((w) => !w.points.every((p) => p.x === 4));
  const first = [...doc.walls];
  make(doc, box(8, 8, 9, 9), newId);
  for (const w of first) expect(doc.walls).toContain(w);
});

test('a wall that grows, or takes another kind or look on a part, is a new wall', () => {
  const doc = createMap({ width: 12, height: 12 }), newId = ids(), look = { style: 'wood', thickness: 'thick' } as const;
  make(doc, box(1, 1, 3, 3), newId);
  const top = byLine(doc, (p) => p.y === 1)[0], left = byLine(doc, (p) => p.x === 1)[0], first = [...doc.walls];
  const same = applyEdgeChanges(doc.walls, [{ dir: 'v', x: 1, y: 2, kind: 'wall', look: {} }], [], newId);
  expect(same.every((w) => first.includes(w))).toBe(true);
  const other = applyEdgeChanges(doc.walls, [{ dir: 'v', x: 1, y: 2, kind: 'wall', look }], [], newId);
  expect(first.filter((w) => !other.includes(w))).toEqual([left]);
  make(doc, box(2, 1, 5, 3), newId);
  expect(doc.walls.some((w) => w.id === top.id)).toBe(false);
  expect(byLine(doc, (p) => p.y === 1).map((w) => w.points.map((p) => p.x))).toEqual([[1, 6]]);
});

test('walls lying on each other never both keep their place, and a wall without length goes', () => {
  const a: Wall = { id: 'a', points: [{ x: 1, y: 1 }, { x: 4, y: 1 }], kinds: ['wall'], room: true }, b: Wall = { ...a, id: 'b', points: [{ x: 2, y: 1 }, { x: 4, y: 1 }] };
  const dot: Wall = { ...a, id: 'dot', points: [{ x: 6, y: 1 }, { x: 6, y: 1 }] };
  const walls = applyEdgeChanges([a, b, dot, { ...a, id: 'c' }], [], [], ids());
  expect(walls).toEqual([{ ...a, id: 'c' }]);
});

describe('doors, windows and openings side by side', () => {
  /** A room whose top side runs from 2 to 9, with two doors at 3 and 4 and a window two squares wide at 5. */
  function row() {
    const doc = createMap({ width: 14, height: 12 }), newId = ids(), h = new History(doc);
    make(doc, box(2, 4, 8, 6), newId);
    const top = byLine(doc, (p) => p.y === 4)[0];
    h.apply(placeOpening(top.id, 0, { x: 3, y: 4 }, { x: 4, y: 4 }, 'door'));
    h.apply(placeOpening(top.id, 2, { x: 4, y: 4 }, { x: 5, y: 4 }, 'door'));
    h.apply(placeOpening(top.id, 3, { x: 5, y: 4 }, { x: 7, y: 4 }, 'window'));
    return { doc, newId };
  }
  const openings = (walls: Wall[]) => walls.flatMap(segmentsOf).filter((s) => s.kind !== 'wall').map(({ a, b, kind }) => `${kind} ${a.x},${a.y} ${b.x},${b.y}`).sort();
  const before = ['door 3,4 4,4', 'door 4,4 5,4', 'window 5,4 7,4'];

  test('stay as many as they were when a room elsewhere on their wall takes it apart', () => {
    const { doc, newId } = row();
    expect(openings(doc.walls)).toEqual(before);
    make(doc, box(8, 2, 8, 3), newId);
    expect(byLine(doc, (p) => p.y === 4).map((w) => [w.points[0].x, w.points[1].x, ...w.kinds])).toEqual([[2, 3, 'wall'], [3, 4, 'door'], [4, 5, 'door'], [5, 7, 'window'], [7, 8, 'wall'], [8, 9, 'wall']]);
    expect(openings(doc.walls)).toEqual(before);
    // Once more, now that each is a wall of its own.
    make(doc, box(2, 2, 2, 3), newId);
    expect(openings(doc.walls)).toEqual(before);
  });

  test('stay as many as they were when their room is moved, turned or set down as a copy', () => {
    const one = row().doc, all = one.walls.map((w) => w.id);
    /** What `doc` holds once `p` is done to its room. */
    const placed = (p: Placement) => { const doc = structuredClone(one), r = placeItems(doc, all, p, ids()); if (!r || 'notice' in r) throw new Error('not placed'); r.command.do(doc); return openings(doc.walls); };
    expect(placed(moveBy({ x: 1, y: 3 }))).toEqual(['door 4,7 5,7', 'door 5,7 6,7', 'window 6,7 8,7']);
    const mirrored = placed({ mirror: true, quarters: 0, d: { x: 11, y: 0 } });
    expect(mirrored).toHaveLength(3);
    expect(mirrored.filter((x) => x.startsWith('door'))).toHaveLength(2);
    for (const d of [{ x: 1, y: 0 }, { x: 0, y: 4 }]) {
      const { clip } = roomShape(one, wholeRooms(one, all)!), { walls } = landShape(one, clip, d, ids());
      expect(openings(walls)).toEqual(expect.arrayContaining([`door ${3 + d.x},${4 + d.y} ${4 + d.x},${4 + d.y}`, `door ${4 + d.x},${4 + d.y} ${5 + d.x},${4 + d.y}`, `window ${5 + d.x},${4 + d.y} ${7 + d.x},${4 + d.y}`]));
    }
  });
});
