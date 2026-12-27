import { expect, test } from 'vitest';
import { SelectTool } from '../../../src/editor/tools/selectTool';
import type { ObjectLook } from '../../../src/editor/tools/tool';
import type { PlacedObject } from '../../../src/model/types';
import { fakeCtx, key, ptr } from './fakeCtx';
import { house } from '../model/items';
import { copyItems, turnClip, type Clip } from '../../../src/model/clipboard';
import type { HandPicture } from '../../../src/editor/tools/tool';

const look = ({ id, asset, pos, rotation, scale, flipX }: PlacedObject): ObjectLook => ({ id, asset, pos, rotation, scale, flipX });
const unnamed = ({ id: _id, ...rest }: ObjectLook) => rest;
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
  expect(a.ctx.doc.objects.map(look).map(unnamed)).toEqual(b.ctx.doc.objects.map(look).map(unnamed));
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
    expect(ctx.calls.previewObject).toEqual([{ id: expect.any(String), asset, pos: { x: 6, y: 6 }, rotation: 0, scale: 1, flipX: false }]);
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

test.each(['starter:barrel', 'starter:windmill'])('%s is placed under the ids it had in the hand, and the next one has others', async (asset) => {
  const { ctx, t } = await holding(asset), ids = () => ctx.calls.previewObject!.map((o) => o.id);
  t.onPointerMove(ptr(2, 2));
  const first = ids();
  t.onPointerMove(ptr(3, 3));
  t.onKey(key('r'));
  expect(ids()).toEqual(first);
  click(t, 3, 3, { shift: true });
  expect(ctx.calls.selected).toEqual(first);
  // Under the pointer at once, as it will be placed.
  const second = ids();
  t.onPointerMove(ptr(6, 6));
  expect(ids()).toEqual(second);
  click(t, 6, 6, { shift: true });
  expect(ctx.doc.objects.map((o) => o.id)).toEqual([...first, ...second]);
  expect(new Set([...first, ...second, ...ids()]).size).toBe(3 * first.length);
});

test('no id comes twice: not after Undo and Redo, nor when an object is put away or taken again', async () => {
  const { ctx, t } = await holding('starter:barrel'), id = () => ctx.calls.previewObject![0].id;
  click(t, 2, 2, { shift: true });
  const first = ctx.doc.objects[0].id;
  ctx.undo();
  const next = id();
  expect(next).not.toBe(first);
  ctx.redo();
  click(t, 4, 4, { shift: true });
  expect(ctx.doc.objects.map((o) => o.id)).toEqual([first, next]);
  const seen = [first, next, id()];
  t.startPlacing('starter:barrel');
  t.onPointerMove(ptr(6, 6));
  expect(seen).not.toContain(id());
});

test('what a locked layer refused keeps its id for the next click', async () => {
  const { ctx, t } = await holding('starter:barrel'), layer = ctx.doc.layers.find((l) => l.kind === 'objects')!;
  t.onPointerMove(ptr(2, 2));
  const { id } = ctx.calls.previewObject![0];
  layer.locked = true;
  click(t, 2, 2);
  layer.locked = false;
  click(t, 2, 2);
  expect(ctx.doc.objects.map((o) => o.id)).toEqual([id]);
});

test('the panel\'s Turn and Mirror buttons turn what is in the hand, not the object placed before', async () => {
  const { ctx, t } = await holding();
  click(t, 2, 2, { shift: true });
  t.onPointerMove(ptr(5, 5));
  const before = ctx.doc.objects.map(look), { top } = ctx.history;
  for (const way of ['right', 'right', 'left', 'mirror'] as const) expect(t.turn(way)).toBe(true);
  expect(ctx.calls.previewObject).toEqual([expect.objectContaining({ rotation: 15, flipX: true })]);
  expect(ctx.doc.objects.map(look)).toEqual(before);
  expect(ctx.history.top).toBe(top);
});

test('Undo and Redo of a placing bring back what was selected, with the windmill and with Shift', async () => {
  const ctx = await fakeCtx(), t = new SelectTool(ctx), selected = () => ctx.calls.selected;
  ctx.doc.objects.push({ id: 'a', asset: 'starter:crate', pos: { x: 8, y: 8 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  ctx.select(['a']);
  t.startPlacing('starter:windmill');
  // Taking it in the hand let go of the crate.
  click(t, 2, 2);
  const mill = selected();
  expect(mill).toHaveLength(2);
  ctx.undo();
  expect(selected()).toEqual([]);
  ctx.redo();
  expect(selected()).toEqual(mill);
  t.startPlacing('starter:chest');
  click(t, 4, 2, { shift: true });
  const first = selected();
  click(t, 6, 2, { shift: true });
  const second = selected();
  ctx.undo();
  expect(selected()).toEqual(first);
  ctx.undo();
  expect(selected()).toEqual([]);
  ctx.redo();
  ctx.redo();
  expect(selected()).toEqual(second);
  expect(t.placeAsset).toBe('starter:chest');
});

test('Alt pressed or let go without a move shows the other place at once', async () => {
  const { ctx, t } = await holding(), pos = () => ctx.calls.previewObject![0].pos;
  t.onAlt(true);
  expect(ctx.calls.previewObject).toBe(null);
  t.onPointerMove(ptr(3.6, 4.2));
  t.onAlt(true);
  expect(pos()).toEqual({ x: 3.6, y: 4.2 });
  t.onAlt(false);
  expect(pos()).toEqual({ x: 3.5, y: 4 });
  t.onAlt(true);
  t.drop({ x: 3.6, y: 4.2 });
  expect(ctx.doc.objects.map((o) => o.pos)).toEqual([{ x: 3.6, y: 4.2 }]);
});

test('a click lands where the object was seen, also when Alt changed unnoticed', async () => {
  for (const alt of [false, true]) {
    const { ctx, t } = await holding();
    t.onPointerMove(ptr(3.6, 4.2, { alt }));
    const shown = ctx.calls.previewObject;
    click(t, 3.6, 4.2, { alt: !alt });
    expect(ctx.doc.objects.map(look)).toEqual(shown);
  }
});

const picture: HandPicture = { url: 'blob:room', w: 11, h: 7 };
/** A Select tool with a saved house in the hand at (12, 10); what lands is noted. */
async function roomInHand(lands = true) {
  const ctx = await fakeCtx(house()), t = new SelectTool(ctx), landed: Clip[] = [];
  const clip = copyItems(ctx.doc, ctx.doc.walls.map((w) => w.id)).clip!;
  t.startSetDown(clip, { x: 12, y: 10 }, (c) => { landed.push(c); return lands; }, picture);
  return { ctx, t, clip, landed };
}

test('Shift-click sets a room down and keeps it, turned as it is', async () => {
  const { ctx, t, clip, landed } = await roomInHand();
  t.onKey(key('r'));
  const { previewCopy, previewPicture } = ctx.calls;
  click(t, 9, 9, { shift: true });
  expect(t.setDown).not.toBeNull();
  expect([ctx.calls.previewCopy, ctx.calls.previewPicture]).toEqual([previewCopy, previewPicture]);
  click(t, 10, 9, { shift: true });
  expect(landed).toHaveLength(2);
  for (const c of landed) expect(c.turned).toEqual(turnClip(clip, 'right').turned);
  click(t, 9, 9);
  expect(landed).toHaveLength(3);
  expect(t.setDown).toBeNull();
});

test.each<[string, (t: SelectTool) => unknown]>([
  ['a plain click', (t) => click(t, 9, 9)],
  ['Esc', (t) => t.onKey(key('Escape'))],
  ['another tool', (t) => t.cancel()],
])('after %s it is gone, with its picture', async (_name, act) => {
  const { ctx, t } = await roomInHand();
  expect(ctx.calls.previewPicture).toEqual(picture);
  act(t);
  expect([t.setDown, ctx.calls.previewCopy, ctx.calls.previewPicture]).toEqual([null, null, null]);
});

test('R, Shift+R and F turn the picture with the outline', async () => {
  const { ctx, t, clip } = await roomInHand();
  let now = clip;
  for (const [k, way] of [['r', 'right'], ['f', 'mirror'], ['R', 'left'], ['f', 'mirror']] as const) {
    t.onKey(key(k, { shiftKey: k === 'R' }));
    now = turnClip(now, way);
    expect(ctx.calls.previewPicture).toEqual({ ...picture, turned: now.turned });
  }
});

test('copied rooms have no picture, also not that of the one before', async () => {
  const { ctx, t, clip } = await roomInHand();
  t.startSetDown(clip, { x: 9, y: 9 }, () => true);
  expect(ctx.calls.previewCopy).not.toBeNull();
  expect(ctx.calls.previewPicture).toBeNull();
});
