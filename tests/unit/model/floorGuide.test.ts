import { expect, test } from 'vitest';
import { guideFloor, guideLines } from '../../../src/model/floorGuide';
import { createMap } from '../../../src/model/mapDoc';
import type { MapDoc } from '../../../src/model/types';

const at = (level: number, name = 'b'): MapDoc => Object.assign(createMap({ width: 10, height: 8 }), { floor: { building: name, level } });
const sizeOf = () => ({ w: 2, h: 2 });

test('the guide is the next floor towards the ground', () => {
  const all = [2, 1, 0, -1, -2].map((l) => at(l)), level = (l: number, floors = all) => guideFloor(all[2 - l], floors)?.floor?.level ?? null;
  expect([2, 1, 0, -1, -2].map((l) => level(l))).toEqual([1, 0, null, 0, -1]);
  // One that can't be read isn't among them.
  expect(level(2, all.filter((d) => d.floor!.level !== 1))).toBe(0);
  expect(level(-2, all.filter((d) => d.floor!.level !== -1))).toBe(0);
  expect(guideFloor(createMap({ width: 10, height: 8 }), all)).toBeNull();
  expect(guideFloor(at(-1, 'other'), all)).toBeNull();
});

function ground(): MapDoc {
  const doc = at(0);
  doc.origin = { x: 1, y: 2 };
  doc.walls.push({ id: 'w', points: [{ x: 1, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }, { x: 5, y: 2 }, { x: 5, y: 4 }, { x: 5, y: 5 }], kinds: ['wall', 'door', 'opening', 'wall', 'window'] });
  doc.objects.push(
    { id: 's', asset: 'starter:stairs-up', pos: { x: 3, y: 5 }, rotation: 30, scale: 0.5, flipX: false, z: 0 },
    { id: 'c', asset: 'starter:crate', pos: { x: 3, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 1 },
  );
  return doc;
}

test('walls, doors and turned stairs, where they are on the open map', () => {
  const cellar = at(-1);
  cellar.origin = { x: 3, y: 3 };
  const { walls, openings, stairs } = guideLines(cellar, ground(), sizeOf);
  expect(walls).toEqual([[{ x: 3, y: 3 }, { x: 5, y: 3 }], [{ x: 7, y: 3 }, { x: 7, y: 5 }]]);
  expect(openings).toEqual([[{ x: 5, y: 3 }, { x: 6, y: 3 }], [{ x: 7, y: 5 }, { x: 7, y: 6 }]]);
  expect(stairs).toHaveLength(1);
  expect(stairs[0]).toHaveLength(5);
  expect(stairs[0][4]).toEqual(stairs[0][0]);
  // The upper left corner of 1x1, turned by 30 degrees about 5,6.
  const c = Math.cos(Math.PI / 6) / 2, s = Math.sin(Math.PI / 6) / 2;
  expect(stairs[0][0].x).toBeCloseTo(5 - c + s);
  expect(stairs[0][0].y).toBeCloseTo(6 - s - c);
});

test('what is hidden there gives no line', () => {
  const g = ground(), hide = (kind: string) => { for (const l of g.layers) if (l.kind === kind) l.hidden = true; };
  hide('walls');
  expect(guideLines(at(-1), g, sizeOf)).toMatchObject({ walls: [], openings: [], stairs: [{}] });
  hide('objects');
  expect(guideLines(at(-1), g, sizeOf).stairs).toEqual([]);
});
