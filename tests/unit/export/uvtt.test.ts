import { expect, test } from 'vitest';
import { buildUvtt, serializeUvtt, uvttBytes, type UvttFile } from '../../../src/export/uvtt';
import { caveSightLines } from '../../../src/export/caveSight';
import { objectOutlines } from '../../../src/model/buildingOutlines';
import { distToSegment, segmentsOf } from '../../../src/model/geometry';
import { createMap } from '../../../src/model/mapDoc';
import type { MapDoc, Vec2, WallKind } from '../../../src/model/types';
import { TEMPLATES } from '../../../src/templates/templates';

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
  expect(u.line_of_sight).toEqual(objectOutlines(d));
  expect(u.line_of_sight[0]).toHaveLength(5);
});

test('an opening breaks the sight line and is no portal', () => {
  const d = createMap({ width: 6, height: 4 });
  d.walls.push({ id: 'w', points: [1, 2, 3, 4].map((x) => ({ x, y: 1 })), kinds: ['wall', 'opening', 'wall'] });
  const u = buildUvtt(d, 'AAAA', 70);
  expect(u.line_of_sight).toEqual([[{ x: 1, y: 1 }, { x: 2, y: 1 }], [{ x: 3, y: 1 }, { x: 4, y: 1 }]]);
  expect(u.portals).toEqual([]);
});

/** A map with these walls: each a list of points and, unless all of it is wall, the kinds between them. */
function walls(...list: [pts: [number, number][], kinds?: WallKind[]][]): MapDoc {
  const d = createMap({ width: 20, height: 20 });
  list.forEach(([pts, kinds], i) => d.walls.push({ id: `w${i}`, points: pts.map(([x, y]) => ({ x, y })), kinds: kinds ?? pts.slice(1).map(() => 'wall' as const) }));
  return d;
}
const file = (d: MapDoc) => buildUvtt(d, '', 70);
/** Does a sight line pass within 0.05 of the point? */
const blocked = (u: UvttFile, x: number, y: number) => u.line_of_sight.some((l) => l.slice(1).some((b, i) => distToSegment({ x, y }, l[i], b) < 0.05));
const pts = (...p: [number, number][]) => p.map(([x, y]) => ({ x, y }));

/** The upright wall at x 7 with a door or window from y 5 to 6. */
const upright = (kind: WallKind): [[number, number][], WallKind[]] => [[[7, 2], [7, 5], [7, 6], [7, 9]], ['wall', kind, 'wall']];

test.each(['door', 'window'] as const)('a %s on the shared side of two rooms drawn by hand opens both walls', (kind) => {
  const d = walls(
    [[[2, 2], [7, 2], [7, 5], [7, 6], [7, 9], [2, 9], [2, 2]], ['wall', 'wall', kind, 'wall', 'wall', 'wall']],
    [[[7, 2], [13, 2], [13, 9], [7, 9], [7, 2]]],
  );
  const u = file(d);
  expect(u.portals).toHaveLength(1);
  expect(blocked(u, 7, 5.5)).toBe(false);
  for (const y of [2, 3, 4.9, 6.1, 8, 9]) expect(blocked(u, 7, y), `the shared side at ${y}`).toBe(true);
  // The first room is written as ever, the second in two runs that end at the opening.
  expect(u.line_of_sight).toEqual([
    pts([2, 2], [7, 2], [7, 5]), pts([7, 6], [7, 9], [2, 9], [2, 2]),
    pts([7, 2], [13, 2], [13, 9], [7, 9], [7, 6]), pts([7, 5], [7, 2]),
  ]);
});

test.each<[string, [number, number][], Vec2[][]]>([
  ['the same way', [[7, 2], [7, 9]], [pts([7, 2], [7, 5]), pts([7, 6], [7, 9])]],
  ['the other way', [[7, 9], [7, 2]], [pts([7, 9], [7, 6]), pts([7, 5], [7, 2])]],
  ['longer', [[7, 0], [7, 14]], [pts([7, 0], [7, 5]), pts([7, 6], [7, 14])]],
  ['ending inside the door', [[7, 3], [7, 5.4]], [pts([7, 3], [7, 5])]],
  ['starting inside the door', [[7, 5.4], [7, 8]], [pts([7, 6], [7, 8])]],
  ['shorter than the door and inside it', [[7, 5.2], [7, 5.7]], []],
  ['as long as the door', [[7, 6], [7, 5]], []],
  ['a corner inside the door', [[3, 5.5], [7, 5.5], [7, 8]], [pts([3, 5.5], [7, 5.5]), pts([7, 6], [7, 8])]],
  ['a joint inside the door', [[7, 2], [7, 5.5], [7, 9]], [pts([7, 2], [7, 5]), pts([7, 6], [7, 9])]],
  ['a piece of its own between two others', [[7, 2], [7, 5], [7, 6], [7, 9]], [pts([7, 2], [7, 5]), pts([7, 6], [7, 9])]],
  ['a sliver past the door', [[7, 4.9995], [7, 8]], [pts([7, 6], [7, 8])]],
  ['a hair beside the door', [[7.008, 2], [7.008, 9]], [pts([7.008, 2], [7, 5]), pts([7, 6], [7.008, 9])]],
])('a wall under a door loses what lies under it: %s', (_, wall, left) => {
  // Whichever of the two was drawn first.
  expect(file(walls(upright('door'), [wall])).line_of_sight.slice(2)).toEqual(left);
  const u = file(walls([wall], upright('door')));
  expect(u.line_of_sight.slice(0, -2)).toEqual(left);
  expect(u.line_of_sight.slice(-2)).toEqual([pts([7, 2], [7, 5]), pts([7, 6], [7, 9])]);
});

test('a slanted wall under a slanted door is cut too', () => {
  // The door runs from 5 to 6 squares along the way from (2, 1) to (11, 13).
  const at = (t: number): [number, number] => [2 + 0.6 * t, 1 + 0.8 * t];
  const u = file(walls([[at(0), at(5), at(6), at(15)], ['wall', 'door', 'wall']], [[at(12), at(3)]]));
  expect(blocked(u, ...at(5.5))).toBe(false);
  expect(u.line_of_sight).toHaveLength(4);
  for (const t of [3.1, 4.9, 6.1, 11.9]) expect(blocked({ ...u, line_of_sight: u.line_of_sight.slice(2) }, ...at(t)), `at ${t}`).toBe(true);
});

test('several doors cut one long wall, and a door on a wall that runs back over itself works', () => {
  const u = file(walls(
    [[[2, 4], [3, 4], [6, 4], [7, 4]], ['door', 'wall', 'window']],
    [[[1, 4], [9, 4]]],
  ));
  expect(u.line_of_sight).toEqual([pts([3, 4], [6, 4]), pts([1, 4], [2, 4]), pts([3, 4], [6, 4]), pts([7, 4], [9, 4])]);
  const back = file(walls([[[2, 4], [3, 4], [6, 4], [1, 4]], ['door', 'wall', 'wall']]));
  expect(back.line_of_sight).toEqual([pts([3, 4], [6, 4], [3, 4]), pts([2, 4], [1, 4])]);
});

test('only what lies along a door is cut: walls across it, beside it and end to end with it stay whole', () => {
  const others: [number, number][][] = [[[4, 5.5], [10, 5.5]], [[6, 4.5], [8, 6.5]], [[7.1, 2], [7.1, 9]], [[7, 6], [7, 12]], [[7, 5], [2, 5]], [[7, 10], [7, 14]]];
  const u = file(walls(upright('door'), ...others.map((o): [[number, number][]] => [o])));
  expect(u.line_of_sight.slice(2)).toEqual(others.map((o) => pts(...o)));
});

test('an opening leaves the other wall whole', () => {
  const u = file(walls(upright('opening'), [[[7, 2], [7, 9]]]));
  expect(u.line_of_sight).toEqual([pts([7, 2], [7, 5]), pts([7, 6], [7, 9]), pts([7, 2], [7, 9])]);
  expect(u.portals).toEqual([]);
});

test('two doors in the same place are written once, whichever way they run', () => {
  const back: [[number, number][], WallKind[]] = [[[7, 9], [7, 6], [7, 5], [7, 2]], ['wall', 'door', 'wall']];
  for (const second of [upright('door'), back]) {
    const u = file(walls(upright('door'), second));
    expect(u.portals).toEqual(file(walls(upright('door'))).portals);
    expect(blocked(u, 7, 5.5)).toBe(false);
  }
  expect(file(walls(upright('door'), [[[7, 6], [7, 7]], ['door']])).portals, 'doors side by side').toHaveLength(2);
});

/** The lines and portals of the walls as 0.7.0 wrote them, each wall for itself. */
function before(doc: MapDoc) {
  const lines: Vec2[][] = [], portals: Vec2[][] = [];
  for (const w of doc.walls) {
    let run: Vec2[] | null = null;
    for (const { a, b, kind } of segmentsOf(w)) {
      if (kind !== 'wall') { run = null; if (kind !== 'opening') portals.push([a, b]); continue; }
      if (!run) lines.push(run = [a]);
      run.push(b);
    }
  }
  return { lines, portals };
}

test.each(TEMPLATES)('$id, where no wall lies under a door, keeps its lines as they were', (t) => {
  const doc = t.build(), u = file(doc), { lines, portals } = before(doc);
  expect(u.line_of_sight).toEqual([...lines, ...objectOutlines(doc), ...caveSightLines(doc)]);
  expect(u.portals.map((p) => p.bounds)).toEqual(portals);
});

test('uvttBytes is the same file as the JSON with the picture as text', () => {
  const d = walls(upright('door'));
  d.lights.push({ id: 'l', pos: { x: 5, y: 5 }, radius: 6, color: '#ffcc88', intensity: 0.8 });
  const image = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) % 256);
  const text = new TextDecoder().decode(uvttBytes(buildUvtt(d, '', 70), image));
  const old = serializeUvtt(buildUvtt(d, Buffer.from(image).toString('base64'), 70));
  expect(text).toBe(old);
  expect(JSON.parse(text)).toEqual(JSON.parse(old));
});

test('an empty picture is an error, not a file', () => {
  expect(() => uvttBytes(file(walls(upright('door'))), new Uint8Array(0))).toThrow('The picture could not be made. Try fewer pixels per square.');
});

test('a file too large for the browser to hold says so in plain words', () => {
  const image = { length: 2 ** 52 } as Uint8Array;
  expect(() => uvttBytes(file(walls(upright('door'))), image)).toThrow('The picture could not be made. Try fewer pixels per square.');
});
