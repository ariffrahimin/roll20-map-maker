import { describe, expect, test } from 'vitest';
import { BrushTool } from '../../../src/editor/tools/brushTool';
import { LightTool } from '../../../src/editor/tools/lightTool';
import { PathTool } from '../../../src/editor/tools/pathTool';
import { RoomTool } from '../../../src/editor/tools/roomTool';
import { ScatterTool } from '../../../src/editor/tools/scatterTool';
import { SelectTool } from '../../../src/editor/tools/selectTool';
import type { Tool } from '../../../src/editor/tools/tool';
import { WallTool } from '../../../src/editor/tools/wallTool';
import { copyItems } from '../../../src/model/clipboard';
import { addObject, updateObject } from '../../../src/model/commands';
import { deleteItems } from '../../../src/model/deleteItems';
import { lightsLayer, objectLayers, roofsLayer, wallsLayer } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import { roomsAt, pickRooms } from '../../../src/model/roomPick';
import { emptyMask } from '../../../src/model/scatterMask';
import type { MapDoc } from '../../../src/model/types';
import { crate, house, light, path, wall } from '../model/items';
import { fakeCtx, key, ptr } from './fakeCtx';

type At = [number, number];

/** One of each thing that can be picked, all apart, below the house that `house` builds. */
function things(): MapDoc {
  const doc = house();
  doc.lights.push(light('lamp', 3, 10));
  doc.objects.push(crate('low', 6, 10), crate('high', 6, 10, { z: 3 }));
  doc.walls.push(wall('bend', [9, 9], [12, 9], [12, 12]), { ...wall('gate', [14, 9], [16, 9], [17, 9], [20, 9]), kinds: ['wall', 'door', 'wall'] });
  doc.scatter = [{ id: 'wood', preset: 'forest', picks: [], density: 1, sizeMin: 1, sizeMax: 1, seed: 1, mask: emptyMask(doc) }];
  doc.paths = [path('road', [2, 14], [9, 14])];
  return doc;
}
const PLACES: Record<string, At> = { roof: [4, 4], light: [3, 10], object: [6, 10], corner: [12, 9.05], opening: [16.5, 9], wall: [15, 9.05], area: [3, 17], path: [5, 14] };
const NAMES: Record<string, string> = { roof: 'roof:50', light: 'lamp', object: 'high', corner: 'bend', opening: 'opening:gate@16.5,9', wall: 'gate', area: 'wood', path: 'road' };

/** Select on `doc`. Each act gives what is outlined and how the pointer looks once the tool was asked, as the App does. */
async function open(doc = things()) {
  const ctx = await fakeCtx(doc), t = new SelectTool(ctx);
  let asked = 0;
  ctx.instancesOf = (id) => { asked++; return (id === 'wood' ? [{ asset: 'starter:crate', pos: { x: 3, y: 17 }, rotation: 0, scale: 1 }] : []) as never; };
  const now = () => { const cursor = t.cursor(); return { over: ctx.calls.hover, cursor }; };
  const go = ([x, y]: At, mods = {}) => { t.onPointerMove(ptr(x, y, mods)); return now(); };
  const press = ([x, y]: At, mods = {}) => { t.onPointerDown(ptr(x, y, { ...mods, held: true })); return now(); };
  const drag = ([x, y]: At, mods = {}) => go([x, y], { ...mods, held: true });
  const up = ([x, y]: At, mods = {}) => { t.onPointerUp(ptr(x, y, mods)); return now(); };
  const click = (at: At, mods = {}) => { press(at, mods); return up(at, mods); };
  return { ctx, t, doc, now, go, press, drag, up, click, asked: () => asked };
}

describe('what a click will take', () => {
  test.each(Object.keys(PLACES))('a %s: the hover names it, and a click then picks it', async (kind) => {
    const { ctx, go, click } = await open();
    expect(go(PLACES[kind]).over).toBe(NAMES[kind]);
    expect(ctx.calls.selected).toEqual([]);
    // Picked, it has its mark, and no outline over it.
    expect(click(PLACES[kind]).over).toBeNull();
    expect(ctx.calls.selected).toEqual([NAMES[kind]]);
    expect(go([22, 18]).over).toBeNull();
    expect(go(PLACES[kind]).over).toBeNull();
  });

  test('nothing over empty ground, or for a hidden or locked layer', async () => {
    const { doc, go } = await open(), layers = { roof: roofsLayer, light: lightsLayer, object: (d: MapDoc) => objectLayers(d)[0], opening: wallsLayer, wall: wallsLayer, corner: wallsLayer, area: (d: MapDoc) => objectLayers(d)[0], path: (d: MapDoc) => objectLayers(d)[0] };
    expect(go([22, 18])).toEqual({ over: null, cursor: 'default' });
    for (const [kind, of] of Object.entries(layers)) for (const closed of ['locked', 'hidden'] as const) {
      // Under the roof there is a floor, which can't be picked.
      of(doc)[closed] = true;
      go([22, 18]);
      expect(go(PLACES[kind]), `${kind} ${closed}`).toEqual({ over: null, cursor: 'default' });
      delete of(doc)[closed];
    }
  });

  test('with Shift a door stands for its wall, as a click then picks it', async () => {
    const { ctx, t, now, go, click } = await open();
    expect(go(PLACES.opening).over).toBe(NAMES.opening);
    t.onAlt(false, true);
    expect(now().over).toBe('gate');
    click(PLACES.opening, { shift: true });
    expect(ctx.calls.selected).toEqual(['gate']);
  });

  test('with Alt it names the thing an Alt-click takes now, down to the last and round again', async () => {
    const doc = things(), at: At = [6, 10];
    doc.paths!.push(path('lane', [5.5, 10], [8, 10]));
    const { ctx, t, go, now, click } = await open(doc);
    expect(go(at).over).toBe('high');
    t.onAlt(true);
    expect(now().over).toBe('low');
    for (let i = 0; i < 5; i++) {
      const { over } = go(at, { alt: true });
      click(at, { alt: true });
      expect(ctx.calls.selected, `click ${i}`).toEqual([over]);
    }
    expect(go(at, { alt: true }).over).not.toBeNull();
    // The only thing there, once it is picked: an Alt-click takes it again.
    click(PLACES.light);
    expect(go(PLACES.light, { alt: true }).over).toBeNull();
    expect(go([22, 18], { alt: true }).over).toBeNull();
  });

  test('it goes while anything is held or dragged, and is back when that ends', async () => {
    for (const at of Object.values(PLACES)) {
      const { ctx, go, press, drag, up } = await open();
      go(at);
      expect(press(at).over).toBeNull();
      expect(drag([at[0] + 1, at[1] + 0.5]).over).toBeNull();
      expect(drag(PLACES.light).over).toBeNull();
      up([22, 18]);
      ctx.select([]);
      expect(go(PLACES.light).over).toBe('lamp');
    }
  });

  test('after Esc in a drag it waits until the button is let go', async () => {
    const { t, go, press, drag, up } = await open();
    go(PLACES.object);
    press(PLACES.object);
    drag([8, 11]);
    t.onKey(key('Escape'));
    expect(drag(PLACES.light).over).toBeNull();
    expect(up(PLACES.light).over).toBe('lamp');
  });

  test('it goes when the pointer leaves the map or another tool is picked', async () => {
    const { ctx, t, now, go } = await open();
    for (const end of [() => t.onPointerLeave(), () => t.cancel()]) {
      expect(go(PLACES.light).over).toBe('lamp');
      end();
      expect(ctx.calls.hover).toBeNull();
      expect(now().over).toBeNull();
      t.onAlt(true);
      expect(now().over).toBeNull();
    }
  });

  test('Undo, Redo and Delete under a pointer that stands still', async () => {
    const { ctx, now, go } = await open(createMap({ width: 10, height: 10 }));
    ctx.history.apply(addObject(crate('a', 5, 5)));
    ctx.history.apply(addObject(crate('b', 5, 5, { z: 1 })));
    expect(go([5, 5]).over).toBe('b');
    ctx.undo();
    expect(now().over).toBe('a');
    ctx.undo();
    expect(now()).toEqual({ over: null, cursor: 'default' });
    ctx.redo();
    expect(now().over).toBe('a');
    ctx.history.apply(deleteItems(ctx.doc, ['a'], () => 'x') as never);
    expect(now().over).toBeNull();
  });

  test('nothing with an object or rooms in the hand', async () => {
    const { ctx, t, doc, now, go } = await open();
    go(PLACES.light);
    t.startPlacing('starter:anvil');
    expect(now()).toEqual({ over: null, cursor: 'crosshair' });
    expect(go(PLACES.object)).toEqual({ over: null, cursor: 'crosshair' });
    t.onKey(key('Escape'));
    expect(now()).toEqual({ over: 'high', cursor: 'pointer' });
    const { clip } = copyItems(doc, pickRooms(doc, roomsAt(doc, { x: 4, y: 4 })));
    t.startSetDown(clip!, { x: 6, y: 10 }, () => true);
    expect(now()).toEqual({ over: null, cursor: 'crosshair' });
    ctx.calls.hover = 'left';
    t.stopSetDown();
    expect(now().over).toBe('high');
  });

  test('it is worked out once for a place, and again only when the map or the zoom changes', async () => {
    const { ctx, go, now, asked } = await open();
    go([22, 18]);
    const once = asked();
    expect(once).toBe(1);
    go([22, 18]);
    now();
    expect(asked()).toBe(once);
    ctx.history.apply(updateObject('low', { scale: 2 }));
    now();
    now();
    expect(asked()).toBe(once + 1);
    ctx.pxPerSquare = () => 20;
    now();
    now();
    expect(asked()).toBe(once + 2);
    go([22, 18.1]);
    expect(asked()).toBe(once + 3);
  });
});

describe('the pointer in Select', () => {
  test('a hand over what can be picked, arrows over what is picked and can move', async () => {
    const { go, click } = await open();
    const picked: Record<string, string> = { roof: 'pointer', area: 'pointer' };
    for (const [kind, at] of Object.entries(PLACES)) {
      expect(go(at).cursor, kind).toBe('pointer');
      click(at);
      expect(go(at).cursor, `${kind}, picked`).toBe(picked[kind] ?? 'move');
      expect(go(at, { shift: true }).cursor, `${kind}, picked, with Shift`).toBe('pointer');
      click([22, 18]);
    }
  });

  test('a room’s side shows the way it goes, and keeps showing it while it is dragged', async () => {
    const doc = house();
    roofsLayer(doc).hidden = true;
    const { ctx, go, press, drag, up, click } = await open(doc);
    expect(go([7, 3.2]).cursor).toBe('ew-resize');
    expect(go([3.2, 2]).cursor).toBe('ns-resize');
    press([3.2, 2]);
    expect(drag([12, 12]).cursor).toBe('ns-resize');
    drag([3.2, 2]);
    up([3.2, 2]);
    expect(ctx.calls.selected).toHaveLength(1);
    expect(go([3.2, 2]).cursor).toBe('ns-resize');
    // Alt takes the wall alone, and Shift only picks.
    expect(go([7, 3.2], { alt: true }).cursor).toBe('pointer');
    expect(go([7, 3.2], { shift: true }).cursor).toBe('pointer');
    // Picked with something else, it goes along with that.
    click([7, 3.2], { shift: true });
    expect(ctx.calls.selected).toHaveLength(2);
    expect(go([7, 3.2]).cursor).toBe('move');
  });

  test('a house picked whole moves by its floor and its roof too', async () => {
    const { ctx, doc, go } = await open(house());
    ctx.select(pickRooms(doc, [1, 2]));
    expect(go([4, 4])).toEqual({ over: 'roof:50', cursor: 'move' });
    roofsLayer(doc).hidden = true;
    go([22, 18]);
    expect(go([4, 4])).toEqual({ over: null, cursor: 'move' });
    expect(go([20, 15]).cursor).toBe('default');
  });

  test('what is dragged keeps the arrows, and a box the plain pointer', async () => {
    const { go, press, drag, up } = await open();
    go(PLACES.object);
    press(PLACES.object);
    expect(drag([9, 11]).cursor).toBe('move');
    up([9, 11]);
    go([22, 18]);
    press([22, 18]);
    expect(drag([9, 11]).cursor).toBe('default');
    up([22, 18]);
    go(PLACES.path);
    expect(press(PLACES.path).cursor).toBe('pointer');
    expect(drag([9, 11]).cursor).toBe('default');
  });
});

test('no other tool outlines what is under the pointer or changes the cross', async () => {
  const ctx = await fakeCtx(things());
  const tools: Tool[] = [new BrushTool(ctx), new WallTool(ctx), new RoomTool(ctx), new LightTool(ctx), new ScatterTool(ctx), new PathTool(ctx)];
  for (const t of tools) for (const [x, y] of Object.values(PLACES)) {
    t.onPointerMove(ptr(x, y));
    expect([t.id, ctx.calls.hover, t.cursor?.() ?? 'crosshair']).toEqual([t.id, null, 'crosshair']);
  }
});
