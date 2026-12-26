import { distToSegment } from './geometry';
import type { Edge } from './rooms';
import type { Wall, WallKind } from './types';
import type { WallLook } from './wallLook';

/** A room wall's look as stored: absent fields stay absent. */
type Look = Pick<Wall, 'style' | 'thickness'>;
/**
 * One unit edge of a wall, with what the wall is there. `part` names the door, window or opening it is part of, by where
 * that ran: two side by side are two, also once their edges are moved or copied, and a wide one is one. Plain wall has none.
 */
export type WallEdge = Edge & { kind: WallKind; look: Look; part?: string };
export const sameLook = (a: Look, b: Look) => a.style === b.style && a.thickness === b.thickness;

const EPS = 1e-6;
const key = (dir: 'h' | 'v', x: number, y: number) => `${dir}:${x},${y}`;
const isInt = (n: number) => Number.isInteger(n);

/** The `part` of the edges of `w` between points `i` and `i + 1`: the same whichever way it was drawn. */
function partOf(w: Wall, i: number): { part?: string } {
  return w.kinds[i] === 'wall' ? {} : { part: [w.points[i], w.points[i + 1]].map((p) => `${p.x},${p.y}`).sort().join(' ') };
}

function lookOnly(w: Wall): Look {
  const look: Look = {};
  if (w.style !== undefined) look.style = w.style;
  if (w.thickness !== undefined) look.thickness = w.thickness;
  return look;
}

/** Unit edges of a wall lying wholly on grid lines with integer corners; null otherwise. */
export function unitEdges(w: Wall): WallEdge[] | null {
  const out: WallEdge[] = [];
  const look = lookOnly(w);
  for (let i = 0; i < w.points.length - 1; i++) {
    const a = w.points[i], b = w.points[i + 1], kind = w.kinds[i], part = partOf(w, i);
    if (![a.x, a.y, b.x, b.y].every(isInt)) return null;
    if (a.y === b.y) {
      for (let x = Math.min(a.x, b.x); x < Math.max(a.x, b.x); x++) out.push({ dir: 'h', x, y: a.y, kind, look, ...part });
    } else if (a.x === b.x) {
      for (let y = Math.min(a.y, b.y); y < Math.max(a.y, b.y); y++) out.push({ dir: 'v', x: a.x, y, kind, look, ...part });
    } else return null;
  }
  return out;
}

const lineKey = (dir: 'h' | 'v', c: number) => `${dir}:${Math.round(c * 1e6)}`;

/** Per grid line, the merged intervals covered by hand-drawn segments (any kind). */
function coverage(hand: Wall[]): Map<string, [number, number][]> {
  const raw = new Map<string, [number, number][]>();
  const push = (k: string, lo: number, hi: number) => { const l = raw.get(k); if (l) l.push([lo, hi]); else raw.set(k, [[lo, hi]]); };
  for (const w of hand) {
    for (let i = 0; i < w.points.length - 1; i++) {
      const a = w.points[i], b = w.points[i + 1];
      if (Math.abs(a.y - b.y) < EPS) push(lineKey('h', a.y), Math.min(a.x, b.x), Math.max(a.x, b.x));
      else if (Math.abs(a.x - b.x) < EPS) push(lineKey('v', a.x), Math.min(a.y, b.y), Math.max(a.y, b.y));
    }
  }
  for (const [k, list] of raw) {
    list.sort((p, q) => p[0] - q[0]);
    const merged: [number, number][] = [];
    for (const iv of list) {
      const last = merged[merged.length - 1];
      if (last && iv[0] <= last[1] + EPS) last[1] = Math.max(last[1], iv[1]);
      else merged.push([iv[0], iv[1]]);
    }
    raw.set(k, merged);
  }
  return raw;
}

/** Is the unit edge inside the union of hand-drawn segments on its line? */
function covered(cov: Map<string, [number, number][]>, e: Edge): boolean {
  const list = cov.get(e.dir === 'h' ? lineKey('h', e.y) : lineKey('v', e.x));
  if (!list) return false;
  const lo = e.dir === 'h' ? e.x : e.y;
  return list.some(([a, b]) => a <= lo + EPS && b >= lo + 1 - EPS);
}

/** Those of `edges` that lie under hand-drawn walls of `walls`, each with the kind and look of the last one drawn over its middle. */
export function underHandDrawn(walls: Wall[], edges: Edge[]): WallEdge[] {
  const hand = walls.filter((w) => !w.room || !unitEdges(w)), cov = coverage(hand), out: WallEdge[] = [];
  for (const { dir, x, y } of edges) {
    if (!covered(cov, { dir, x, y })) continue;
    const mid = dir === 'h' ? { x: x + 0.5, y } : { x, y: y + 0.5 };
    let found: WallEdge | null = null;
    for (const w of hand) {
      w.kinds.forEach((kind, i) => {
        const a = w.points[i], b = w.points[i + 1], along = dir === 'h' ? Math.abs(a.y - b.y) < EPS : Math.abs(a.x - b.x) < EPS;
        if (along && distToSegment(mid, a, b) < EPS) found = { dir, x, y, kind, look: lookOnly(w), ...partOf(w, i) };
      });
    }
    if (found) out.push(found);
  }
  return out;
}

/** A room edge, with the wall it was part of before the change if it still is what it was. */
type OwnedEdge = WallEdge & { wall?: Wall };

/** Whether a room wall can run on from `a` to `b`, the next edge on its line: they look the same, are plain wall or one and the same door, and no other of `edges` meets them there. */
function runsOn(edges: Map<string, OwnedEdge>, a: OwnedEdge, b: OwnedEdge): boolean {
  return a.kind === b.kind && (a.kind === 'wall' || (a.wall === b.wall && a.part === b.part)) && sameLook(a.look, b.look) && !crossed(edges, b);
}

/** Whether another room edge meets the first end of `e` from the side. */
const crossed = (edges: Map<string, OwnedEdge>, { dir, x, y }: Edge): boolean =>
  dir === 'h' ? edges.has(key('v', x, y)) || edges.has(key('v', x, y - 1)) : edges.has(key('h', x, y)) || edges.has(key('h', x - 1, y));

/**
 * Updates room walls after room edges flipped. Pure. Hand-drawn walls come first, unchanged and
 * in order; room walls are rebuilt as one wall per maximal straight run of one kind, after
 * removing `removed` edges and adding `added` ones (skipping edges a hand-drawn wall covers).
 * A room wall that the change doesn't touch stays the very same object, doors and all, so that what is
 * selected stays selected; only the others get new ids. Two that lay end to end before stay two.
 * An added edge may bring its own kind and look, and replaces a room edge already there. Doors, windows and openings
 * side by side stay as many as they are.
 * Room walls that were moved off the grid become hand-drawn walls. Each edge keeps its wall's
 * look; other added edges take `look` (none if not given), and a run only joins edges of one look.
 */
export function applyEdgeChanges(walls: Wall[], added: (Edge | WallEdge)[], removed: Edge[], newId: () => string, look?: WallLook): Wall[] {
  const hand: Wall[] = [];
  const room = new Map<string, OwnedEdge>();
  const addedLook: Look = look ? { style: look.style, thickness: look.thickness } : {};
  for (const w of walls) {
    if (!w.room) { hand.push(w); continue; }
    const edges = unitEdges(w);
    if (!edges) { const { room: _r, ...rest } = w; hand.push({ ...rest, points: [...w.points], kinds: [...w.kinds] }); continue; }
    for (const e of edges) room.set(key(e.dir, e.x, e.y), { ...e, wall: w });
  }
  const was = new Map(room);
  for (const e of removed) room.delete(key(e.dir, e.x, e.y));
  const cov = coverage(hand);
  for (const e of added) {
    if (covered(cov, e)) continue;
    const k = key(e.dir, e.x, e.y), old = was.get(k);
    const now: WallEdge = { dir: e.dir, x: e.x, y: e.y, ...('kind' in e ? { kind: e.kind, look: e.look, part: e.part } : { kind: 'wall', look: addedLook }) };
    // A door that is brought is not the one that was there, which may be wider.
    room.set(k, old && old.kind === 'wall' && now.kind === 'wall' && sameLook(old.look, now.look) ? old : now);
  }

  const joined = (a: OwnedEdge, b: OwnedEdge) => runsOn(room, a, b) && !(a.wall && b.wall && a.wall !== b.wall && runsOn(was, a, b));
  const beside = ({ dir, x, y }: Edge, by: 1 | -1) => room.get(dir === 'h' ? key(dir, x + by, y) : key(dir, x, y + by));
  /** Whether wall `w` stays as it is: all its edges are there, nothing meets it halfway and it doesn't run on into another. */
  const stays = (w: Wall): boolean => unitEdges(w)!.every((e) => {
    const now = room.get(key(e.dir, e.x, e.y)), next = beside(e, 1), last = beside(e, -1);
    if (now?.wall !== w || now.kind !== e.kind) return false;
    return !(next && (next.wall === w ? crossed(room, next) : joined(now, next))) && !(last && last.wall !== w && joined(last, now));
  });
  const kept = new Set([...new Set([...room.values()].map((e) => e.wall))].filter((w) => w && stays(w))), done = new Set<Wall>();

  const hs = [...room.values()].filter((e) => e.dir === 'h').sort((a, b) => a.y - b.y || a.x - b.x);
  const vs = [...room.values()].filter((e) => e.dir === 'v').sort((a, b) => a.x - b.x || a.y - b.y);
  const rebuilt: Wall[] = [];
  let last: OwnedEdge | null = null;
  for (const e of [...hs, ...vs]) {
    const before = last;
    last = e;
    if (e.wall && kept.has(e.wall)) {
      if (!done.has(e.wall)) rebuilt.push(e.wall);
      done.add(e.wall);
      continue;
    }
    const end = e.dir === 'h' ? { x: e.x + 1, y: e.y } : { x: e.x, y: e.y + 1 };
    if (before && before === beside(e, -1) && joined(before, e)) rebuilt[rebuilt.length - 1].points[1] = end;
    else rebuilt.push({ id: newId(), points: [{ x: e.x, y: e.y }, end], kinds: [e.kind], room: true, ...e.look });
  }

  return [...hand, ...rebuilt];
}
