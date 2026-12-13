import { expect, test } from 'vitest';
import { SelectTool, hitAreaProp } from '../../../src/editor/tools/selectTool';
import { CELLS_PER_SQUARE, emptyMask } from '../../../src/model/scatterMask';
import { PRESETS } from '../../../src/model/scatterPresets';
import { LightTool } from '../../../src/editor/tools/lightTool';
import { fakeCtx, key, ptr } from './fakeCtx';

test('place mode adds an object centred on a half-square', async () => {
  const ctx = await fakeCtx();
  const t = new SelectTool(ctx);
  t.placeAsset = 'starter:crate';
  t.onPointerDown(ptr(3.6, 4.2));
  expect(ctx.doc.objects).toHaveLength(1);
  expect(ctx.doc.objects[0]).toMatchObject({ asset: 'starter:crate', pos: { x: 3.5, y: 4 }, rotation: 0, scale: 1, flipX: false });
  expect(ctx.calls.selected).toEqual([ctx.doc.objects[0].id]);
});

test('click selects the topmost object, shift adds, empty click clears', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push({ id: 'a', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  ctx.doc.objects.push({ id: 'b', asset: 'starter:crate', pos: { x: 2.7, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 3 });
  ctx.doc.objects.push({ id: 'c', asset: 'starter:crate', pos: { x: 6.5, y: 6.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(2.6, 2.5)); t.onPointerUp(ptr(2.6, 2.5));
  expect(ctx.calls.selected).toEqual(['b']);
  t.onPointerDown(ptr(6.5, 6.5, { shift: true })); t.onPointerUp(ptr(6.5, 6.5));
  expect(ctx.calls.selected).toEqual(['b', 'c']);
  t.onPointerDown(ptr(9, 9)); t.onPointerUp(ptr(9, 9));
  expect(ctx.calls.selected).toEqual([]);
});

test('drag moves selection in one undo step, snapped to half squares', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push({ id: 'a', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(2.5, 2.5));
  t.onPointerMove(ptr(3.8, 2.6));
  t.onPointerMove(ptr(4.6, 3.4));
  t.onPointerUp(ptr(4.6, 3.4));
  expect(ctx.doc.objects[0].pos).toEqual({ x: 4.5, y: 3.5 });
  ctx.history.undo();
  expect(ctx.doc.objects[0].pos).toEqual({ x: 2.5, y: 2.5 });
  expect(ctx.history.canUndo()).toBe(false);
});

test('keys rotate, scale, flip, reorder and delete the selection', async () => {
  const ctx = await fakeCtx();
  ctx.doc.objects.push({ id: 'a', asset: 'starter:crate', pos: { x: 2.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  ctx.doc.objects.push({ id: 'b', asset: 'starter:crate', pos: { x: 5.5, y: 2.5 }, rotation: 0, scale: 1, flipX: false, z: 1 });
  const t = new SelectTool(ctx);
  ctx.select(['a']);
  expect(t.onKey(key('r'))).toBe(true);
  expect(ctx.doc.objects[0].rotation).toBe(15);
  t.onKey(key('R', { shiftKey: true }));
  t.onKey(key('R', { shiftKey: true }));
  expect(ctx.doc.objects[0].rotation).toBe(345);
  t.onKey(key(']'));
  expect(ctx.doc.objects[0].scale).toBeCloseTo(1.1);
  t.onKey(key('['));
  expect(ctx.doc.objects[0].scale).toBeCloseTo(0.99);
  t.onKey(key('f'));
  expect(ctx.doc.objects[0].flipX).toBe(true);
  t.onKey(key(']', { ctrlKey: true }));
  expect(ctx.doc.objects[0].z).toBeGreaterThan(ctx.doc.objects[1].z);
  t.onKey(key('Delete'));
  expect(ctx.doc.objects.map((o) => o.id)).toEqual(['b']);
  expect(ctx.calls.selected).toEqual([]);
});

test('Escape leaves place mode', async () => {
  const ctx = await fakeCtx();
  const t = new SelectTool(ctx);
  t.placeAsset = 'starter:crate';
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(t.placeAsset).toBe(null);
});

test('select tool selects and deletes walls', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], kinds: ['wall'] });
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(3, 1.08)); t.onPointerUp(ptr(3, 1.08));
  expect(ctx.calls.selected).toEqual(['w']);
  t.onKey(key('Backspace'));
  expect(ctx.doc.walls).toEqual([]);
});

test('light tool adds, selects, drags and deletes lights', async () => {
  const ctx = await fakeCtx();
  const t = new LightTool(ctx);
  t.onPointerDown(ptr(3, 3)); t.onPointerUp(ptr(3, 3));
  expect(ctx.doc.lights).toHaveLength(1);
  expect(ctx.doc.lights[0]).toMatchObject({ pos: { x: 3, y: 3 }, radius: 6, color: '#ffd9a0', intensity: 0.8 });
  const id = ctx.doc.lights[0].id;
  expect(ctx.calls.selected).toEqual([id]);
  t.onPointerDown(ptr(3.1, 3.1));
  t.onPointerMove(ptr(5.1, 4.1));
  t.onPointerUp(ptr(5.1, 4.1));
  expect(ctx.doc.lights).toHaveLength(1);
  expect(ctx.doc.lights[0].pos.x).toBeCloseTo(5, 5);
  expect(ctx.doc.lights[0].pos.y).toBeCloseTo(4, 5);
  t.onKey(key('Delete'));
  expect(ctx.doc.lights).toEqual([]);
});

/** A forest area over squares 2..7 x 2..7 at density 1. */
function forestArea(doc: import('../../../src/model/types').MapDoc): import('../../../src/model/types').ScatterArea {
  const cols = doc.width * CELLS_PER_SQUARE;
  const mask = emptyMask(doc);
  for (let cy = 2 * CELLS_PER_SQUARE; cy < 8 * CELLS_PER_SQUARE; cy++) for (let cx = 2 * CELLS_PER_SQUARE; cx < 8 * CELLS_PER_SQUARE; cx++) mask[cy * cols + cx] = 1;
  return { id: 'area', preset: 'forest', picks: PRESETS.forest.map((p) => ({ ...p })), density: 1, sizeMin: 0.8, sizeMax: 1.2, seed: 1, mask };
}

test('clicking an area prop selects the area', async () => {
  const ctx = await fakeCtx();
  const area = forestArea(ctx.doc);
  ctx.doc.scatter = [area];
  const inst = ctx.instancesOf('area');
  expect(inst.length).toBeGreaterThan(0);
  const p = inst[0].pos;
  expect(hitAreaProp(ctx, p, (id) => ctx.instancesOf(id))?.id).toBe('area');
  expect(hitAreaProp(ctx, { x: 9.5, y: 9.5 }, (id) => ctx.instancesOf(id))).toBe(null);
  const t = new SelectTool(ctx);
  t.onPointerDown(ptr(p.x, p.y)); t.onPointerUp(ptr(p.x, p.y));
  expect(ctx.calls.selected).toEqual(['area']);
  // Areas don't move, rotate or flip.
  t.onPointerDown(ptr(p.x, p.y));
  t.onPointerMove(ptr(p.x + 2, p.y + 1));
  t.onPointerUp(ptr(p.x + 2, p.y + 1));
  expect(t.onKey(key('r'))).toBe(false);
  expect(t.onKey(key('f'))).toBe(false);
  expect(ctx.doc.scatter![0]).toBe(area);
  expect(ctx.history.canUndo()).toBe(false);
  t.onPointerDown(ptr(9.5, 9.5)); t.onPointerUp(ptr(9.5, 9.5));
  expect(ctx.calls.selected).toEqual([]);
});

test('delete removes a selected area', async () => {
  const ctx = await fakeCtx();
  ctx.doc.scatter = [forestArea(ctx.doc)];
  const t = new SelectTool(ctx);
  ctx.select(['area']);
  expect(t.onKey(key('Delete'))).toBe(true);
  expect(ctx.doc.scatter ?? []).toEqual([]);
  expect(ctx.calls.selected).toEqual([]);
  ctx.history.undo();
  expect(ctx.doc.scatter!.map((a) => a.id)).toEqual(['area']);
});
