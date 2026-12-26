import { expect, test, vi } from 'vitest';
import { RoomTool } from '../../../src/editor/tools/roomTool';
import { baseLayer, baseGround, wallsLayer } from '../../../src/model/layers';
import { getWeight } from '../../../src/model/mapDoc';
import { maskAt } from '../../../src/model/scatterMask';
import type { MapDoc } from '../../../src/model/types';
import { fakeCtx, key, ptr } from './fakeCtx';

const caveTool = async () => {
  const ctx = await fakeCtx(), t = new RoomTool(ctx);
  t.shape = 'cave';
  return { ctx, t, doc: ctx.doc };
};
const drag = (t: RoomTool, pts: [number, number][], mods = {}) => {
  t.onPointerDown(ptr(...pts[0], mods));
  for (const p of pts.slice(1)) t.onPointerMove(ptr(...p, mods));
  t.onPointerUp(ptr(...pts[pts.length - 1], mods));
};
const floorAt = (d: MapDoc, slot: number, x: number, y: number) => getWeight(d, slot, Math.floor(x * 16), Math.floor(y * 16)) === 255;
const dug = (d: MapDoc, x: number, y: number) => !!d.cave && maskAt(d, d.cave.mask, { x, y });
const weights = (d: MapDoc) => baseGround(d).weights.map((w) => Array.from(w));

test('a drag digs a cave with its floor in one step, and undo takes both back', async () => {
  const { ctx, t, doc } = await caveTool();
  const before = weights(doc), applied = vi.spyOn(ctx.history, 'apply');
  drag(t, [[2.5, 5], [5, 5], [7.5, 5]]);
  expect(applied.mock.calls.map(([c]) => c.label)).toEqual(['Dig cave']);
  for (const x of [1.5, 4, 8.5]) expect(dug(doc, x, 5), `${x}`).toBe(true);
  expect(dug(doc, 5, 7)).toBe(false);
  expect(baseGround(doc).slots[1]).toBe('starter:cave-rock');
  expect(floorAt(doc, 1, 5, 5)).toBe(true);
  expect(ctx.calls.groundDirty).toBeGreaterThan(0);
  expect(ctx.calls.previewCells).toBeNull();
  expect(ctx.history.undo()).toBe(true);
  expect(doc.cave).toBeUndefined();
  expect(baseGround(doc).slots[1]).toBeNull();
  expect(weights(doc)).toEqual(before);
  expect(ctx.history.canUndo()).toBe(false);
  ctx.history.redo();
  expect(dug(doc, 4, 5) && floorAt(doc, 1, 5, 5)).toBe(true);
});

test('a click digs one round chamber', async () => {
  const { t, doc } = await caveTool();
  drag(t, [[5, 5]]);
  expect(dug(doc, 5, 5) && dug(doc, 6.3, 5)).toBe(true);
  expect(dug(doc, 6.7, 5)).toBe(false);
});

test('Alt-drag fills rock back in and leaves the floor as it was', async () => {
  const { ctx, t, doc } = await caveTool();
  drag(t, [[2.5, 5], [7.5, 5]]);
  const floor = weights(doc), applied = vi.spyOn(ctx.history, 'apply');
  drag(t, [[7.5, 5]], { alt: true });
  expect(dug(doc, 7.5, 5)).toBe(false);
  expect(dug(doc, 3, 5)).toBe(true);
  expect(weights(doc)).toEqual(floor);
  expect(applied.mock.calls.map(([c]) => c.label)).toEqual(['Fill in cave']);
  ctx.history.undo();
  expect(dug(doc, 7.5, 5)).toBe(true);
});

test('filling in everything takes the cave off the map, unless rock fills it', async () => {
  const { ctx, t, doc } = await caveTool();
  drag(t, [[5, 5]]);
  t.caveWidth = 6;
  drag(t, [[5, 5]], { alt: true });
  expect(doc.cave).toBeUndefined();
  t.fillMap(true);
  expect(doc.cave?.fill).toBe(true);
  drag(t, [[5, 5]]);
  expect(doc.cave?.fill).toBe(true);
  drag(t, [[5, 5]], { alt: true });
  expect(doc.cave?.fill).toBe(true);
  t.fillMap(false);
  expect(doc.cave).toBeUndefined();
  ctx.history.undo();
  expect(doc.cave?.fill).toBe(true);
});

test('[ and ] change the brush by half a square, from 1 to 6, and its circle follows', async () => {
  const { ctx, t } = await caveTool();
  expect(t.caveWidth).toBe(3);
  t.onPointerMove(ptr(5, 5));
  expect(ctx.calls.previewCircle).toEqual({ x: 5, y: 5, r: 1.5 });
  expect(t.onKey(key(']'))).toBe(true);
  expect(t.caveWidth).toBe(3.5);
  expect(ctx.calls.settings).toBe(1);
  expect(ctx.calls.previewCircle).toEqual({ x: 5, y: 5, r: 1.75 });
  for (let i = 0; i < 20; i++) t.onKey(key(']'));
  expect(t.caveWidth).toBe(6);
  for (let i = 0; i < 20; i++) t.onKey(key('['));
  expect(t.caveWidth).toBe(1);
  t.shape = 'box';
  expect(t.onKey(key(']'))).toBe(false);
});

test.each(['Escape', 'cancel', 'commitPending'])('%s mid-drag drops the stroke', async (how) => {
  const { ctx, t, doc } = await caveTool();
  t.onPointerDown(ptr(3, 3));
  t.onPointerMove(ptr(6, 3));
  expect(ctx.calls.previewCells?.some((v) => v)).toBe(true);
  expect(doc.cave).toBeUndefined();
  if (how === 'Escape') expect(t.onKey(key('Escape'))).toBe(true);
  else if (how === 'cancel') t.cancel();
  else expect(t.commitPending()).toBe(true);
  expect(ctx.calls.previewCells).toBeNull();
  t.onPointerUp(ptr(6, 3));
  expect(doc.cave).toBeUndefined();
  expect(ctx.history.canUndo()).toBe(false);
});

test('a locked Walls layer or a hidden paint layer: a notice, and nothing changes', async () => {
  for (const lock of [(d: MapDoc) => (wallsLayer(d).locked = true), (d: MapDoc) => (baseLayer(d).hidden = true)]) {
    const { ctx, t, doc } = await caveTool();
    lock(doc);
    drag(t, [[3, 3], [6, 3]]);
    expect(ctx.calls.notices).toHaveLength(1);
    expect(doc.cave).toBeUndefined();
    expect(ctx.history.canUndo()).toBe(false);
    expect(ctx.calls.previewCells).toBeNull();
  }
});

test('digging inside a room does nothing but say why', async () => {
  const { ctx, t, doc } = await caveTool();
  t.shape = 'box';
  drag(t, [[1.5, 1.5], [7.5, 7.5]]);
  t.shape = 'cave';
  drag(t, [[4, 4], [5, 5]]);
  expect(ctx.calls.notices).toEqual(['Caves stop at room walls. Erase the room to dig there.']);
  expect(doc.cave).toBeUndefined();
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);
});

test('digging where there is already cave records nothing and says nothing', async () => {
  const { ctx, t } = await caveTool();
  drag(t, [[5, 5]]);
  t.caveWidth = 1;
  drag(t, [[5, 5]]);
  drag(t, [[1, 1]], { alt: true });
  expect(ctx.calls.notices).toEqual([]);
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);
});

test('with all 8 slots used, or No floor, the cave is dug without a floor', async () => {
  for (const full of [true, false]) {
    const { t, doc } = await caveTool();
    if (full) baseGround(doc).slots.fill('starter:dirt');
    else t.caveFloor = null;
    const before = weights(doc), slots = [...baseGround(doc).slots];
    drag(t, [[5, 5]]);
    expect(dug(doc, 5, 5)).toBe(true);
    expect(weights(doc)).toEqual(before);
    expect(baseGround(doc).slots).toEqual(slots);
  }
});

test('the brush circle goes when the pointer leaves the map', async () => {
  const { ctx, t } = await caveTool();
  t.onPointerMove(ptr(5, 5));
  t.onPointerLeave();
  expect(ctx.calls.previewCircle).toBeNull();
  t.onKey(key(']'));
  expect(ctx.calls.previewCircle).toBeNull();
});
