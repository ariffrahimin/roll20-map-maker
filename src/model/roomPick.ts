import { itemsWithin } from './boxSelect';
import { segmentsOf } from './geometry';
import { isOpen, roofsLayer } from './layers';
import { roofAt } from './roofs';
import { inMap, squareAt, type Square } from './squares';
import type { MapDoc, Vec2, Wall } from './types';
import { wholeRooms } from './wholeRooms';

const EPS = 1e-6;

const roomOf = (doc: MapDoc, s: Square): number => (doc.rooms && inMap(doc, s) ? doc.rooms.ids[s.y * doc.width + s.x] : 0);

/** The rooms at `p`: every room under the roof there, else the one of its square, else none. */
export function roomsAt(doc: MapDoc, p: Vec2): number[] {
  const roof = isOpen(roofsLayer(doc)) ? roofAt(doc, p) : null;
  const ids = roof ? roof.squares.map((i) => doc.rooms!.ids[i]) : [roomOf(doc, squareAt(p))];
  return [...new Set(ids)].filter((id) => id).sort((a, b) => a - b);
}

/** The room nearest to `p` in the squares around its own: for a place just outside a room's wall. */
export function roomsBeside(doc: MapDoc, p: Vec2): number[] {
  const { x, y } = squareAt(p), off = (v: number, from: number) => Math.max(from - v, 0, v - from - 1);
  let best = 0, bestD = Infinity;
  for (const s of [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: x + dx, y: y + dy })))) {
    const id = roomOf(doc, s), d = Math.hypot(off(p.x, s.x), off(p.y, s.y));
    if (id && d < bestD) { best = id; bestD = d; }
  }
  return best ? [best] : [];
}

/** The rooms of the squares that `p` lies in or on the edge of: 0 for a square without one. */
function touching(doc: MapDoc, p: Vec2): Set<number> {
  const a = squareAt({ x: p.x - EPS, y: p.y - EPS }), b = squareAt({ x: p.x + EPS, y: p.y + EPS });
  return new Set([a, { x: b.x, y: a.y }, { x: a.x, y: b.y }, b].map((s) => roomOf(doc, s)));
}

/** The middles of the pieces that the grid lines cut a-b into. */
function middles(a: Vec2, b: Vec2): Vec2[] {
  const cuts = [0, 1], len = Math.hypot(b.x - a.x, b.y - a.y);
  for (const [from, to] of [[a.x, b.x], [a.y, b.y]]) {
    for (let n = Math.ceil(Math.min(from, to)); n <= Math.max(from, to); n++) if (from !== to) cuts.push((n - from) / (to - from));
  }
  cuts.sort((s, t) => s - t);
  const at = (t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  // Where a-b crosses a corner of the grid, or ends on a line, there is a piece without length.
  return cuts.flatMap((t, i) => (i && (t - cuts[i - 1]) * len > 4 * EPS ? [at((t + cuts[i - 1]) / 2)] : []));
}

/**
 * What stands for `rooms` when they are picked whole, on visible, unlocked layers: the room walls on their outlines, the
 * objects and lights whose middle is on their squares, and the paths and hand-drawn walls that lie on them whole. A line
 * between two squares belongs to both.
 */
export function pickRooms(doc: MapDoc, rooms: number[]): string[] {
  const of = new Set(rooms), inside = (p: Vec2) => [...touching(doc, p)].some((id) => of.has(id));
  const holds = (line: Vec2[]) => line.every((b, i) => inside(b) && (!i || middles(line[i - 1], b).every(inside)));
  const onOutline = (w: Wall) => segmentsOf(w).some(({ a, b }) => middles(a, b).some((m) => inside(m) && touching(doc, m).size > 1));
  const ids = itemsWithin(doc, inside, holds, (w) => (w.room ? onOutline(w) : holds(w.points)));
  // A room that stands wholly inside has all its walls among these, so it goes wherever they go: with what is in it.
  const more = (wholeRooms(doc, ids)?.rooms ?? []).filter((id) => !of.has(id));
  return more.length ? pickRooms(doc, [...rooms, ...more]) : ids;
}
