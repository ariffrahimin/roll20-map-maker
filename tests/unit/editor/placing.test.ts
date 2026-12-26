import { expect, test } from 'vitest';
import { SelectTool } from '../../../src/editor/tools/selectTool';
import type { ObjectLook } from '../../../src/editor/tools/tool';
import type { PlacedObject } from '../../../src/model/types';
import { fakeCtx, key, ptr } from './fakeCtx';
import { house } from '../model/items';

const look = ({ asset, pos, rotation, scale, flipX }: PlacedObject): ObjectLook => ({ asset, pos, rotation, scale, flipX });
const click = (t: SelectTool, x: number, y: number, mods: Parameters<typeof ptr>[2] = {}) => { t.onPointerDown(ptr(x, y, mods)); t.onPointerUp(ptr(x, y, mods)); };

async function holding(asset = 'starter:chest') {
  const ctx = await fakeCtx(), t = new SelectTool(ctx);
  t.startPlacing(asset);
  return { ctx, t };
}

test.each([
  ['plain', [], {}, { pos: { x: 3.5, y: 4 }, rotation: 0, scale: 1, flipX: false }],
  ['with Alt', [], { alt: true }, { pos: { x: 3.6, y: 4.2 } }],
  ['turned twice', ['r', 'r'], {}, { rotation: 30 }],
  ['turned left', ['R'], {}, { rotation: 345 }],
  ['bigger', [']'], {}, { scale: 1.1 }],
  ['smaller', ['['], {}, { scale: 0.9 }],
  ['mirrored', ['f'], {}, { flipX: true }],
])('the preview is the object a click then places: %s', async (_name, keys, mods, expected) => {
  const { ctx, t } = await holding();
  t.onPointerMove(ptr(3.6, 4.2, mods));
  for (const k of keys) expect(t.onKey(key(k, { shiftKey: k === 'R' }))).toBe(true);
  const shown = ctx.calls.previewObject;
  expect(shown).toEqual([expect.objectContaining({ asset: 'starter:chest', ...expected })]);
  click(t, 3.6, 4.2, mods);
  expect(ctx.doc.objects.map(look)).toEqual(shown);
  expect(ctx.calls.previewObject).toBe(null);
});

test('a windmill shows its sails in the hand, turned and sized with it', async () => {
  const { ctx, t } = await holding('starter:windmill');
  t.onPointerMove(ptr(5, 5));
  for (const k of ['r', ']', 'f']) t.onKey(key(k));
  const shown = ctx.calls.previewObject;
  expect(shown!.map((o) => o.asset)).toEqual(['starter:windmill', 'starter:windmill-sails']);
  click(t, 5, 5);
  expect([...ctx.doc.objects].sort((a, b) => a.z - b.z).map(look)).toEqual(shown);
  ctx.undo();
  expect(ctx.doc.objects).toEqual([]);
});

test.each(['starter:chest', 'starter:windmill'])('keys do to %s in the hand what they do to one that is placed', async (asset) => {
  const keys = ['r', 'r', 'f', 'R', ']', '[', '[', 'f', 'r', ...new Array(40).fill(']'), 'f'];
  const press = (t: SelectTool) => keys.forEach((k) => t.onKey(key(k, { shiftKey: k === 'R' })));
  const a = await holding(asset), b = await holding(asset);
  press(a.t);
  click(a.t, 5, 5);
  click(b.t, 5, 5);
  press(b.t);
  expect(a.ctx.doc.objects.map(look)).toEqual(b.ctx.doc.objects.map(look));
  expect(a.ctx.doc.objects[0].scale).toBe(20);
});

test('a key held down goes on turning and sizing what is in the hand, but mirrors it once', async () => {
  const { ctx, t } = await holding();
  t.onPointerMove(ptr(5, 5));
  for (const k of ['r', 'f', ']']) for (const repeat of [false, true, true]) expect(t.onKey(key(k, { repeat }))).toBe(true);
  expect(ctx.calls.previewObject).toEqual([expect.objectContaining({ rotation: 45, flipX: true })]);
  expect(ctx.calls.previewObject![0].scale).toBeCloseTo(1.331);
});

test('turning, sizing and mirroring in the hand leave what is selected alone', async () => {
  const { ctx, t } = await holding();
  click(t, 2, 2, { shift: true });
  const before = ctx.doc.objects.map(look), { top } = ctx.history;
  expect(ctx.calls.selected).toEqual([ctx.doc.objects[0].id]);
  for (const k of ['r', 'f', ']']) t.onKey(key(k));
  expect(ctx.doc.objects.map(look)).toEqual(before);
  expect(ctx.history.top).toBe(top);
});

test('with Shift the next one keeps the turn and size; another object, or the same picked again, starts upright', async () => {
  const { ctx, t } = await holding();
  t.onKey(key('r'));
  t.onKey(key(']'));
  click(t, 2, 2, { shift: true });
  click(t, 4, 2, { shift: true });
  expect(ctx.doc.objects.map((o) => [o.rotation, o.scale])).toEqual([[15, 1.1], [15, 1.1]]);
  expect(ctx.calls.previewObject).toHaveLength(1);
  for (const asset of ['starter:anvil', 'starter:anvil']) {
    t.startPlacing(asset);
    expect(ctx.calls.previewObject).toBe(null);
    t.onPointerMove(ptr(6, 6));
    expect(ctx.calls.previewObject).toEqual([{ asset, pos: { x: 6, y: 6 }, rotation: 0, scale: 1, flipX: false }]);
    t.onKey(key('r'));
  }
});

test('the preview goes when the pointer leaves the map and is back, still turned, when it returns', async () => {
  const { ctx, t } = await holding();
  t.onPointerMove(ptr(5, 5));
  t.onPointerLeave();
  expect(ctx.calls.previewObject).toBe(null);
  t.onKey(key('r'));
  expect(ctx.calls.previewObject).toBe(null);
  t.onPointerMove(ptr(6, 5));
  expect(ctx.calls.previewObject).toEqual([expect.objectContaining({ pos: { x: 6, y: 5 }, rotation: 15 })]);
});

test.each<[string, (t: SelectTool) => unknown]>([
  ['Esc', (t) => t.onKey(key('Escape'))],
  ['another tool or map', (t) => t.cancel()],
  ['another size', (t) => t.stopPlacing()],
  ['setting it to null', (t) => (t.placeAsset = null)],
])('%s ends the preview', async (_name, act) => {
  const { ctx, t } = await holding();
  t.onPointerMove(ptr(5, 5));
  act(t);
  expect(t.placeAsset).toBe(null);
  expect(ctx.calls.previewObject).toBe(null);
  t.onPointerMove(ptr(6, 5));
  expect(ctx.calls.previewObject).toBe(null);
});

test('starting to place tells the panels', async () => {
  const ctx = await fakeCtx(), t = new SelectTool(ctx), seen: (string | null)[] = [];
  t.onPlacingChange = () => void seen.push(t.placeAsset);
  t.startPlacing('starter:chest');
  t.startPlacing('starter:anvil');
  expect(seen).toEqual(['starter:chest', 'starter:anvil']);
});

test('Undo and Redo leave the object in the hand as it is', async () => {
  const { ctx, t } = await holding();
  t.onKey(key('r'));
  click(t, 2, 2, { shift: true });
  t.onPointerMove(ptr(5, 5));
  const shown = ctx.calls.previewObject;
  t.commitPending();
  ctx.undo();
  expect(ctx.doc.objects).toEqual([]);
  ctx.redo();
  expect(t.placeAsset).toBe('starter:chest');
  expect(ctx.calls.previewObject).toBe(shown);
});

test('on a locked layer a click says so and the object stays in the hand; a drop puts it away', async () => {
  const { ctx, t } = await holding();
  ctx.doc.layers.find((l) => l.kind === 'objects')!.locked = true;
  t.onPointerMove(ptr(5, 5));
  click(t, 5, 5);
  expect(ctx.calls.notices).toHaveLength(1);
  expect(t.placeAsset).toBe('starter:chest');
  expect(ctx.calls.previewObject).toHaveLength(1);
  t.drop({ x: 5, y: 5 });
  expect(ctx.calls.notices).toHaveLength(2);
  expect(ctx.doc.objects).toEqual([]);
  expect(t.placeAsset).toBe(null);
  expect(ctx.calls.previewObject).toBe(null);
});

test('a drop lands where the preview was, also when Alt let it off the grid', async () => {
  const { ctx, t } = await holding();
  t.onPointerMove(ptr(3.6, 4.2, { alt: true }));
  t.onKey(key('r'));
  const shown = ctx.calls.previewObject;
  t.drop({ x: 3.6, y: 4.2 });
  expect(ctx.doc.objects.map(look)).toEqual(shown);
  expect(ctx.calls.selected).toEqual([ctx.doc.objects[0].id]);
  expect(t.placeAsset).toBe(null);
});

test('a drag whose release never arrived ends when an object is taken in the hand', async () => {
  const ctx = await fakeCtx(), t = new SelectTool(ctx);
  ctx.doc.objects.push({ id: 'a', asset: 'starter:crate', pos: { x: 2, y: 2 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  t.onPointerDown(ptr(2, 2));
  t.onPointerMove(ptr(4, 2));
  t.startPlacing('starter:chest');
  expect(ctx.history.canUndo()).toBe(true);
  t.onPointerMove(ptr(8, 8));
  t.drop({ x: 8, y: 8 });
  t.onPointerUp(ptr(8, 8));
  expect(ctx.doc.objects.map((o) => o.pos)).toEqual([{ x: 4, y: 2 }, { x: 8, y: 8 }]);
  expect(ctx.calls.selected).toEqual([ctx.doc.objects[1].id]);
});

test('two quick clicks that place objects on a room do not pick the room', async () => {
  const ctx = await fakeCtx(house()), t = new SelectTool(ctx);
  t.startPlacing('starter:chest');
  for (const _ of [1, 2]) click(t, 4, 4, { shift: true });
  t.onDoubleClick(ptr(4, 4, { shift: true }));
  expect(ctx.calls.selected).toEqual([ctx.doc.objects[ctx.doc.objects.length - 1].id]);
});
