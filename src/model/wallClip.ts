import type { Vec2, Wall } from './types';

/** A box by its sides, in squares. */
export type Sides = { x0: number; y0: number; x1: number; y1: number };

/** Squares: a part shorter than this has no length. */
const EPS = 1e-6;
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
const same = (a: Vec2, b: Vec2) => a.x === b.x && a.y === b.y;

/** Is `p` in the box or on its edge? */
export const within = (p: Vec2, b: Sides): boolean => p.x >= b.x0 && p.y >= b.y0 && p.x <= b.x1 && p.y <= b.y1;

/** The part of a→b in the box or along its edge; null when that has no length. */
export function clipSegment(a: Vec2, b: Vec2, box: Sides): [Vec2, Vec2] | null {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  let t0 = 0, t1 = 1;
  // For each side: how fast the line nears it, and how far inside of it `a` is.
  for (const [toward, room] of [[-dx, a.x - box.x0], [dx, box.x1 - a.x], [-dy, a.y - box.y0], [dy, box.y1 - a.y]]) {
    if (toward === 0) { if (room < 0) return null; continue; }
    if (toward < 0) t0 = Math.max(t0, room / toward); else t1 = Math.min(t1, room / toward);
  }
  if ((t1 - t0) * len < EPS) return null;
  const at = (t: number): Vec2 => ({ x: round6(a.x + dx * t), y: round6(a.y + dy * t) });
  return [t0 === 0 ? { ...a } : at(t0), t1 === 1 ? { ...b } : at(t1)];
}

/**
 * The parts of a wall inside 0..width, 0..height; its edge counts as inside. The first part keeps the id,
 * and a door or window that is cut keeps its kind. The wall itself when all of it is inside.
 */
export function clipWall(w: Wall, width: number, height: number, newId: () => string): Wall[] {
  const box: Sides = { x0: 0, y0: 0, x1: width, y1: height };
  if (w.points.every((p) => within(p, box))) return [w];
  const parts: Pick<Wall, 'points' | 'kinds'>[] = [];
  w.kinds.forEach((kind, i) => {
    const seg = clipSegment(w.points[i], w.points[i + 1], box);
    if (!seg) return;
    const last = parts[parts.length - 1];
    if (last && same(last.points[last.points.length - 1], seg[0])) {
      last.points.push(seg[1]);
      last.kinds.push(kind);
    } else parts.push({ points: seg, kinds: [kind] });
  });
  return parts.map((part, i) => ({ ...w, ...part, id: i ? newId() : w.id }));
}
