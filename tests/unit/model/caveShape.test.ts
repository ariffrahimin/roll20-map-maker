import { expect, test } from 'vitest';
import { caveShape, distanceAt } from '../../../src/model/caveShape';
import { stampCave } from '../../../src/model/caves';
import { createMap } from '../../../src/model/mapDoc';
import { planRoomChange } from '../../../src/model/rooms';
import { withRoofs, roofCode } from '../../../src/model/roofs';
import { emptyMask } from '../../../src/model/scatterMask';
import { rectSquares } from '../../../src/model/squares';
import type { MapDoc, Vec2 } from '../../../src/model/types';

type Stroke = { pts: [number, number][]; width: number; fill?: true };
/** A map with rooms (x0, y0, x1, y1 in squares, inclusive) and a cave dug by the strokes. */
function map(width: number, height: number, strokes: Stroke[], rooms: [number, number, number, number][] = []): MapDoc {
  const doc = createMap({ width, height });
  for (const [x0, y0, x1, y1] of rooms) doc.rooms = planRoomChange(doc, rectSquares({ x: x0, y: y0 }, { x: x1, y: y1 }), 'add').next;
  const mask = emptyMask(doc);
  for (const s of strokes) {
    const pts = s.pts.map(([x, y]) => ({ x, y }));
    pts.forEach((p, i) => stampCave(doc, mask, pts[Math.max(0, i - 1)], p, s.width, s.fill ? 0 : 1));
  }
  doc.cave = { mask };
  return doc;
}
const bends: Stroke[] = [{ pts: [[3, 4], [8, 3], [9, 9], [15, 10], [22, 6]], width: 3 }, { pts: [[9, 9], [5, 14]], width: 1.5 }];
const inRoom = (doc: MapDoc, p: Vec2) => !!doc.rooms?.ids[Math.floor(p.y) * doc.width + Math.floor(p.x)];

test('no cave, no shape', () => {
  expect(caveShape(createMap({ width: 5, height: 5 }))).toBeNull();
  const doc = createMap({ width: 5, height: 5 });
  doc.cave = { mask: emptyMask(doc), fill: true };
  expect(caveShape(doc)).toBeNull();
});

test('the same cave gives the same edge, however it was painted', () => {
  const a = caveShape(map(28, 18, bends))!, b = caveShape(map(28, 18, [...bends].reverse()))!;
  expect(a.edges.length).toBeGreaterThan(0);
  expect(b.edges).toEqual(a.edges);
  expect(b.distance).toEqual(a.distance);
});

test('reworking one end changes nothing more than 4 squares away', () => {
  const a = caveShape(map(28, 18, bends))!, b = caveShape(map(28, 18, [...bends, { pts: [[24, 12], [25, 6]], width: 2 }]))!;
  let changed = 0;
  for (let y = 0; y < a.rows; y++) for (let x = 0; x < a.cols; x++) {
    const i = y * a.cols + x, mx = (x + 0.5) / 8 - 2;
    if (mx < 19) expect(b.distance[i]).toBe(a.distance[i]);
    else if (b.distance[i] !== a.distance[i]) changed++;
  }
  expect(changed).toBeGreaterThan(100);
});

test('even the narrowest dab leaves one whole cave, anywhere', () => {
  for (let i = 0; i < 60; i++) {
    const s = caveShape(map(18, 14, [{ pts: [[2 + i * 0.23, 2 + ((i * 0.37) % 10)]], width: 1 }]))!;
    expect(s.edges, `dab ${i}`).toHaveLength(1);
    expect(s.distance.filter((d) => d > 0).length / 64, `dab ${i}`).toBeGreaterThan(0.15);
  }
});

test('a rock island gets its own edge; a speck of rock is smoothed away', () => {
  const big: Stroke = { pts: [[7, 7]], width: 10 };
  expect(caveShape(map(14, 14, [big, { pts: [[7, 7]], width: 2, fill: true }]))!.edges).toHaveLength(2);
  expect(caveShape(map(14, 14, [big, { pts: [[7, 7]], width: 0.25, fill: true }]))!.edges).toHaveLength(1);
});

test('a cave that runs off the map stays open at the map edge', () => {
  const doc = map(12, 10, [{ pts: [[-1, 5], [8, 5]], width: 3 }]);
  const s = caveShape(doc)!;
  for (const p of s.edges.flat()) expect(p.x > 0 && p.x < 0.5 && p.y > 4.2 && p.y < 5.8, `${p.x},${p.y}`).toBe(false);
  expect(distanceAt(s, { x: 0.02, y: 5 })).toBeGreaterThan(0.4);
});

test('a cave runs right up to a room wall', () => {
  const doc = map(16, 10, [{ pts: [[2, 5], [12, 5]], width: 3 }], [[10, 2, 14, 8]]);
  const s = caveShape(doc)!;
  for (const y of [4.5, 5, 5.5]) expect(distanceAt(s, { x: 9.98, y }), `${y}`).toBeGreaterThan(0.4);
  expect(distanceAt(s, { x: 9.98, y: 8 })).toBeLessThan(-0.4);
});

test('a corridor one square wide keeps its two sides apart', () => {
  // Cave above the corridor, rock below it, along its whole length.
  const doc = map(30, 12, [{ pts: [[1, 3], [29, 3]], width: 6 }], [[0, 5, 29, 5]]);
  const s = caveShape(doc)!;
  for (let x = 1.5; x < 28.5; x += 0.1) {
    expect(distanceAt(s, { x, y: 4.9 }), `above ${x}`).toBeGreaterThan(0.3);
    expect(distanceAt(s, { x, y: 6.1 }), `below ${x}`).toBeLessThan(-0.3);
  }
});

test('the distance grid is zero on the edge, positive in the cave and negative in rock', () => {
  const doc = map(28, 18, bends, [[16, 8, 19, 12]]);
  const s = caveShape(doc)!;
  let worst = 0;
  for (const p of s.edges.flat()) if (p.x >= 0 && p.y >= 0 && p.x < 28 && p.y < 18 && !inRoom(doc, p)) worst = Math.max(worst, Math.abs(distanceAt(s, p)));
  expect(worst).toBeLessThan(0.02);
  expect(distanceAt(s, { x: 8, y: 4 })).toBeGreaterThan(0.5);
  expect(distanceAt(s, { x: 15, y: 2 })).toBe(-1);
  expect(distanceAt(s, { x: -50, y: 500 })).toBe(-1);
});

test('the shape is reused until the cave or the rooms change', () => {
  const doc = map(20, 14, bends, [[16, 8, 19, 12]]);
  const s = caveShape(doc);
  doc.walls = [];
  doc.objects.push({ id: 'o', asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 });
  doc.rooms = withRoofs(doc.rooms!, rectSquares({ x: 16, y: 8 }, { x: 19, y: 12 }).map((q) => q.y * 20 + q.x), roofCode('slate'));
  doc.cave = { ...doc.cave!, fill: true };
  expect(caveShape(doc)).toBe(s);
  doc.rooms = planRoomChange(doc, rectSquares({ x: 1, y: 10 }, { x: 2, y: 11 }), 'add').next;
  expect(caveShape(doc)).not.toBe(s);
});

test.skipIf(!!process.env.CI)('a winding cave on a 100x100 map is worked out in under 100 ms', () => {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 60; i++) pts.push([4 + i * 1.5, 50 + 30 * Math.sin(i / 6)]);
  const times: number[] = [];
  for (let i = 0; i < 5; i++) {
    const doc = map(100, 100, [{ pts, width: 2 }]), t = performance.now();
    caveShape(doc);
    times.push(performance.now() - t);
  }
  // The fastest run: the others also measure whatever else the machine is doing (the whole suite runs at once).
  expect(Math.min(...times)).toBeLessThan(100);
});
