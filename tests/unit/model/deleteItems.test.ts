import { expect, test } from 'vitest';
import { deleteItems } from '../../../src/model/deleteItems';
import { History } from '../../../src/model/history';
import { roofGroups } from '../../../src/model/roofs';
import { MapBuilder } from '../../../src/templates/builder';
import { crate, light, path, wall } from './items';

test('deletes a mixed selection in one step, and undo brings all of it back', () => {
  const doc = new MapBuilder('R', 20, 16, 'grass').room(2, 2, 6, 6, { roof: 'slate' }).doc;
  doc.objects.push(crate('o', 3, 3), crate('stay', 9, 9));
  doc.lights.push(light('l', 4, 4));
  doc.walls.push(wall('w', [10, 2], [14, 2]));
  doc.paths = [path('p', [10, 5], [14, 5])];
  const before = structuredClone(doc), roof = roofGroups(doc)[0].id;
  const h = new History(doc);
  h.apply(deleteItems(doc, ['o', 'l', 'w', 'p', roof])!);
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
  expect(deleteItems(doc, [])).toBe(null);
  expect(deleteItems(doc, ['gone'])).toBe(null);
  doc.layers.find((x) => x.kind === 'lights')!.locked = true;
  expect(deleteItems(doc, ['l'])).toBe(null);
});
