import { afterEach, expect, test, vi } from 'vitest';
import { ScatterTool, areaAt, breakApart } from '../../../src/editor/tools/scatterTool';
import { createMap } from '../../../src/model/mapDoc';
import { maskAt } from '../../../src/model/scatterMask';
import { DEFAULT_SETTINGS } from '../../../src/model/scatterPresets';
import { pruneSelection } from '../../../src/model/selection';
import type { MapDoc } from '../../../src/model/types';
import { fakeCtx, key, ptr } from './fakeCtx';

type Mods = Parameters<typeof ptr>[2];

/** Press at `a`, move through the midpoint to `b`, release. */
const drag = (t: ScatterTool, a: [number, number], b: [number, number], mods: Mods = {}) => {
  t.onPointerDown(ptr(a[0], a[1], mods));
  t.onPointerMove(ptr((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, mods));
  t.onPointerMove(ptr(b[0], b[1], mods));
  t.onPointerUp(ptr(b[0], b[1], mods));
};
const click = (t: ScatterTool, x: number, y: number) => {
  t.onPointerDown(ptr(x, y));
  t.onPointerUp(ptr(x, y));
};
const at = (d: MapDoc, id: string, x: number, y: number) => maskAt(d, d.scatter!.find((a) => a.id === id)!.mask, { x, y });
const areas = (d: MapDoc) => d.scatter ?? [];
/** Undoes every step; returns how many there were. */
const undoAll = (ctx: Awaited<ReturnType<typeof fakeCtx>>) => {
  let n = 0;
  while (ctx.history.undo()) n++;
  return n;
};

afterEach(() => void vi.restoreAllMocks());

/** New areas get this seed (and the tests see props, whatever the run). */
const fixSeed = (seed: number) =>
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((a) => {
    (a as Uint32Array)[0] = seed;
    return a;
  });

const setup = async () => {
  const ctx = await fakeCtx(createMap({ width: 20, height: 20 }));
  return { ctx, t: new ScatterTool(ctx) };
};

test('dragging on empty ground makes a new selected area in one step', async () => {
  const { ctx, t } = await setup();
  fixSeed(12345);
  t.onPointerDown(ptr(3, 5));
  t.onPointerMove(ptr(5, 5));
  // Live: the area is on the map while dragging, but not yet in history.
  expect(areas(ctx.doc)).toHaveLength(1);
  expect(ctx.history.canUndo()).toBe(false);
  t.onPointerMove(ptr(8, 5));
  t.onPointerUp(ptr(8, 5));

  expect(areas(ctx.doc)).toHaveLength(1);
  const a = ctx.doc.scatter![0];
  expect(ctx.calls.selected).toEqual([a.id]);
  expect(a.preset).toBe('forest');
  expect(a.picks).toEqual(DEFAULT_SETTINGS.picks);
  expect(a.picks).not.toBe(t.settings.picks);
  expect(a.picks[0]).not.toBe(t.settings.picks[0]);
  expect(t.settings.picks).not.toBe(DEFAULT_SETTINGS.picks);
  expect(a.density).toBe(0.6);
  expect([a.sizeMin, a.sizeMax]).toEqual([0.8, 1.2]);
  expect(a.seed).toBe(12345);
  expect(at(ctx.doc, a.id, 5.5, 5)).toBe(true);
  expect(at(ctx.doc, a.id, 5.5, 8)).toBe(false);
  expect(ctx.instancesOf(a.id).length).toBeGreaterThan(0);
  expect(ctx.calls.previewCircle).toEqual({ x: 8, y: 5, r: 1 });

  expect(undoAll(ctx)).toBe(1);
  expect(areas(ctx.doc)).toHaveLength(0);
});

test('dragging with an area selected grows it in one step', async () => {
  const { ctx, t } = await setup();
  drag(t, [3, 5], [8, 5]);
  const id = ctx.doc.scatter![0].id;
  drag(t, [3, 10], [8, 10]);
  expect(areas(ctx.doc)).toHaveLength(1);
  expect(at(ctx.doc, id, 5.5, 10)).toBe(true);
  expect(at(ctx.doc, id, 5.5, 5)).toBe(true);
  expect(ctx.calls.selected).toEqual([id]);
  ctx.history.undo();
  expect(at(ctx.doc, id, 5.5, 10)).toBe(false);
  expect(at(ctx.doc, id, 5.5, 5)).toBe(true);
  expect(undoAll(ctx)).toBe(1);
});

test('a click selects the area under the pointer and a click outside deselects', async () => {
  const { ctx, t } = await setup();
  drag(t, [3, 5], [8, 5]);
  const a = ctx.doc.scatter![0].id;
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(ctx.calls.selected).toEqual([]);
  drag(t, [6, 5], [11, 5]);
  const b = ctx.doc.scatter![1].id;
  const masks = () => areas(ctx.doc).map((x) => Array.from(x.mask).join(''));
  const before = masks();

  click(t, 7, 5);
  expect(ctx.calls.selected).toEqual([b]);
  expect(areaAt(ctx.doc, { x: 7, y: 5 })?.id).toBe(b);
  click(t, 4, 5);
  expect(ctx.calls.selected).toEqual([a]);
  click(t, 15, 15);
  expect(ctx.calls.selected).toEqual([]);
  expect(areaAt(ctx.doc, { x: 15, y: 15 })).toBe(null);
  // A click never paints, and a tiny wobble (under 4 screen pixels) is still a click.
  t.onPointerDown(ptr(4, 5));
  t.onPointerMove(ptr(4.04, 5));
  t.onPointerUp(ptr(4.04, 5));
  expect(ctx.calls.selected).toEqual([a]);
  expect(masks()).toEqual(before);
  expect(undoAll(ctx)).toBe(2);
});

test('clicking inside an area with no props selects it', async () => {
  const { ctx, t } = await setup();
  t.settings.picks = [];
  drag(t, [3, 5], [8, 5]);
  const id = ctx.doc.scatter![0].id;
  expect(ctx.instancesOf(id)).toEqual([]);
  t.onKey(key('Escape'));
  click(t, 5, 5);
  expect(ctx.calls.selected).toEqual([id]);
});

test('alt-dragging with nothing selected cuts every area under the brush', async () => {
  const { ctx, t } = await setup();
  drag(t, [3, 5], [8, 5]);
  const a = ctx.doc.scatter![0].id;
  t.onKey(key('Escape'));
  drag(t, [5, 5], [11, 5]);
  const b = ctx.doc.scatter![1].id;
  t.onKey(key('Escape'));
  drag(t, [3, 15], [6, 15]);
  const c = ctx.doc.scatter![2];
  t.onKey(key('Escape'));

  drag(t, [6.5, 2], [6.5, 8], { alt: true });
  expect(at(ctx.doc, a, 6.5, 5)).toBe(false);
  expect(at(ctx.doc, b, 6.5, 5)).toBe(false);
  expect(at(ctx.doc, a, 4, 5)).toBe(true);
  expect(at(ctx.doc, b, 9.5, 5)).toBe(true);
  // An area the brush never touched is left alone (same object: no re-placing).
  expect(ctx.doc.scatter![2]).toBe(c);
  expect(ctx.calls.selected).toEqual([]);

  ctx.history.undo();
  expect(at(ctx.doc, a, 6.5, 5)).toBe(true);
  expect(at(ctx.doc, b, 6.5, 5)).toBe(true);
  expect(undoAll(ctx)).toBe(3);
});

test('cutting an area to nothing removes it', async () => {
  const { ctx, t } = await setup();
  drag(t, [3, 5], [3.5, 5]);
  const id = ctx.doc.scatter![0].id;
  t.brush = 6;
  drag(t, [2, 5], [4.5, 5], { alt: true });
  expect(areas(ctx.doc)).toHaveLength(0);
  expect(ctx.calls.selected).toEqual([]);
  ctx.history.undo();
  expect(areas(ctx.doc).map((a) => a.id)).toEqual([id]);
  expect(at(ctx.doc, id, 3.2, 5)).toBe(true);
  expect(undoAll(ctx)).toBe(1);
});

test('delete key removes the selected area', async () => {
  const { ctx, t } = await setup();
  drag(t, [3, 5], [8, 5]);
  const id = ctx.doc.scatter![0].id;
  expect(t.onKey(key('Delete'))).toBe(true);
  expect(areas(ctx.doc)).toHaveLength(0);
  expect(ctx.calls.selected).toEqual([]);
  ctx.history.undo();
  expect(areas(ctx.doc).map((a) => a.id)).toEqual([id]);
  drag(t, [3, 10], [8, 10]);
  t.onKey(key('Backspace'));
  expect(areas(ctx.doc)).toHaveLength(1);
});

test('a stroke that changes nothing records no step', async () => {
  const { ctx, t } = await setup();
  drag(t, [3, 5], [8, 5]);
  const area = ctx.doc.scatter![0];
  drag(t, [4, 5], [7, 5]);
  expect(ctx.doc.scatter![0].mask).toBe(area.mask);
  // Alt on empty ground with nothing selected cuts nothing.
  t.onKey(key('Escape'));
  drag(t, [12, 12], [16, 12], { alt: true });
  // A drag fully outside the map makes no area.
  drag(t, [-5, -5], [-3, -5]);
  expect(areas(ctx.doc)).toHaveLength(1);
  expect(undoAll(ctx)).toBe(1);
});

test('escape during a stroke restores the area', async () => {
  const { ctx, t } = await setup();
  drag(t, [3, 5], [8, 5]);
  const id = ctx.doc.scatter![0].id;
  t.onPointerDown(ptr(3, 10));
  t.onPointerMove(ptr(8, 10));
  expect(at(ctx.doc, id, 5.5, 10)).toBe(true);
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(at(ctx.doc, id, 5.5, 10)).toBe(false);
  t.onPointerUp(ptr(8, 10));
  expect(ctx.calls.selected).toEqual([id]);

  // A new area being dragged goes away.
  t.onKey(key('Escape'));
  t.onPointerDown(ptr(3, 15));
  t.onPointerMove(ptr(8, 15));
  expect(areas(ctx.doc)).toHaveLength(2);
  t.onKey(key('Escape'));
  t.onPointerUp(ptr(8, 15));
  expect(areas(ctx.doc).map((a) => a.id)).toEqual([id]);
  expect(undoAll(ctx)).toBe(1);
});

test('commitPending finishes a stroke and a tool switch keeps the paint', async () => {
  const { ctx, t } = await setup();
  t.onPointerDown(ptr(3, 5));
  t.onPointerMove(ptr(8, 5));
  expect(t.commitPending()).toBe(false);
  expect(areas(ctx.doc)).toHaveLength(1);
  const id = ctx.doc.scatter![0].id;
  expect(ctx.calls.selected).toEqual([id]);
  t.onPointerDown(ptr(3, 10));
  t.onPointerMove(ptr(8, 10));
  t.cancel();
  expect(at(ctx.doc, id, 5.5, 10)).toBe(true);
  expect(ctx.calls.previewCircle).toBe(null);
  expect(undoAll(ctx)).toBe(2);
});

test('undoing a new area clears its selection', async () => {
  const { ctx, t } = await setup();
  ctx.doc.objects.push({ id: 'o', asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  ctx.doc.walls.push({ id: 'w', points: [{ x: 0, y: 0 }, { x: 2, y: 0 }], kinds: ['wall'] });
  ctx.doc.lights.push({ id: 'l', pos: { x: 1, y: 1 }, radius: 3, color: '#ffffff', intensity: 1 });
  drag(t, [3, 5], [8, 5]);
  const id = ctx.doc.scatter![0].id;
  expect(pruneSelection(ctx.doc, [id, 'o', 'w', 'l', 'gone'])).toEqual([id, 'o', 'w', 'l']);
  ctx.history.undo();
  expect(pruneSelection(ctx.doc, ctx.selected())).toEqual([]);
  expect(pruneSelection(ctx.doc, [id, 'o', 'w', 'l'])).toEqual(['o', 'w', 'l']);
});

test('break apart turns props into ordinary objects below existing ones', async () => {
  const { ctx, t } = await setup();
  ctx.doc.objects.push({ id: 'o1', asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 5 });
  ctx.doc.objects.push({ id: 'o2', asset: 'starter:crate', pos: { x: 2, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 2 });
  fixSeed(7);
  t.brush = 4;
  drag(t, [3, 5], [10, 5]);
  const area = ctx.doc.scatter![0];
  const instances = ctx.instancesOf(area.id);
  const n = instances.length;
  expect(n).toBeGreaterThan(0);

  ctx.history.apply(breakApart(ctx.doc, area, instances));
  expect(areas(ctx.doc)).toHaveLength(0);
  const made = ctx.doc.objects.slice(2);
  expect(made).toHaveLength(n);
  made.forEach((o, k) => {
    const i = instances[k];
    expect(o).toMatchObject({ asset: i.asset, pos: i.pos, rotation: i.rotation, scale: i.scale, flipX: i.flipX });
    expect(o.z).toBe(2 - n + k);
  });
  expect(new Set(made.map((o) => o.id)).size).toBe(n);
  expect(Math.max(...made.map((o) => o.z))).toBeLessThan(2);

  ctx.history.undo();
  expect(areas(ctx.doc).map((a) => a.id)).toEqual([area.id]);
  expect(ctx.doc.objects.map((o) => o.id)).toEqual(['o1', 'o2']);
});
