import { distToSegment } from './geometry';
import { pathHitExtent } from './pathStyles';
import type { MapDoc, MapPath, Vec2 } from './types';

const TOL = 0.02; // flatness target, well under the 0.05 limit
const MAX_DEPTH = 12;

/** Centripetal Catmull-Rom point at t in [t1, t2] (Barry-Goldman). */
function crPoint(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, k: [number, number, number, number], t: number): Vec2 {
  const [t0, t1, t2, t3] = k;
  const lerp = (a: Vec2, b: Vec2, ta: number, tb: number): Vec2 => {
    const d = tb - ta;
    if (d <= 0) return a;
    const u = (t - ta) / d;
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
  };
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

/**
 * A smooth centre line through every point (centripetal Catmull-Rom), first point to last.
 * Samples stay within 0.05 squares of the true curve. Consecutive duplicates are dropped first.
 */
export function smoothPath(points: Vec2[]): Vec2[] {
  const pts: Vec2[] = [];
  for (const p of points) {
    const l = pts[pts.length - 1];
    if (!l || l.x !== p.x || l.y !== p.y) pts.push({ x: p.x, y: p.y });
  }
  if (pts.length <= 2) return pts;
  const n = pts.length;
  const ext = (a: Vec2, b: Vec2): Vec2 => ({ x: 2 * a.x - b.x, y: 2 * a.y - b.y });
  const P = [ext(pts[0], pts[1]), ...pts, ext(pts[n - 1], pts[n - 2])];
  const out: Vec2[] = [{ ...pts[0] }];
  for (let i = 1; i < n; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    const k0 = 0;
    const k1 = k0 + Math.max(Math.sqrt(Math.hypot(p1.x - p0.x, p1.y - p0.y)), 1e-9);
    const k2 = k1 + Math.max(Math.sqrt(Math.hypot(p2.x - p1.x, p2.y - p1.y)), 1e-9);
    const k3 = k2 + Math.max(Math.sqrt(Math.hypot(p3.x - p2.x, p3.y - p2.y)), 1e-9);
    const k: [number, number, number, number] = [k0, k1, k2, k3];
    const at = (t: number) => crPoint(p0, p1, p2, p3, k, t);
    const rec = (ta: number, a: Vec2, tb: number, b: Vec2, depth: number) => {
      const tm = (ta + tb) / 2;
      const m = at(tm);
      if (depth >= MAX_DEPTH || (depth >= 2 && distToSegment(m, a, b) <= TOL)) {
        out.push(b);
        return;
      }
      rec(ta, a, tm, m, depth + 1);
      rec(tm, m, tb, b, depth + 1);
    };
    rec(k1, p1, k2, p2, 0);
    out[out.length - 1] = { x: p2.x, y: p2.y };
  }
  return out;
}

export interface PathBounds { x0: number; y0: number; x1: number; y1: number }

/** Bounds of the smooth line, grown by half the width. */
export function pathBounds(p: MapPath): PathBounds {
  const h = p.width / 2;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of smoothPath(p.points)) {
    if (s.x < x0) x0 = s.x;
    if (s.x > x1) x1 = s.x;
    if (s.y < y0) y0 = s.y;
    if (s.y > y1) y1 = s.y;
  }
  return { x0: x0 - h, y0: y0 - h, x1: x1 + h, y1: y1 + h };
}

const key = (ix: number, iy: number) => ix * 2000003 + iy;

export class PathIndex {
  private ax: number[] = [];
  private ay: number[] = [];
  private bx: number[] = [];
  private by: number[] = [];
  private pi: number[] = [];
  private cells = new Map<number, number[]>();

  private paths: MapPath[];

  constructor(paths: MapPath[]) {
    this.paths = [...paths]; // commands edit doc.paths in place; never read the live array later
    this.paths.forEach((path, pi) => {
      const h = pathHitExtent(path);
      const line = smoothPath(path.points);
      const segs = line.length === 1 ? [[line[0], line[0]]] : line.slice(1).map((b, i) => [line[i], b]);
      for (const [a, b] of segs) {
        const s = this.ax.length;
        this.ax.push(a.x); this.ay.push(a.y); this.bx.push(b.x); this.by.push(b.y); this.pi.push(pi);
        const x0 = Math.floor(Math.min(a.x, b.x) - h), x1 = Math.floor(Math.max(a.x, b.x) + h);
        const y0 = Math.floor(Math.min(a.y, b.y) - h), y1 = Math.floor(Math.max(a.y, b.y) + h);
        for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) {
          const kk = key(ix, iy);
          const list = this.cells.get(kk);
          if (list) list.push(s); else this.cells.set(kk, [s]);
        }
      }
    });
  }

  /** `reach(path)` is how far from the line counts as a hit; `minHalf` is the least reach. Only paths before number `under` count. */
  private topmost(pos: Vec2, extra: number, minHalf: number, reach: (p: MapPath) => number, under = Infinity): number {
    const x0 = Math.floor(pos.x - extra), x1 = Math.floor(pos.x + extra);
    const y0 = Math.floor(pos.y - extra), y1 = Math.floor(pos.y + extra);
    let best = -1;
    const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
    for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) {
      const list = this.cells.get(key(ix, iy));
      if (!list) continue;
      for (const s of list) {
        const pi = this.pi[s];
        if (pi <= best || pi >= under) continue;
        a.x = this.ax[s]; a.y = this.ay[s]; b.x = this.bx[s]; b.y = this.by[s];
        if (distToSegment(pos, a, b) <= Math.max(reach(this.paths[pi]), minHalf)) best = pi;
      }
    }
    return best;
  }

  /** True when `pos` is within half the width of some path's centre line. */
  onPath(pos: Vec2): boolean {
    return this.topmost(pos, 0, 0, (p) => p.width / 2) >= 0;
  }

  /** The paths whose centre line is within max(its drawn extent, minHalfWidth) of `pos`, topmost first: anywhere on the drawn path, ragged edge included. */
  *hits(pos: Vec2, minHalfWidth: number): Generator<MapPath> {
    const next = (under?: number) => this.topmost(pos, Math.max(0, minHalfWidth), minHalfWidth, pathHitExtent, under);
    for (let i = next(); i >= 0; i = next(i)) yield this.paths[i];
  }

  /** The topmost of `hits`, or null. */
  hit(pos: Vec2, minHalfWidth: number): MapPath | null {
    return this.hits(pos, minHalfWidth).next().value ?? null;
  }
}

export function buildPathIndex(paths: MapPath[]): PathIndex {
  return new PathIndex(paths);
}

const cache = new WeakMap<MapDoc, { list: MapPath[]; index: PathIndex }>();

/** Cached per doc; rebuilt only when the list of path object references changes. */
export function pathIndexFor(doc: MapDoc): PathIndex {
  const list = doc.paths ?? [];
  const c = cache.get(doc);
  if (c && c.list.length === list.length && c.list.every((p, i) => p === list[i])) return c.index;
  const index = buildPathIndex(list);
  cache.set(doc, { list: [...list], index });
  return index;
}
