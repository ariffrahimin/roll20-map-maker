import { areaLiesOn } from './areas';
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

/** The squares that `p` lies in or on the edge of; one can be there more than once. */
export function squaresAt(p: Vec2): Square[] {
  const a = squareAt({ x: p.x - EPS, y: p.y - EPS }), b = squareAt({ x: p.x + EPS, y: p.y + EPS });
  return [a, { x: b.x, y: a.y }, { x: a.x, y: b.y }, b];
}

/** The rooms of those squares: 0 for a square without one. */
const touching = (doc: MapDoc, p: Vec2): Set<number> => new Set(squaresAt(p).map((s) => roomOf(doc, s)));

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

/** Whether a line lies in what `inside` finds from end to end, not at its points alone. */
const whole = (inside: (p: Vec2) => boolean) => (line: Vec2[]): boolean => line.every((b, i) => inside(b) && (!i || middles(line[i - 1], b).every(inside)));

/** The rooms that can't be reached from the edge of the map, going from square to square, without a step on `rooms`. */
export function enclosedBy(doc: MapDoc, rooms: Set<number>): number[] {
  if (!doc.rooms) return [];
  const { width: w, height: h, rooms: { ids } } = doc, seen = new Uint8Array(w * h), next: number[] = [];
  const step = (x: number, y: number) => {
    const i = y * w + x;
    if (x < 0 || y < 0 || x >= w || y >= h || seen[i] || rooms.has(ids[i])) return;
    seen[i] = 1;
    next.push(i);
  };
  for (let x = 0; x < w; x++) { step(x, 0); step(x, h - 1); }
  for (let y = 0; y < h; y++) { step(0, y); step(w - 1, y); }
  for (let i = next.pop(); i !== undefined; i = next.pop()) {
    const x = i % w, y = (i - x) / w;
    step(x - 1, y); step(x + 1, y); step(x, y - 1); step(x, y + 1);
  }
  const inside = new Set<number>();
  ids.forEach((id, i) => { if (id && !seen[i] && !rooms.has(id)) inside.add(id); });
  return [...inside];
}

/**
 * What stands for `rooms` when they are picked whole, on visible, unlocked layers: the room walls on their outlines, the
 * objects and lights whose middle is on their squares, and the paths, scatter areas and hand-drawn walls that lie on them whole. A line
 * between two squares belongs to both. The rooms they enclose come along: a house isn't dragged off its own middle.
 */
export function pickRooms(doc: MapDoc, rooms: number[]): string[] {
  const of = new Set(rooms);
  for (const id of enclosedBy(doc, of)) of.add(id);
  const inside = (p: Vec2) => [...touching(doc, p)].some((id) => of.has(id));
  const holds = whole(inside);
  const onOutline = (w: Wall) => segmentsOf(w).some(({ a, b }) => middles(a, b).some((m) => inside(m) && touching(doc, m).size > 1));
  const ids = itemsWithin(doc, inside, holds, (w) => (w.room ? onOutline(w) : holds(w.points)), (a) => areaLiesOn(doc, a, (s) => of.has(roomOf(doc, s))));
  // So does a neighbour that has no other walls left than these: it counts as whole with them, and would leave its things behind.
  const more = (wholeRooms(doc, ids)?.rooms ?? []).filter((id) => !of.has(id));
  return more.length ? pickRooms(doc, [...of, ...more]) : ids;
}

/** What lies on these squares, as `pickRooms` takes it, except the walls of rooms: also where there is floor without a room. */
export function thingsOn(doc: MapDoc, squares: Square[]): string[] {
  const on = new Uint8Array(doc.width * doc.height);
  for (const s of squares) on[s.y * doc.width + s.x] = 1;
  const isOn = (s: Square) => on[s.y * doc.width + s.x] === 1;
  const inside = (p: Vec2) => squaresAt(p).some((s) => inMap(doc, s) && isOn(s));
  const holds = whole(inside);
  return itemsWithin(doc, inside, holds, (w) => !w.room && holds(w.points), (a) => areaLiesOn(doc, a, isOn));
}
