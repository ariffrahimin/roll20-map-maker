import { join } from 'node:path';
import sharp from 'sharp';
import { expect, test } from 'vitest';
import { STARTER_PROPS } from '../../../src/assets/starterArt';
import { BUILDING_OUTLINES, objectOutlines } from '../../../src/model/buildingOutlines';
import { createMap } from '../../../src/model/mapDoc';
import { FURNITURE } from '../art/furnitureSet';
import { OUTDOORS } from '../art/outdoorSet';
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

test('pillars and rock columns block sight; other dungeon props do not', () => {
  const doc = createMap({ width: 30, height: 30 });
  for (const a of ['altar', 'sarcophagus', 'broken-pillar', 'stalagmites', 'stairs-down', 'rubble']) place(doc, `starter:${a}`);
  expect(objectOutlines(doc)).toEqual([]);
  place(doc, 'starter:rock-column');
  expect(objectOutlines(doc)).toHaveLength(1);
  doc.objects.pop();
  place(doc, 'starter:pillar', { rotation: 30, scale: 2, flipX: true });
  const [loop] = objectOutlines(doc);
  expect(loop).toHaveLength(9);
  // Twice the size: every point is within 0.9 of the pillar's centre and more than 0.75 away.
  for (const p of loop) {
    const d = Math.hypot(p.x - 10, p.y - 10);
    expect(d).toBeGreaterThan(0.75);
    expect(d).toBeLessThan(0.9);
  }
});

test.each([['pillar', 'pillar-1'], ['pillar', 'pillar-2'], ['rock-column', 'rock-column']])('the outline of %s lies on its paint (%s)', async (kind, file) => {
  const { w, h } = STARTER_PROPS[kind];
  const { data, info } = await sharp(join(__dirname, `../../../src/assets/starter/${file}.webp`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const loops = BUILDING_OUTLINES[`starter:${kind}`] ?? [];
  expect(loops).toHaveLength(1);
  for (const p of loops[0]) {
    const x = Math.round((p.x / w + 0.5) * info.width), y = Math.round((p.y / h + 0.5) * info.height);
    expect(data[(y * info.width + x) * 4 + 3], `at ${p.x},${p.y}`).toBeGreaterThan(200);
  }
});

test('furniture and outdoor pieces never block sight', () => {
  const doc = createMap({ width: 30, height: 30 });
  for (const kind of [...Object.keys(FURNITURE), ...Object.keys(OUTDOORS)]) place(doc, `starter:${kind}`);
  expect(objectOutlines(doc)).toEqual([]);
});
