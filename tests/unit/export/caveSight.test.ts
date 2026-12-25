import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { caveSightLines } from '../../../src/export/caveSight';
import { buildUvtt } from '../../../src/export/uvtt';
import { caveShape, distanceAt } from '../../../src/model/caveShape';
import { stampCave } from '../../../src/model/caves';
import { distToSegment, segmentsOf } from '../../../src/model/geometry';
import { wallsLayer } from '../../../src/model/layers';
import { emptyMask } from '../../../src/model/scatterMask';
import type { MapDoc, Vec2 } from '../../../src/model/types';
import { MapBuilder, type Pt } from '../../../src/templates/builder';

/** Digs along each line of points into the builder's map. */
function dig(b: MapBuilder, strokes: { pts: Pt[]; width: number; rock?: boolean }[], fill = false): MapDoc {
  const doc = b.doc, mask = emptyMask(doc);
  for (const s of strokes) s.pts.forEach(([x, y], i) => {
    const [px, py] = s.pts[Math.max(0, i - 1)];
    stampCave(doc, mask, { x: px, y: py }, { x, y }, s.width, s.rock ? 0 : 1);
  });
  doc.cave = { mask, ...(fill ? { fill: true as const } : {}) };
  return doc;
}
const lines = (doc: MapDoc) => buildUvtt(doc, '', 70).line_of_sight;
const inRoom = (doc: MapDoc, p: Vec2) => !!doc.rooms?.ids[Math.floor(p.y) * doc.width + Math.floor(p.x)];
const onMap = (doc: MapDoc, p: Vec2) => p.x > 0 && p.y > 0 && p.x < doc.width && p.y < doc.height;

const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
/** Does the straight line a→b cross none of the lines? */
function sees(ls: Vec2[][], a: Vec2, b: Vec2): boolean {
  for (const l of ls) for (let i = 1; i < l.length; i++) {
    const p = l[i - 1], q = l[i];
    if (cross(a, b, p) * cross(a, b, q) <= 0 && cross(p, q, a) * cross(p, q, b) <= 0) return false;
  }
  return true;
}
/**
 * Looks from many points (in the cave, and in rooms) in 72 directions, with every door open. Returns the places
 * where someone sees more than 0.6 squares into rock.
 */
function leaks(doc: MapDoc): string[] {
  const s = caveShape(doc)!, ls = lines(doc), out: string[] = [];
  const from: Vec2[] = [];
  for (let y = 0.31; y < doc.height; y += 0.83) for (let x = 0.37; x < doc.width; x += 0.83) {
    const p = { x, y };
    if (inRoom(doc, p) || distanceAt(s, p) > 0.15) from.push(p);
  }
  for (const a of from) for (let k = 0; k < 72; k++) {
    const dir = { x: Math.cos((k * 5.003 * Math.PI) / 180), y: Math.sin((k * 5.003 * Math.PI) / 180) };
    for (let t = 0.1; t < 40; t += 0.1) {
      const b = { x: a.x + dir.x * t, y: a.y + dir.y * t };
      if (!onMap(doc, b)) break;
      if (inRoom(doc, b) || distanceAt(s, b) > -0.6) continue;
      if (sees(ls, a, b)) out.push(`${a.x.toFixed(2)},${a.y.toFixed(2)} sees ${b.x.toFixed(2)},${b.y.toFixed(2)}`);
      break;
    }
  }
  return out;
}

const winding = () => dig(new MapBuilder('Cave', 28, 20, 'grass'), [
  { pts: [[0, 16], [5, 15], [8, 10], [6, 5], [14, 4], [21, 8], [20, 15]], width: 3 },
  { pts: [[20, 12]], width: 9 }, { pts: [[20, 12]], width: 2, rock: true }, { pts: [[8, 10], [13, 12]], width: 1 },
]);

test('the lines stay within 0.08 of the edge, with at most 2 pieces per square of it', () => {
  const doc = winding(), s = caveShape(doc)!, ls = lines(doc);
  let worst = 0, length = 0;
  for (const loop of s.edges) loop.forEach((p, i) => {
    const q = loop[(i + 1) % loop.length];
    if (!onMap(doc, p) || !onMap(doc, q)) return;
    length += Math.hypot(q.x - p.x, q.y - p.y);
    worst = Math.max(worst, Math.min(...ls.flatMap((l) => l.slice(1).map((b, j) => distToSegment(p, l[j], b)))));
  });
  // Both ways: no line strays from the edge either.
  for (const l of ls) for (let i = 1; i < l.length; i++) for (let t = 0; t <= 1; t += 0.1) {
    const p = { x: l[i - 1].x + (l[i].x - l[i - 1].x) * t, y: l[i - 1].y + (l[i].y - l[i - 1].y) * t };
    worst = Math.max(worst, Math.abs(distanceAt(s, p)));
  }
  expect(worst).toBeLessThan(0.08);
  expect(length).toBeGreaterThan(60);
  expect(ls.reduce((n, l) => n + l.length - 1, 0) / length).toBeLessThan(2);
});

test('a rock island is a closed line; a cave mouth at the map edge leaves no line across it', () => {
  const doc = winding(), ls = lines(doc);
  const closed = ls.filter((l) => l[0].x === l[l.length - 1].x && l[0].y === l[l.length - 1].y);
  expect(closed).toHaveLength(1);
  expect(ls).toHaveLength(2);
  expect(sees(ls, { x: 1, y: 15.8 }, { x: 0.01, y: 15.9 })).toBe(true);
  for (const p of ls.flat()) expect(p.x >= 0 && p.y >= 0 && p.x <= 28 && p.y <= 20, `${p.x},${p.y}`).toBe(true);
});

test('nobody in the cave sees into the rock', () => {
  expect(leaks(winding())).toEqual([]);
});

/** A 6x5 room on the right, and a passage 2 squares wide reaching its left wall at y 7 to 9. */
const roomAndPassage = (fill = false, ...ys: number[]) => {
  const b = new MapBuilder('Room', 22, 16, 'grass').room(12, 5, 17, 10);
  for (const y of ys) b.opening('opening', 12, y);
  return dig(b, [{ pts: [[3, 8], [12, 8]], width: 2 }, { pts: [[3, 8]], width: 4 }], fill);
};

test('lines end at the room wall, never inside the room', () => {
  const doc = roomAndPassage(), ls = lines(doc);
  for (const p of ls.flat()) expect(p.x > 12.06 && p.x < 17.94 && p.y > 5.06 && p.y < 10.94, `${p.x},${p.y}`).toBe(false);
  expect(leaks(doc)).toEqual([]);
});

test.each([false, true])('an opening in the middle of the passage joins cave and room without a leak (rock fill: %s)', (fill) => {
  const doc = roomAndPassage(fill, 7.5);
  expect(leaks(doc)).toEqual([]);
  expect(sees(lines(doc), { x: 14, y: 7.6 }, { x: 8, y: 7.8 })).toBe(true);
});

test.each([[[6.5]], [[9.5]], [[6.5, 7.5]], [[8.5, 9.5]], [[6.5, 7.5, 8.5, 9.5]]])('openings at y %j, partly in front of rock, let nobody see into it', (ys) => {
  const doc = roomAndPassage(false, ...ys);
  expect(leaks(doc)).toEqual([]);
  // The part in front of the passage is still open.
  const y = Math.min(8.6, Math.max(7.4, ys[0]));
  if (ys.length > 1) expect(sees(lines(doc), { x: 13, y }, { x: 10, y: 8 })).toBe(true);
});

test('doors and windows are closed off in front of rock too', () => {
  const b = new MapBuilder('Room', 22, 16, 'grass').room(12, 5, 17, 10).opening('door', 12, 6.5).opening('window', 12, 5.5);
  const doc = dig(b, [{ pts: [[3, 8], [12, 8]], width: 2 }]);
  expect(leaks(doc)).toEqual([]);
  expect(buildUvtt(doc, '', 70).portals).toHaveLength(2);
});

test('two passages meeting one wide opening: the rock between them is closed, both stay open', () => {
  const b = new MapBuilder('Room', 24, 18, 'grass').room(12, 5, 17, 12);
  for (const y of [6.5, 7.5, 8.5, 9.5, 10.5]) b.opening('opening', 12, y);
  const doc = dig(b, [{ pts: [[2, 7], [12, 7]], width: 2 }, { pts: [[2, 10.5], [12, 10.5]], width: 2 }]);
  expect(leaks(doc)).toEqual([]);
  expect(sees(lines(doc), { x: 13, y: 7 }, { x: 10, y: 7 })).toBe(true);
  expect(sees(lines(doc), { x: 13, y: 10.5 }, { x: 10, y: 10.5 })).toBe(true);
  expect(sees(lines(doc), { x: 12.5, y: 8.75 }, { x: 11.5, y: 8.75 })).toBe(false);
});

test('with rock filling the map, a door onto bare rock is closed off, and one onto open ground is not', () => {
  const b = () => new MapBuilder('Room', 22, 16, 'grass').room(12, 5, 17, 10).opening('door', 18, 7.5).opening('opening', 14.5, 11);
  const filled = dig(b(), [{ pts: [[3, 8], [12, 8]], width: 2 }], true);
  expect(leaks(filled)).toEqual([]);
  const open = dig(b(), [{ pts: [[3, 8], [12, 8]], width: 2 }]);
  expect(sees(lines(open), { x: 17, y: 7.5 }, { x: 20, y: 7.5 })).toBe(true);
  expect(sees(lines(open), { x: 14.5, y: 10 }, { x: 14.5, y: 13 })).toBe(true);
  // Rock with no cave at all.
  const bare = b().doc;
  bare.cave = { mask: emptyMask(bare), fill: true };
  expect(sees(lines(bare), { x: 17, y: 7.5 }, { x: 20, y: 7.5 })).toBe(false);
});

/** A room with a door or window at (7, 5)-(7, 6) facing solid rock, and `more` walls drawn by hand. */
function facingRock(kind: 'door' | 'window' | 'opening', ...more: Pt[][]): MapDoc {
  const b = new MapBuilder('Room', 16, 12, 'grass').room(2, 2, 6, 8).opening(kind, 7, 5.5);
  for (const w of more) b.wall(w);
  b.doc.cave = { mask: emptyMask(b.doc), fill: true };
  return b.doc;
}
const across = (doc: MapDoc, y: number) => sees(lines(doc), { x: 6.5, y }, { x: 7.5, y });

test.each(['door', 'window'] as const)('with rock filling the map, a %s on a wall drawn twice is closed off too', (kind) => {
  // The second wall the one way, the other way, past the ends of the room, ending inside the door, and a hair beside it.
  for (const second of [[[7, 2], [7, 9]], [[7, 9], [7, 2]], [[7, 1], [7, 11]], [[7, 2], [7, 5.4]], [[7.005, 3], [7.005, 8]]] as Pt[][]) {
    const doc = facingRock(kind, second), u = buildUvtt(doc, '', 70);
    expect(u.portals).toHaveLength(1);
    for (const y of [3.5, 5.1, 5.5, 5.9, 7.5]) expect(across(doc, y), `${JSON.stringify(second)} at ${y}`).toBe(false);
    // As without the second wall: one line right across the door.
    expect(u.line_of_sight[u.line_of_sight.length - 1]).toEqual([{ x: 7, y: 5 }, { x: 7, y: 6 }]);
  }
});

test('with rock filling the map, a door drawn by hand over a plain room wall is closed off too', () => {
  const doc = new MapBuilder('Room', 16, 12, 'grass').room(2, 2, 6, 8).doc;
  doc.walls.push({ id: 'hand', points: [2, 5, 6, 9].map((y) => ({ x: 7, y })), kinds: ['wall', 'door', 'wall'] });
  doc.cave = { mask: emptyMask(doc), fill: true };
  expect(buildUvtt(doc, '', 70).portals).toHaveLength(1);
  expect(across(doc, 5.5)).toBe(false);
});

test('a wall drawn over an opening onto rock closes it by itself', () => {
  expect(lines(facingRock('opening', [[7, 2], [7, 9]])).filter((l) => l.every((p) => p.x === 7 && p.y >= 5 && p.y <= 6))).toEqual([]);
});

test('a door between two rooms is never closed off', () => {
  const b = new MapBuilder('Rooms', 22, 16, 'grass').room(4, 5, 8, 10).room(9, 5, 14, 10).opening('door', 9, 7.5);
  const doc = dig(b, [{ pts: [[1, 13], [20, 13]], width: 2 }], true);
  expect(sees(lines(doc), { x: 8, y: 7.5 }, { x: 10, y: 7.5 })).toBe(true);
});

test('without a cave the lines are what they were, and hiding the walls keeps the cave\'s lines', () => {
  const b = new MapBuilder('Room', 22, 16, 'grass').room(12, 5, 17, 10);
  expect(lines(b.doc)).toHaveLength(b.doc.walls.flatMap(segmentsOf).length);
  const doc = winding(), shown = lines(doc);
  wallsLayer(doc).hidden = true;
  expect(lines(doc)).toEqual(shown);
});

/** The same made-up map for the same seed: rooms, doors, windows, openings and caves anywhere, half of them with rock filling the map. */
function madeUp(seed: number): MapDoc {
  let r = seed * 7919;
  const rnd = () => ((r = (Math.imul(r ^ (r >>> 15), 2246822519) + 0x9e3779b9) | 0) >>> 0) / 4294967296;
  const upTo = (n: number) => Math.floor(rnd() * n);
  const b = new MapBuilder('Made up', 18, 14, 'grass'), fill = rnd() < 0.5, rooms: [number, number, number, number][] = [];
  for (let n = 1 + upTo(3); n > 0; n--) {
    const x = 1 + upTo(12), y = 1 + upTo(8), w = 1 + upTo(4), h = 1 + upTo(4);
    b.room(x, y, x + w, y + h, { floor: null });
    rooms.push([x, y, x + w + 1, y + h + 1]);
  }
  for (let i = 0; i < 5; i++) {
    const [x0, y0, x1, y1] = rooms[upTo(rooms.length)], side = upTo(4), kind = (['door', 'window', 'opening'] as const)[upTo(3)];
    const x = side < 2 ? [x0, x1][side] : x0 + 0.5 + upTo(x1 - x0), y = side < 2 ? y0 + 0.5 + upTo(y1 - y0) : [y0, y1][side - 2];
    // Where another room swallowed the wall there is nothing to open.
    if (b.doc.walls.some((w) => segmentsOf(w).some((g) => distToSegment({ x, y }, g.a, g.b) < 0.01))) b.opening(kind, x, y);
  }
  const p = (): Pt => [rnd() * 18, rnd() * 14];
  for (let i = 0; i < 3; i++) b.cave([p(), p(), p()], 1 + rnd() * 3, null);
  return (fill ? b.fillRock() : b).doc;
}

test('60 made-up maps: nobody sees into rock through a cave, a door, a window or an opening', () => {
  const out: string[] = [];
  let looked = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const doc = madeUp(seed), s = caveShape(doc)!, ls = lines(doc);
    for (let y = 0.41; y < doc.height; y += 1.7) for (let x = 0.37; x < doc.width; x += 1.7) {
      const a = { x, y };
      if (!inRoom(doc, a) && distanceAt(s, a) < 0.15) continue;
      for (let k = 0; k < 24; k++) {
        const dx = Math.cos(k * 0.2627), dy = Math.sin(k * 0.2627);
        // With rock around caves only, a door out of reach of any cave leads to open ground, which is there to be seen.
        let rock = !!doc.cave!.fill;
        for (let t = 0.1; t < 25; t += 0.1) {
          const b = { x: x + dx * t, y: y + dy * t };
          if (!onMap(doc, b)) break;
          const d = inRoom(doc, b) ? null : distanceAt(s, b);
          // Out of a room's far door is a fresh start.
          if (d === null) { rock = !!doc.cave!.fill; continue; }
          if (d > -0.45) rock = true;
          if (d > -0.6) continue;
          looked++;
          if (rock && sees(ls, a, b)) out.push(`map ${seed}: ${x.toFixed(2)},${y.toFixed(2)} sees ${b.x.toFixed(2)},${b.y.toFixed(2)}`);
          break;
        }
      }
    }
  }
  expect(looked).toBeGreaterThan(20000);
  expect(out).toEqual([]);
});

test('without walls that lie on each other the lines are exactly those of 0.7.0', () => {
  const hash = createHash('sha256');
  for (let seed = 1; seed <= 60; seed++) hash.update(JSON.stringify(caveSightLines(madeUp(seed))));
  expect(hash.digest('hex')).toBe('4838e7e6b0b4188e1dcc549d48fd2f51ca6f8a48d2624eb9ea01b1d3a86ea6d9');
});
