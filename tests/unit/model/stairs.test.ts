import { describe, expect, test } from 'vitest';
import { GM_LAYER } from '../../../src/model/gmLayer';
import { History, type Command } from '../../../src/model/history';
import { objectLayers } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import { matching, putStairs, waysOf } from '../../../src/model/stairs';
import type { MapDoc, PlacedObject } from '../../../src/model/types';

const map = (name = 'Cellar', x = 0, y = 0): MapDoc => Object.assign(createMap({ name, width: 20, height: 16 }), { origin: { x, y } });
const piece = (asset: string, x = 10, y = 12, more: Partial<PlacedObject> = {}): PlacedObject => ({ id: `${asset}-${x}-${y}`, asset: `starter:${asset}`, pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: 0, ...more });
let n = 0;
const newId = () => `new${n++}`;
const add = (doc: MapDoc, o: PlacedObject) => (doc.objects.push(o), o);
/** Puts them there and gives back what was added. */
function put(here: MapDoc, o: PlacedObject, there: MapDoc, way: 'above' | 'below'): PlacedObject {
  const c = putStairs(here, o, there, way, newId), before = new Set(there.objects);
  if ('notice' in c) throw new Error(c.notice);
  new History(there).apply(c);
  return there.objects.find((x) => !before.has(x))!;
}

test('where each piece leads', () => {
  expect(['stairs-up', 'stairs-down', 'trapdoor', 'spiral-stairs', 'crate'].map((a) => waysOf(`starter:${a}`))).toEqual([['above'], ['below'], ['below'], ['above', 'below'], []]);
  expect(waysOf('user:stairs-up')).toEqual([]);
});

describe('putting them on the other floor', () => {
  test('stairs are turned half round, at the same place and size', () => {
    const look = { rotation: 90, scale: 1.5, flipX: true }, down = put(map(), piece('stairs-up', 10, 12, look), map(), 'above');
    expect(down).toMatchObject({ asset: 'starter:stairs-down', pos: { x: 10, y: 12 }, rotation: 270, scale: 1.5, flipX: true });
    expect(put(map(), down, map(), 'below')).toMatchObject({ asset: 'starter:stairs-up', pos: { x: 10, y: 12 }, rotation: 90, scale: 1.5, flipX: true });
  });

  test('spiral stairs stay as they are; under a trapdoor come steps of its size', () => {
    for (const way of ['above', 'below'] as const) expect(put(map(), piece('spiral-stairs', 4, 4, { rotation: 30 }), map(), way)).toMatchObject({ asset: 'starter:spiral-stairs', rotation: 30, scale: 1 });
    const steps = put(map(), piece('trapdoor', 4.5, 4.5, { scale: 1.5 }), map(), 'below');
    expect(steps).toMatchObject({ asset: 'starter:stairs-up', pos: { x: 4.5, y: 4.5 }, scale: 0.75 });
    expect(put(map(), { ...steps, scale: 0.5 }, map(), 'above')).toMatchObject({ asset: 'starter:stairs-down', scale: 0.5 });
  });

  test('the place moves along where the maps begin elsewhere, and has to be on the other map', () => {
    expect(put(map('A', 2, 0), piece('stairs-up'), map('B', 5, 1), 'above').pos).toEqual({ x: 13, y: 13 });
    expect(putStairs(map('A', 12, 0), piece('stairs-up'), map('B'), 'above', newId, 'Upper floor')).toEqual({ notice: "This place isn't on Upper floor's map." });
  });

  test('on the topmost layer that players see and that is open, above everything on it', () => {
    const there = map();
    there.layers.splice(2, 0, { id: 'top', kind: 'objects', name: 'Top' }, { id: 'hid', kind: 'objects', name: 'Hidden', hidden: true }, { id: 'loc', kind: 'objects', name: 'Locked', locked: true }, { id: 'gm', kind: 'objects', name: GM_LAYER, gm: true });
    add(there, piece('crate', 1, 1, { z: 7 }));
    expect(put(map(), piece('stairs-up'), there, 'above')).toMatchObject({ layer: 'top', z: 8 });
    for (const l of objectLayers(there)) l.hidden = true;
    const c = putStairs(map(), piece('stairs-up'), there, 'above', newId) as Command, h = new History(there), before = JSON.stringify(there);
    h.apply(c);
    const made = objectLayers(there).at(-1)!;
    expect([made.hidden, made.gm, there.objects.at(-1)!.layer]).toEqual([undefined, undefined, made.id]);
    h.undo();
    expect(JSON.stringify(there)).toBe(before);
  });

  test('what only the GM sees stays so', () => {
    const here = map(), there = map();
    here.layers.splice(2, 0, { id: 'gm', kind: 'objects', name: GM_LAYER, gm: true });
    const door = piece('trapdoor', 4.5, 4.5, { layer: 'gm' });
    const first = put(here, door, there, 'below'), layer = objectLayers(there).find((l) => l.gm)!;
    expect([layer.name, first.layer]).toEqual([GM_LAYER, layer.id]);
    expect(put(here, piece('trapdoor', 8.5, 4.5, { layer: 'gm' }), there, 'below').layer).toBe(layer.id);
    layer.locked = true;
    expect(putStairs(here, door, there, 'below', newId, 'Cellar')).toEqual({ notice: 'GM only is locked on Cellar' });
  });
});

describe('what matches', () => {
  test('only what leads back, within a square', () => {
    const pairs: [string, 'above' | 'below', string][] = [
      ['stairs-up', 'above', 'stairs-down'], ['stairs-up', 'above', 'trapdoor'], ['stairs-down', 'below', 'stairs-up'], ['trapdoor', 'below', 'stairs-up'],
      ['spiral-stairs', 'above', 'spiral-stairs'], ['spiral-stairs', 'below', 'spiral-stairs'],
    ];
    for (const [a, way] of pairs) for (const b of ['stairs-up', 'stairs-down', 'trapdoor', 'spiral-stairs', 'crate']) {
      const there = map(), o = add(there, piece(b));
      expect(matching(map(), piece(a), there, way), `${a} ${way} ${b}`).toBe(pairs.some((p) => p[0] === a && p[1] === way && p[2] === b) ? o : null);
    }
    const there = map('B', 3, 0), o = add(there, piece('stairs-down', 13.6, 12.8));
    expect(matching(map('A'), piece('stairs-up'), there, 'above')).toBe(o);
    o.pos = { x: 13, y: 13.1 };
    expect(matching(map('A'), piece('stairs-up'), there, 'above')).toBeNull();
  });

  test('of two the nearest', () => {
    const there = map();
    add(there, piece('stairs-down', 10.8, 12));
    const near = add(there, piece('trapdoor', 10, 12.5));
    expect(matching(map(), piece('stairs-up'), there, 'above')).toBe(near);
  });
});
