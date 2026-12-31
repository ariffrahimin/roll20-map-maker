import type { Corner } from './placement';
import type { Vec2, Wall, WallKind } from './types';

const EPS = 1e-6;
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** True when point `i` of `w` ends a door or window (it belongs to the opening, not a corner). */
export function isOpeningEnd(w: Wall, i: number): boolean {
  return (i > 0 && w.kinds[i - 1] !== 'wall') || (i < w.kinds.length && w.kinds[i] !== 'wall');
}

/** Where a corner drag starts: the wall points at the nearest corner within `r` of `p`, or null. */
export function cornerAt(walls: Wall[], p: Vec2, r: number): { pos: Vec2; refs: { wallId: string; index: number }[] } | null {
  let best: Vec2 | null = null, bestD = r;
  for (const w of walls) {
    w.points.forEach((q, i) => {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= bestD && !isOpeningEnd(w, i)) { best = q; bestD = d; }
    });
  }
  if (!best) return null;
  const at: Vec2 = best;
  const refs: { wallId: string; index: number }[] = [];
  for (const w of walls) {
    w.points.forEach((q, i) => {
      if (Math.abs(q.x - at.x) < EPS && Math.abs(q.y - at.y) < EPS && !isOpeningEnd(w, i)) refs.push({ wallId: w.id, index: i });
    });
  }
  return { pos: { ...at }, refs };
}

/** `d` shrunk so that every point moved by it stays on a width × height map, or on its own one. */
export function clampDelta(points: Corner[], d: Vec2, width: number, height: number): Vec2 {
  if (!points.length) return d;
  /** The least and the most that all of them can go. */
  let x0 = -Infinity, y0 = -Infinity, x1 = Infinity, y1 = Infinity;
  for (const { x, y, map = { x: 0, y: 0, w: width, h: height } } of points) {
    x0 = Math.max(x0, map.x - x); y0 = Math.max(y0, map.y - y); x1 = Math.min(x1, map.x + map.w - x); y1 = Math.min(y1, map.y + map.h - y);
  }
  return { x: Math.min(x1, Math.max(x0, d.x)), y: Math.min(y1, Math.max(y0, d.y)) };
}

/**
 * The wall with door or window segment `seg` slid along its straight stretch by the pointer
 * movement `d` (projected onto the stretch). It moves by whole squares unless `free`, keeps its
 * width, stays in one piece, and stops at the stretch's ends and at other openings. A plain wall segment is unchanged.
 */
export function slideOpening(w: Wall, seg: number, d: Vec2, free: boolean): Pick<Wall, 'points' | 'kinds'> {
  const kind = w.kinds[seg];
  const same = { points: w.points.map((p) => ({ ...p })), kinds: [...w.kinds] };
  const a = w.points[seg], b = w.points[seg + 1];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (kind === 'wall' || len < EPS) return same;
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const alongDir = (j: number) => {
    const p = w.points[j], q = w.points[j + 1];
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    return l > EPS && ((q.x - p.x) * u.x + (q.y - p.y) * u.y) / l > 1 - 1e-9;
  };
  // The straight stretch: points r0..r1.
  let r0 = seg, r1 = seg + 1;
  while (r0 > 0 && alongDir(r0 - 1)) r0--;
  while (r1 < w.points.length - 1 && alongDir(r1)) r1++;
  const A = w.points[r0];
  const t = (p: Vec2) => (p.x - A.x) * u.x + (p.y - A.y) * u.y;
  const runLen = t(w.points[r1]);

  const s = t(a), width = len;
  const others: { s: number; e: number; kind: WallKind }[] = [];
  for (let j = r0; j < r1; j++) if (j !== seg && w.kinds[j] !== 'wall') others.push({ s: t(w.points[j]), e: t(w.points[j + 1]), kind: w.kinds[j] });
  let lo = 0, hi = runLen;
  for (const o of others) {
    if (o.e <= s + EPS) lo = Math.max(lo, o.e);
    else if (o.s >= s + width - EPS) hi = Math.min(hi, o.s);
  }
  const along = d.x * u.x + d.y * u.y;
  const ns = Math.min(Math.max(s + (free ? along : Math.round(along)), lo), hi - width);
  const openings = [...others, { s: ns, e: ns + width, kind }];

  const breaks = [0, runLen];
  for (let j = r0 + 1; j < r1; j++) {
    const v = t(w.points[j]);
    // A point under it goes, or it would be cut in two there.
    if (j !== seg && j !== seg + 1 && (v <= ns + EPS || v >= ns + width - EPS)) breaks.push(v);
  }
  for (const o of openings) breaks.push(o.s, o.e);
  breaks.sort((x, y) => x - y);
  const cuts = breaks.filter((v, i) => i === 0 || v - breaks[i - 1] > EPS);

  const runPoints = cuts.map((v, i): Vec2 => {
    if (i === 0) return { ...A };
    if (i === cuts.length - 1) return { ...w.points[r1] };
    return { x: round6(A.x + u.x * v), y: round6(A.y + u.y * v) };
  });
  const runKinds = cuts.slice(0, -1).map((v, i) => {
    const mid = (v + cuts[i + 1]) / 2;
    return openings.find((o) => o.s - EPS <= mid && mid <= o.e + EPS)?.kind ?? 'wall';
  });
  return {
    points: [...same.points.slice(0, r0), ...runPoints, ...same.points.slice(r1 + 1)],
    kinds: [...same.kinds.slice(0, r0), ...runKinds, ...same.kinds.slice(r1)],
  };
}
