import { describe, expect, test } from 'vitest';
import { itemsInBox } from '../../../src/model/boxSelect';
import { clipIds, copyItems, landing, outlineOf, pasteAt, turnClip, type Clip, type Paste, type Targets } from '../../../src/model/clipboard';
import { deleteItems } from '../../../src/model/deleteItems';
import { copyFloor } from '../../../src/model/floorClip';
import { History, type Command } from '../../../src/model/history';
import { baseGround, objectLayers } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import type { TurnWay } from '../../../src/model/placement';
import { roofGroups } from '../../../src/model/roofs';
import { planRoomChange } from '../../../src/model/rooms';
import { unitEdges } from '../../../src/model/roomWalls';
import { CELLS_PER_SQUARE } from '../../../src/model/scatterMask';
import { rectSquares } from '../../../src/model/squares';
import type { Layer, MapDoc, Vec2 } from '../../../src/model/types';
import { turnItems } from '../../../src/model/turnItems';
import { wholeRooms } from '../../../src/model/wholeRooms';
import { loadProject, saveProject } from '../../../src/project/projectFile';
import { MapBuilder } from '../../../src/templates/builder';
import { crate, house as bare, light, path, snapshot, wall } from './items';

let n = 0;
const nextId = () => `new-${n++}`;
const targets = (d: MapDoc): Targets => ({ objects: objectLayers(d)[0].id, paint: 'base' });
const everything = (d: MapDoc) => [...d.objects, ...d.walls, ...d.lights].map((x) => x.id);
/** The two-room house, with a table and a light in it. */
function house(): MapDoc {
  const doc = bare();
  doc.objects.push(crate('table', 4, 4, { asset: 'starter:table', layer: 'objects' }));
  doc.lights.push(light('lamp', 8.5, 3.5));
  return doc;
}
const clipOf = (doc: MapDoc, ids = everything(doc)): Clip => copyItems(doc, ids).clip!;
function run(doc: MapDoc, p: Paste, h = new History(doc)) {
  if ('notice' in p) throw new Error(p.notice);
  h.apply(p.command);
  return p;
}
const paste = (doc: MapDoc, clip: Clip, x: number, y: number) => pasteAt(doc, clip, { x, y }, targets(doc), nextId);
const notice = (p: Paste) => ('notice' in p ? p.notice : null);
const layer = (doc: MapDoc, kind: Layer['kind']) => doc.layers.find((l) => l.kind === kind)!;

type E = { dir: 'h' | 'v'; x: number; y: number };
const roomEdges = (doc: MapDoc) => doc.walls.filter((w) => w.room).flatMap((w) => unitEdges(w)!);
/** A piece of a map with its top-left at (x0, y0): rooms numbered as met, roofs, wall edges with kind and look, and the floor. */
function look(doc: MapDoc, x0: number, y0: number, w: number, h: number) {
  const seen = new Map<number, number>(), squares = rectSquares({ x: x0, y: y0 }, { x: x0 + w - 1, y: y0 + h - 1 });
  const at = squares.map((s) => s.y * doc.width + s.x);
  const rooms = at.map((i) => { const id = doc.rooms?.ids[i] ?? 0; if (id && !seen.has(id)) seen.set(id, seen.size + 1); return seen.get(id) ?? 0; });
  const edges = doc.walls.flatMap((x) => unitEdges(x) ?? [])
    .filter((e) => e.x >= x0 && e.y >= y0 && (e.dir === 'h' ? e.x < x0 + w && e.y <= y0 + h : e.y < y0 + h && e.x <= x0 + w))
    .map((e) => `${e.dir} ${e.x - x0},${e.y - y0} ${e.kind} ${e.look.style} ${e.look.thickness}`).sort();
  const f = copyFloor(doc, squares, { x: x0, y: y0 }, { w, h });
  const floor = f.textures.map((t, i) => [t, f.weights[i]] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { rooms, roofs: at.map((i) => doc.rooms?.roofs?.[i] ?? 0), edges, floor };
}
/** Edges between a room and anything else that have no wall. */
function gaps(doc: MapDoc): E[] {
  const { width: w, height: h } = doc, ids = doc.rooms!.ids, at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : ids[y * w + x]);
  const have = new Set(doc.walls.flatMap((x) => unitEdges(x) ?? []).map((e) => `${e.dir}${e.x},${e.y}`)), out: E[] = [];
  for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) {
    if (at(x, y) !== at(x, y - 1) && !have.has(`h${x},${y}`)) out.push({ dir: 'h', x, y });
    if (at(x, y) !== at(x - 1, y) && !have.has(`v${x},${y}`)) out.push({ dir: 'v', x, y });
  }
  return out;
}
/** The room-edge flags, worked out again from the rooms, must be the ones stored. */
function checkFlags(doc: MapDoc): void {
  const { width: w, height: h } = doc, at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : doc.rooms!.ids[y * w + x]);
  for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) {
    if (x < w) expect(doc.rooms!.h[y * w + x], `h ${x},${y}`).toBe(at(x, y) !== at(x, y - 1) ? 1 : 0);
    if (y < h) expect(doc.rooms!.v[y * (w + 1) + x], `v ${x},${y}`).toBe(at(x, y) !== at(x - 1, y) ? 1 : 0);
  }
}
/** No two room walls on one edge. */
function noDoubles(doc: MapDoc): void {
  const keys = roomEdges(doc).map((e) => `${e.dir}${e.x},${e.y}`);
  expect(new Set(keys).size).toBe(keys.length);
}

test('a pasted house looks the same, on its own map and on another', () => {
  const doc = house(), clip = clipOf(doc);
  const want = look(doc, 2, 2, 9, 5), other = new MapBuilder('O', 30, 30, 'sand').paint(0, 0, 3, 3, 'mud').doc;
  expect(want.roofs.every((r) => r)).toBe(true);
  for (const d of [doc, other]) {
    const before = structuredClone(d), h = new History(d);
    const p = run(d, paste(d, clip, 14.5, 14.5), h);
    expect(look(d, 10, 12, 9, 5)).toEqual(want);
    expect(p.ground).toEqual({ rect: { mx: 160, my: 192, w: 144, h: 80 }, layer: 'base' });
    expect(d.objects.find((o) => o.id === p.ids[0])!.pos).toEqual({ x: 12, y: 14 });
    expect(d.lights.find((l) => p.ids.includes(l.id))!.pos).toEqual({ x: 16.5, y: 13.5 });
    // What was pasted is selected, so that it can be copied again at once.
    expect(wholeRooms(d, p.ids)!.squares).toHaveLength(45);
    checkFlags(d); noDoubles(d);
    expect(gaps(d)).toEqual([]);
    expect(loadProject(saveProject(d, new Map())).doc).toEqual(d);
    const after = structuredClone(d);
    h.undo();
    expect(d).toEqual(before);
    h.redo();
    expect(d).toEqual(after);
    h.undo();
  }
});

test('a copy does not change with the map it came from', () => {
  const doc = house(), clip = clipOf(doc), want = look(doc, 2, 2, 9, 5), other = createMap({ width: 30, height: 30 });
  const del = deleteItems(doc, everything(doc), nextId) as Command;
  new History(doc).apply(del);
  for (const w of baseGround(doc).weights) w.fill(9);
  baseGround(doc).slots.fill('starter:lava');
  run(other, paste(other, clip, 14.5, 14.5));
  expect(look(other, 10, 12, 9, 5)).toEqual(want);
});

describe('what a copy holds', () => {
  test('its rooms, their walls and floor; the walls are not copied twice', () => {
    const doc = house();
    doc.walls.push(wall('hand', [3, 3], [5, 3]));
    const { clip, leftOut } = copyItems(doc, [...everything(doc), roofGroups(doc)[0].id]);
    expect(leftOut).toBe(false);
    expect(clip!.walls.map((w) => w.id)).toEqual(['hand']);
    const r = clip!.rooms!;
    expect([r.x, r.y, r.w, r.h]).toEqual([2, 2, 9, 5]);
    expect(new Set(r.ids)).toEqual(new Set([1, 2]));
    expect(r.walls).toHaveLength(4 * 5 - 5 + 2 * 9);
    expect(new Set(clipIds(clip!))).toEqual(new Set(everything(doc)));
    const o = outlineOf(clip!)!;
    expect(o.boxes.reduce((sum, b) => sum + b.w * b.h, 0)).toBe(45);
    expect(o.lines.length).toBeGreaterThan(5);
  });
  test('no rooms from a box inside the room, or from some of its walls', () => {
    const doc = house();
    const inside = clipOf(doc, itemsInBox(doc, { x: 2.2, y: 2.2, w: 8.6, h: 4.6 }));
    expect(inside.rooms).toBeUndefined();
    expect(inside.objects).toHaveLength(1);
    expect(outlineOf(inside)).toBeNull();
    const some = clipOf(doc, [doc.walls[0].id, doc.walls[1].id]);
    expect(some.rooms).toBeUndefined();
    expect(some.walls).toHaveLength(2);
  });
  test('a roof that also covers a room left behind is still left out', () => {
    const doc = house(), left = itemsInBox(doc, { x: 1.5, y: 1.5, w: 6, h: 6 });
    const { clip, leftOut } = copyItems(doc, [...left, roofGroups(doc)[0].id]);
    expect(clip!.rooms!.w).toBe(5);
    expect(leftOut).toBe(true);
  });
  test('one of two rooms takes their shared wall along, with its door', () => {
    const doc = house(), left = itemsInBox(doc, { x: 1.5, y: 1.5, w: 6, h: 6 }), other = createMap({ width: 20, height: 20 });
    run(other, paste(other, clipOf(doc, left), 10.5, 10.5));
    expect(look(other, 8, 8, 5, 5).edges).toEqual(look(doc, 2, 2, 5, 5).edges);
    expect(roomEdges(other).filter((e) => e.kind === 'door')).toHaveLength(2);
  });
  test('Cut takes away exactly what was copied', () => {
    const doc = house(), clip = clipOf(doc);
    new History(doc).apply(deleteItems(doc, clipIds(clip), nextId) as Command);
    expect(doc.walls).toEqual([]);
    expect(doc.objects).toEqual([]);
    expect(doc.rooms!.ids.some((i) => i)).toBe(false);
    expect(roofGroups(doc)).toEqual([]);
  });
});

describe('where a room lands', () => {
  test('partly over its own original: the copy is whole and what is left of the original stays closed', () => {
    const doc = house(), want = look(doc, 2, 2, 9, 5), before = structuredClone(doc), h = new History(doc);
    run(doc, paste(doc, clipOf(doc), 8.5, 4.5), h);
    expect(look(doc, 4, 2, 9, 5)).toEqual(want);
    expect(gaps(doc)).toEqual([]);
    expect(new Set(rectSquares({ x: 2, y: 2 }, { x: 3, y: 6 }).map((s) => doc.rooms!.ids[s.y * 24 + s.x]))).toEqual(new Set([1]));
    checkFlags(doc); noDoubles(doc);
    h.undo();
    expect(doc).toEqual(before);
    // In the middle of a big room, the rest of that room goes all around the copy.
    const big = new MapBuilder('B', 30, 30, 'grass').room(4, 4, 25, 25).doc;
    run(big, paste(big, clipOf(doc), 14.5, 14.5));
    expect(look(big, 10, 12, 9, 5)).toEqual(want);
    expect(gaps(big)).toEqual([]);
    checkFlags(big); noDoubles(big);
  });
  test('exactly on another room it replaces it, walls and all', () => {
    const doc = house(), other = new MapBuilder('O', 30, 30, 'grass').room(10, 12, 18, 16, { style: 'wood', thickness: 'thick', roof: 'slate' }).opening('window', 14.5, 12).doc;
    run(other, paste(other, clipOf(doc), 14.5, 14.5));
    expect(look(other, 10, 12, 9, 5)).toEqual(look(doc, 2, 2, 9, 5));
    expect(new Set(other.rooms!.ids).size).toBe(3);
  });
  test('beside another room there is one wall, with the door of the copy', () => {
    const doc = house(), other = new MapBuilder('O', 30, 30, 'grass').room(10, 17, 18, 20).doc;
    run(other, paste(other, clipOf(doc), 14.5, 14.5));
    expect(look(other, 10, 12, 9, 5)).toEqual(look(doc, 2, 2, 9, 5));
    expect(roomEdges(other).filter((e) => e.dir === 'h' && e.y === 17 && e.kind === 'door')).toHaveLength(1);
    expect(gaps(other)).toEqual([]);
    checkFlags(other); noDoubles(other);
  });
  test('a cave under it is filled in, and nowhere else', () => {
    const doc = house(), other = new MapBuilder('O', 30, 30, 'grass').cave([[5, 14.5], [25, 14.5]], 3).doc, mask = other.cave!.mask.slice();
    run(other, paste(other, clipOf(doc), 14.5, 14.5));
    const N = CELLS_PER_SQUARE, cols = 30 * N;
    other.cave!.mask.forEach((v, i) => {
      const x = Math.floor((i % cols) / N), y = Math.floor(Math.floor(i / cols) / N), under = x >= 10 && x < 19 && y >= 12 && y < 17;
      if (v !== (under ? 0 : mask[i])) throw new Error(`cave wrong at ${x}, ${y}`);
    });
  });
  test('an L-shaped room leaves the ground, room and roof in its notch alone', () => {
    const doc = new MapBuilder('L', 24, 20, 'grass').room(2, 2, 6, 3, { roof: 'wood' }).room(2, 4, 3, 7, { roof: 'wood' }).doc;
    // The second room overlaps nothing, so join them the way the Rooms tool does.
    const joined = new MapBuilder('L', 24, 20, 'grass').room(2, 2, 6, 3, { roof: 'wood' }).room(2, 3, 3, 7, { roof: 'wood' }).doc;
    for (const d of [doc, joined]) {
      const other = new MapBuilder('O', 30, 30, 'sand').room(13, 13, 15, 15, { floor: 'mud', roof: 'slate' }).doc, was = structuredClone(other);
      run(other, paste(other, clipOf(d), 12.5, 13));
      expect(look(other, 10, 10, 5, 2)).toEqual(look(d, 2, 2, 5, 2));
      const notch = look(other, 12, 12, 3, 4), old = look(was, 12, 12, 3, 4);
      expect([notch.floor, notch.roofs]).toEqual([old.floor, old.roofs]);
      expect(gaps(other)).toEqual([]);
      checkFlags(other); noDoubles(other);
    }
  });
  test('a side whose wall was deleted stays open, unless a neighbour needs it', () => {
    const doc = house();
    doc.walls = doc.walls.filter((w) => !w.points.every((p) => p.x === 11));
    const want = look(doc, 2, 2, 9, 5), clip = clipOf(doc);
    const over = new MapBuilder('O', 30, 30, 'grass').room(10, 12, 18, 16).doc;
    run(over, paste(over, clip, 14.5, 14.5));
    expect(look(over, 10, 12, 9, 5)).toEqual(want);
    expect(gaps(over).every((e) => e.dir === 'v' && e.x === 19)).toBe(true);
    const beside = new MapBuilder('O', 30, 30, 'grass').room(19, 12, 22, 16).doc;
    run(beside, paste(beside, clip, 14.5, 14.5));
    expect(gaps(beside)).toEqual([]);
    // Over part of a larger room: what is left of that room is closed off along the open side.
    const part = new MapBuilder('O', 30, 30, 'grass').room(10, 12, 24, 16).doc;
    run(part, paste(part, clip, 14.5, 14.5));
    expect(gaps(part)).toEqual([]);
    checkFlags(part); noDoubles(part);
  });
  test('a stray room wall inside a room goes with that room', () => {
    const other = new MapBuilder('O', 30, 30, 'grass').room(8, 10, 22, 20).doc;
    other.walls.push({ ...wall('stray', [12, 15], [16, 15]), room: true });
    run(other, paste(other, clipOf(house()), 14.5, 14.5));
    expect(look(other, 10, 12, 9, 5)).toEqual(look(house(), 2, 2, 9, 5));
  });
  test('hand-drawn walls stay, and take the place of the copy\'s wall on the same line', () => {
    const doc = house(), other = new MapBuilder('O', 30, 30, 'grass').wall([[10, 12], [19, 12]]).wall([[11, 14], [13, 14]]).doc, hand = structuredClone(other.walls);
    run(other, paste(other, clipOf(doc), 14.5, 14.5));
    expect(other.walls.slice(0, 2)).toEqual(hand);
    expect(roomEdges(other).filter((e) => e.dir === 'h' && e.y === 12)).toEqual([]);
    expect(gaps(other)).toEqual([]);
  });
  test('a room without a roof leaves none where there was one', () => {
    const doc = new MapBuilder('R', 24, 20, 'grass').room(2, 2, 4, 4).doc, other = new MapBuilder('O', 30, 30, 'grass').room(10, 10, 14, 12, { roof: 'slate' }).doc;
    run(other, paste(other, clipOf(doc), 11.5, 11.5));
    expect(roofGroups(other).map((g) => g.squares.length)).toEqual([6]);
  });
  test('the pasted room can be made larger with the Rooms tool', () => {
    const doc = createMap({ width: 30, height: 30 });
    run(doc, paste(doc, clipOf(house()), 14.5, 14.5));
    const { next, removed } = planRoomChange(doc, rectSquares({ x: 18, y: 13 }, { x: 21, y: 14 }), 'add', 'thatch');
    expect(new Set(next.ids).size).toBe(3);
    expect(next.ids[13 * 30 + 21]).toBe(doc.rooms!.ids[13 * 30 + 18]);
    expect(removed).toHaveLength(2);
  });
  test('two copies side by side stay two houses', () => {
    const doc = createMap({ width: 40, height: 30 }), clip = clipOf(house());
    run(doc, paste(doc, clip, 10.5, 14.5));
    run(doc, paste(doc, clip, 19.5, 14.5));
    expect(new Set(doc.rooms!.ids).size).toBe(5);
    expect(gaps(doc)).toEqual([]);
    checkFlags(doc); noDoubles(doc);
  });
  test.each([[0, 0], [30, 0], [0, 30], [30, 30], [15.3, -4]])('at (%s, %s) it lands whole, on whole squares', (x, y) => {
    const src = house(), doc = createMap({ width: 30, height: 30 }), clip = clipOf(src), d = landing(doc, clip, { x, y }) as Vec2;
    expect([d.x % 1, d.y % 1].map(Math.abs)).toEqual([0, 0]);
    run(doc, paste(doc, clip, x, y));
    expect(look(doc, 2 + d.x, 2 + d.y, 9, 5)).toEqual(look(src, 2, 2, 9, 5));
    expect(doc.rooms!.ids.filter((i) => i)).toHaveLength(45);
  });
  test('one larger than the map is refused; one that just fits goes on', () => {
    const clip = clipOf(house()), small = createMap({ width: 8, height: 30 }), tight = createMap({ width: 9, height: 5 });
    expect(landing(small, clip, { x: 4, y: 4 })).toEqual({ notice: 'The copy is bigger than this map' });
    expect(notice(paste(small, clip, 4, 4))).toBe('The copy is bigger than this map');
    run(tight, paste(tight, clip, 0, 0));
    expect(gaps(tight)).toEqual([]);
    checkFlags(tight);
  });
});

describe('layers', () => {
  test('a hidden roofs layer still gives and takes the roof, and says so', () => {
    const doc = house(), other = createMap({ width: 30, height: 30 });
    layer(doc, 'roofs').hidden = true;
    const clip = clipOf(doc);
    expect(run(other, paste(other, clip, 14.5, 14.5)).roofsHidden).toBeUndefined();
    expect(roofGroups(other)[0].squares).toHaveLength(45);
    layer(other, 'roofs').hidden = true;
    const p = run(other, paste(other, clip, 14.5, 24.5));
    expect(p.roofsHidden).toBe(true);
    expect(roofGroups(other)).toHaveLength(2);
  });
  test('a locked roofs layer refuses a roof, or landing on one, but not a room without', () => {
    const other = new MapBuilder('O', 30, 30, 'grass').room(20, 20, 24, 24, { roof: 'slate' }).doc, roofless = new MapBuilder('R', 24, 20, 'grass').room(2, 2, 4, 4).doc;
    layer(other, 'roofs').locked = true;
    expect(notice(paste(other, clipOf(house()), 6.5, 6.5))).toBe('Roofs is locked');
    expect(notice(paste(other, clipOf(roofless), 21.5, 21.5))).toBe('Roofs is locked');
    expect(notice(paste(other, clipOf(roofless), 6.5, 6.5))).toBeNull();
  });
  test.each([['walls', 'hidden', 'Walls is hidden'], ['walls', 'locked', 'Walls is locked'], ['paint', 'locked', 'Base ground is locked'], ['paint', 'hidden', 'Base ground is hidden']] as const)('a %s layer that is %s stops all of it', (kind, how, says) => {
    const other = createMap({ width: 30, height: 30 }), clip = clipOf(house());
    layer(other, kind)[how] = true;
    const before = structuredClone(other);
    expect(notice(paste(other, clip, 14.5, 14.5))).toBe(says);
    expect(other).toEqual(before);
  });
  test('with no free place for its textures nothing is pasted', () => {
    const other = createMap({ width: 30, height: 30 }), before = baseGround(other).slots;
    for (let k = 1; k < 8; k++) before[k] = `starter:t${k}`;
    const was = structuredClone(other);
    expect(notice(paste(other, clipOf(house()), 14.5, 14.5))).toBe('There is no room on Base ground for the textures of this floor');
    expect(other).toEqual(was);
  });
  test('the floor goes on the paint layer named', () => {
    const doc = house(), other = createMap({ width: 30, height: 30 });
    other.layers.splice(1, 0, { id: 'up', kind: 'paint', name: 'Up' });
    const p = run(other, pasteAt(other, clipOf(doc), { x: 14.5, y: 14.5 }, { ...targets(other), paint: 'up' }, nextId));
    expect(p.ground!.layer).toBe('up');
    expect(look(other, 10, 12, 9, 5)).toEqual(look(doc, 2, 2, 9, 5));
    expect(baseGround(other).slots.filter((s) => s)).toEqual(['starter:grass']);
  });
});

describe('a copy that is turned before it is set down', () => {
  /** One room, w by h, with a door, a half-painted floor and things in and beside it. */
  function hut(w: number, h: number): MapDoc {
    const doc = new MapBuilder('H', 30, 30, 'grass').room(4, 5, 3 + w, 4 + h, { floor: 'wood-planks', roof: 'slate' }).opening('door', 4.5, 5).doc;
    const [a] = baseGround(doc).weights;
    for (let i = 0; i < 9; i++) for (let j = 0; j <= i; j++) a.set([255, 0, 0, 0], ((5 * 16 + i) * 480 + 4 * 16 + j) * 4);
    doc.objects.push(crate('chair', 4.5, 5.5, { rotation: 22.3 }), crate('barrel', 5.25 + w, 5.5));
    doc.lights.push(light('lamp', 4.25, 5.75));
    doc.walls.push(wall('bench', [4.5, 6], [4.5, 5.5]));
    doc.paths = [path('trail', [4.5, 4], [4.5, 6])];
    return doc;
  }
  const all = (doc: MapDoc) => [...everything(doc), ...doc.paths!.map((p) => p.id)];
  /** The map without the names things have, each list in an order of its own; room walls edge by edge. */
  function nameless(doc: MapDoc): unknown {
    const { walls, objects, lights, paths, ...rest } = snapshot(doc) as MapDoc;
    const list = (xs: { id: string }[]) => xs.map(({ id: _id, ...x }) => JSON.stringify(x)).sort();
    return { ...rest, walls: list(walls.filter((w) => !w.room)), edges: roomEdges(doc).map((e) => JSON.stringify(e)).sort(), objects: list(objects), lights: list(lights), paths: list(paths ?? []) };
  }

  test.each(['right', 'left', 'mirror'] as const)('turnClip %s and pasteAt equal pasteAt and turnItems', (way) => {
    for (const [w, h] of [[4, 3], [3, 4], [5, 2], [2, 5], [4, 2], [3, 3]]) {
      const src = hut(w, h), clip = clipOf(src, all(src));
      for (const [x, y] of [[14.3, 15.6], [15.8, 14.2], [15.5, 15]]) {
        const one = createMap({ width: 30, height: 30 }), two = createMap({ width: 30, height: 30 });
        run(one, paste(one, turnClip(clip, way), x, y));
        const p = run(two, paste(two, clip, x, y)), turned = turnItems(two, p.ids, way, nextId);
        if (!turned || 'notice' in turned) throw new Error('not turned');
        new History(two).apply(turned.command);
        expect(nameless(one)).toEqual(nameless(two));
        checkFlags(one); noDoubles(one);
      }
    }
  });
  test('turning leaves what was copied alone, and turns that cancel give it back', () => {
    const src = hut(4, 3), clip = clipOf(src, all(src)), kept = structuredClone({ ...clip, from: null }), at = { x: 15.3, y: 14.8 };
    const where = landing(src, clip, at), outline = outlineOf(clip);
    for (const ways of [['right', 'right', 'right', 'right'], ['left', 'left', 'left', 'left'], ['mirror', 'mirror'], ['left', 'right'], ['mirror', 'right', 'mirror', 'right']] as TurnWay[][]) {
      const back = ways.reduce(turnClip, clip);
      expect(landing(src, back, at)).toEqual(where);
      expect(outlineOf(back)).toEqual(outline);
      const { middle: _middle, turned, ...rest } = back;
      expect(turned).toEqual({ mirror: false, quarters: 0, d: { x: 0, y: 0 } });
      expect({ ...rest, from: null }).toEqual(kept);
    }
    expect({ ...clip, from: null }).toEqual(kept);
    expect(turnClip(clip, 'right').from).toBe(src);
    expect(clipIds(turnClip(clip, 'right'))).toEqual(clipIds(clip));
  });
  test('its outline turns with it, and at the edge or on a small map it lands or is refused as any other', () => {
    const src = new MapBuilder('H', 30, 30, 'grass').room(4, 5, 15, 7).doc, clip = turnClip(clipOf(src), 'right');
    expect(outlineOf(clip)!.boxes).toEqual(rectSquares({ x: 8, y: 1 }, { x: 8, y: 12 }).map((s) => ({ ...s, w: 3, h: 1 })));
    const doc = createMap({ width: 30, height: 30 });
    run(doc, paste(doc, clip, 30, 30));
    expect(doc.rooms!.ids[30 * 30 - 1]).toBe(1);
    expect(notice(paste(createMap({ width: 30, height: 11 }), clip, 5, 5))).toBe('The copy is bigger than this map');
  });
  test('a copy without rooms or walls turns by quarters about the squares it covers', () => {
    const src = createMap({ width: 30, height: 30 });
    src.objects.push(crate('a', 4.5, 4.5), crate('b', 7.5, 5.5, { rotation: 15 }));
    const clip = turnClip(clipOf(src), 'right');
    expect(clip.objects.map((o) => [o.pos, o.rotation])).toEqual([[{ x: 6.5, y: 3.5 }, 90], [{ x: 5.5, y: 6.5 }, 105]]);
  });
});
