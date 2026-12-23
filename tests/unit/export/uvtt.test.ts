import { expect, test } from 'vitest';
import { buildUvtt, serializeUvtt } from '../../../src/export/uvtt';
import { createMap } from '../../../src/model/mapDoc';

test('walls become line_of_sight polylines, doors/windows become portals', () => {
  const d = createMap({ width: 4, height: 4 });
  d.walls.push({
    id: 'w',
    points: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }],
    kinds: ['wall', 'door', 'wall', 'wall'],
  });
  const u = buildUvtt(d, 'AAAA', 70);
  expect(u.line_of_sight).toEqual([
    [{ x: 0, y: 0 }, { x: 2, y: 0 }],
    [{ x: 3, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }],
  ]);
  expect(u.portals).toEqual([
    { position: { x: 2.5, y: 0 }, bounds: [{ x: 2, y: 0 }, { x: 3, y: 0 }], rotation: 0, closed: true, freestanding: false },
  ]);
});

test('window is an open portal with rotation from its direction', () => {
  const d = createMap({ width: 4, height: 4 });
  d.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 1, y: 3 }], kinds: ['window'] });
  const u = buildUvtt(d, 'AAAA', 70);
  expect(u.line_of_sight).toEqual([]);
  expect(u.portals).toHaveLength(1);
  expect(u.portals[0].closed).toBe(false);
  expect(u.portals[0].position).toEqual({ x: 1, y: 2 });
  expect(u.portals[0].rotation).toBeCloseTo(Math.PI / 2, 10);
});

test('separate walls give separate polylines', () => {
  const d = createMap({ width: 4, height: 4 });
  d.walls.push({ id: 'a', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], kinds: ['wall'] });
  d.walls.push({ id: 'b', points: [{ x: 1, y: 0 }, { x: 2, y: 0 }], kinds: ['wall'] });
  expect(buildUvtt(d, 'AAAA', 70).line_of_sight).toHaveLength(2);
});

test('resolution, environment and lights', () => {
  const d = createMap({ width: 30, height: 20 });
  d.lights.push({ id: 'l', pos: { x: 5, y: 5 }, radius: 6, color: '#FFCC88', intensity: 0.8 });
  const u = buildUvtt(d, 'AAAA', 140);
  expect(u.format).toBe(0.3);
  expect(u.resolution).toEqual({ map_origin: { x: 0, y: 0 }, map_size: { x: 30, y: 20 }, pixels_per_grid: 140 });
  expect(u.environment).toEqual({ baked_lighting: false, ambient_light: 'ffffffff' });
  expect(u.objects_line_of_sight).toEqual([]);
  expect(u.lights[0]).toEqual({ position: { x: 5, y: 5 }, range: 6, intensity: 0.8, color: 'ffffcc88', shadows: true });
  expect(u.image).toBe('AAAA');
});

test('serializeUvtt round-trips through JSON.parse', () => {
  const d = createMap({ width: 3, height: 3 });
  d.walls.push({ id: 'w', points: [{ x: 0, y: 0 }, { x: 3, y: 0 }], kinds: ['door'] });
  const u = buildUvtt(d, 'AAAA', 70);
  expect(JSON.parse(serializeUvtt(u))).toEqual(u);
});

test('uvtt carries building outlines as walls', () => {
  const d = createMap({ width: 20, height: 20 });
  d.objects.push({ id: 'b', asset: 'starter:cottage', pos: { x: 5, y: 5 }, rotation: 0, scale: 1, flipX: false, z: 0, layer: 'objects' });
  const u = buildUvtt(d, 'AAAA', 70);
  expect(u.line_of_sight).toEqual([[{ x: 3, y: 2 }, { x: 7, y: 2 }, { x: 7, y: 8 }, { x: 3, y: 8 }, { x: 3, y: 2 }]]);
});

test('an opening breaks the sight line and is no portal', () => {
  const d = createMap({ width: 6, height: 4 });
  d.walls.push({ id: 'w', points: [1, 2, 3, 4].map((x) => ({ x, y: 1 })), kinds: ['wall', 'opening', 'wall'] });
  const u = buildUvtt(d, 'AAAA', 70);
  expect(u.line_of_sight).toEqual([[{ x: 1, y: 1 }, { x: 2, y: 1 }], [{ x: 3, y: 1 }, { x: 4, y: 1 }]]);
  expect(u.portals).toEqual([]);
});
