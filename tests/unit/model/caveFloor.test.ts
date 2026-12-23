import { expect, test } from 'vitest';
import { caveFloorPatch } from '../../../src/model/caveFloor';
import { caveShape, distanceAt } from '../../../src/model/caveShape';
import { stampCave } from '../../../src/model/caves';
import { baseGround } from '../../../src/model/layers';
import { createMap, getWeight, writeGroundRect } from '../../../src/model/mapDoc';
import { emptyMask } from '../../../src/model/scatterMask';
import type { MapDoc } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';

const WHOLE = (d: MapDoc) => ({ x: 0, y: 0, w: d.width * 8, h: d.height * 8 });
/** Digs from a to b and paints the floor in `slot`, as the Rooms tool does. */
function dig(doc: MapDoc, a: [number, number], b: [number, number], width: number, slot: number) {
  const before = caveShape(doc), mask = doc.cave ? doc.cave.mask.slice() : emptyMask(doc);
  stampCave(doc, mask, { x: a[0], y: a[1] }, { x: b[0], y: b[1] }, width, 1);
  doc.cave = { mask };
  const p = caveFloorPatch(doc, baseGround(doc), slot, before, caveShape(doc), WHOLE(doc));
  if (p) writeGroundRect(doc, p.rect, p.after);
  return p;
}
const has = (d: MapDoc, slot: number, mx: number, my: number) => getWeight(d, slot, mx, my) === 255;

test('the floor runs 0.3 squares under the lip, and nowhere into a room', () => {
  const doc = new MapBuilder('Floor', 14, 10, 'grass').room(8, 3, 11, 6).doc;
  dig(doc, [2, 5], [8, 5], 3, 3);
  const s = caveShape(doc)!;
  let floor = 0;
  for (let my = 0; my < 160; my++) for (let mx = 0; mx < 224; mx++) {
    const x = (mx + 0.5) / 16, y = (my + 0.5) / 16, room = !!doc.rooms!.ids[Math.floor(y) * 14 + Math.floor(x)];
    const want = !room && distanceAt(s, { x, y }) > -0.3;
    expect(has(doc, 3, mx, my), `${x},${y}`).toBe(want);
    if (want) floor++;
  }
  expect(floor).toBeGreaterThan(16 * 256);
});

test('extending a cave leaves what was painted in the older part', () => {
  const doc = createMap({ width: 14, height: 10 });
  dig(doc, [3, 5], [6, 5], 3, 1);
  const g = baseGround(doc);
  // Mud in slot 2 across the older part's middle.
  for (let my = 72; my < 88; my++) for (let mx = 48; mx < 80; mx++) { const i = (my * 224 + mx) * 4; g.weights[0].fill(0, i, i + 4); g.weights[0][i + 2] = 255; }
  dig(doc, [6, 5], [11, 5], 3, 1);
  for (let my = 72; my < 88; my++) for (let mx = 48; mx < 80; mx++) expect(has(doc, 2, mx, my)).toBe(true);
  expect(has(doc, 1, 160, 80)).toBe(true);
});

test('nothing newly open means no patch', () => {
  const doc = createMap({ width: 14, height: 10 });
  expect(caveFloorPatch(doc, baseGround(doc), 1, null, null, WHOLE(doc))).toBeNull();
  dig(doc, [3, 5], [6, 5], 3, 1);
  expect(caveFloorPatch(doc, baseGround(doc), 1, caveShape(doc), caveShape(doc), WHOLE(doc))).toBeNull();
});
