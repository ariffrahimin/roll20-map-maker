import type { MapDoc, Vec2, Wall, WallKind } from './types';

/** Points this close (in squares) to a grid vertex snap to it. */
export const VERTEX_SNAP_RADIUS = 0.2;

/**
 * Snap a point for wall drawing: to the nearest grid vertex when close to one,
 * otherwise to the nearest point on the nearest grid line.
 */
export function snapPoint(p: Vec2, opts: { free: boolean }): Vec2 {
  if (opts.free) return { x: p.x, y: p.y };
  const vx = Math.round(p.x);
  const vy = Math.round(p.y);
  if (Math.hypot(p.x - vx, p.y - vy) <= VERTEX_SNAP_RADIUS) return { x: vx, y: vy };
  // Distance to the nearest vertical line vs nearest horizontal line.
  if (Math.abs(p.x - vx) <= Math.abs(p.y - vy)) return { x: vx, y: p.y };
  return { x: p.x, y: vy };
}

export function clampToMap(p: Vec2, doc: MapDoc): Vec2 {
  return {
    x: Math.min(doc.width, Math.max(0, p.x)),
    y: Math.min(doc.height, Math.max(0, p.y)),
  };
}

/** The ends of the part of a-b that lies on the map, or null when none of it does (touching the edge doesn't count). */
export function partOnMap(a: Vec2, b: Vec2, doc: Pick<MapDoc, 'width' | 'height'>): [Vec2, Vec2] | null {
  let t0 = 0, t1 = 1;
  for (const [from, by, size] of [[a.x, b.x - a.x, doc.width], [a.y, b.y - a.y, doc.height]]) {
    if (by === 0) {
      if (from < 0 || from > size) return null;
      continue;
    }
    const s = -from / by, t = (size - from) / by;
    t0 = Math.max(t0, Math.min(s, t));
    t1 = Math.min(t1, Math.max(s, t));
  }
  if (t0 >= t1) return null;
  const at = (t: number) => movedBy(a, { x: (b.x - a.x) * t, y: (b.y - a.y) * t });
  return [at(t0), at(t1)];
}

/** `p` moved by `d`, without the last-digit noise that would leave a snapped position just off the grid. */
export function movedBy(p: Vec2, d: Vec2): Vec2 {
  const add = (v: number, by: number) => (by === 0 ? v : Math.round((v + by) * 1e9) / 1e9);
  return { x: add(p.x, d.x), y: add(p.y, d.y) };
}

export interface WallSegment {
  a: Vec2;
  b: Vec2;
  kind: WallKind;
}

/** Distance (in squares) from p to the segment a-b. */
export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

export function segmentsOf(w: Wall): WallSegment[] {
  const out: WallSegment[] = [];
  for (let i = 0; i < w.points.length - 1; i++) {
    out.push({ a: w.points[i], b: w.points[i + 1], kind: w.kinds[i] });
  }
  return out;
}

/**
 * Where a door or window clicked onto segment a→b should go: the one-square stretch of the
 * segment under the click, measured from `a` (so walls drawn on grid points get openings on
 * grid squares). Returns null when the segment is one square long or less: it converts whole.
 */
export function openingSpan(a: Vec2, b: Vec2, click: Vec2): { start: Vec2; end: Vec2 } | null {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len <= 1 + 1e-6) return null;
  const ux = dx / len, uy = dy / len;
  const t = (click.x - a.x) * ux + (click.y - a.y) * uy;
  const s = Math.min(Math.max(Math.floor(t), 0), len - 1);
  const at = (d: number): Vec2 => ({ x: round6(a.x + ux * d), y: round6(a.y + uy * d) });
  return { start: at(s), end: at(s + 1) };
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
