import { describe, expect, test } from 'vitest';
import { afterLayersChanged, initialMemory, remember, resolveTarget } from '../../../src/editor/layerTargets';
import { blockedReason } from '../../../src/model/layers';
import { BrushTool } from '../../../src/editor/tools/brushTool';
import { LightTool } from '../../../src/editor/tools/lightTool';
import { PathTool } from '../../../src/editor/tools/pathTool';
import { RoomTool } from '../../../src/editor/tools/roomTool';
import { ScatterTool, breakApart } from '../../../src/editor/tools/scatterTool';
import { hitObject } from '../../../src/editor/hit';
import { SelectTool } from '../../../src/editor/tools/selectTool';
import { WallTool } from '../../../src/editor/tools/wallTool';
import { deleteLayer, setLayerHidden, setLayerLocked } from '../../../src/model/layerCommands';
import { setGroundSlot } from '../../../src/model/commands';
import { baseGround, layerById } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import { pruneSelection } from '../../../src/model/selection';
import { targetsOf } from '../../../src/model/targets';
import type { Layer, MapDoc, ObjectsLayer, PaintLayer, PlacedObject } from '../../../src/model/types';
import { fakeCtx, key, ptr } from './fakeCtx';

/** base, Floor (paint), objects, Props (objects), lights, walls. */
function layered(): MapDoc {
  const doc = createMap({ width: 10, height: 10 });
  doc.layers.splice(1, 0, { id: 'floor', kind: 'paint', name: 'House floor' });
  doc.layers.splice(3, 0, { id: 'props', kind: 'objects', name: 'Props' });
  return doc;
}
const ids = (l: { layer: Layer | null; create?: Layer }) => l.layer?.id ?? `create:${l.create?.id}`;
const obj = (id: string, x: number, y: number, layer: string, z = 0): PlacedObject => ({ id, asset: 'starter:crate', pos: { x, y }, rotation: 0, scale: 1, flipX: false, z, layer });

describe('resolveTarget', () => {
  test('objects: a layer only the GM sees is used while it is selected, and never without that', () => {
    const doc = layered(), mem = initialMemory(doc), at = (id: string) => layerById(doc, id)! as Extract<Layer, { kind: 'objects' }>;
    at('objects').gm = true;
    expect(initialMemory(doc).selected).toBe('props');
    expect(ids(resolveTarget(doc, mem, 'objects'))).toBe('objects');
    expect(ids(resolveTarget(doc, { ...mem, selected: 'walls' }, 'objects'))).toBe('props');
    // Chosen, then left for another layer: the ordinary one used before it is back.
    const used = remember(remember(remember(mem, at('props')), at('objects')), layerById(doc, 'walls')!);
    expect(ids(resolveTarget(doc, used, 'objects'))).toBe('props');
    expect(ids(resolveTarget(doc, { ...mem, selected: 'walls', lastObjects: 'objects' }, 'objects'))).toBe('props');
    at('props').gm = true;
    const none = resolveTarget(doc, { ...mem, selected: 'walls' }, 'objects');
    expect(none.layer).toBeNull();
    expect(none.create).toMatchObject({ kind: 'objects', name: 'Objects' });
  });

  test('paint: the selected paint layer, else the last one used, else the base', () => {
    const doc = layered();
    const mem = initialMemory(doc);
    expect(mem).toEqual({ selected: 'objects', lastPaint: 'base', lastObjects: null });
    expect(ids(resolveTarget(doc, { ...mem, selected: 'floor' }, 'paint'))).toBe('floor');
    expect(ids(resolveTarget(doc, { ...mem, lastPaint: 'floor' }, 'paint'))).toBe('floor');
    expect(ids(resolveTarget(doc, { ...mem, lastPaint: 'gone' }, 'paint'))).toBe('base');
    expect(ids(resolveTarget(doc, mem, 'paint'))).toBe('base');
  });

  test('objects: the selected object layer, else the last one used, else the bottom one, else a new "Objects" layer', () => {
    const doc = layered();
    const mem = initialMemory(doc);
    expect(ids(resolveTarget(doc, { ...mem, selected: 'props' }, 'objects'))).toBe('props');
    expect(ids(resolveTarget(doc, { ...mem, selected: 'base', lastObjects: 'props' }, 'objects'))).toBe('props');
    expect(ids(resolveTarget(doc, { ...mem, selected: 'base' }, 'objects'))).toBe('objects');
    doc.layers = doc.layers.filter((l) => l.kind !== 'objects');
    const t = resolveTarget(doc, initialMemory(doc), 'objects');
    expect(t.layer).toBeNull();
    expect(t.create).toEqual({ id: 'objects', kind: 'objects', name: 'Objects' });
  });

  test('walls and lights: their one layer', () => {
    const doc = layered();
    expect(ids(resolveTarget(doc, initialMemory(doc), 'walls'))).toBe('walls');
    expect(ids(resolveTarget(doc, initialMemory(doc), 'lights'))).toBe('lights');
  });

  test('the last paint layer is remembered across a switch to the walls tool', async () => {
    const ctx = await fakeCtx(layered());
    ctx.selectLayer('floor');
    expect(ctx.useLayer('walls')?.id).toBe('walls');
    expect(ctx.layerId()).toBe('walls');
    expect(ctx.useLayer('paint')?.id).toBe('floor');
    expect(ctx.layerId()).toBe('floor');
  });

  test('blockedReason names the layer', () => {
    expect(blockedReason({ id: 'f', kind: 'paint', name: 'House floor', locked: true })).toBe('House floor is locked');
    expect(blockedReason({ id: 'f', kind: 'paint', name: 'House floor', hidden: true })).toBe('House floor is hidden');
    expect(blockedReason({ id: 'f', kind: 'paint', name: 'House floor' })).toBeNull();
  });
});

describe('targetsOf', () => {
  const at = (doc: MapDoc, id: string) => layerById(doc, id) as Layer & { gm?: boolean };

  test('the topmost layer of each kind, but for one only the GM sees', () => {
    const doc = layered();
    expect(targetsOf(doc)).toMatchObject({ objects: 'props', paint: 'floor' });
    at(doc, 'props').gm = true;
    expect(targetsOf(doc)).toMatchObject({ objects: 'objects', paint: 'floor' });
  });

  test.each(['locked', 'hidden'] as const)('one that is %s is passed over while another is open', (shut) => {
    const doc = layered();
    at(doc, 'props')[shut] = true;
    at(doc, 'floor')[shut] = true;
    expect(targetsOf(doc)).toMatchObject({ objects: 'objects', paint: 'base' });
    at(doc, 'props')[shut] = false;
    at(doc, 'objects')[shut] = true;
    at(doc, 'floor')[shut] = false;
    at(doc, 'base')[shut] = true;
    expect(targetsOf(doc)).toMatchObject({ objects: 'props', paint: 'floor' });
    // With none open it is the one that the refusal names.
    for (const id of ['props', 'floor']) at(doc, id)[shut] = true;
    expect(targetsOf(doc)).toMatchObject({ objects: 'objects', paint: 'base' });
  });

  test('a floor never goes over the layer its furniture goes on, as long as there is a paint layer beneath that', () => {
    const doc = layered();
    doc.layers.splice(4, 0, { id: 'mist', kind: 'paint', name: 'Mist' });
    expect(targetsOf(doc)).toMatchObject({ objects: 'props', paint: 'floor' });
    at(doc, 'floor').locked = at(doc, 'base').locked = true;
    expect(targetsOf(doc)).toMatchObject({ objects: 'props', paint: 'mist' });
  });

  test('without one, the layer to add for it', () => {
    const doc = layered(), before = structuredClone(doc.layers);
    for (const id of ['objects', 'props']) (layerById(doc, id) as ObjectsLayer).gm = true;
    expect(targetsOf(doc)).toMatchObject({ objects: 'objects-2', paint: 'floor', create: { id: 'objects-2', kind: 'objects', name: 'Objects' } });
    expect(doc.layers).toHaveLength(before.length);
  });
});

describe('afterLayersChanged', () => {
  test('a deleted selected layer gives way to the one below; last-used ids fall back', () => {
    const doc = layered();
    const before = doc.layers;
    const mem = { selected: 'props', lastPaint: 'floor', lastObjects: 'props' };
    doc.layers = doc.layers.filter((l) => l.id !== 'props' && l.id !== 'floor');
    expect(afterLayersChanged(doc, mem, before)).toEqual({ selected: 'objects', lastPaint: 'base', lastObjects: null });
  });

  test('a deleted layer above one that only the GM sees gives way to the next one that players see', () => {
    const doc = layered(), before = doc.layers;
    (layerById(doc, 'objects') as ObjectsLayer).gm = true;
    doc.layers = doc.layers.filter((l) => l.id !== 'props');
    const at = before.findIndex((l) => l.id === 'props'), below = before.slice(0, at).reverse().find((l) => l.id !== 'objects')!;
    expect(before[at - 1].id).toBe('objects');
    expect(afterLayersChanged(doc, { selected: 'props', lastPaint: 'floor', lastObjects: 'props' }, before).selected).toBe(below.id);
  });

  test('unchanged layers keep the memory as it is', () => {
    const doc = layered();
    const mem = { selected: 'props', lastPaint: 'floor', lastObjects: 'props' };
    expect(afterLayersChanged(doc, mem, doc.layers)).toBe(mem);
  });
});

describe('tools and layers', () => {
  test('painting on a locked layer does nothing and says so', async () => {
    const doc = layered();
    (layerById(doc, 'floor') as Layer).locked = true;
    const ctx = await fakeCtx(doc);
    ctx.selectLayer('floor');
    const t = new BrushTool(ctx);
    t.mode = 'squares'; t.shape = 'pencil'; t.slot = 1;
    t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
    expect(ctx.calls.notices).toEqual(['House floor is locked']);
    expect(layerById(doc, 'floor')).not.toHaveProperty('ground');
    expect(baseGround(doc).weights[0].some((v, i) => i % 4 === 1 && v > 0)).toBe(false);
    expect(ctx.history.canUndo()).toBe(false);
  });

  test('painting on a hidden layer does nothing and says so', async () => {
    const doc = layered();
    (layerById(doc, 'floor') as Layer).hidden = true;
    const ctx = await fakeCtx(doc);
    ctx.selectLayer('floor');
    const t = new BrushTool(ctx);
    t.mode = 'soft'; t.slot = 1;
    t.onPointerDown(ptr(2.5, 2.5)); t.onPointerMove(ptr(3.5, 2.5)); t.onPointerUp(ptr(3.5, 2.5));
    expect(ctx.calls.notices).toEqual(['House floor is hidden']);
    expect(ctx.history.canUndo()).toBe(false);
  });

  test('the brush paints on the selected paint layer and remembers it', async () => {
    const ctx = await fakeCtx(layered());
    ctx.selectLayer('floor');
    setGroundSlot(1, 'starter:dirt', 'floor').do(ctx.doc);
    const t = new BrushTool(ctx);
    t.mode = 'squares'; t.shape = 'pencil'; t.slot = 1;
    t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
    expect(t.layerId).toBe('floor');
    expect(ctx.history.canUndo()).toBe(true);
    expect((layerById(ctx.doc, 'floor') as PaintLayer).ground!.weights[0].some((v, i) => i % 4 === 1 && v > 0)).toBe(true);
  });

  test('placing an object on a non-object layer goes to the last object layer', async () => {
    const ctx = await fakeCtx(layered());
    ctx.selectLayer('props');
    ctx.selectLayer('floor');
    const t = new SelectTool(ctx);
    t.placeAsset = 'starter:crate';
    t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
    expect(ctx.doc.objects[0].layer).toBe('props');
    expect(ctx.layerId()).toBe('props');
  });

  test('placing with no object layer adds "Objects" above the top paint layer, as its own step', async () => {
    const doc = layered();
    doc.layers = doc.layers.filter((l) => l.kind !== 'objects');
    const ctx = await fakeCtx(doc);
    const t = new SelectTool(ctx);
    t.placeAsset = 'starter:crate';
    t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
    expect(doc.layers.map((l) => l.id)).toEqual(['base', 'floor', 'objects', 'lights', 'walls', 'roofs']);
    expect(doc.objects[0].layer).toBe('objects');
    ctx.history.undo();
    expect(doc.objects).toHaveLength(0);
    expect(doc.layers.map((l) => l.id)).toContain('objects');
    ctx.history.undo();
    expect(doc.layers.map((l) => l.id)).toEqual(['base', 'floor', 'lights', 'walls', 'roofs']);
  });

  test('placing on a locked object layer does nothing and says so', async () => {
    const doc = layered();
    (layerById(doc, 'props') as Layer).locked = true;
    const ctx = await fakeCtx(doc);
    ctx.selectLayer('props');
    const t = new SelectTool(ctx);
    t.placeAsset = 'starter:crate';
    t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
    expect(doc.objects).toHaveLength(0);
    expect(ctx.calls.notices).toEqual(['Props is locked']);
  });

  test('new scatter areas and paths go on the object layer', async () => {
    const ctx = await fakeCtx(layered());
    ctx.selectLayer('props');
    const s = new ScatterTool(ctx);
    s.onPointerDown(ptr(2.5, 2.5)); s.onPointerMove(ptr(3, 2.5)); s.onPointerMove(ptr(3.5, 2.5)); s.onPointerUp(ptr(3.5, 2.5));
    expect(ctx.doc.scatter?.[0]?.layer).toBe('props');
    const p = new PathTool(ctx);
    p.onPointerDown(ptr(1, 6)); p.onPointerUp(ptr(1, 6));
    p.onPointerDown(ptr(5, 6)); p.onPointerUp(ptr(5, 6));
    p.onKey!(key('Enter'));
    expect(ctx.doc.paths?.[0]?.layer).toBe('props');
  });

  test('walls and lights refuse their locked layers', async () => {
    const doc = layered();
    (layerById(doc, 'walls') as Layer).locked = true;
    (layerById(doc, 'lights') as Layer).hidden = true;
    const ctx = await fakeCtx(doc);
    const w = new WallTool(ctx);
    w.onPointerDown(ptr(1, 1)); w.onPointerDown(ptr(4, 1)); w.onKey!(key('Enter'));
    const l = new LightTool(ctx);
    l.onPointerDown(ptr(5, 5)); l.onPointerUp(ptr(5, 5));
    expect(doc.walls).toHaveLength(0);
    expect(doc.lights).toHaveLength(0);
    expect([...new Set(ctx.calls.notices)]).toEqual(['Walls is locked', 'Lights is hidden']);
  });

  test('the rooms tool needs both layers unlocked', async () => {
    const doc = layered();
    (layerById(doc, 'walls') as Layer).locked = true;
    const ctx = await fakeCtx(doc);
    const t = new RoomTool(ctx);
    t.onPointerDown(ptr(1.5, 1.5)); t.onPointerMove(ptr(3.5, 3.5)); t.onPointerUp(ptr(3.5, 3.5));
    expect(ctx.calls.notices).toEqual(['Walls is locked']);
    expect(doc.walls).toHaveLength(0);
    expect(baseGround(doc).slots.includes('starter:flagstone')).toBe(false);
    expect(ctx.history.canUndo()).toBe(false);
  });

  test('the rooms tool paints its floor on the last paint layer and keeps the selected layer', async () => {
    const ctx = await fakeCtx(layered());
    ctx.selectLayer('floor');
    ctx.selectLayer('props');
    const t = new RoomTool(ctx);
    t.onPointerDown(ptr(1.5, 1.5)); t.onPointerMove(ptr(3.5, 3.5)); t.onPointerUp(ptr(3.5, 3.5));
    const floor = layerById(ctx.doc, 'floor') as { ground?: { slots: (string | null)[] } };
    expect(floor.ground?.slots).toContain('starter:flagstone');
    expect(baseGround(ctx.doc).slots).not.toContain('starter:flagstone');
    expect(ctx.doc.walls.length).toBeGreaterThan(0);
    expect(ctx.layerId()).toBe('props');
  });
});

describe('selecting across layers', () => {
  test('clicking selects the topmost unlocked object across layers', async () => {
    const doc = layered();
    // The lower layer's object has the higher z: layer order still wins.
    doc.objects.push(obj('low', 2.5, 2.5, 'objects', 9), obj('high', 2.5, 2.5, 'props', 0));
    const ctx = await fakeCtx(doc);
    expect(hitObject(ctx, { x: 2.5, y: 2.5 })?.id).toBe('high');
    (layerById(doc, 'props') as Layer).locked = true;
    expect(hitObject(ctx, { x: 2.5, y: 2.5 })?.id).toBe('low');
    const t = new SelectTool(ctx);
    t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
    expect(ctx.calls.selected).toEqual(['low']);
  });

  test("items on hidden or locked layers can't be selected", async () => {
    const doc = layered();
    doc.objects.push(obj('a', 2.5, 2.5, 'props'));
    doc.walls.push({ id: 'w', points: [{ x: 5, y: 1 }, { x: 5, y: 6 }], kinds: ['wall'] });
    doc.lights.push({ id: 'l', pos: { x: 8, y: 8 }, radius: 6, color: '#ffffff', intensity: 1 });
    (layerById(doc, 'props') as Layer).hidden = true;
    (layerById(doc, 'walls') as Layer).locked = true;
    (layerById(doc, 'lights') as Layer).locked = true;
    const ctx = await fakeCtx(doc);
    const t = new SelectTool(ctx);
    for (const p of [ptr(2.5, 2.5), ptr(5, 3), ptr(5, 1)]) {
      t.onPointerDown(p); t.onPointerMove(ptr(p.grid.x + 1, p.grid.y)); t.onPointerUp(ptr(p.grid.x + 1, p.grid.y));
      expect(ctx.calls.selected).toEqual([]);
    }
    expect(doc.walls[0].points[0]).toEqual({ x: 5, y: 1 });
    const l = new LightTool(ctx);
    l.onPointerDown(ptr(8, 8)); l.onPointerMove(ptr(9, 8)); l.onPointerUp(ptr(9, 8));
    expect(doc.lights).toHaveLength(1);
    expect(doc.lights[0].pos).toEqual({ x: 8, y: 8 });
  });

  test('pruneSelection drops items on hidden or locked layers; Delete then removes nothing', async () => {
    const doc = layered();
    doc.objects.push(obj('a', 2.5, 2.5, 'props'), obj('b', 5.5, 5.5, 'objects'));
    const ctx = await fakeCtx(doc);
    ctx.history.apply(setLayerLocked('props', true));
    expect(pruneSelection(doc, ['a', 'b'])).toEqual(['b']);
    ctx.history.apply(setLayerHidden('objects', true));
    expect(pruneSelection(doc, ['a', 'b'])).toEqual([]);
    ctx.select(['a']);
    const t = new SelectTool(ctx);
    t.onKey(key('Delete'));
    expect(doc.objects).toHaveLength(2);
  });

  test('tools never target a deleted layer', async () => {
    const ctx = await fakeCtx(layered());
    ctx.selectLayer('floor');
    ctx.history.apply(deleteLayer('floor'));
    expect(ctx.layerId()).toBe('base');
    const t = new BrushTool(ctx);
    t.mode = 'squares'; t.shape = 'pencil'; t.slot = 2;
    t.onPointerDown(ptr(2.5, 2.5)); t.onPointerUp(ptr(2.5, 2.5));
    expect(t.layerId).toBe('base');
  });
});

test("breaking an area apart keeps its props on the area's layer", async () => {
  const ctx = await fakeCtx(layered());
  ctx.selectLayer('props');
  const s = new ScatterTool(ctx);
  s.onPointerDown(ptr(2.5, 2.5)); s.onPointerMove(ptr(3, 2.5)); s.onPointerMove(ptr(5.5, 2.5)); s.onPointerUp(ptr(5.5, 2.5));
  const area = ctx.doc.scatter![0];
  const inst = ctx.instancesOf(area.id);
  expect(inst.length).toBeGreaterThan(0);
  ctx.history.apply(breakApart(ctx.doc, area, inst));
  expect(ctx.doc.objects.length).toBe(inst.length);
  expect(ctx.doc.objects.every((o) => o.layer === 'props')).toBe(true);
});
