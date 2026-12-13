import type { Edge } from './rooms';
import type { Vec2, Wall, WallKind } from './types';

const EPS = 1e-6;
const key = (dir: 'h' | 'v', x: number, y: number) => `${dir}:${x},${y}`;
const isInt = (n: number) => Number.isInteger(n);

/** Unit edges of a wall lying wholly on grid lines with integer corners; null otherwise. */
function unitEdges(w: Wall): { dir: 'h' | 'v'; x: number; y: number; kind: WallKind }[] | null {
  const out: { dir: 'h' | 'v'; x: number; y: number; kind: WallKind }[] = [];
  for (let i = 0; i < w.points.length - 1; i++) {
    const a = w.points[i], b = w.points[i + 1], kind = w.kinds[i];
    if (![a.x, a.y, b.x, b.y].every(isInt)) return null;
    if (a.y === b.y) {
      for (let x = Math.min(a.x, b.x); x < Math.max(a.x, b.x); x++) out.push({ dir: 'h', x, y: a.y, kind });
    } else if (a.x === b.x) {
      for (let y = Math.min(a.y, b.y); y < Math.max(a.y, b.y); y++) out.push({ dir: 'v', x: a.x, y, kind });
    } else return null;
  }
  return out;
}

/** Does segment a→b lie along, and cover, the unit edge? */
function covers(a: Vec2, b: Vec2, e: Edge): boolean {
  if (e.dir === 'h') {
    return Math.abs(a.y - e.y) < EPS && Math.abs(b.y - e.y) < EPS
      && Math.min(a.x, b.x) <= e.x + EPS && Math.max(a.x, b.x) >= e.x + 1 - EPS;
  }
  return Math.abs(a.x - e.x) < EPS && Math.abs(b.x - e.x) < EPS
    && Math.min(a.y, b.y) <= e.y + EPS && Math.max(a.y, b.y) >= e.y + 1 - EPS;
}

/**
 * Updates room walls after room edges flipped. Pure. Hand-drawn walls come first, unchanged and
 * in order; room walls are rebuilt as one wall per maximal straight run of one kind, after
 * removing `removed` edges and adding `added` ones (skipping edges a hand-drawn wall covers).
 * Room walls that were moved off the grid become hand-drawn walls.
 */
export function applyEdgeChanges(walls: Wall[], added: Edge[], removed: Edge[], newId: () => string): Wall[] {
  const hand: Wall[] = [];
  const room = new Map<string, { dir: 'h' | 'v'; x: number; y: number; kind: WallKind }>();
  for (const w of walls) {
    if (!w.room) { hand.push(w); continue; }
    const edges = unitEdges(w);
    if (!edges) { const { room: _r, ...rest } = w; hand.push(rest as Wall); continue; }
    for (const e of edges) room.set(key(e.dir, e.x, e.y), e);
  }
  for (const e of removed) room.delete(key(e.dir, e.x, e.y));
  const handSegs: [Vec2, Vec2][] = [];
  for (const w of hand) for (let i = 0; i < w.points.length - 1; i++) handSegs.push([w.points[i], w.points[i + 1]]);
  for (const e of added) {
    if (handSegs.some(([a, b]) => covers(a, b, e))) continue;
    room.set(key(e.dir, e.x, e.y), { dir: e.dir, x: e.x, y: e.y, kind: 'wall' });
  }

  const has = (dir: 'h' | 'v', x: number, y: number) => room.has(key(dir, x, y));
  const hs = [...room.values()].filter((e) => e.dir === 'h').sort((a, b) => a.y - b.y || a.x - b.x);
  const vs = [...room.values()].filter((e) => e.dir === 'v').sort((a, b) => a.x - b.x || a.y - b.y);
  const rebuilt: Wall[] = [];
  const emit = (a: Vec2, b: Vec2, kind: WallKind) => rebuilt.push({ id: newId(), points: [a, b], kinds: [kind], room: true });

  let run: { x: number; y: number; end: number; kind: WallKind } | null = null;
  for (const e of hs) {
    // Another room edge meeting grid point (x,y) from above or below ends a horizontal run there.
    if (run && run.y === e.y && run.end === e.x && run.kind === e.kind && !has('v', e.x, e.y) && !has('v', e.x, e.y - 1)) {
      run.end = e.x + 1;
      continue;
    }
    if (run) emit({ x: run.x, y: run.y }, { x: run.end, y: run.y }, run.kind);
    run = { x: e.x, y: e.y, end: e.x + 1, kind: e.kind };
  }
  if (run) emit({ x: run.x, y: run.y }, { x: run.end, y: run.y }, run.kind);

  run = null;
  for (const e of vs) {
    if (run && run.x === e.x && run.end === e.y && run.kind === e.kind && !has('h', e.x, e.y) && !has('h', e.x - 1, e.y)) {
      run.end = e.y + 1;
      continue;
    }
    if (run) emit({ x: run.x, y: run.y }, { x: run.x, y: run.end }, run.kind);
    run = { x: e.x, y: e.y, end: e.y + 1, kind: e.kind };
  }
  if (run) emit({ x: run.x, y: run.y }, { x: run.x, y: run.end }, run.kind);

  return [...hand, ...rebuilt];
}
