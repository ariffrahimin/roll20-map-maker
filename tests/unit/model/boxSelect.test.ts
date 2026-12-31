import { expect, test } from 'vitest';
import { itemsInBox } from '../../../src/model/boxSelect';
import { roofGroups } from '../../../src/model/roofs';
import { createMap } from '../../../src/model/mapDoc';
import type { Layer } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';
import { crate, light, name, note, path, wall } from './items';
import { wood } from './woods';

const BOX = { x: 1, y: 1, w: 5, h: 5 };

test('a box takes objects and lights by their centre, walls and paths only whole', () => {
  const doc = createMap({ width: 20, height: 20 });
  doc.objects.push(crate('in', 3, 3), crate('edge', 5.9, 3), crate('out', 6.1, 3));
  doc.lights.push(light('l-in', 4, 4), light('l-out', 9, 9));
  doc.walls.push(wall('w-in', [2, 2], [5, 2]), wall('w-half', [2, 2], [9, 2]));
  doc.paths = [path('p-in', [2, 5], [5, 5]), path('p-half', [2, 5], [9, 5])];
  expect(itemsInBox(doc, BOX)).toEqual(['in', 'edge', 'p-in', 'w-in', 'l-in']);
});

test('a box inside a room takes the furniture and not the walls', () => {
  const doc = new MapBuilder('R', 20, 16, 'grass').room(4, 4, 11, 9).obj('table', 7, 7).light(8, 8, 4).doc;
  expect(itemsInBox(doc, { x: 4.2, y: 4.2, w: 7.6, h: 5.6 })).toEqual([doc.objects[0].id, doc.lights[0].id]);
});

test('a path that curves out of the box is not all of it', () => {
  const doc = createMap({ width: 20, height: 20 });
  // The curve through these points bulges above y = 1, though the points stay inside.
  doc.paths = [path('p', [1.5, 5], [2, 1.05], [5, 1.05], [5.5, 5])];
  expect(itemsInBox(doc, BOX)).toEqual([]);
});

test('roofs and hidden or locked layers are never picked', () => {
  const doc = new MapBuilder('R', 20, 16, 'grass').room(2, 2, 4, 4, { roof: 'slate' }).obj('table', 3, 3).light(3, 3, 4).doc;
  const all = { x: 0, y: 0, w: 20, h: 16 };
  const roof = roofGroups(doc)[0].id;
  expect(itemsInBox(doc, all)).not.toContain(roof);
  expect(itemsInBox(doc, all).length).toBe(2 + doc.walls.length);
  const set = (kind: Layer['kind'], patch: Partial<Layer>) => { for (const l of doc.layers) if (l.kind === kind) Object.assign(l, patch); };
  set('walls', { hidden: true });
  expect(itemsInBox(doc, all)).toEqual([doc.objects[0].id, doc.lights[0].id]);
  set('objects', { locked: true });
  expect(itemsInBox(doc, all)).toEqual([doc.lights[0].id]);
  set('lights', { locked: true });
  expect(itemsInBox(doc, all)).toEqual([]);
});

test('names and notes by their middle, unless hidden or locked', () => {
  const doc = createMap({ width: 20, height: 20 });
  doc.names = { items: [name('in', 5.9, 3, { size: 4 }), name('out', 6.1, 3)] };
  doc.notes = { items: [note('n1', 2, 2), note('n2', 8, 8)] };
  expect(itemsInBox(doc, BOX)).toEqual(['in', 'n1']);
  doc.names.locked = true;
  expect(itemsInBox(doc, BOX)).toEqual(['n1']);
  doc.notes.hidden = true;
  expect(itemsInBox(doc, BOX)).toEqual([]);
});

test('a scatter area only when the box holds all of it, on a visible, unlocked layer', () => {
  const doc = createMap({ width: 20, height: 20 });
  // From 1 left of its middle to 1.5 right of it.
  doc.scatter = [wood(doc, 'in', 3, 3.5), wood(doc, 'half', 5, 3.5), wood(doc, 'far', 12, 12), wood(doc, 'locked', 3, 3.5, 1, { layer: 'l' })];
  doc.layers.push({ id: 'l', kind: 'objects', name: 'L', locked: true });
  expect(itemsInBox(doc, BOX)).toEqual(['in']);
  // Nearly all of it is not enough.
  expect(itemsInBox(doc, { ...BOX, x: 2.1, w: 4 })).toEqual([]);
  expect(itemsInBox(doc, { x: 0, y: 0, w: 20, h: 20 })).toEqual(['in', 'half', 'far']);
  doc.layers.at(-1)!.locked = false;
  doc.layers.at(-1)!.hidden = true;
  expect(itemsInBox(doc, BOX)).toEqual(['in']);
});

test('an area without a cell is never picked', () => {
  const doc = createMap({ width: 20, height: 20 });
  doc.scatter = [{ ...wood(doc, 'none', 3, 3.5), mask: new Uint8Array(20 * 20 * 64) }];
  expect(itemsInBox(doc, { x: 0, y: 0, w: 20, h: 20 })).toEqual([]);
});
