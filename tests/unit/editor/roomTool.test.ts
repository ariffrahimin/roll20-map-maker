import { expect, test } from 'vitest';
import { keyOnMap } from '../../../src/editor/picked';
import { RoomTool } from '../../../src/editor/tools/roomTool';
import { floorSlotFor } from '../../../src/model/floorSlot';
import { createMap, getWeight } from '../../../src/model/mapDoc';
import { placeOpening } from '../../../src/model/commands';
import type { MapDoc, Wall } from '../../../src/model/types';
import { fakeCtx, key, ptr } from './fakeCtx';
import { baseGround } from '../../../src/model/layers';
import { placeItems } from '../../../src/model/placeItems';
import { deleteItems } from '../../../src/model/deleteItems';
import { moveBy } from '../../../src/model/placement';
import { wholeRooms } from '../../../src/model/wholeRooms';
import { checkRooms, crate, edgeName, roomEdges } from '../model/items';
import { roofGroups } from '../../../src/model/roofs';
import { maskAt } from '../../../src/model/scatterMask';

const snapshot = (d: MapDoc) => ({
  w: [Array.from(baseGround(d).weights[0]), Array.from(baseGround(d).weights[1])],
  slots: [...baseGround(d).slots],
  walls: JSON.stringify(d.walls),
  rooms: d.rooms ? [Array.from(d.rooms.ids), Array.from(d.rooms.h), Array.from(d.rooms.v)] : null,
});
const roomWalls = (d: MapDoc) => d.walls.filter((w) => w.room);
const solid = (d: MapDoc, slot: number, sx: number, sy: number) => getWeight(d, slot, sx * 16 + 8, sy * 16 + 8) === 255;
const drag = (t: RoomTool, a: [number, number], b: [number, number], mods = {}) => {
  t.onPointerDown(ptr(a[0], a[1], mods));
  t.onPointerMove(ptr(b[0], b[1], mods));
  t.onPointerUp(ptr(b[0], b[1], mods));
};
/** Every unit edge covered by a wall, as "h x y" / "v x y". */
function edges(walls: Wall[]): Set<string> {
  const out = new Set<string>();
  for (const w of walls) {
    for (let i = 0; i + 1 < w.points.length; i++) {
      const a = w.points[i], b = w.points[i + 1];
      if (a.y === b.y) for (let x = Math.min(a.x, b.x); x < Math.max(a.x, b.x); x++) out.add(`h ${x} ${a.y}`);
      else for (let y = Math.min(a.y, b.y); y < Math.max(a.y, b.y); y++) out.add(`v ${a.x} ${y}`);
    }
  }
  return out;
}

test('dragging a box makes a floored, walled room in one undo step', async () => {
  const ctx = await fakeCtx();
  const before = snapshot(ctx.doc);
  const t = new RoomTool(ctx);
  drag(t, [2.5, 2.5], [4.5, 3.5]);
  for (let x = 2; x <= 4; x++) for (let y = 2; y <= 3; y++) expect(solid(ctx.doc, 1, x, y)).toBe(true);
  expect(baseGround(ctx.doc).slots[1]).toBe('starter:flagstone');
  expect(roomWalls(ctx.doc)).toHaveLength(4);
  expect(ctx.calls.groundDirty).toBeGreaterThan(0);
  expect(ctx.calls.previewRect).toBeNull();
  expect(ctx.history.undo()).toBe(true);
  expect(snapshot(ctx.doc)).toEqual(before);
  expect(ctx.history.canUndo()).toBe(false);
});

test('alt-dragging erases room squares', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  drag(t, [0.5, 0.5], [3.5, 1.5]); // squares 0..3 x 0..1
  drag(t, [2.5, 0.5], [3.5, 1.5], { alt: true }); // erase the right half
  const e = edges(roomWalls(ctx.doc));
  expect(e.has('v 2 0')).toBe(true);
  expect(e.has('v 2 1')).toBe(true);
  expect(e.has('v 4 0')).toBe(false);
  expect(e.has('h 3 0')).toBe(false);
  expect(e.has('h 1 2')).toBe(true);
  expect(e.has('h 2 2')).toBe(false);
});

test('alt-dragging in shape mode erases too', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  drag(t, [0.5, 0.5], [3.5, 1.5]);
  t.shape = 'shape';
  drag(t, [2.5, 0.5], [3.5, 1.5], { alt: true });
  const e = edges(roomWalls(ctx.doc));
  expect(e.has('v 2 0')).toBe(true);
  expect(e.has('v 4 0')).toBe(false);
});

test('shape mode makes an L room with orthogonal walls', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  t.shape = 'shape';
  for (const [x, y] of [[0.1, 0.1], [3.2, 0.4], [2.8, 1.2], [1.1, 1.3], [0.9, 2.8]]) t.onPointerDown(ptr(x, y));
  expect(ctx.calls.preview).toHaveLength(5);
  t.onPointerMove(ptr(0.2, 2.9));
  expect(ctx.calls.preview).toHaveLength(6);
  expect(ctx.calls.preview!.slice(0, 5)).toEqual([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 3 }]);
  expect(t.onKey(key('Enter'))).toBe(true);
  expect(ctx.calls.preview).toBeNull();
  const ids = ctx.doc.rooms!.ids;
  const inRoom = (x: number, y: number) => ids[y * 10 + x] !== 0;
  const L = new Set(['0,0', '1,0', '2,0', '0,1', '0,2']);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) expect(inRoom(x, y)).toBe(L.has(`${x},${y}`));
  const rw = roomWalls(ctx.doc);
  expect(rw.length).toBeGreaterThan(0);
  for (const w of rw) for (let i = 0; i + 1 < w.points.length; i++) {
    expect(w.points[i].x === w.points[i + 1].x || w.points[i].y === w.points[i + 1].y).toBe(true);
  }
  expect(edges(rw).has('v 0 2')).toBe(true);
  expect(edges(rw).size).toBe(12);
});

test('degenerate shapes make nothing', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  t.shape = 'shape';
  t.onPointerDown(ptr(1, 1)); t.onPointerDown(ptr(4, 1)); t.onKey(key('Enter'));
  expect(ctx.history.canUndo()).toBe(false);
  t.onPointerDown(ptr(1, 1)); t.onPointerDown(ptr(3, 1)); t.onPointerDown(ptr(5, 1)); t.onKey(key('Enter'));
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.doc.walls).toHaveLength(0);
});

test('a room with no squares in the map records no history step', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  drag(t, [20.5, 20.5], [22.5, 22.5]);
  expect(ctx.history.canUndo()).toBe(false);
});

test('floor uses an existing slot, else the first empty one, else is blocked', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  drag(t, [0.5, 0.5], [1.5, 1.5]);
  expect(baseGround(ctx.doc).slots[1]).toBe('starter:flagstone');
  drag(t, [5.5, 5.5], [6.5, 6.5]);
  expect(baseGround(ctx.doc).slots[2]).toBeNull();
  expect(solid(ctx.doc, 1, 5, 5)).toBe(true);
  expect(floorSlotFor(ctx.doc, 'starter:flagstone')).toEqual({ slot: 1, assign: false });
  expect(floorSlotFor(ctx.doc, 'starter:snow')).toEqual({ slot: 2, assign: true });
  for (let i = 2; i < 8; i++) baseGround(ctx.doc).slots[i] = `starter:other${i}`;
  expect(floorSlotFor(ctx.doc, 'starter:snow')).toBeNull();
  t.floor = 'starter:snow';
  const w0 = snapshot(ctx.doc).w;
  drag(t, [8.5, 8.5], [9.5, 9.5]);
  expect(roomWalls(ctx.doc).length).toBeGreaterThan(2);
  expect(snapshot(ctx.doc).w).toEqual(w0);
  t.floor = 'starter:flagstone';
  drag(t, [3.5, 8.5], [4.5, 9.5]);
  expect(floorSlotFor(ctx.doc, t.floor)).toEqual({ slot: 1, assign: false });
});

test('No floor leaves the ground alone', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  t.floor = null;
  const w0 = snapshot(ctx.doc).w;
  drag(t, [2.5, 2.5], [4.5, 3.5]);
  expect(snapshot(ctx.doc).w).toEqual(w0);
  expect(baseGround(ctx.doc).slots[1]).toBeNull();
  expect(roomWalls(ctx.doc)).toHaveLength(4);
});

test('Escape cancels a box drag and an unfinished shape', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  t.onPointerDown(ptr(2.5, 2.5));
  t.onPointerMove(ptr(4.5, 4.5));
  expect(ctx.calls.previewRect).not.toBeNull();
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(ctx.calls.previewRect).toBeNull();
  t.onPointerUp(ptr(4.5, 4.5));
  expect(ctx.history.canUndo()).toBe(false);
  t.shape = 'shape';
  t.onPointerDown(ptr(1, 1)); t.onPointerDown(ptr(4, 1)); t.onPointerDown(ptr(4, 4));
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(ctx.calls.preview).toBeNull();
  t.onKey(key('Enter'));
  expect(ctx.history.canUndo()).toBe(false);
  t.onPointerDown(ptr(1, 1));
  expect(t.commitPending()).toBe(true);
  expect(t.commitPending()).toBe(false);
});

test('clicking the first corner finishes a shape', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  t.shape = 'shape';
  for (const [x, y] of [[1, 1], [4, 1], [4, 4], [1, 4], [1.05, 0.95]]) t.onPointerDown(ptr(x, y));
  expect(ctx.history.canUndo()).toBe(true);
  expect(roomWalls(ctx.doc)).toHaveLength(4);
});

test('a click that snaps onto the first corner finishes the shape', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  t.floor = null;
  t.shape = 'shape';
  for (const [x, y] of [[0, 0], [3, 0], [3, 3], [0, 3], [1, 0.2]]) t.onPointerDown(ptr(x, y));
  expect(ctx.history.canUndo()).toBe(true);
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);
  ctx.history.redo();
  expect(roomWalls(ctx.doc)).toHaveLength(4);
  expect(edges(ctx.doc.walls).size).toBe(12);
  expect(ctx.doc.rooms!.ids[0]).toBeGreaterThan(0);
});

const door = (ctx: Awaited<ReturnType<typeof fakeCtx>>, e: string) => {
  const [d, x0, y0] = e.split(' ');
  const x = +x0, y = +y0;
  const w = ctx.doc.walls.find((q) => edges([q]).has(e))!;
  const end = d === 'h' ? { x: x + 1, y } : { x, y: y + 1 };
  ctx.history.apply(placeOpening(w.id, 0, { x, y }, end, 'door'));
};
const kindOn = (d: MapDoc, e: string): string[] => {
  const out: string[] = [];
  for (const w of d.walls) for (let i = 0; i + 1 < w.points.length; i++) {
    const a = w.points[i], b = w.points[i + 1];
    const [dir, x0, y0] = e.split(' ');
    const x = +x0, y = +y0;
    if (dir === 'h' && a.y === b.y && a.y === y && x >= Math.min(a.x, b.x) && x < Math.max(a.x, b.x)) out.push(w.kinds[i]);
    if (dir === 'v' && a.x === b.x && a.x === x && y >= Math.min(a.y, b.y) && y < Math.max(a.y, b.y)) out.push(w.kinds[i]);
  }
  return out;
};

test('a corridor past both rooms opens into both and keeps the door', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  drag(t, [1.5, 1.5], [3.5, 3.5]);
  drag(t, [4.5, 1.5], [6.5, 3.5]);
  door(ctx, 'v 4 1');
  expect(kindOn(ctx.doc, 'v 4 1')).toEqual(['door']);
  drag(t, [0.5, 2.5], [7.5, 2.5]);
  const k = (e: string) => kindOn(ctx.doc, e);
  expect(k('v 4 1')).toEqual(['door']);
  expect(k('v 4 3')).toEqual(['wall']);
  expect(k('v 4 2')).toEqual([]);
  expect(k('v 1 2')).toEqual([]);
  expect(k('v 7 2')).toEqual([]);
  expect(k('v 0 2')).toEqual(['wall']);
  expect(k('v 8 2')).toEqual(['wall']);
  expect(k('h 0 2')).toEqual(['wall']);
  expect(k('h 0 3')).toEqual(['wall']);
  expect(k('h 7 2')).toEqual(['wall']);
  expect(k('h 7 3')).toEqual(['wall']);
});

test('undo and redo across room and door edits restore exact state', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  const snap = (d: MapDoc) => JSON.stringify(snapshot(d));
  drag(t, [1.5, 1.5], [3.5, 3.5]); const s1 = snap(ctx.doc);
  door(ctx, 'h 2 1'); const s2 = snap(ctx.doc);
  drag(t, [4.5, 1.5], [6.5, 3.5]); const s3 = snap(ctx.doc);
  ctx.history.undo(); expect(snap(ctx.doc)).toBe(s2);
  ctx.history.undo(); expect(snap(ctx.doc)).toBe(s1);
  ctx.history.redo(); expect(snap(ctx.doc)).toBe(s2);
  ctx.history.redo(); expect(snap(ctx.doc)).toBe(s3);
  door(ctx, 'h 5 1'); const s4 = snap(ctx.doc);
  for (let i = 0; i < 4; i++) ctx.history.undo();
  expect(ctx.doc.walls).toHaveLength(0);
  for (let i = 0; i < 4; i++) ctx.history.redo();
  expect(snap(ctx.doc)).toBe(s4);
});

test('making a 100x100 room through the tool takes under 1000 ms', async () => {
  const ctx = await fakeCtx(createMap({ width: 100, height: 100 }));
  const t = new RoomTool(ctx);
  const t0 = performance.now();
  drag(t, [0.5, 0.5], [99.5, 99.5]);
  expect(performance.now() - t0).toBeLessThan(1000);
  expect(roomWalls(ctx.doc)).toHaveLength(4);
});

test('room walls take the tool look and keep their own when the room grows', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  t.look = { style: 'wood', thickness: 'thin' };
  drag(t, [2.5, 2.5], [3.5, 3.5]);
  expect(roomWalls(ctx.doc).every((w) => w.style === 'wood' && w.thickness === 'thin')).toBe(true);
  t.look = { style: 'masonry', thickness: 'thick' };
  drag(t, [4.5, 2.5], [5.5, 3.5]);
  const looks = (pred: (w: Wall) => boolean) => [...new Set(roomWalls(ctx.doc).filter(pred).map((w) => `${w.style}/${w.thickness}`))];
  // The first room's left side, untouched, is still wood; the new right side is masonry.
  expect(looks((w) => w.points.every((p) => p.x === 2))).toEqual(['wood/thin']);
  expect(looks((w) => w.points.every((p) => p.x === 6))).toEqual(['masonry/thick']);
  // The top edge runs on across both looks: two walls, one per look.
  expect(looks((w) => w.points.every((p) => p.y === 2)).sort()).toEqual(['masonry/thick', 'wood/thin']);
});

const roofsOf = (d: MapDoc) => d.layers.find((l) => l.kind === 'roofs')!;

test('a roofed box records its roof', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  t.roof = 'thatch';
  drag(t, [2.5, 2.5], [4.5, 3.5]);
  expect(roofGroups(ctx.doc)).toEqual([{ id: 'roof:22', material: 'thatch', squares: [22, 23, 24, 32, 33, 34] }]);
  ctx.history.undo();
  expect(roofGroups(ctx.doc)).toEqual([]);
});

test('a None box over a roof clears it', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  t.roof = 'thatch';
  drag(t, [2.5, 2.5], [4.5, 3.5]);
  t.roof = null;
  drag(t, [2.5, 2.5], [3.5, 3.5]);
  expect(roofGroups(ctx.doc)).toEqual([{ id: 'roof:24', material: 'thatch', squares: [24, 34] }]);
});

test('a locked Roofs layer refuses a change that alters roofs', async () => {
  const ctx = await fakeCtx();
  roofsOf(ctx.doc).locked = true;
  const t = new RoomTool(ctx);
  t.roof = 'slate';
  drag(t, [2.5, 2.5], [4.5, 3.5]);
  expect(ctx.history.canUndo()).toBe(false);
  expect(roofGroups(ctx.doc)).toEqual([]);
  expect(ctx.calls.notices).toContain('Roofs is locked');
  // A room without a roof is still made.
  t.roof = null;
  drag(t, [2.5, 2.5], [4.5, 3.5]);
  expect(roomWalls(ctx.doc)).toHaveLength(4);
});

test('a hidden Roofs layer still records the roof', async () => {
  const ctx = await fakeCtx();
  roofsOf(ctx.doc).hidden = true;
  const t = new RoomTool(ctx);
  t.roof = 'wood';
  drag(t, [2.5, 2.5], [4.5, 3.5]);
  expect(roofGroups(ctx.doc)).toHaveLength(1);
  expect(ctx.calls.notices).toContain('Roofs is hidden');
});

test('a room over a cave fills those squares in, in the same step; erasing the room leaves rock', async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx), doc = ctx.doc;
  t.shape = 'cave';
  drag(t, [1.5, 5], [8.5, 5]);
  const cave = Array.from(doc.cave!.mask), before = snapshot(doc);
  t.shape = 'box';
  drag(t, [4.5, 3.5], [6.5, 6.5]);
  expect(maskAt(doc, doc.cave!.mask, { x: 5, y: 5 })).toBe(false);
  expect(maskAt(doc, doc.cave!.mask, { x: 2, y: 5 })).toBe(true);
  ctx.history.undo();
  expect(Array.from(doc.cave!.mask)).toEqual(cave);
  expect(snapshot(doc)).toEqual(before);
  ctx.history.redo();
  drag(t, [4.5, 3.5], [6.5, 6.5], { alt: true });
  expect(doc.rooms?.ids.some((v) => v) ?? false).toBe(false);
  expect(maskAt(doc, doc.cave!.mask, { x: 5, y: 5 })).toBe(false);
});

/** Two rooms side by side, squares 1..3 and 4..6 by 1..3, with a door between them. */
async function twoRooms() {
  const ctx = await fakeCtx(createMap({ width: 16, height: 16 })), t = new RoomTool(ctx);
  drag(t, [1.5, 1.5], [3.5, 3.5]);
  drag(t, [4.5, 1.5], [6.5, 3.5]);
  door(ctx, 'v 4 2');
  return { ctx, t, doc: ctx.doc };
}
const roomCount = (d: MapDoc) => new Set(Array.from(d.rooms!.ids).filter((v) => v)).size;
const codes = (d: MapDoc) => (d.rooms?.roofs ? Array.from(d.rooms.roofs).filter((c) => c).length : 0);

test('a roof over a finished two-room house keeps its rooms, walls, door and floor, and Undo takes it off', async () => {
  const { ctx, t, doc } = await twoRooms(), before = snapshot(doc);
  t.roof = 'slate';
  t.floor = 'starter:snow';
  t.look = { style: 'wood', thickness: 'thin' };
  drag(t, [1.5, 1.5], [6.5, 3.5]);
  expect(snapshot(doc)).toEqual(before);
  expect([roomCount(doc), kindOn(doc, 'v 4 2'), codes(doc)]).toEqual([2, ['door'], 18]);
  expect(roofGroups(doc).map((g) => g.material)).toEqual(['slate']);
  ctx.undo();
  expect(snapshot(doc)).toEqual(before);
  expect(doc.rooms!.roofs).toBeUndefined();
  ctx.redo();
  expect(codes(doc)).toBe(18);
  // The same roof once more changes nothing.
  const top = ctx.history.top;
  drag(t, [1.5, 1.5], [6.5, 3.5]);
  expect(ctx.history.top).toBe(top);
  // Another roof over part of it takes only those squares.
  t.roof = 'thatch';
  drag(t, [2.5, 2.5], [5.5, 2.5]);
  expect(snapshot(doc)).toEqual(before);
  expect(roofGroups(doc).map((g) => [g.material, g.squares.length])).toEqual([['slate', 14], ['thatch', 4]]);
});

test('the same box one square wider, or without a roof, joins the rooms as before', async () => {
  const { ctx, t, doc } = await twoRooms();
  t.roof = 'slate';
  drag(t, [1.5, 1.5], [7.5, 3.5]);
  expect([roomCount(doc), kindOn(doc, 'v 4 2'), codes(doc)]).toEqual([1, [], 21]);
  ctx.undo();
  t.roof = null;
  drag(t, [1.5, 1.5], [6.5, 3.5]);
  expect([roomCount(doc), kindOn(doc, 'v 4 2'), codes(doc)]).toEqual([1, [], 0]);
});

test('what of the box lies off the map does not count, and an outline with corners roofs too', async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx);
  drag(t, [0.5, 0.5], [2.5, 2.5]);
  drag(t, [3.5, 0.5], [5.5, 2.5]);
  t.roof = 'wood';
  drag(t, [-2.5, -2.5], [5.5, 2.5]);
  expect([roomCount(ctx.doc), codes(ctx.doc)]).toEqual([2, 18]);
  ctx.undo();
  t.shape = 'shape';
  for (const [x, y] of [[1, 0], [5, 0], [5, 2], [1, 2], [1, 0]]) t.onPointerDown(ptr(x, y));
  expect([roomCount(ctx.doc), codes(ctx.doc)]).toEqual([2, 8]);
});

test('a roof on a finished house: refused while Roofs is locked, noted while it is hidden', async () => {
  const { ctx, t, doc } = await twoRooms(), top = ctx.history.top;
  t.roof = 'flat';
  roofsOf(doc).locked = true;
  drag(t, [1.5, 1.5], [6.5, 3.5]);
  expect([ctx.history.top === top, codes(doc), ctx.calls.notices]).toEqual([true, 0, ['Roofs is locked']]);
  delete roofsOf(doc).locked;
  roofsOf(doc).hidden = true;
  drag(t, [1.5, 1.5], [6.5, 3.5]);
  expect([roomCount(doc), codes(doc), ctx.calls.notices]).toEqual([2, 18, ['Roofs is locked', 'Roofs is hidden']]);
});

/** Moves what is picked and checks that every room still has its walls. */
function dragPicked(ctx: Awaited<ReturnType<typeof fakeCtx>>, dx: number, dy: number) {
  const p = placeItems(ctx.doc, ctx.selected(), moveBy({ x: dx, y: dy }), () => crypto.randomUUID());
  expect(p && ctx.applyPlaced(p)).toBe(true);
  checkRooms(ctx.doc);
}
const wallIds = (d: MapDoc) => d.walls.map((w) => w.id);
const edgesOf = (d: MapDoc, ids: string[]) => roomEdges({ ...d, walls: d.walls.filter((w) => ids.includes(w.id)) }).map((e) => `${edgeName(e)} ${e.kind}`).sort();

test('a picked house stays picked, wall for wall, while a room is drawn elsewhere, and then moves whole', async () => {
  const { ctx, t, doc } = await twoRooms(), house = [...doc.walls], ids = wallIds(doc);
  ctx.select(ids);
  drag(t, [9.5, 9.5], [11.5, 11.5]);
  expect(doc.walls.filter((w) => ids.includes(w.id))).toEqual(house);
  for (const w of house) expect(doc.walls).toContain(w);
  expect(ctx.selected().slice().sort()).toEqual(ids.slice().sort());
  dragPicked(ctx, 0, 5);
  expect(wholeRooms(doc, ctx.selected())!.rooms).toHaveLength(2);
  expect(kindOn(doc, 'v 4 7')).toEqual(['door']);
  expect(edges(doc.walls).has('v 1 1')).toBe(false);
});

test.each([
  ['as high as its side', [7.5, 1.5], [9.5, 3.5]], ['lower than its side', [7.5, 2.5], [9.5, 2.5]], ['higher than its side', [7.5, 0.5], [9.5, 5.5]],
  ['below both its rooms', [2.5, 4.5], [5.5, 6.5]], ['over its corner', [6.5, 3.5], [8.5, 5.5]],
] as [string, [number, number], [number, number]][])('a picked house stays whole when a room is drawn against it: %s', async (_name, a, b) => {
  const { ctx, t, doc } = await twoRooms(), ids = wallIds(doc), old = new Map(doc.walls.map((w) => [w.id, edgesOf(doc, [w.id])]));
  ctx.select(ids);
  const rooms = roomCount(doc);
  drag(t, a, b);
  checkRooms(doc);
  // Only the walls it touches are others now, and those that aren't are what they were.
  for (const w of doc.walls) if (old.has(w.id)) expect(edgesOf(doc, [w.id])).toEqual(old.get(w.id));
  for (const [id, was] of old) if (was.includes('v1,1 wall') || was.includes('h1,1 wall')) expect(wallIds(doc)).toContain(id);
  const picked = ctx.selected();
  expect(wholeRooms(doc, picked)?.rooms).toHaveLength(rooms);
  // Undo and Redo keep it whole too.
  ctx.undo();
  expect(ctx.selected().slice().sort()).toEqual(ids.slice().sort());
  ctx.redo();
  expect(ctx.selected()).toEqual(picked);
  dragPicked(ctx, 0, 8);
  expect(kindOn(doc, 'v 4 10')).toEqual(['door']);
});

test('rubbing out part of a picked house, or all of it, leaves picked what is left of it', async () => {
  const { ctx, t, doc } = await twoRooms();
  drag(t, [7.5, 1.5], [9.5, 3.5]);
  const all = wallIds(doc), right = doc.walls.filter((w) => w.points.every((p) => p.x >= 7)).map((w) => w.id);
  // The two rooms on the left, with the wall they share with the third.
  ctx.select(all.filter((id) => !right.includes(id) || doc.walls.find((w) => w.id === id)!.points.every((p) => p.x === 7)));
  expect(wholeRooms(doc, ctx.selected())!.rooms).toHaveLength(2);
  drag(t, [1.5, 3.5], [1.5, 3.5], { alt: true });
  expect(wholeRooms(doc, ctx.selected())!.rooms).toHaveLength(2);
  drag(t, [1.5, 1.5], [6.5, 3.5], { alt: true });
  expect(ctx.selected()).toEqual([]);
  expect(edges(doc.walls).size).toBe(12);
});

test('one picked wall that a new room cuts stays picked in its pieces', async () => {
  const { ctx, t, doc } = await twoRooms(), side = doc.walls.find((w) => w.points.every((p) => p.x === 7))!.id;
  ctx.select([side]);
  drag(t, [7.5, 2.5], [9.5, 2.5]);
  expect(edgesOf(doc, ctx.selected())).toEqual(['v7,1 wall', 'v7,2 wall', 'v7,3 wall']);
});

/** House A on squares 1..3, 1..3 with a chair, picked with it; house B on 8..10, 1..3 with a bed, not picked. */
async function twoHouses() {
  const ctx = await fakeCtx(createMap({ width: 16, height: 16 })), t = new RoomTool(ctx), { doc } = ctx;
  drag(t, [1.5, 1.5], [3.5, 3.5]);
  const a = wallIds(doc);
  drag(t, [8.5, 1.5], [10.5, 3.5]);
  doc.objects.push(crate('chair', 2.5, 2.5), crate('bed', 9.5, 2.5));
  ctx.select([...a, 'chair']);
  return { ctx, t, doc, a, b: wallIds(doc).filter((id) => !a.includes(id)) };
}
const erasePicked = (ctx: Awaited<ReturnType<typeof fakeCtx>>) => { const c = deleteItems(ctx.doc, ctx.selected(), () => crypto.randomUUID()); if (c && !('notice' in c)) ctx.history.apply(c); return c; };
const inRooms = (d: MapDoc, squares: [number, number][]) => squares.map(([x, y]) => d.rooms!.ids[y * d.width + x] > 0);

test('a corridor that joins a picked house to one that is not picked leaves nothing picked: no Delete or drag takes the other', async () => {
  const { ctx, t, doc, a } = await twoHouses(), before = ctx.selected();
  drag(t, [3.5, 2.5], [8.5, 2.5]);
  const joined = snapshot(doc);
  expect(roomCount(doc)).toBe(1);
  expect(ctx.selected()).toEqual([]);
  expect(erasePicked(ctx)).toBeNull();
  expect(placeItems(doc, ctx.selected(), moveBy({ x: 0, y: 5 }), () => crypto.randomUUID())).toBeNull();
  expect(snapshot(doc)).toEqual(joined);
  expect(doc.objects.map((o) => o.id)).toEqual(['chair', 'bed']);
  // Undo brings the picked house back, and only that.
  ctx.undo();
  expect(ctx.selected()).toEqual(before);
  dragPicked(ctx, 0, 5);
  expect(inRooms(doc, [[2, 2], [2, 7], [9, 2], [9, 7]])).toEqual([false, true, true, false]);
  expect(doc.objects.map((o) => [o.id, o.pos.y])).toEqual([['chair', 7.5], ['bed', 2.5]]);
  expect(a.length).toBe(4);
});

test.each(['Delete', 'drag'])('a corridor from a picked house that only touches the other grows the picked one; %s leaves the other whole', async (what) => {
  const { ctx, t, doc, b } = await twoHouses(), other = edgesOf(doc, b);
  drag(t, [3.5, 2.5], [7.5, 2.5]);
  expect(roomCount(doc)).toBe(2);
  expect(wholeRooms(doc, ctx.selected())!.rooms).toHaveLength(1);
  if (what === 'Delete') erasePicked(ctx); else dragPicked(ctx, 0, 6);
  checkRooms(doc);
  expect(inRooms(doc, [[2, 2], [6, 2], [8, 1], [10, 3]])).toEqual([false, false, true, true]);
  expect(edgesOf(doc, wallIds(doc)).filter((e) => other.includes(e))).toEqual(other);
  expect(doc.objects.find((o) => o.id === 'bed')!.pos).toEqual({ x: 9.5, y: 2.5 });
  expect(doc.objects.some((o) => o.id === 'chair')).toBe(what === 'drag');
});

test('a picked house rubbed out across the middle stays picked in both halves, and nothing else is', async () => {
  const { ctx, t, doc, b } = await twoHouses();
  drag(t, [2.5, 0.5], [2.5, 4.5], { alt: true });
  expect(inRooms(doc, [[1, 2], [2, 2], [3, 2]])).toEqual([true, false, true]);
  expect(ctx.selected().filter((id) => b.includes(id) || id === 'bed')).toEqual([]);
  dragPicked(ctx, 0, 6);
  expect(inRooms(doc, [[1, 2], [3, 2], [1, 8], [2, 8], [3, 8], [9, 2]])).toEqual([false, false, true, false, true, true]);
});

test('a room whose only wall is picked is not picked whole because a new room cuts that wall', async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx), { doc } = ctx;
  drag(t, [1.5, 1.5], [3.5, 3.5]);
  doc.walls = doc.walls.filter((w) => w.points.every((p) => p.x === 4));
  ctx.select(wallIds(doc));
  expect(wholeRooms(doc, ctx.selected())).toBeNull();
  drag(t, [4.5, 2.5], [6.5, 2.5]);
  expect(ctx.selected()).toEqual([]);
});

test('finishPending leaves an outline to go on with, and drops a box as before', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  t.shape = 'shape';
  for (const [x, y] of [[1, 1], [4, 1], [4, 4]]) t.onPointerDown(ptr(x, y));
  t.finishPending();
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.calls.preview).toHaveLength(3);
  for (const [x, y] of [[1, 4], [1, 1]]) t.onPointerDown(ptr(x, y));
  expect(roomWalls(ctx.doc)).toHaveLength(4);
  ctx.history.undo();
  t.shape = 'box';
  t.onPointerDown(ptr(2.5, 2.5));
  t.onPointerMove(ptr(4.5, 4.5));
  t.finishPending();
  expect(ctx.calls.previewRect).toBeNull();
  t.onPointerUp(ptr(4.5, 4.5));
  expect(ctx.history.canUndo()).toBe(false);
});

test('finishPending makes the cave being dug, as one step; Esc, Undo and Redo drop it', async () => {
  const dig = async () => {
    const ctx = await fakeCtx(), t = Object.assign(new RoomTool(ctx), { shape: 'cave' as const });
    t.onPointerDown(ptr(3, 5)); t.onPointerMove(ptr(6, 5));
    return { ctx, t };
  };
  const { ctx, t } = await dig();
  t.finishPending();
  expect([!!ctx.doc.cave, ctx.calls.previewCells]).toEqual([true, null]);
  // The rest of the drag digs no further.
  const dug = ctx.doc.cave;
  t.onPointerMove(ptr(9, 5)); t.onPointerUp(ptr(9, 5));
  expect(ctx.doc.cave).toBe(dug);
  ctx.undo();
  expect([ctx.doc.cave, ctx.history.canUndo()]).toEqual([undefined, false]);
  t.finishPending();
  expect(ctx.history.canUndo()).toBe(false);
  for (const drop of [(r: RoomTool) => r.onKey(key('Escape')), (r: RoomTool) => r.commitPending(), (r: RoomTool) => r.commitPending(true)]) {
    const again = await dig();
    expect(drop(again.t)).toBe(true);
    again.t.onPointerUp(ptr(6, 5));
    expect([again.ctx.doc.cave, again.ctx.history.canUndo()]).toEqual([undefined, false]);
  }
});

test('a click makes no room, also when the hand shakes a little; Alt-click erases its square', async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx);
  t.onPointerDown(ptr(2.5, 2.5));
  // Nothing would be made here, so nothing is shown.
  expect([ctx.calls.previewRect, ctx.calls.previewLabel]).toEqual([null, null]);
  t.onPointerMove(ptr(2.53, 2.53));
  t.onPointerUp(ptr(2.53, 2.53));
  expect(ctx.history.canUndo()).toBe(false);
  // Out and back again is a way to change one's mind.
  t.onPointerDown(ptr(2.5, 2.5));
  t.onPointerMove(ptr(5.5, 5.5));
  t.onPointerMove(ptr(2.52, 2.5));
  expect([ctx.calls.previewRect, ctx.calls.previewLabel]).toEqual([null, null]);
  t.onPointerUp(ptr(2.52, 2.5));
  expect(ctx.history.canUndo()).toBe(false);
  drag(t, [1.5, 1.5], [3.5, 3.5]);
  t.onPointerDown(ptr(2.5, 2.5, { alt: true }));
  expect(ctx.calls.previewRect).toEqual({ x: 2, y: 2, w: 1, h: 1 });
  t.onPointerUp(ptr(2.5, 2.5, { alt: true }));
  expect(Array.from(ctx.doc.rooms!.ids).filter((v) => v)).toHaveLength(8);
  expect(ctx.doc.rooms!.ids[22]).toBe(0);
});

test('a box that starts or ends at another room’s wall makes a neighbour: preview, size and room are the same squares', async () => {
  for (const [a, b] of [[[3.7, 1.6], [6.5, 3.5]], [[4.3, 0.7], [6.5, 3.5]], [[6.5, 1.5], [3.7, 4.2]]] as [[number, number], [number, number]][]) {
    const ctx = await fakeCtx(), t = new RoomTool(ctx);
    drag(t, [1.5, 1.5], [3.5, 3.5]);
    t.onPointerDown(ptr(...a));
    t.onPointerMove(ptr(...b));
    expect(ctx.calls.previewRect).toEqual({ x: 4, y: 1, w: 3, h: 3 });
    expect(ctx.calls.previewLabel).toEqual({ text: '3 × 3', at: { x: b[0], y: b[1] } });
    t.onPointerUp(ptr(...b));
    expect([ctx.calls.previewRect, ctx.calls.previewLabel]).toEqual([null, null]);
    checkRooms(ctx.doc);
    const ids = ctx.doc.rooms!.ids, squares = (id: number) => Array.from(ids).flatMap((v, i) => (v === id ? [i] : []));
    expect(squares(1)).toEqual([11, 12, 13, 21, 22, 23, 31, 32, 33]);
    expect(squares(2)).toEqual([14, 15, 16, 24, 25, 26, 34, 35, 36]);
  }
});

test('from corner to corner, a box makes, roofs and erases just those squares', async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx), squares = () => Array.from(ctx.doc.rooms!.ids).flatMap((v, i) => (v ? [i] : []));
  t.roof = 'slate';
  t.onPointerDown(ptr(1.1, 0.9));
  t.onPointerMove(ptr(4.9, 4.1));
  expect([ctx.calls.previewRect, ctx.calls.previewLabel!.text]).toEqual([{ x: 1, y: 1, w: 4, h: 3 }, '4 × 3']);
  t.onPointerUp(ptr(4.9, 4.1));
  expect(squares()).toEqual([11, 12, 13, 14, 21, 22, 23, 24, 31, 32, 33, 34]);
  expect(Array.from(ctx.doc.rooms!.roofs!).filter((v) => v)).toHaveLength(12);
  t.onPointerDown(ptr(5.1, 0.9, { alt: true }));
  t.onPointerMove(ptr(3.1, 4.1, { alt: true }));
  expect(ctx.calls.previewRect).toEqual({ x: 3, y: 1, w: 2, h: 3 });
  t.onPointerUp(ptr(3.1, 4.1, { alt: true }));
  expect(squares()).toEqual([11, 12, 21, 22, 31, 32]);
});

test('Alt-drag from a room’s wall goes by the wall, as drawing does', async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx);
  drag(t, [1.5, 1.5], [3.5, 3.5]);
  t.onPointerDown(ptr(3.7, 1.5, { alt: true }));
  t.onPointerMove(ptr(2.5, 2.5, { alt: true }));
  expect(ctx.calls.previewRect).toEqual({ x: 2, y: 1, w: 2, h: 2 });
  t.onPointerMove(ptr(5.5, 2.5, { alt: true }));
  expect(ctx.calls.previewRect).toEqual({ x: 4, y: 1, w: 2, h: 2 });
  t.onPointerMove(ptr(2.5, 2.5, { alt: true }));
  t.onPointerUp(ptr(2.5, 2.5, { alt: true }));
  expect(inRooms(ctx.doc, [[3, 1], [3, 2], [2, 2], [3, 3], [1, 1]])).toEqual([false, false, false, true, true]);
});

test('Alt-click by a line erases the square it is in', async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx);
  drag(t, [1.5, 1.5], [3.5, 3.5]);
  drag(t, [2.95, 2.95], [2.96, 2.95], { alt: true });
  expect(inRooms(ctx.doc, [[2, 2], [3, 2], [3, 3], [2, 3]])).toEqual([false, true, true, true]);
});

test('a roof drawn from just outside a finished house to just outside covers the house and joins nothing', async () => {
  const { t, doc } = await twoRooms(), before = snapshot(doc);
  t.roof = 'slate';
  drag(t, [0.7, 0.7], [7.3, 4.3]);
  expect(snapshot(doc)).toEqual(before);
  expect([roomCount(doc), codes(doc)]).toEqual([2, 18]);
});

test('the size shown is of what lies on the map, and goes with Escape, Undo and another tool', async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx);
  for (const end of [() => t.onKey(key('Escape')), () => t.commitPending(), () => t.cancel()]) {
    t.onPointerDown(ptr(7.5, 7.5));
    t.onPointerMove(ptr(14.5, 9.5));
    expect(ctx.calls.previewLabel!.text).toBe('3 × 3');
    t.onPointerMove(ptr(14.5, 14.5));
    end();
    expect([ctx.calls.previewRect, ctx.calls.previewLabel]).toEqual([null, null]);
  }
});

test('drawing a shape clears the selection; Delete and Undo take its corners back one by one, and the last one drops it', async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx);
  ctx.select(['x']);
  expect(t.takeBack()).toBe(false);
  t.shape = 'shape';
  expect(t.onKey(key('Delete'))).toBe(false);
  expect(ctx.selected()).toEqual(['x']);
  for (const [x, y] of [[1, 1], [4, 1], [4, 4]]) t.onPointerDown(ptr(x, y));
  expect(ctx.selected()).toEqual([]);
  t.onPointerMove(ptr(2, 4));
  expect(t.onKey(key('Backspace'))).toBe(true);
  expect(ctx.calls.preview).toEqual([{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 4 }]);
  expect(t.takeBack()).toBe(true);
  expect(ctx.calls.preview).toEqual([{ x: 1, y: 1 }, { x: 1, y: 4 }]);
  expect(t.takeBack()).toBe(true);
  expect(ctx.calls.preview).toBeNull();
  expect(t.takeBack()).toBe(false);
  expect(t.onKey(key('Delete'))).toBe(false);
  expect(ctx.history.canUndo()).toBe(false);
  // A box is no drawing of points: it is dropped whole, as before.
  t.shape = 'box';
  t.onPointerDown(ptr(1.5, 1.5));
  t.onPointerMove(ptr(3.5, 3.5));
  expect(t.takeBack()).toBe(false);
  expect(t.commitPending()).toBe(true);
});

test('Redo keeps the outline that is being drawn, and the box being dragged', async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx);
  t.shape = 'shape';
  for (const [x, y] of [[1, 1], [4, 1], [4, 4]]) t.onPointerDown(ptr(x, y));
  expect([t.commitPending(true), t.drawing]).toEqual([false, true]);
  t.onKey(key('Enter'));
  expect([!!ctx.doc.rooms, t.drawing]).toEqual([true, false]);
  t.shape = 'box';
  t.onPointerDown(ptr(5.5, 5.5)); t.onPointerMove(ptr(8.5, 8.5));
  expect(t.commitPending(true)).toBe(false);
  expect(ctx.calls.previewRect).not.toBeNull();
});

/** A room on 2,2 to 5,7 with its east wall picked. */
async function eastWallPicked() {
  const ctx = await fakeCtx(), t = new RoomTool(ctx);
  drag(t, [2.5, 2.5], [5.5, 7.5]);
  const east = ctx.doc.walls.find((w) => w.points.every((p) => p.x === 6))!;
  ctx.select([east.id]);
  return { ctx, t, id: east.id, before: JSON.stringify(east.points) };
}
const pointsOf = (d: MapDoc, id: string) => JSON.stringify(d.walls.find((w) => w.id === id)?.points);

test.each([['r', {}], ['R', { shiftKey: true }], ['f', {}], ['Delete', {}], ['Backspace', {}]])('%s while a room is dragged out leaves a picked wall as it is, so the new room has no gap', async (k, mods) => {
  const { ctx, t, id, before } = await eastWallPicked();
  t.onPointerDown(ptr(8.5, 2.5));
  t.onPointerMove(ptr(7.5, 6.5));
  expect(keyOnMap(ctx, t, key(k, mods))).toBe(true);
  expect(pointsOf(ctx.doc, id)).toBe(before);
  t.onPointerMove(ptr(6.4, 6.5));
  t.onPointerUp(ptr(6.4, 6.5));
  checkRooms(ctx.doc);
  const walled = new Set(roomEdges(ctx.doc).map(edgeName));
  for (let y = 2; y <= 6; y++) for (const x of [6, 9]) expect(walled).toContain(`v${x},${y}`);
  expect(ctx.doc.rooms!.ids[4 * 10 + 7]).not.toBe(0);
  ctx.history.undo();
  expect(ctx.doc.rooms!.ids[4 * 10 + 7]).toBe(0);
  expect(ctx.doc.rooms!.ids[4 * 10 + 4]).not.toBe(0);
});

test('before and after the drag the keys turn what is picked, and Escape still drops the box', async () => {
  const { ctx, t, id, before } = await eastWallPicked();
  t.onPointerDown(ptr(8.5, 2.5));
  t.onPointerMove(ptr(7.5, 6.5));
  expect(keyOnMap(ctx, t, key('Escape'))).toBe(true);
  t.onPointerUp(ptr(7.5, 6.5));
  expect(ctx.doc.rooms!.ids[4 * 10 + 7]).toBe(0);
  expect(ctx.selected()).toEqual([id]);
  expect(keyOnMap(ctx, t, key('r'))).toBe(true);
  expect(pointsOf(ctx.doc, id)).not.toBe(before);
});

test('with nothing picked, a key during the drag changes nothing either', async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx);
  t.onPointerDown(ptr(2.5, 2.5));
  t.onPointerMove(ptr(4.5, 3.5));
  keyOnMap(ctx, t, key('r'));
  t.onPointerUp(ptr(4.5, 3.5));
  expect(roomWalls(ctx.doc)).toHaveLength(4);
});
