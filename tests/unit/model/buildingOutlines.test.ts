import { expect, test } from 'vitest';
import { BUILDING_OUTLINES, objectOutlines } from '../../../src/model/buildingOutlines';
import { createMap } from '../../../src/model/mapDoc';
import type { MapDoc, PlacedObject, Vec2 } from '../../../src/model/types';

const place = (doc: MapDoc, asset: string, patch: Partial<PlacedObject> = {}) =>
  doc.objects.push({ id: `o${doc.objects.length}`, asset, pos: { x: 10, y: 10 }, rotation: 0, scale: 1, flipX: false, z: doc.objects.length, layer: 'objects', ...patch });

/** Even-odd point-in-polygon. */
function inside(loop: Vec2[], p: Vec2): boolean {
  let c = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

test('outlines follow rotation, flip and scale', () => {
  const doc = createMap({ width: 30, height: 30 });
  place(doc, 'starter:cottage', { rotation: 90, scale: 2, flipX: true });
  const loops = objectOutlines(doc);
  expect(loops).toHaveLength(1);
  const loop = loops[0];
  expect(loop[loop.length - 1]).toEqual(loop[0]);
  const corners = loop.slice(0, -1).map((p) => `${p.x},${p.y}`).sort();
  expect(corners).toEqual(['16,14', '16,6', '4,14', '4,6']);
});

test('octagons cut their corners by 0.29 of the side', () => {
  const [loop] = BUILDING_OUTLINES['starter:round-tower'];
  expect(loop).toHaveLength(8);
  expect(loop).toContainEqual({ x: -3 + 0.29 * 6, y: -3 });
});

test('the gatehouse leaves a passage', () => {
  const loops = BUILDING_OUTLINES['starter:gatehouse'];
  expect(loops).toEqual([
    [{ x: -4, y: -3 }, { x: -1, y: -3 }, { x: -1, y: 3 }, { x: -4, y: 3 }],
    [{ x: 1, y: -3 }, { x: 4, y: -3 }, { x: 4, y: 3 }, { x: 1, y: 3 }],
  ]);
  for (const l of loops) expect(inside(l, { x: 0, y: 0 })).toBe(false);
  expect(inside(loops[0], { x: -2, y: 0 })).toBe(true);
});

test('sails and props have no outline', () => {
  const doc = createMap({ width: 30, height: 30 });
  place(doc, 'starter:windmill-sails');
  place(doc, 'starter:crate');
  place(doc, 'user:abc');
  expect(objectOutlines(doc)).toEqual([]);
  place(doc, 'starter:windmill');
  expect(objectOutlines(doc)).toHaveLength(1);
});

test('objects on hidden layers have no outline', () => {
  const doc = createMap({ width: 30, height: 30 });
  place(doc, 'starter:house');
  doc.layers.find((l) => l.id === 'objects')!.hidden = true;
  expect(objectOutlines(doc)).toEqual([]);
});
