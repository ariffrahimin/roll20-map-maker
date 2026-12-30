import { expect, test } from 'vitest';
import { hitAt, hitsAt, lockedAt, type Hit } from '../../../src/editor/hit';
import { lightsLayer, objectLayers, roofsLayer, wallsLayer } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import { emptyMask } from '../../../src/model/scatterMask';
import type { MapDoc, WallKind } from '../../../src/model/types';
import { crate, house, light, name, note, path, wall } from '../model/items';
import { fakeCtx } from './fakeCtx';

const at = (x: number, y: number) => ({ x, y });
const names = (hits: Iterable<Hit>) => [...hits].map((h) => `${h.kind} ${h.id}`);

/** Everything at once under (5, 5): a roof, a light, a crate, a door in a wall, a scatter area and a road. */
function pile(): MapDoc {
  const doc = house();
  doc.lights.push(light('lamp', 5, 5));
  doc.objects.push(crate('low', 5, 5), crate('high', 5, 5, { z: 3 }));
  doc.walls.push({ ...wall('w', [3, 5], [4.5, 5], [5.5, 5], [6, 5]), kinds: ['wall', 'door', 'wall'] as WallKind[] });
  doc.scatter = [{ id: 'area', preset: 'forest', picks: [], density: 1, sizeMin: 1, sizeMax: 1, seed: 1, mask: emptyMask(doc) }];
  doc.paths = [path('road', [2, 5], [6, 5]), path('river', [5, 2], [5, 7])];
  return doc;
}

test('everything under a point comes out topmost first', async () => {
  const ctx = await fakeCtx(pile());
  ctx.instancesOf = () => [{ asset: 'starter:crate', pos: at(5, 5), rotation: 0, scale: 1 }] as never;
  expect(names(hitsAt(ctx, at(5, 5)))).toEqual(['roof roof:50', 'light lamp', 'object high', 'object low', 'opening opening:w@5,5', 'wall w', 'area area', 'path river', 'path road']);
  expect(hitAt(ctx, at(5, 5))).toEqual({ kind: 'roof', id: 'roof:50' });
  expect(hitAt(ctx, at(20.5, 15.5))).toBeNull();
});

test('nothing on a hidden or locked layer', async () => {
  const doc = pile(), ctx = await fakeCtx(doc), first = () => names(hitsAt(ctx, at(5, 5)))[0];
  roofsLayer(doc).hidden = true;
  expect(first()).toBe('light lamp');
  lightsLayer(doc).locked = true;
  expect(first()).toBe('object high');
  objectLayers(doc)[0].locked = true;
  expect(first()).toBe('opening opening:w@5,5');
  wallsLayer(doc).hidden = true;
  expect(hitAt(ctx, at(5, 5))).toBeNull();
});

test('is worked out only as far as it is asked for', async () => {
  const doc = pile(), ctx = await fakeCtx(doc);
  roofsLayer(doc).hidden = true;
  ctx.instancesOf = () => { throw new Error('asked too much'); };
  expect(hitAt(ctx, at(5, 5))).toEqual({ kind: 'light', id: 'lamp' });
});

test('a light is hit at its dot, and never less than 8 screen pixels from its middle, the nearest first', async () => {
  const doc = createMap({ width: 10, height: 10 }), ctx = await fakeCtx(doc);
  doc.lights.push(light('a', 5, 5), light('b', 5.2, 5));
  expect(names(hitsAt(ctx, at(5.11, 5)))).toEqual(['light b', 'light a']);
  expect(names(hitsAt(ctx, at(4.85, 5)))).toEqual(['light a']);
  expect(hitAt(ctx, at(4.83, 5))).toBeNull();
  ctx.pxPerSquare = () => 20;
  expect(hitAt(ctx, at(4.61, 5))).toEqual({ kind: 'light', id: 'a' });
  expect(hitAt(ctx, at(4.59, 5))).toBeNull();
});

test('a corner comes with all the walls that meet there, before the walls', async () => {
  const doc = createMap({ width: 10, height: 10 }), ctx = await fakeCtx(doc);
  doc.walls = [wall('far', [1, 8], [4, 8]), wall('a', [1, 1], [5, 1]), wall('b', [5, 1], [5, 5])];
  const [corner, ...rest] = hitsAt(ctx, at(5, 1.05));
  expect(corner).toEqual({ kind: 'corner', id: 'a', refs: [{ wallId: 'a', index: 1 }, { wallId: 'b', index: 0 }] });
  expect(rest).toEqual([{ kind: 'wall', id: 'b', index: 0 }, { kind: 'wall', id: 'a', index: 0 }]);
});

test('beside a door it is the wall that is hit; at its end dots, and where walls lie on each other, the door', async () => {
  const doc = createMap({ width: 10, height: 10 }), ctx = await fakeCtx(doc);
  doc.walls = [wall('over', [0, 2], [9, 2]), { ...wall('w', [1, 2], [3, 2], [4, 2], [8, 2]), kinds: ['wall', 'door', 'wall'] }];
  const door = { kind: 'opening', id: 'opening:w@3.5,2' };
  for (const x of [3, 3.5, 4]) expect(hitAt(ctx, at(x, 2.1)), `${x}`).toEqual(door);
  expect(names(hitsAt(ctx, at(2.9, 2.05)))).toEqual(['wall over', 'wall w']);
  // Next comes the door's own wall.
  expect([...hitsAt(ctx, at(3.5, 2))].slice(1)).toEqual([{ kind: 'wall', id: 'w', index: 1 }, { kind: 'wall', id: 'over', index: 0 }]);
});

test('the locked layer of what a click would take, were it open', async () => {
  const doc = createMap({ width: 10, height: 10 }), ctx = await fakeCtx(doc), layer = objectLayers(doc)[0];
  doc.objects.push(crate('a', 5, 5));
  expect(lockedAt(ctx, at(5, 5))).toBeNull();
  layer.locked = true;
  expect(lockedAt(ctx, at(5, 5))).toBe(layer);
  expect(lockedAt(ctx, at(8, 8))).toBeNull();
  layer.hidden = true;
  expect(lockedAt(ctx, at(5, 5))).toBeNull();
  // The ground is nothing to click on.
  doc.layers[0].locked = true;
  expect(lockedAt(ctx, at(5, 5))).toBeNull();
});

test('each kind of thing names its own layer', async () => {
  const doc = pile(), ctx = await fakeCtx(doc), named = () => lockedAt(ctx, at(5, 5))?.id;
  for (const l of doc.layers) l.locked = true;
  expect(named()).toBe(roofsLayer(doc).id);
  roofsLayer(doc).hidden = true;
  expect(named()).toBe(lightsLayer(doc).id);
  lightsLayer(doc).hidden = true;
  expect(named()).toBe(objectLayers(doc)[0].id);
  objectLayers(doc)[0].hidden = true;
  expect(named()).toBe(wallsLayer(doc).id);
});

test('notes come before names, and both before the roof and all else', async () => {
  const doc = pile(), ctx = await fakeCtx(doc);
  doc.names = { items: [name('under', 5, 5), name('over', 5, 5)] };
  doc.notes = { items: [note('n1', 5, 5), note('n2', 5, 5, { number: 2 })] };
  expect(names(hitsAt(ctx, at(5, 5))).slice(0, 6)).toEqual(['note n2', 'note n1', 'name over', 'name under', 'roof roof:50', 'light lamp']);
  doc.names.hidden = doc.notes.locked = true;
  expect(hitAt(ctx, at(5, 5))?.kind).toBe('roof');
  expect(lockedAt(ctx, at(5, 5))).toMatchObject({ id: 'text:notes', name: 'Notes', locked: true });
  doc.notes = { hidden: true, locked: true, items: doc.notes.items };
  expect(lockedAt(ctx, at(5, 5))).toBeNull();
  doc.names = { locked: true, items: doc.names.items };
  expect(lockedAt(ctx, at(5, 5))?.id).toBe('text:names');
});

test('a name is hit in its turned box, a note never less than 8 screen pixels from its middle', async () => {
  const doc = createMap({ width: 10, height: 10 }), ctx = await fakeCtx(doc);
  doc.names = { items: [name('n', 5, 5, { text: 'Old mill', rotation: 90 })] };
  doc.notes = { items: [note('a', 2, 2)] };
  expect(hitAt(ctx, at(5, 6.8))).toEqual({ kind: 'name', id: 'n' });
  expect(hitAt(ctx, at(6.8, 5))).toBeNull();
  expect(hitAt(ctx, at(2.33, 2))).toEqual({ kind: 'note', id: 'a' });
  expect(hitAt(ctx, at(2.4, 2))).toBeNull();
  ctx.pxPerSquare = () => 10;
  expect(hitAt(ctx, at(2.79, 2))).toEqual({ kind: 'note', id: 'a' });
  expect(hitAt(ctx, at(2.81, 2))).toBeNull();
});
