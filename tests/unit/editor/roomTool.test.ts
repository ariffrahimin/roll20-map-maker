import { expect, test } from 'vitest';
import { RoomTool, floorSlotFor } from '../../../src/editor/tools/roomTool';
import { createMap, getWeight } from '../../../src/model/mapDoc';
import type { MapDoc, Wall } from '../../../src/model/types';
import { fakeCtx, key, ptr } from './fakeCtx';

const snapshot = (d: MapDoc) => ({
  w: [Array.from(d.ground.weights[0]), Array.from(d.ground.weights[1])],
  slots: [...d.ground.slots],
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
  expect(ctx.doc.ground.slots[1]).toBe('starter:flagstone');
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
  expect(ctx.doc.ground.slots[1]).toBe('starter:flagstone');
  drag(t, [5.5, 5.5], [6.5, 6.5]);
  expect(ctx.doc.ground.slots[2]).toBeNull();
  expect(solid(ctx.doc, 1, 5, 5)).toBe(true);
  expect(floorSlotFor(ctx.doc, 'starter:flagstone')).toEqual({ slot: 1, assign: false });
  expect(floorSlotFor(ctx.doc, 'starter:snow')).toEqual({ slot: 2, assign: true });
  for (let i = 2; i < 8; i++) ctx.doc.ground.slots[i] = `starter:other${i}`;
  expect(floorSlotFor(ctx.doc, 'starter:snow')).toBeNull();
  t.floor = 'starter:snow';
  const w0 = snapshot(ctx.doc).w;
  drag(t, [8.5, 8.5], [9.5, 9.5]);
  expect(roomWalls(ctx.doc).length).toBeGreaterThan(2);
  expect(t.floorBlocked).toBe(true);
  expect(snapshot(ctx.doc).w).toEqual(w0);
  t.floor = 'starter:flagstone';
  drag(t, [3.5, 8.5], [4.5, 9.5]);
  expect(t.floorBlocked).toBe(false);
});

test('No floor leaves the ground alone', async () => {
  const ctx = await fakeCtx();
  const t = new RoomTool(ctx);
  t.floor = null;
  const w0 = snapshot(ctx.doc).w;
  drag(t, [2.5, 2.5], [4.5, 3.5]);
  expect(snapshot(ctx.doc).w).toEqual(w0);
  expect(ctx.doc.ground.slots[1]).toBeNull();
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

test('making a 100x100 room through the tool takes under 1000 ms', async () => {
  const ctx = await fakeCtx(createMap({ width: 100, height: 100 }));
  const t = new RoomTool(ctx);
  const t0 = performance.now();
  drag(t, [0.5, 0.5], [99.5, 99.5]);
  expect(performance.now() - t0).toBeLessThan(1000);
  expect(roomWalls(ctx.doc)).toHaveLength(4);
});
