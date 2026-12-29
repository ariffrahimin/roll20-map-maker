import { distToSegment, openingSpan, segmentsOf } from './geometry';
import type { Command } from './history';
import { applyEdgeChanges, sameLook, underHandDrawn, unitEdges } from './roomWalls';
import type { MapDoc, Vec2, Wall, WallKind } from './types';
import { slideOpening } from './wallEdit';
import { lookOf, wallWidth } from './wallLook';

/** A door, window or opening, found by its wall and its place: it isn't stored as an item of its own. */
export interface Opening { id: string; wallId: string; index: number; kind: Exclude<WallKind, 'wall'>; a: Vec2; b: Vec2 }

/** What each kind is called, within a sentence. */
export const KIND_NAME: Record<WallKind, string> = { wall: 'wall', door: 'door', window: 'window', opening: 'opening', secret: 'secret door' };

const EPS = 1e-6;
/** Squares from an opening's end within which a click starts a wall there instead of closing the opening. */
const OPENING_END = 0.25;
const samePoint = (p: Vec2, q: Vec2) => Math.abs(p.x - q.x) < EPS && Math.abs(p.y - q.y) < EPS;

export const isOpeningId = (id: string): boolean => id.startsWith('opening:');

/** `opening:<wall id>@<x>,<y>`: the middle of the door, window or opening, rounded to 6 places. */
export function openingId(w: Pick<Wall, 'id' | 'points'>, index: number): string {
  const a = w.points[index], b = w.points[index + 1], middle = (p: number, q: number) => Math.round(((p + q) / 2) * 1e6) / 1e6;
  return `opening:${w.id}@${middle(a.x, b.x)},${middle(a.y, b.y)}`;
}

export function openingById(doc: MapDoc, id: string): Opening | null {
  if (!isOpeningId(id)) return null;
  const wallId = id.slice('opening:'.length, id.lastIndexOf('@')), w = doc.walls.find((x) => x.id === wallId);
  const index = w ? w.kinds.findIndex((kind, i) => kind !== 'wall' && openingId(w, i) === id) : -1;
  return w && index >= 0 ? { id, wallId, index, kind: w.kinds[index] as Opening['kind'], a: w.points[index], b: w.points[index + 1] } : null;
}

/**
 * The pieces of wall within `reach` squares of `p`, nearest first, a door or window winning a tie (at its end dots).
 * Anywhere on the drawn wall counts, however thick it is.
 */
export function segmentsNear(walls: Wall[], p: Vec2, reach: number): { wall: Wall; index: number; d: number }[] {
  const near: { wall: Wall; index: number; d: number }[] = [];
  for (const wall of walls) {
    const far = Math.max(reach, wallWidth(lookOf(wall)) / 2 + 0.04);
    segmentsOf(wall).forEach((s, index) => {
      const d = distToSegment(p, s.a, s.b);
      if (d <= far) near.push({ wall, index, d: Math.round(d * 1e9) });
    });
  }
  const plain = (s: { wall: Wall; index: number }) => (s.wall.kinds[s.index] === 'wall' ? 1 : 0);
  return near.sort((a, b) => a.d - b.d || plain(a) - plain(b));
}

/**
 * The stretch of the wall nearest to `p` that a click there makes `kind`: one square, or the whole piece when it is
 * shorter. With 'wall' it is the door, window or opening to close, but not near its ends. Null when no wall is within
 * `reach` squares, or it is of that kind already.
 */
export function openingSpot(doc: MapDoc, p: Vec2, reach: number, kind: WallKind): { wallId: string; index: number; a: Vec2; b: Vec2 } | null {
  const [near] = segmentsNear(doc.walls, p, reach);
  if (!near || near.wall.kinds[near.index] === kind) return null;
  const { wall, index } = near, a = wall.points[index], b = wall.points[index + 1];
  if (kind === 'wall') {
    const len = Math.hypot(b.x - a.x, b.y - a.y), along = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len;
    return along >= OPENING_END && along <= len - OPENING_END ? { wallId: wall.id, index, a, b } : null;
  }
  const span = openingSpan(a, b, p);
  // The wall's own points where it reaches them: a rounded one beside them would leave a sliver of wall.
  return { wallId: wall.id, index, a: !span || samePoint(span.start, a) ? a : span.start, b: !span || samePoint(span.end, b) ? b : span.end };
}

/**
 * Call it before an Undo or Redo. What it gives leaves out, after that, the ids of `ids` that name another door by then:
 * a wall that moves can bring one to the very place where the picked one was.
 */
export function watchOpenings(doc: MapDoc, ids: string[]): (ids: string[]) => string[] {
  const find = (id: string) => {
    const o = openingById(doc, id);
    return o && { ...o, points: doc.walls.find((w) => w.id === o.wallId)!.points };
  };
  const before = new Map(ids.map((id) => [id, find(id)]));
  return (now) => now.filter((id) => {
    const was = before.get(id), is = was && find(id);
    if (!is) return true;
    if (!samePoint(was.a, is.a) || !samePoint(was.b, is.b)) return false;
    // Either the doors before it on the wall are the same, or the wall itself stayed where it was.
    return (was.index === is.index && was.points.length === is.points.length) || (samePoint(was.points[0], is.points[0]) && samePoint(was.points.at(-1)!, is.points.at(-1)!));
  });
}

/** Puts `next` in place of all the map's walls. */
export function setWalls(next: Wall[], label: string): Command {
  let prev: Wall[] = [];
  return {
    label,
    bytes: 64 * next.length,
    do: (d) => { prev = d.walls; d.walls = next; },
    undo: (d) => { d.walls = prev; },
  };
}

/** Whether the pieces of `w` before and after point `i` are plain wall that runs straight on there. */
function runsStraight(w: Pick<Wall, 'points' | 'kinds'>, i: number): boolean {
  if (i < 1 || i >= w.kinds.length || w.kinds[i - 1] !== 'wall' || w.kinds[i] !== 'wall') return false;
  const [a, p, b] = [w.points[i - 1], w.points[i], w.points[i + 1]];
  return distToSegment(p, a, b) < EPS;
}

/** `w` without point `i`, or `w` itself when something ends or bends there. */
const withoutPoint = <T extends Pick<Wall, 'points' | 'kinds'>>(w: T, i: number): T =>
  (runsStraight(w, i) ? { ...w, points: w.points.filter((_, j) => j !== i), kinds: w.kinds.filter((_, j) => j !== i) } : w);

/**
 * Makes plain wall of a door, window or opening, without leftover points. In a room wall the pieces beside it become one
 * wall with it, except under a hand-drawn wall: that one stands for the room's there. Null when `id` names nothing.
 */
export function closeOpening(doc: MapDoc, id: string, newId: () => string): Command | null {
  const o = openingById(doc, id);
  if (!o) return null;
  const w = doc.walls.find((x) => x.id === o.wallId)!, label = `Delete ${KIND_NAME[o.kind]}`;
  const edges = w.room && unitEdges(w) ? unitEdges({ ...w, points: [o.a, o.b], kinds: ['wall'] })! : [];
  if (edges.length && !underHandDrawn(doc.walls, edges).length) {
    // Room walls off the grid would come out of it as hand-drawn ones.
    const off = doc.walls.filter((x) => x.room && !unitEdges(x));
    return setWalls([...applyEdgeChanges(doc.walls.filter((x) => !off.includes(x)), edges, [], newId), ...off], label);
  }
  const plain = { ...w, kinds: w.kinds.map((k, i) => (i === o.index ? 'wall' : k)) };
  const closed = withoutPoint(withoutPoint(plain, o.index + 1), o.index);
  return setWalls(doc.walls.map((x) => (x === w ? closed : x)), label);
}

/** The ends of a wall that is one straight line along the grid, or null. */
function lineOf(w: Wall): { a: Vec2; b: Vec2; across: 'x' | 'y' } | null {
  const a = w.points[0], b = w.points[w.points.length - 1];
  for (const across of ['x', 'y'] as const) if (w.points.every((p) => Math.abs(p[across] - a[across]) < EPS)) return { a, b, across };
  return null;
}

/** Whether a room wall that runs the other way than `across` says meets the point `p`. */
const crossedAt = (walls: Wall[], p: Vec2, across: 'x' | 'y'): boolean => walls.some((w) => w.room && w.kinds.some((_, i) => {
  const a = w.points[i], b = w.points[i + 1];
  return Math.abs(a[across] - b[across]) > EPS && distToSegment(p, a, b) < EPS;
}));

/** `w` joined with the room walls that go on from it in a straight line and look the same, as far as no other room wall meets it, and those walls. */
function wholeStretch(walls: Wall[], w: Wall): { whole: Wall; joined: Set<Wall> } {
  const joined = new Set<Wall>(), line = w.room && lineOf(w);
  let whole = w;
  if (!line) return { whole, joined };
  /** The next wall at `end`, drawn away from it. */
  const next = (end: Vec2, along: Wall): Wall | null => {
    if (crossedAt(walls, end, line.across)) return null;
    for (const x of walls) {
      const its = x !== w && x.room && !joined.has(x) && sameLook(x, w) ? lineOf(x) : null;
      if (!its || its.across !== line.across) continue;
      const on = samePoint(its.a, end) ? x : samePoint(its.b, end) ? { ...x, points: [...x.points].reverse(), kinds: [...x.kinds].reverse() } : null;
      // Not one that lies back over it.
      if (!on || distToSegment(on.points[1], along.points[0], along.points[along.points.length - 1]) < EPS) continue;
      joined.add(x);
      return on;
    }
    return null;
  };
  for (let on = next(whole.points[whole.points.length - 1], whole); on; on = next(whole.points[whole.points.length - 1], whole)) {
    const at = whole.points.length - 1;
    whole = withoutPoint({ ...whole, points: [...whole.points, ...on.points.slice(1)], kinds: [...whole.kinds, ...on.kinds] }, at);
  }
  for (let on = next(whole.points[0], whole); on; on = next(whole.points[0], whole)) {
    const at = on.points.length - 1;
    whole = withoutPoint({ ...whole, points: [...on.points.slice(1).reverse(), ...whole.points], kinds: [...on.kinds].reverse().concat(whole.kinds) }, at);
  }
  return { whole, joined };
}

/**
 * The walls with it slid by `d`, and its id then. It goes along its whole straight stretch: room walls are stored in
 * pieces, one for the door alone, and those become one wall, which keeps the id of the door's. Where it doesn't move the
 * walls are the map's own. Null when `id` names nothing.
 */
export function slideOpeningTo(doc: MapDoc, id: string, d: Vec2, free: boolean): { walls: Wall[]; id: string } | null {
  const o = openingById(doc, id);
  if (!o) return null;
  const w = doc.walls.find((x) => x.id === o.wallId)!, { whole, joined } = wholeStretch(doc.walls, w);
  const slid: Wall = { ...whole, ...slideOpening(whole, openingById({ ...doc, walls: [whole] }, id)!.index, d, free) };
  // It passes no other one and stays in one piece, so it is still as far along the row.
  const row = (x: Wall) => x.kinds.flatMap((k, i) => (k === 'wall' ? [] : [i]));
  const now = openingId(slid, row(slid)[row(whole).findIndex((i) => openingId(whole, i) === id)]);
  return now === id ? { walls: doc.walls, id } : { walls: doc.walls.filter((x) => !joined.has(x)).map((x) => (x === w ? slid : x)), id: now };
}
