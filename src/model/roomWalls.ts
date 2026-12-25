import { distToSegment } from './geometry';
import type { Edge } from './rooms';
import type { Vec2, Wall, WallKind } from './types';
import type { WallLook } from './wallLook';

/** A room wall's look as stored: absent fields stay absent. */
type Look = Pick<Wall, 'style' | 'thickness'>;
/** One unit edge of a wall, with what the wall is there. */
export type WallEdge = Edge & { kind: WallKind; look: Look };
export const sameLook = (a: Look, b: Look) => a.style === b.style && a.thickness === b.thickness;

const EPS = 1e-6;
const key = (dir: 'h' | 'v', x: number, y: number) => `${dir}:${x},${y}`;
const isInt = (n: number) => Number.isInteger(n);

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
    const a = w.points[i], b = w.points[i + 1], kind = w.kinds[i];
    if (![a.x, a.y, b.x, b.y].every(isInt)) return null;
    if (a.y === b.y) {
      for (let x = Math.min(a.x, b.x); x < Math.max(a.x, b.x); x++) out.push({ dir: 'h', x, y: a.y, kind, look });
    } else if (a.x === b.x) {
      for (let y = Math.min(a.y, b.y); y < Math.max(a.y, b.y); y++) out.push({ dir: 'v', x: a.x, y, kind, look });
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
        if (along && distToSegment(mid, a, b) < EPS) found = { dir, x, y, kind, look: lookOnly(w) };
      });
    }
    if (found) out.push(found);
  }
  return out;
}

/**
 * Updates room walls after room edges flipped. Pure. Hand-drawn walls come first, unchanged and
 * in order; room walls are rebuilt as one wall per maximal straight run of one kind, after
 * removing `removed` edges and adding `added` ones (skipping edges a hand-drawn wall covers).
 * An added edge may bring its own kind and look, and replaces a room edge already there.
 * Room walls that were moved off the grid become hand-drawn walls. Each edge keeps its wall's
 * look; other added edges take `look` (none if not given), and a run only joins edges of one look.
 */
export function applyEdgeChanges(walls: Wall[], added: (Edge | WallEdge)[], removed: Edge[], newId: () => string, look?: WallLook): Wall[] {
  const hand: Wall[] = [];
  const room = new Map<string, WallEdge>();
  const addedLook: Look = look ? { style: look.style, thickness: look.thickness } : {};
  for (const w of walls) {
    if (!w.room) { hand.push(w); continue; }
    const edges = unitEdges(w);
    if (!edges) { const { room: _r, ...rest } = w; hand.push({ ...rest, points: [...w.points], kinds: [...w.kinds] }); continue; }
    for (const e of edges) room.set(key(e.dir, e.x, e.y), e);
  }
  for (const e of removed) room.delete(key(e.dir, e.x, e.y));
  const cov = coverage(hand);
  for (const e of added) {
    if (covered(cov, e)) continue;
    room.set(key(e.dir, e.x, e.y), { dir: e.dir, x: e.x, y: e.y, ...('kind' in e ? { kind: e.kind, look: e.look } : { kind: 'wall', look: addedLook }) });
  }

  const has = (dir: 'h' | 'v', x: number, y: number) => room.has(key(dir, x, y));
  const hs = [...room.values()].filter((e) => e.dir === 'h').sort((a, b) => a.y - b.y || a.x - b.x);
  const vs = [...room.values()].filter((e) => e.dir === 'v').sort((a, b) => a.x - b.x || a.y - b.y);
  const rebuilt: Wall[] = [];
  const emit = (a: Vec2, b: Vec2, kind: WallKind, l: Look) => rebuilt.push({ id: newId(), points: [a, b], kinds: [kind], room: true, ...l });

  let run: { x: number; y: number; end: number; kind: WallKind; look: Look } | null = null;
  for (const e of hs) {
    // Another room edge meeting grid point (x,y) from above or below ends a horizontal run there.
    if (run && run.y === e.y && run.end === e.x && run.kind === e.kind && sameLook(run.look, e.look) && !has('v', e.x, e.y) && !has('v', e.x, e.y - 1)) {
      run.end = e.x + 1;
      continue;
    }
    if (run) emit({ x: run.x, y: run.y }, { x: run.end, y: run.y }, run.kind, run.look);
    run = { x: e.x, y: e.y, end: e.x + 1, kind: e.kind, look: e.look };
  }
  if (run) emit({ x: run.x, y: run.y }, { x: run.end, y: run.y }, run.kind, run.look);

  run = null;
  for (const e of vs) {
    if (run && run.x === e.x && run.end === e.y && run.kind === e.kind && sameLook(run.look, e.look) && !has('h', e.x, e.y) && !has('h', e.x - 1, e.y)) {
      run.end = e.y + 1;
      continue;
    }
    if (run) emit({ x: run.x, y: run.y }, { x: run.x, y: run.end }, run.kind, run.look);
    run = { x: e.x, y: e.y, end: e.y + 1, kind: e.kind, look: e.look };
  }
  if (run) emit({ x: run.x, y: run.y }, { x: run.x, y: run.end }, run.kind, run.look);

  return [...hand, ...rebuilt];
}
