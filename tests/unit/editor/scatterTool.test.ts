import { AssetLibrary } from '../../../src/assets/library';
import type { Platform } from '../../../src/platform/types';
import { afterEach, expect, test, vi } from 'vitest';
import { keyOnMap } from '../../../src/editor/picked';
import { ScatterTool, areaAt, breakApart, propsApart } from '../../../src/editor/tools/scatterTool';
import { createMap } from '../../../src/model/mapDoc';
import { maskAt } from '../../../src/model/scatterMask';
import { placeArea } from '../../../src/model/scatterPlace';
import { DEFAULT_SETTINGS } from '../../../src/model/scatterPresets';
import { versionOf } from '../../../src/model/variants';
import { pruneSelection } from '../../../src/model/selection';
import type { MapDoc } from '../../../src/model/types';
import { starterLibrary, wood } from '../model/woods';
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
  expect(keyOnMap(ctx, t, key('Delete'))).toBe(true);
  expect(areas(ctx.doc)).toHaveLength(0);
  expect(ctx.calls.selected).toEqual([]);
  ctx.history.undo();
  expect(areas(ctx.doc).map((a) => a.id)).toEqual([id]);
  drag(t, [3, 10], [8, 10]);
  keyOnMap(ctx, t, key('Backspace'));
  expect(areas(ctx.doc)).toHaveLength(1);
});

test('a stroke that changes nothing records no step', async () => {
  const { ctx, t } = await setup();
  drag(t, [3, 5], [8, 5]);
  const area = ctx.doc.scatter![0];
  drag(t, [4, 5], [7, 5]);
  expect(ctx.doc.scatter![0]).toBe(area);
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

test("break apart leaves no clearing where a path that only the GM sees lies", async () => {
  const { ctx, t } = await setup(), lib = new AssetLibrary({} as Platform, async () => null);
  await lib.loadStarter();
  t.brush = 4;
  drag(t, [3, 5], [10, 5]);
  const { doc } = ctx, area = doc.scatter![0], all = placeArea(doc, area, lib);
  doc.layers.splice(2, 0, { id: 'gm', kind: 'objects', name: 'GM only', gm: true });
  const lay = (layer: string) => { doc.paths = [{ id: 'p', points: [{ x: 1, y: 5 }, { x: 12, y: 5 }], style: 'trail', texture: 'starter:dirt', width: 2, edges: 0, bank: false, layer }]; };
  lay('objects');
  const open = propsApart(doc, area, lib);
  expect(open.length).toBeLessThan(all.length);
  expect(open).toEqual(placeArea(doc, area, lib));
  lay('gm');
  expect(propsApart(doc, area, lib)).toEqual(all);
  // One that only the GM sees keeps off all paths, as on the screen.
  expect(propsApart(doc, { ...area, layer: 'gm' }, lib)).toEqual(open);
});

test('break apart turns props into ordinary objects below existing ones, in draw order', async () => {
  const { ctx, t } = await setup();
  ctx.doc.objects.push({ id: 'o1', asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 5 });
  ctx.doc.objects.push({ id: 'o2', asset: 'starter:crate', pos: { x: 2, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 2 });
  t.brush = 4;
  drag(t, [3, 5], [10, 5]);
  const area = ctx.doc.scatter![0];
  const instances = ctx.instancesOf(area.id);
  const n = instances.length;
  expect(n).toBeGreaterThan(1);

  ctx.history.apply(breakApart(ctx.doc, area, instances));
  expect(areas(ctx.doc)).toHaveLength(0);
  const made = ctx.doc.objects.slice(2);
  expect(made).toHaveLength(n);
  expect(new Set(made.map((o) => o.id)).size).toBe(n);
  // Each object is one instance, with the same fields.
  const byPos = new Map(instances.map((i) => [`${i.pos.x},${i.pos.y}`, i]));
  const keyOf = new Map<string, string>();
  for (const o of made) {
    const i = byPos.get(`${o.pos.x},${o.pos.y}`)!;
    expect(o).toMatchObject({ asset: i.asset, pos: i.pos, rotation: i.rotation, scale: i.scale, flipX: i.flipX });
    keyOf.set(o.id, i.key);
  }
  expect(new Set(keyOf.values()).size).toBe(n);
  // z values are minZ - n .. minZ - 1, all below the existing objects...
  expect(made.map((o) => o.z).sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, k) => 2 - n + k));
  // ...in the order the scatter layer drew them: candidate rows top to bottom, then columns left to right.
  const drawn = (key: string) => {
    const [i, j] = key.split(',').map(Number);
    return j * 65536 + i;
  };
  const byZ = [...made].sort((a, b) => a.z - b.z).map((o) => keyOf.get(o.id)!);
  expect(byZ).toEqual([...byZ].sort((a, b) => drawn(a) - drawn(b)));

  ctx.history.undo();
  expect(areas(ctx.doc).map((a) => a.id)).toEqual([area.id]);
  expect(ctx.doc.objects.map((o) => o.id)).toEqual(['o1', 'o2']);
});

test('the first stamp of a stroke shows right away', async () => {
  const { ctx, t } = await setup();
  // A move past the click threshold that stays on the same grid point: only the press stamp paints.
  const still = (x: number, y: number) => ({ ...ptr(x, y), screen: { x: x * 70 + 6, y: y * 70 } });
  t.onPointerDown(ptr(3, 5));
  const r0 = ctx.calls.refresh;
  t.onPointerMove(still(3, 5));
  expect(areas(ctx.doc)).toHaveLength(1);
  expect(ctx.calls.refresh).toBeGreaterThan(r0);
  t.onPointerUp(still(3, 5));

  // Growing: the area object is replaced, so the renderer places it again.
  const grown = ctx.doc.scatter![0];
  t.onPointerDown(ptr(3, 10));
  const r1 = ctx.calls.refresh;
  t.onPointerMove(still(3, 10));
  expect(ctx.doc.scatter![0]).not.toBe(grown);
  expect(ctx.calls.refresh).toBeGreaterThan(r1);
  t.onPointerUp(still(3, 10));
});

test('a press during a stroke whose release was lost finishes that stroke first', async () => {
  const { ctx, t } = await setup();
  t.onPointerDown(ptr(3, 5));
  t.onPointerMove(ptr(8, 5));
  // No pointerup (e.g. lost to Alt+Tab).
  t.onPointerDown(ptr(3, 12));
  t.onPointerMove(ptr(8, 12));
  t.onPointerUp(ptr(8, 12));
  expect(areas(ctx.doc)).toHaveLength(1);
  const id = ctx.doc.scatter![0].id;
  expect(at(ctx.doc, id, 5.5, 5)).toBe(true);
  expect(at(ctx.doc, id, 5.5, 12)).toBe(true);
  // Nothing painted between the end of the first stroke and the second.
  expect(at(ctx.doc, id, 8, 8.5)).toBe(false);
  ctx.history.undo();
  expect(at(ctx.doc, id, 5.5, 12)).toBe(false);
  expect(at(ctx.doc, id, 5.5, 5)).toBe(true);
  expect(undoAll(ctx)).toBe(1);
});

test('Delete removes every selected area, and what else is picked, as one step', async () => {
  const { ctx, t } = await setup();
  ctx.doc.objects.push({ id: 'o', asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  drag(t, [3, 5], [8, 5]);
  const a = ctx.doc.scatter![0].id;
  t.onKey(key('Escape'));
  drag(t, [3, 10], [8, 10]);
  const b = ctx.doc.scatter![1].id;
  t.onKey(key('Escape'));
  drag(t, [3, 15], [8, 15]);
  const c = ctx.doc.scatter![2].id;
  ctx.select([a, 'o', b]);
  expect(keyOnMap(ctx, t, key('Delete'))).toBe(true);
  expect(areas(ctx.doc).map((x) => x.id)).toEqual([c]);
  expect(ctx.doc.objects).toEqual([]);
  expect(ctx.calls.selected).toEqual([]);
  ctx.history.undo();
  expect(areas(ctx.doc).map((x) => x.id)).toEqual([a, b, c]);
  expect(ctx.doc.objects.map((o) => o.id)).toEqual(['o']);
  expect(undoAll(ctx)).toBe(3);
});

test('break apart keeps each prop\'s version', async () => {
  const { ctx, t } = await setup();
  t.brush = 4;
  drag(t, [3, 5], [10, 5]);
  const area = ctx.doc.scatter![0];
  const instances = ctx.instancesOf(area.id);
  expect(instances.length).toBeGreaterThan(1);
  ctx.history.apply(breakApart(ctx.doc, area, instances));
  const byPos = new Map(instances.map((i) => [`${i.pos.x},${i.pos.y}`, i]));
  for (const o of ctx.doc.objects) {
    const i = byPos.get(`${o.pos.x},${o.pos.y}`)!;
    expect(o.variant).toBe(versionOf(i.asset, `${area.id}:${i.key}`));
  }
});

test('a copied area broken apart keeps the drawings of the one it was copied from', async () => {
  const doc = createMap({ width: 20, height: 20 }), area = wood(doc, 'wood', 9, 9, 4), instances = placeArea(doc, area, await starterLibrary());
  const drawings = (a: typeof area) => {
    const on = { ...doc, objects: [], scatter: [a] } as MapDoc;
    breakApart(on, a, instances).do(on);
    return on.objects.map((o) => o.variant);
  };
  expect(instances.length).toBeGreaterThan(10);
  expect(drawings({ ...area, id: 'copy', look: 'wood' })).toEqual(drawings(area));
  expect(drawings({ ...area, id: 'copy' })).not.toEqual(drawings(area));
});

test('[ and ] change the brush by half a square, from 0.5 to 10, and its circle follows', async () => {
  const { ctx, t } = await setup();
  // The pointer isn't over the map: no circle appears.
  expect(t.onKey(key(']'))).toBe(true);
  expect([t.brush, ctx.calls.settings, ctx.calls.previewCircle]).toEqual([2.5, 1, null]);
  t.onPointerMove(ptr(5, 5));
  t.onKey(key(']'));
  expect(ctx.calls.previewCircle).toEqual({ x: 5, y: 5, r: 1.5 });
  for (let i = 0; i < 30; i++) t.onKey(key(']'));
  expect(t.brush).toBe(10);
  for (let i = 0; i < 30; i++) t.onKey(key('['));
  expect(t.brush).toBe(0.5);
  t.cancel();
  t.onKey(key(']'));
  expect(ctx.calls.previewCircle).toBeNull();
});

test('the brush circle goes when the pointer leaves the map', async () => {
  const { ctx, t } = await setup();
  t.onPointerMove(ptr(5, 5));
  t.onPointerLeave();
  expect(ctx.calls.previewCircle).toBeNull();
  t.onKey(key(']'));
  expect(ctx.calls.previewCircle).toBeNull();
});
