import { expect, test } from 'vitest';
import { describeArt } from '../../../src/assets/artRules';
import { piece } from '../assets/packPiece';
import { createMap } from '../../../src/model/mapDoc';
import { rugZ } from '../../../src/model/rugs';
import type { MapDoc } from '../../../src/model/types';
import { crate } from './items';

function map(...things: [asset: string, z: number, layer?: string][]): MapDoc {
  const doc = createMap({ width: 20, height: 20 });
  doc.layers.push({ id: 'upper', kind: 'objects', name: 'Upper' });
  things.forEach(([asset, z, layer = lower(doc)], i) => doc.objects.push(crate(`o${i}`, 5, 5, { asset: `starter:${asset}`, z, layer })));
  return doc;
}
const lower = (doc: MapDoc) => doc.layers.find((l) => l.kind === 'objects')!.id;

test('with no furniture on the layer, a rug goes on top as usual', () => {
  expect(rugZ(map(), lower(map()))).toBe(0);
  const doc = map(['large-rug', 4], ['table', 9, 'upper']);
  expect(rugZ(doc, lower(doc))).toBeGreaterThan(4);
});

test('a rug goes under everything on its layer but the rugs already there', () => {
  const under = map(['table', 3], ['chair', 5]);
  expect(rugZ(under, lower(under))).toBeLessThan(3);
  const between = map(['round-rug', 2], ['table', 3], ['large-rug', 7]);
  const z = rugZ(between, lower(between));
  expect(z).toBeGreaterThan(2);
  expect(z).toBeLessThan(3);
});

test('a bridge goes under what stands there, and a rug laid on it goes over it', () => {
  const doc = map(['cart', 3]);
  const z = rugZ(doc, lower(doc));
  expect(z).toBeLessThan(3);
  const bridge = map(['stone-bridge', z], ['cart', 3]);
  const rug = rugZ(bridge, lower(bridge));
  expect(rug).toBeGreaterThan(z);
  expect(rug).toBeLessThan(3);
});

test('objects without a layer count for the lowest object layer', () => {
  const doc = map(['table', 3]);
  delete doc.objects[0].layer;
  expect(rugZ(doc, lower(doc))).toBeLessThan(3);
});

test('two hundred rugs stay in the order they were placed, all under the table', () => {
  const doc = map(['table', 3]);
  for (let i = 0; i < 200; i++) doc.objects.push(crate(`r${i}`, 5, 5, { asset: 'starter:round-rug', z: rugZ(doc, lower(doc)), layer: lower(doc) }));
  const zs = doc.objects.slice(1).map((o) => o.z);
  for (let i = 1; i < zs.length; i++) expect(zs[i]).toBeGreaterThan(zs[i - 1]);
  expect(zs[199]).toBeLessThan(3);
});

test('a circle from a pack goes under the furniture, as a rug does', () => {
  describeArt(piece('rug-circle', { flat: true, under: true }), 1);
  const doc = map(['table', 3]);
  doc.objects.push(crate('circle', 5, 5, { asset: 'pack:test:rug-circle', z: 1, layer: lower(doc) }));
  const z = rugZ(doc, lower(doc));
  expect(z).toBeGreaterThan(1);
  expect(z).toBeLessThan(3);
});
