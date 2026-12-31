import { describe, expect, test } from 'vitest';
import { itemsInBox } from '../../../src/model/boxSelect';
import { setSegmentKind } from '../../../src/model/commands';
import { copyFloor } from '../../../src/model/floorClip';
import { History } from '../../../src/model/history';
import { baseGround, ensureGround, paintLayers } from '../../../src/model/layers';
import { placeItems, type Placed } from '../../../src/model/placeItems';
import { moveBy } from '../../../src/model/placement';
import { roofGroups } from '../../../src/model/roofs';
import { CELLS_PER_SQUARE } from '../../../src/model/scatterMask';
import { dominantSlot, fillSquares, rectSquares } from '../../../src/model/squares';
import type { Layer, MapDoc, PaintLayer, Vec2, WallKind } from '../../../src/model/types';
import { wholeRooms } from '../../../src/model/wholeRooms';
import { MapBuilder } from '../../../src/templates/builder';
import { grove, props, starterLibrary, wood } from './woods';
import { bytes, checkRooms, crate, edgeName as key, house as bare, light, path, roomEdges, snapshot, wall } from './items';

let n = 0;
const nextId = () => `new-${n++}`;
/** The two-room house on squares 2..10, 2..6, with a table, a lamp, a path and a bench of hand-drawn wall in it. */
function house(width = 24, height = 20): MapDoc {
  const doc = bare(width, height);
  doc.objects.push(crate('table', 4, 4, { asset: 'starter:table', layer: 'objects', z: 3 }), crate('tree', 20, 3));
  doc.lights.push(light('lamp', 8.5, 3.5));
  doc.paths = [path('trail', [3, 3], [5, 6])];
  doc.walls.push(wall('bench', [3, 3.5], [4, 3.5]));
  return doc;
}
/** S: the squares of the house. */
const S = rectSquares({ x: 2, y: 2 }, { x: 10, y: 6 });
const inHouse = (doc: MapDoc) => itemsInBox(doc, { x: 1.5, y: 1.5, w: 10, h: 6 });
const inLeft = (doc: MapDoc) => itemsInBox(doc, { x: 1.5, y: 1.5, w: 6, h: 6 });
const layer = (doc: MapDoc, kind: Layer['kind']) => doc.layers.find((l) => l.kind === kind)!;
const allIds = (doc: MapDoc) => [...doc.objects, ...doc.walls, ...doc.lights, ...(doc.paths ?? [])].map((x) => x.id).sort();

/** Moves `ids`, checks that the plan leaves the map alone and that Undo and Redo work, and leaves them moved. */
function move(doc: MapDoc, ids: string[], d: Vec2) {
  const before = snapshot(doc), p = placeItems(doc, ids, moveBy(d), nextId);
  if (!p || 'notice' in p) throw new Error(`can't move: ${JSON.stringify(p)}`);
  expect(snapshot(doc)).toEqual(before);
  const h = new History(doc);
  h.apply(p.command);
  const after = snapshot(doc);
  h.undo();
  expect(snapshot(doc)).toEqual(before);
  expect(h.canUndo()).toBe(false);
  h.redo();
  expect(snapshot(doc)).toEqual(after);
  return p;
}
const notice = (p: Placed | null) => (p && 'notice' in p ? p.notice : null);

/** A piece of a map with its top-left at (x0, y0): rooms numbered as met, roofs, room wall edges with kind and look, and the floor. */
function look(doc: MapDoc, x0: number, y0: number, w: number, h: number) {
  const seen = new Map<number, number>(), squares = rectSquares({ x: x0, y: y0 }, { x: x0 + w - 1, y: y0 + h - 1 });
  const at = squares.map((s) => s.y * doc.width + s.x);
  const rooms = at.map((i) => { const id = doc.rooms?.ids[i] ?? 0; if (id && !seen.has(id)) seen.set(id, seen.size + 1); return seen.get(id) ?? 0; });
  const edges = roomEdges(doc)
    .filter((e) => e.x >= x0 && e.y >= y0 && (e.dir === 'h' ? e.x < x0 + w && e.y <= y0 + h : e.y < y0 + h && e.x <= x0 + w))
    .map((e) => `${e.dir} ${e.x - x0},${e.y - y0} ${e.kind} ${e.look.style} ${e.look.thickness}`).sort();
  const f = copyFloor(doc, squares, { x: x0, y: y0 }, { w, h });
  const floor = f.textures.map((t, i) => [t, f.weights[i]] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { rooms, roofs: at.map((i) => doc.rooms?.roofs?.[i] ?? 0), edges, floor };
}
/** The squares are solid grass, without rooms, roofs or room walls. */
function expectGrass(doc: MapDoc, squares: { x: number; y: number }[]): void {
  const g = baseGround(doc), edges = new Set(roomEdges(doc).map(key));
  for (const { x, y } of squares) {
    const i = y * doc.width + x;
    expect([doc.rooms!.ids[i], doc.rooms!.roofs?.[i] ?? 0]).toEqual([0, 0]);
    expect(g.slots[dominantSlot(doc, { x, y })]).toBe('starter:grass');
    for (const e of [`h${x},${y}`, `h${x},${y + 1}`, `v${x},${y}`, `v${x + 1},${y}`]) expect(edges.has(e), e).toBe(false);
  }
}

test('a house moves with floor, walls, doors, furniture, lights and roof, and grass is left', () => {
  const doc = house(), want = look(doc, 2, 2, 9, 5), saved = bytes(doc), d = { x: 8, y: 9 };
  expect(want.edges.filter((e) => e.includes('door'))).toHaveLength(2);
  const p = placeItems(doc, inHouse(doc), moveBy(d), nextId) as Exclude<Placed, { notice: string }>, h = new History(doc);
  h.apply(p.command);
  expect(p.command.label).toBe('Move');
  expect(look(doc, 10, 11, 9, 5)).toEqual(want);
  expect(doc.objects).toEqual([crate('table', 12, 13, { asset: 'starter:table', layer: 'objects', z: 3 }), crate('tree', 20, 3)]);
  expect(doc.lights).toEqual([light('lamp', 16.5, 12.5)]);
  expect(doc.paths).toEqual([path('trail', [11, 12], [13, 15])]);
  expect(doc.walls.find((w) => w.id === 'bench')).toEqual(wall('bench', [11, 12.5], [12, 12.5]));
  expectGrass(doc, S);
  checkRooms(doc);
  expect(p.ground).toEqual([{ rect: { mx: 32, my: 32, w: 144, h: 80 }, layer: 'base' }, { rect: { mx: 160, my: 176, w: 144, h: 80 }, layer: 'base' }]);
  expect(p.roofsHidden).toBeUndefined();
  h.undo();
  expect(h.canUndo()).toBe(false);
  expect(bytes(doc)).toEqual(saved);
});

test('ids stay', () => {
  const doc = new MapBuilder('H', 40, 30, 'grass').room(20, 2, 25, 6, { roof: 'slate' }).opening('window', 22.5, 2).room(2, 2, 6, 6).opening('door', 4.5, 7).room(7, 2, 10, 6).opening('door', 7, 4.5).doc;
  doc.objects.push(crate('table', 4, 4));
  doc.walls.push(wall('hand', [30, 20], [34, 20]));
  const before = allIds(doc), others = structuredClone(doc.walls.filter((w) => w.points[0].x >= 20)), rooms = new Set(doc.rooms!.ids), ids = inHouse(doc);
  expect(doc.walls.some((w) => w.kinds.length > 1)).toBe(true);
  const p = move(doc, ids, { x: 5, y: 12 });
  expect(allIds(doc)).toEqual(before);
  expect(doc.walls.filter((w) => w.points[0].x >= 20)).toEqual(others);
  expect(new Set(doc.rooms!.ids)).toEqual(rooms);
  expect([...p.ids].sort()).toEqual([...ids].sort());
  // Moving again works at once, with what the first move selected.
  expect(wholeRooms(doc, p.ids)!.squares).toHaveLength(45);
  move(doc, p.ids, { x: 3, y: -4 });
  expect(allIds(doc)).toEqual(before);
});

test('one square to the right, over itself', () => {
  const doc = house(), far = house(), want = look(doc, 2, 2, 9, 5), before = allIds(doc);
  const p = move(doc, inHouse(doc), { x: 1, y: 0 });
  expect(p.ground).toEqual([{ rect: { mx: 32, my: 32, w: 160, h: 80 }, layer: 'base' }]);
  expect(look(doc, 3, 2, 9, 5)).toEqual(want);
  expect(allIds(doc)).toEqual(before);
  checkRooms(doc);
  move(far, inHouse(far), { x: 10, y: 9 });
  move(far, itemsInBox(far, { x: 11.5, y: 10.5, w: 10, h: 6 }), { x: -9, y: -9 });
  expect(snapshot(doc)).toEqual(snapshot(far));
});

test('a wall that lands exactly where another of the same house was keeps its own id', () => {
  const doc = new MapBuilder('H', 24, 20, 'grass').room(2, 2, 6, 6).room(7, 2, 11, 6).doc;
  const at = (x: number) => doc.walls.find((w) => w.points.every((p) => p.x === x))!.id, ids = [at(2), at(7), at(12)];
  move(doc, doc.walls.map((w) => w.id), { x: 5, y: 0 });
  expect([at(7), at(12), at(17)]).toEqual(ids);
});

test('there and back over grass is the map as it was', () => {
  const doc = house(40, 30), before = snapshot(doc);
  // Another house with a higher room number, which isn't touched.
  const two = new MapBuilder('T', 40, 30, 'grass').room(2, 2, 6, 6, { roof: 'thatch' }).room(7, 2, 10, 6).room(30, 20, 35, 25, { roof: 'slate' }).opening('door', 33.5, 20).doc, was = snapshot(two);
  for (const [d, start] of [[doc, before], [two, was]] as const) {
    const p = move(d, inHouse(d), { x: 11, y: 7 });
    expect(snapshot(d)).not.toEqual(start);
    move(d, p.ids, { x: -11, y: -7 });
    expect(snapshot(d)).toEqual(start);
  }
});

describe('beside and on other rooms', () => {
  test('a shared wall stays with the neighbour, and the mover has its own', () => {
    const doc = house(), left = inLeft(doc), right = look(doc, 7, 2, 4, 5), want = look(doc, 2, 2, 5, 5), shared = doc.walls.find((w) => w.room && w.points.every((p) => p.x === 7))!;
    expect(left).toContain(shared.id);
    const p = move(doc, left, { x: 1, y: 9 });
    expect(look(doc, 3, 11, 5, 5)).toEqual(want);
    expect(look(doc, 7, 2, 4, 5)).toEqual(right);
    expect(doc.walls.find((w) => w.id === shared.id)).toEqual(shared);
    expect(p.ids).not.toContain(shared.id);
    expect(wholeRooms(doc, p.ids)!.squares).toHaveLength(25);
    checkRooms(doc);
    // The roof that covered both is one over each.
    expect(roofGroups(doc).map((g) => g.squares.length)).toEqual([20, 25]);
  });
  test('one square away from the neighbour, and one square into it', () => {
    for (const x of [-1, 1]) {
      const doc = house(), want = look(doc, 2, 2, 5, 5), p = move(doc, inLeft(doc), { x, y: 0 });
      expect(look(doc, 2 + x, 2, 5, 5)).toEqual(want);
      expect(doc.rooms!.ids.filter((i) => i)).toHaveLength(x < 0 ? 45 : 40);
      checkRooms(doc);
      expect(wholeRooms(doc, p.ids)!.squares).toHaveLength(25);
    }
  });
  test('beside another room there is one wall, and both can still be picked', () => {
    const doc = new MapBuilder('B', 30, 20, 'grass').room(2, 2, 5, 5).opening('door', 6, 3.5).room(16, 1, 20, 9).opening('window', 16, 5.5).doc;
    const near = itemsInBox(doc, { x: 1.5, y: 1.5, w: 5, h: 5 }), p = move(doc, near, { x: 10, y: 2 });
    checkRooms(doc);
    expect(roomEdges(doc).filter((e) => e.dir === 'v' && e.x === 16 && e.y >= 4 && e.y < 8).map((e) => e.kind)).toEqual(['wall', 'door', 'wall', 'wall']);
    expect(wholeRooms(doc, p.ids)!.squares).toHaveLength(16);
    expect(wholeRooms(doc, itemsInBox(doc, { x: 15.5, y: 0.5, w: 6, h: 10 }))!.squares).toHaveLength(45);
  });
  test('an open side that a neighbour closes still lets the room move again whole', () => {
    const doc = new MapBuilder('B', 30, 20, 'grass').room(2, 2, 5, 5).room(16, 1, 20, 9).doc;
    doc.walls = doc.walls.filter((w) => !w.points.every((q) => q.x === 6));
    const p = move(doc, itemsInBox(doc, { x: 1.5, y: 1.5, w: 5, h: 5 }), { x: 10, y: 2 });
    checkRooms(doc);
    expect(wholeRooms(doc, p.ids)!.squares).toHaveLength(16);
  });
  test('rooms and caves give way where it lands, furniture and hand-drawn walls stay', () => {
    const doc = new MapBuilder('B', 40, 30, 'grass').room(2, 2, 6, 6, { floor: 'wood-planks', roof: 'thatch' }).room(20, 10, 30, 20, { roof: 'slate' }).cave([[14, 5], [14, 25]], 5).doc;
    doc.objects.push(crate('chest', 22, 14));
    doc.walls.push(wall('hand', [18, 13], [21, 13]));
    const want = look(doc, 2, 2, 5, 5), cave = doc.cave!.mask.slice(), hand = structuredClone(doc.walls.at(-1)!);
    const p = move(doc, itemsInBox(doc, { x: 1.5, y: 1.5, w: 6, h: 6 }), { x: 15, y: 10 });
    expect(look(doc, 17, 12, 5, 5)).toEqual(want);
    expect(doc.rooms!.ids.filter((i) => i)).toHaveLength(25 + 121 - 10);
    expect(roofGroups(doc).map((g) => [g.material, g.squares.length])).toEqual([['slate', 111], ['thatch', 25]]);
    checkRooms(doc);
    expect(doc.objects).toEqual([crate('chest', 22, 14)]);
    expect(doc.walls.find((w) => w.id === 'hand')).toEqual(hand);
    const N = CELLS_PER_SQUARE, cols = 40 * N;
    doc.cave!.mask.forEach((v, i) => {
      const x = Math.floor((i % cols) / N), y = Math.floor(i / cols / N), under = x >= 17 && x < 22 && y >= 12 && y < 17;
      if (v !== (under ? 0 : cave[i])) throw new Error(`cave wrong at ${x}, ${y}`);
    });
    expect(p.roofsHidden).toBeUndefined();
  });
  test('a wall that also borders a room that stays is divided: that part stays, the rest goes along', () => {
    // The wall between the two rooms is gone, so the north and south walls run past both.
    const doc = new MapBuilder('B', 30, 24, 'grass').room(2, 2, 6, 6).room(7, 2, 10, 6).doc;
    doc.walls = [
      ...doc.walls.filter((w) => w.points.every((q) => q.x === 2) || w.points.every((q) => q.x === 11)),
      { ...wall('north', [2, 2], [11, 2]), room: true }, { ...wall('south', [2, 7], [11, 7]), room: true },
    ];
    const left = doc.walls.filter((w) => !w.points.every((q) => q.x === 11)).map((w) => w.id);
    expect(wholeRooms(doc, left)!.rooms).toEqual([1]);
    move(doc, left, { x: 1, y: 10 });
    expect(roomEdges(doc).map(key).filter((e) => /^h(\d+),2$/.test(e)).sort()).toEqual(['h10,2', 'h7,2', 'h8,2', 'h9,2']);
    expect(roomEdges(doc).map(key).filter((e) => /^h(\d+),12$/.test(e)).sort()).toEqual(['h3,12', 'h4,12', 'h5,12', 'h6,12', 'h7,12']);
  });
  test('each room keeps its id and stays a room of its own where the landing wipes out the highest-numbered room', () => {
    const doc = new MapBuilder('A', 40, 30, 'grass').room(2, 2, 5, 5).room(20, 15, 22, 17).room(6, 2, 9, 5).room(10, 2, 13, 5).room(30, 2, 34, 5).doc;
    // The lone room, which the house lands on, gets the highest number.
    const was = doc.rooms!.ids.slice(), swap = new Map([[2, 5], [5, 2]]);
    for (const wiped of [false, true]) {
      const d2 = structuredClone(doc);
      if (wiped) d2.rooms!.ids = was.map((i) => swap.get(i) ?? i);
      const from = d2.rooms!.ids.slice(), p = move(d2, itemsInBox(d2, { x: 1.5, y: 1.5, w: 13, h: 5 }), { x: 18, y: 13 });
      const idAt = (ids: Uint16Array, x: number, y: number) => ids[y * 40 + x];
      for (const { x, y } of rectSquares({ x: 2, y: 2 }, { x: 13, y: 5 })) expect(idAt(d2.rooms!.ids, x + 18, y + 13)).toBe(idAt(from, x, y));
      expect(idAt(d2.rooms!.ids, 30, 2)).toBe(idAt(from, 30, 2));
      expect(new Set(d2.rooms!.ids).size).toBe(5);
      expect(wholeRooms(d2, p.ids)!.rooms).toHaveLength(3);
      checkRooms(d2);
    }
  });
  test('the three-room house of the review keeps three rooms', () => {
    const doc = new MapBuilder('A', 40, 30, 'grass').room(2, 2, 5, 5).room(20, 15, 22, 17).room(6, 2, 9, 5).room(10, 2, 13, 5).doc;
    move(doc, itemsInBox(doc, { x: 1.5, y: 1.5, w: 13, h: 5 }), { x: 18, y: 13 });
    const at = (x: number) => doc.rooms!.ids[16 * 40 + x];
    expect([at(20), at(24), at(28)]).toEqual([1, 3, 4]);
    expect(doc.rooms!.ids.filter((i) => i)).toHaveLength(48);
  });
  test('a room dropped against a hand-drawn wall and moved away again is closed on all sides', () => {
    const doc = new MapBuilder('F', 30, 20, 'grass').room(2, 2, 5, 5).opening('window', 2, 3.5).doc;
    const fence = { ...wall('fence', [0, 10], [3, 10], [4, 10], [20, 10]), kinds: ['wall', 'door', 'wall'] as WallKind[], style: 'wood' as const };
    doc.walls.push(structuredClone(fence));
    const p = move(doc, itemsInBox(doc, { x: 1.5, y: 1.5, w: 5, h: 5 }), { x: 0, y: 8 });
    expect(roomEdges(doc).filter((e) => e.dir === 'h' && e.y === 10)).toEqual([]);
    expect(p.ids).not.toContain('fence');
    move(doc, p.ids, { x: 10, y: 2 });
    checkRooms(doc);
    // The side has what the fence has there, the door included, and the fence is where it was.
    expect(roomEdges(doc).filter((e) => e.dir === 'h' && e.y === 12).map((e) => [e.x, e.kind, e.look.style])).toEqual([[12, 'wall', 'wood'], [13, 'door', 'wood'], [14, 'wall', 'wood'], [15, 'wall', 'wood']]);
    expect(roomEdges(doc)).toHaveLength(16);
    expect(doc.walls.find((w) => w.id === 'fence')).toEqual(fence);
  });
  test('a room made against a hand-drawn wall keeps that side on its first move, and an open side stays open', () => {
    const doc = new MapBuilder('F', 30, 20, 'grass').wall([[0, 2], [20, 2]], 'rough', 'thick').room(2, 2, 5, 5).doc, before = snapshot(doc);
    expect(roomEdges(doc)).toHaveLength(12);
    const p = move(doc, itemsInBox(doc, { x: 1.5, y: 1.5, w: 5, h: 5 }), { x: 9, y: 9 });
    checkRooms(doc);
    expect(roomEdges(doc).filter((e) => e.dir === 'h' && e.y === 11).map((e) => e.look)).toEqual(Array(4).fill({ style: 'rough', thickness: 'thick' }));
    move(doc, p.ids, { x: -9, y: -9 });
    expect(snapshot(doc)).toEqual(before);
    doc.walls = doc.walls.filter((w) => !w.points.every((q) => q.x === 6));
    move(doc, itemsInBox(doc, { x: 1.5, y: 1.5, w: 5, h: 5 }), { x: 9, y: 9 });
    expect(roomEdges(doc)).toHaveLength(12);
    expect(roomEdges(doc).some((e) => e.dir === 'v' && e.x === 15)).toBe(false);
  });
  test('a hand-drawn wall that is picked goes along once', () => {
    const doc = new MapBuilder('F', 30, 20, 'grass').wall([[2, 2], [6, 2]]).room(2, 2, 5, 5).doc, hand = doc.walls[0].id;
    move(doc, itemsInBox(doc, { x: 1.5, y: 1.5, w: 5, h: 5 }), { x: 9, y: 9 });
    expect(doc.walls.find((w) => w.id === hand)!.points).toEqual([{ x: 11, y: 11 }, { x: 15, y: 11 }]);
    expect(roomEdges(doc)).toHaveLength(12);
    checkRooms(doc);
  });
  test('a wall left between two rooms that were joined goes along, also in the room data', () => {
    const doc = new MapBuilder('J', 40, 30, 'grass').room(2, 2, 6, 6).room(7, 2, 10, 6).room(6, 6, 7, 6).doc, before = snapshot(doc), ids = inHouse(doc);
    expect(new Set(doc.rooms!.ids)).toEqual(new Set([0, 1]));
    expect(doc.rooms!.v[3 * 41 + 7]).toBe(1);
    const p = move(doc, ids, { x: 11, y: 7 });
    expect(doc.rooms!.v[10 * 41 + 18]).toBe(1);
    expect(roomEdges(doc).map(key)).toContain('v18,10');
    move(doc, p.ids, { x: -11, y: -7 });
    expect(snapshot(doc)).toEqual(before);
  });
  test('a stray room wall inside the room goes along and stays a room wall', () => {
    const doc = house();
    doc.walls.push({ ...wall('stray', [3, 5], [5, 5]), room: true });
    const p = move(doc, inHouse(doc), { x: 9, y: 9 });
    expect(doc.walls.find((w) => w.id === 'stray')).toEqual({ ...wall('stray', [12, 14], [14, 14]), room: true });
    expect(p.ids).toContain('stray');
  });
});

describe('layers', () => {
  test.each(['Paint layer 2', 'Roofs'])('%s locked: a notice, and the map unchanged', (name) => {
    const doc = house(), two: PaintLayer = { id: 'two', kind: 'paint', name: 'Paint layer 2' };
    doc.layers.splice(1, 0, two);
    const g = ensureGround(doc, two);
    g.slots[0] = 'starter:marble';
    fillSquares(doc, S, 0, g);
    doc.layers.find((l) => l.name === name)!.locked = true;
    const before = snapshot(doc);
    expect(notice(placeItems(doc, inHouse(doc), moveBy({ x: 8, y: 9 }), nextId))).toBe(`${name} is locked`);
    expect(snapshot(doc)).toEqual(before);
  });
  test('locked Roofs stop landing on a roof too, but not a house without one on free ground', () => {
    const doc = new MapBuilder('B', 40, 30, 'grass').room(2, 2, 6, 6).room(20, 10, 30, 20, { roof: 'slate' }).doc, ids = inHouse(doc);
    layer(doc, 'roofs').locked = true;
    expect(notice(placeItems(doc, ids, moveBy({ x: 18, y: 10 }), nextId))).toBe('Roofs is locked');
    move(doc, ids, { x: 5, y: 2 });
  });
  test('with Walls locked nothing is a whole room: the furniture goes alone', () => {
    const doc = house(), ids = inHouse(doc);
    layer(doc, 'walls').locked = true;
    const rooms = structuredClone(doc.rooms), p = move(doc, ids, { x: 8, y: 9 });
    expect(doc.rooms).toEqual(rooms);
    expect([...p.ids].sort()).toEqual(['lamp', 'table', 'trail']);
  });
  test('furniture on a locked or hidden layer stays, hidden Roofs move without a word', () => {
    const doc = house(), ids = [...inHouse(doc), 'on-locked', 'on-hidden'];
    doc.layers.push({ id: 'l', kind: 'objects', name: 'L', locked: true }, { id: 'h', kind: 'objects', name: 'H', hidden: true });
    const stay = [crate('on-locked', 5, 5, { layer: 'l' }), crate('on-hidden', 5, 5, { layer: 'h' })];
    doc.objects.push(...structuredClone(stay));
    layer(doc, 'roofs').hidden = true;
    const p = move(doc, ids, { x: 8, y: 9 });
    expect(doc.objects.slice(-2)).toEqual(stay);
    expect(p.ids).not.toContain('on-locked');
    expect(p.roofsHidden).toBeUndefined();
    expect(roofGroups(doc).map((g) => g.squares[0])).toEqual([11 * 24 + 10]);
  });
  test('things left behind on hidden or locked layers are told by layer, bottom first', () => {
    const doc = house();
    doc.layers.push({ id: 'l', kind: 'objects', name: 'Upstairs', locked: true }, { id: 'h', kind: 'objects', name: 'Secrets', hidden: true }, { id: 'out', kind: 'objects', name: 'Garden', hidden: true });
    // Outside the rooms: beside the house, and on a layer that is hidden.
    doc.objects.push(crate('shed', 11.5, 4, { layer: 'out' }));
    const go = () => move(structuredClone(doc), inHouse(doc), { x: 8, y: 9 }).stayed;
    expect(go()).toBeUndefined();
    doc.objects.push(crate('a', 3, 3, { layer: 'h' }), crate('b', 10.9, 6.9, { layer: 'l' }), crate('c', 5, 5, { layer: 'l' }));
    expect(go()).toEqual(['Upstairs', 'Secrets']);
    layer(doc, 'lights').hidden = true;
    expect(go()).toEqual(['Lights', 'Upstairs', 'Secrets']);
    doc.lights[0].pos = { x: 15, y: 15 };
    expect(go()).toEqual(['Upstairs', 'Secrets']);
    // Without whole rooms nothing is left behind.
    expect(move(doc, ['table'], { x: 1, y: 1 }).stayed).toBeUndefined();
  });
  test('a floor on a hidden paint layer stays and is told, but not paint that runs on past the house', () => {
    const doc = house(), floors: PaintLayer = { id: 'floors', kind: 'paint', name: 'House floors' };
    doc.layers.splice(1, 0, floors);
    const g = ensureGround(doc, floors), before = () => structuredClone([...g.weights]);
    g.slots[0] = 'starter:marble'; g.slots[1] = 'starter:sand';
    const stayed = (d = { x: 8, y: 9 }) => { const was = before(), twin = structuredClone(doc), p = move(twin, inHouse(twin), d); expect([...(twin.layers[1] as PaintLayer).ground!.weights]).toEqual(was); return p.stayed; };
    floors.hidden = true;
    expect(stayed()).toBeUndefined();
    // A beach all over, then with a floor of its own in one of the rooms, also when the house moves by a square.
    fillSquares(doc, rectSquares({ x: 0, y: 0 }, { x: 23, y: 19 }), 1, g);
    expect(stayed()).toBeUndefined();
    fillSquares(doc, rectSquares({ x: 3, y: 3 }, { x: 5, y: 5 }), 0, g);
    expect(stayed()).toEqual(['House floors']);
    expect(stayed({ x: 1, y: 0 })).toEqual(['House floors']);
    // Locked too, and with things on other layers: the lowest is named first.
    floors.locked = true;
    layer(doc, 'lights').hidden = true;
    expect(stayed()).toEqual(['House floors', 'Lights']);
    // The ground of the whole map hidden, with the floor of the left room on it.
    floors.locked = floors.hidden = layer(doc, 'lights').hidden = false;
    g.weights.forEach((w) => w.fill(0));
    doc.layers[0].hidden = true;
    expect(move(structuredClone(doc), inHouse(doc), { x: 8, y: 9 }).stayed).toEqual([doc.layers[0].name]);
  });
  test('a square that a hidden paint layer leaves open is no paint of its own', () => {
    const doc = house(), floors: PaintLayer = { id: 'floors', kind: 'paint', name: 'House floors', hidden: true };
    doc.layers.splice(1, 0, floors);
    const g = ensureGround(doc, floors);
    g.slots[0] = 'starter:marble';
    fillSquares(doc, rectSquares({ x: 0, y: 0 }, { x: 23, y: 19 }).filter((s) => s.x !== 4 || s.y !== 4), 0, g);
    expect(move(doc, inHouse(doc), { x: 8, y: 9 }).stayed).toBeUndefined();
  });
  test('a hidden roof of another house that gives way is told', () => {
    const doc = new MapBuilder('B', 40, 30, 'grass').room(2, 2, 6, 6, { roof: 'slate' }).room(20, 10, 24, 14, { roof: 'slate' }).doc, ids = inHouse(doc);
    expect(move(structuredClone(doc), ids, { x: 18, y: 8 }).roofsHidden).toBeUndefined();
    layer(doc, 'roofs').hidden = true;
    // Also when its roof has the same material and all of it is replaced.
    expect(move(doc, ids, { x: 18, y: 8 }).roofsHidden).toBe(true);
    expect(new Set(doc.rooms!.ids)).toEqual(new Set([0, 1]));
  });
  test('on layer 2 the floor goes on layer 2', () => {
    const doc = house();
    doc.layers.splice(1, 0, { id: 'two', kind: 'paint', name: 'Paint layer 2' });
    const [, two] = paintLayers(doc), g = ensureGround(doc, two);
    g.slots[0] = 'starter:marble';
    fillSquares(doc, S, 0, g);
    const p = move(doc, inHouse(doc), { x: 8, y: 9 });
    expect(new Set(p.ground.map((x) => x.layer))).toEqual(new Set(['base', 'two']));
    expect(dominantSlot(doc, { x: 10, y: 11 }, g)).toBe(0);
    expect(dominantSlot(doc, { x: 2, y: 2 }, g)).toBe(-1);
  });
});

test('a picked roof stays picked where it went', () => {
  const doc = house(), roof = roofGroups(doc)[0].id, p = move(doc, [...inHouse(doc), roof], { x: 8, y: 9 });
  expect(p.ids).not.toContain(roof);
  expect(p.ids).toContain(roofGroups(doc)[0].id);
});

test('without whole rooms: walls, objects, lights and paths move as they are picked', () => {
  const doc = house(), one = doc.walls.find((w) => w.room && w.points.every((p) => p.y === 2))!, rooms = structuredClone(doc.rooms);
  const { room: _room, ...free } = structuredClone(one), others = structuredClone(doc.walls.filter((w) => w.id !== one.id && w.id !== 'bench'));
  doc.scatter = [{ id: 'wood', preset: 'forest', picks: [], density: 1, sizeMin: 1, sizeMax: 1, seed: 1, mask: new Uint8Array(24 * 20 * 64).fill(1) }];
  const p = move(doc, [one.id, 'table', 'lamp', 'trail', 'bench', 'wood', 'gone'], { x: 3, y: 1 });
  expect(doc.walls.find((w) => w.id === one.id)).toEqual({ ...free, points: free.points.map((q) => ({ x: q.x + 3, y: q.y + 1 })) });
  expect(doc.walls.filter((w) => w.id !== one.id && w.id !== 'bench')).toEqual(others);
  expect(doc.walls.find((w) => w.id === 'bench')!.points).toEqual([{ x: 6, y: 4.5 }, { x: 7, y: 4.5 }]);
  expect(doc.objects[0].pos).toEqual({ x: 7, y: 5 });
  expect(doc.lights[0].pos).toEqual({ x: 11.5, y: 4.5 });
  expect(doc.paths![0].points).toEqual([{ x: 6, y: 4 }, { x: 8, y: 7 }]);
  expect(doc.rooms).toEqual(rooms);
  expect(p.ground).toEqual([]);
  expect(p.ids).toEqual([one.id, 'table', 'lamp', 'trail', 'bench', 'wood']);
  // Three columns and one row are free of it now; what went over the edge is gone.
  expect(doc.scatter[0].mask.reduce((a, b) => a + b)).toBe(21 * 19 * 64);
  expect(doc.scatter[0].at).toEqual({ x: 3, y: 1 });
  // Half squares are fine without rooms.
  expect(move(doc, ['table'], { x: 0.5, y: 0 }).command.label).toBe('Move objects');
  expect(doc.objects[0].pos).toEqual({ x: 7.5, y: 5 });
});

test('null when nothing would change', () => {
  const doc = house();
  expect(placeItems(doc, inHouse(doc), moveBy({ x: 0, y: 0 }), nextId)).toBeNull();
  expect(placeItems(doc, [], moveBy({ x: 1, y: 1 }), nextId)).toBeNull();
  expect(placeItems(doc, ['gone', roofGroups(doc)[0].id], moveBy({ x: 1, y: 1 }), nextId)).toBeNull();
  layer(doc, 'lights').locked = true;
  expect(placeItems(doc, ['lamp'], moveBy({ x: 1, y: 1 }), nextId)).toBeNull();
});

test('a change to a moved wall can be undone past the move', () => {
  const doc = house(), h = new History(doc), before = snapshot(doc), p = placeItems(doc, inHouse(doc), moveBy({ x: 8, y: 9 }), nextId);
  h.apply((p as { command: Parameters<History['apply']>[0] }).command);
  for (const w of doc.walls) h.apply(setSegmentKind(w.id, 0, 'window'));
  while (h.undo());
  expect(snapshot(doc)).toEqual(before);
});

describe('scatter areas', () => {
  test('move by half squares with their trees, and keep their id, layer and place in the order', async () => {
    const doc = house(), lib = await starterLibrary();
    doc.scatter = [wood(doc, 'under', 16, 10), wood(doc, 'wood', 16, 12, 2, { layer: 'objects' }), wood(doc, 'over', 16, 14)];
    const [under, , over] = doc.scatter, trees = props(doc, doc.scatter[1], lib);
    const p = move(doc, ['wood'], { x: -1.5, y: 2 });
    expect([p.ids, p.ground, p.command.label]).toEqual([['wood'], [], 'Move']);
    expect(doc.scatter.map((a) => a.id)).toEqual(['under', 'wood', 'over']);
    expect([doc.scatter[0], doc.scatter[2]]).toEqual([under, over]);
    expect(doc.scatter[1].layer).toBe('objects');
    expect(trees.length).toBeGreaterThan(5);
    expect(props(doc, doc.scatter[1], lib, { x: -1.5, y: 2 })).toEqual(trees);
  });

  test('go with a whole house, those on it and those picked beside it', async () => {
    const doc = house(), lib = await starterLibrary();
    doc.scatter = [grove(doc, 'rubble', 7, 2, 11, 7), grove(doc, 'garden', 12, 3, 14, 6), grove(doc, 'stays', 18, 3, 20, 6)];
    const before = doc.scatter.slice(), rubble = props(doc, before[0], lib);
    const p = move(doc, [...inHouse(doc), 'garden'], { x: 3, y: 8 });
    expect(p.ids).toEqual(expect.arrayContaining(['rubble', 'garden']));
    expect(doc.scatter[0].mask).toEqual(grove(doc, '', 10, 10, 14, 15).mask);
    expect(doc.scatter[1].mask).toEqual(grove(doc, '', 15, 11, 17, 14).mask);
    expect(doc.scatter[2]).toBe(before[2]);
    expect(rubble.length).toBeGreaterThan(3);
    // The house's walls came along too, so none of the trees has to go.
    expect(props(doc, doc.scatter[0], lib, { x: 3, y: 8 })).toEqual(rubble);
  });

  test('what comes to lie beyond the map is cut off, and one of which nothing is left is gone', () => {
    const doc = house();
    doc.scatter = [grove(doc, 'edge', 20, 4, 23, 6), grove(doc, 'corner', 22, 4, 24, 6)];
    const p = move(doc, ['table', 'edge', 'corner'], { x: 2, y: 0 });
    expect(p.ids).toEqual(['table', 'edge']);
    expect(doc.scatter.map((a) => a.id)).toEqual(['edge']);
    expect(doc.scatter[0].mask).toEqual(grove(doc, '', 22, 4, 24, 6).mask);
  });

  test('stay on a hidden or locked layer', () => {
    const doc = house();
    doc.layers.push({ id: 'l', kind: 'objects', name: 'L', locked: true });
    doc.scatter = [grove(doc, 'rubble', 3, 3, 6, 6, { layer: 'l' })];
    const [a] = doc.scatter;
    expect(placeItems(doc, ['rubble'], moveBy({ x: 1, y: 0 }), nextId)).toBeNull();
    expect(move(doc, [...inHouse(doc), 'rubble'], { x: 3, y: 8 }).ids).not.toContain('rubble');
    expect(doc.scatter[0]).toBe(a);
  });
});
