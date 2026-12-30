import { expect, test } from 'vitest';
import { deleteItems } from '../../../src/model/deleteItems';
import { History } from '../../../src/model/history';
import { roofGroups } from '../../../src/model/roofs';
import { itemsInBox } from '../../../src/model/boxSelect';
import { unitEdges } from '../../../src/model/roomWalls';
import type { Command } from '../../../src/model/history';
import type { MapDoc } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';
import { crate, house, light, name, note, path, snapshot, wall } from './items';

let n = 0;
const nextId = () => `new-${n++}`;
/** The delete command, which must be possible. */
function del(doc: MapDoc, ids: string[]): Command {
  const c = deleteItems(doc, ids, nextId);
  if (!c || 'notice' in c) throw new Error(`can't delete: ${JSON.stringify(c)}`);
  return c;
}

test('deletes a mixed selection in one step, and undo brings all of it back', () => {
  const doc = new MapBuilder('R', 20, 16, 'grass').room(2, 2, 6, 6, { roof: 'slate' }).doc;
  doc.objects.push(crate('o', 3, 3), crate('stay', 9, 9));
  doc.lights.push(light('l', 4, 4));
  doc.walls.push(wall('w', [10, 2], [14, 2]));
  doc.paths = [path('p', [10, 5], [14, 5])];
  const before = structuredClone(doc), roof = roofGroups(doc)[0].id;
  const h = new History(doc);
  h.apply(del(doc, ['o', 'l', 'w', 'p', roof]));
  expect(doc.objects.map((o) => o.id)).toEqual(['stay']);
  expect(doc.lights).toEqual([]);
  expect(doc.walls.some((w) => w.id === 'w')).toBe(false);
  expect(doc.paths ?? []).toEqual([]);
  expect(roofGroups(doc)).toEqual([]);
  h.undo();
  expect(doc).toEqual(before);
  expect(h.canUndo()).toBe(false);
});

test('is null when nothing can be deleted', () => {
  const doc = new MapBuilder('R', 20, 16, 'grass').doc;
  doc.lights.push(light('l', 4, 4));
  expect(deleteItems(doc, [], nextId)).toBe(null);
  expect(deleteItems(doc, ['gone'], nextId)).toBe(null);
  doc.layers.find((x) => x.kind === 'lights')!.locked = true;
  expect(deleteItems(doc, ['l'], nextId)).toBe(null);
});

test('deleting one room of two keeps the shared wall and its door, and takes the roof', () => {
  const doc = house(), before = structuredClone(doc), h = new History(doc);
  h.apply(del(doc, itemsInBox(doc, { x: 1.5, y: 1.5, w: 6, h: 6 })));
  expect(roofGroups(doc).map((g) => g.squares.length)).toEqual([20]);
  expect(new Set(doc.rooms!.ids)).toEqual(new Set([0, 2]));
  const edges = doc.walls.flatMap((w) => unitEdges(w)!);
  expect(edges).toHaveLength(2 * (4 + 5));
  expect(edges.filter((e) => e.dir === 'v' && e.x === 7).map((e) => e.kind).sort()).toEqual(['door', 'wall', 'wall', 'wall', 'wall']);
  expect(doc.layers).toEqual(before.layers);
  h.undo();
  expect(doc).toEqual(before);
});

test('a whole house goes with everything else that is picked, in one step', () => {
  const doc = house(), src = new MapBuilder('R', 24, 20, 'grass').room(14, 2, 17, 5, { roof: 'slate' }).doc;
  doc.objects.push(crate('o', 4, 4), crate('stay', 20, 15));
  doc.lights.push(light('l', 5, 5));
  doc.walls.push(wall('hand', [3, 12], [9, 12]), wall('hand-stay', [3, 14], [9, 14]));
  const before = structuredClone(doc), h = new History(doc);
  h.apply(del(doc, [...doc.walls.filter((w) => w.id !== 'hand-stay').map((w) => w.id), 'o', 'l']));
  expect(doc.walls.map((w) => w.id)).toEqual(['hand-stay']);
  expect(doc.objects.map((o) => o.id)).toEqual(['stay']);
  expect(doc.lights).toEqual([]);
  expect(roofGroups(doc)).toEqual([]);
  expect(doc.rooms!.ids.some((i) => i)).toBe(false);
  h.undo();
  expect(doc).toEqual(before);
  // Another house's roof, picked by itself, goes in the same step; its room and walls stay.
  const two = structuredClone(before), other = src.rooms!;
  other.ids.forEach((id, i) => { if (id) { two.rooms!.ids[i] = 3; two.rooms!.roofs![i] = other.roofs![i]; } });
  const slate = roofGroups(two).find((g) => g.material === 'slate')!.id, h2 = new History(two);
  h2.apply(del(two, [...itemsInBox(two, { x: 1.5, y: 1.5, w: 6, h: 6 }), slate]));
  expect(roofGroups(two).map((g) => [g.material, g.squares.length])).toEqual([['thatch', 20]]);
  expect(new Set(two.rooms!.ids)).toEqual(new Set([0, 2, 3]));
  h2.undo();
  expect(two.rooms!.roofs!.filter((r) => r)).toHaveLength(45 + 16);
  expect(h2.canUndo()).toBe(false);
});

test('some of the walls, or the last one, go alone and leave the roof', () => {
  const doc = house(), h = new History(doc), some = doc.walls.slice(0, 2).map((w) => w.id), n0 = doc.walls.length;
  h.apply(del(doc, some));
  expect(doc.walls).toHaveLength(n0 - 2);
  expect(roofGroups(doc)[0].squares).toHaveLength(45);
  const one = new MapBuilder('R', 20, 16, 'grass').room(2, 2, 6, 6, { roof: 'slate' }).doc;
  one.walls.length = 1;
  new History(one).apply(del(one, [one.walls[0].id]));
  expect(one.walls).toEqual([]);
  expect(roofGroups(one)).toHaveLength(1);
});

test('a hidden roofs layer lets the roof go; a locked one stops the whole delete', () => {
  const doc = house(), roofs = doc.layers.find((l) => l.kind === 'roofs')!, all = doc.walls.map((w) => w.id);
  roofs.locked = true;
  doc.objects.push(crate('o', 4, 4));
  expect(deleteItems(doc, [...all, 'o'], nextId)).toEqual({ notice: 'Roofs is locked', blocked: 'roofs' });
  expect(deleteItems(doc, ['o'], nextId)).toHaveProperty('do');
  roofs.locked = false; roofs.hidden = true;
  new History(doc).apply(del(doc, all));
  expect(roofGroups(doc)).toEqual([]);
  // A room without a roof doesn't need that layer.
  const bare = new MapBuilder('R', 20, 16, 'grass').room(2, 2, 6, 6).doc;
  bare.layers.find((l) => l.kind === 'roofs')!.locked = true;
  expect(deleteItems(bare, bare.walls.map((w) => w.id), nextId)).toHaveProperty('do');
});

test('a whole room goes with its names and notes in one step; the other numbers stay', () => {
  const doc = house();
  doc.names = { items: [name('inn', 6, 4), name('far', 20, 15)] };
  doc.notes = { items: [note('n1', 3, 3), note('n2', 8, 3, { number: 2 }), note('n3', 20, 10, { number: 3 })] };
  const before = snapshot(doc), h = new History(doc);
  h.apply(del(doc, itemsInBox(doc, { x: 1.5, y: 1.5, w: 10, h: 6 })));
  expect(doc.walls).toEqual([]);
  expect([doc.names?.items.map((n) => n.id), doc.notes?.items.map((n) => n.number)]).toEqual([['far'], [3]]);
  h.undo();
  expect(snapshot(doc)).toEqual(before);
  expect(h.canUndo()).toBe(false);
});
