import { expect, test } from 'vitest';
import { RoomTool } from '../../../src/editor/tools/roomTool';
import { floorSlotFor } from '../../../src/model/floorSlot';
import { createMap, getWeight } from '../../../src/model/mapDoc';
import { placeOpening } from '../../../src/model/commands';
import type { MapDoc, Wall } from '../../../src/model/types';
import { fakeCtx, key, ptr } from './fakeCtx';
import { baseGround } from '../../../src/model/layers';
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
