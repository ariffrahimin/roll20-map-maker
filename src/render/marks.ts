import type { Graphics } from 'pixi.js';
import type { Vec2 } from '../model/types';

/** Widths of a line and of the edge under it, in screen pixels: for a mark, and for what a click would take. */
const MARK_PX = { line: 2, edge: 5 };
export const HOVER_PX = { line: 1, edge: 3 };

/**
 * Strokes the outline that `draw` adds to `g` as a mark: a line in one colour over a wider one in the opposite tone, so
 * that one of the two shows on any ground. `px` is the size of a screen pixel in `g`'s units. Corners are pointed, and
 * cut off where they are sharper than 60°: rounding them takes twice as long to draw with hundreds of things picked.
 */
export function strokeMarked(g: Graphics, draw: (g: Graphics) => void, px: number, line: number, edge: number, widths = MARK_PX): void {
  for (const [width, color] of [[widths.edge, edge], [widths.line, line]]) {
    draw(g);
    g.stroke({ width: width * px, color, cap: 'square', join: 'miter', miterLimit: 2 });
  }
}

/** Adds a circle to `g`, with corners too flat to see: Pixi counts them by the radius in `g`'s units, and gives a small one eight. `px` is the size of a screen pixel in those units. */
export function roundIn(g: Graphics, x: number, y: number, r: number, px: number): Graphics {
  return g.poly(pill(2 * r, 2 * r, px).flatMap((p) => [x + p.x, y + p.y]));
}

/** The points of a box round 0,0 with round ends, as flat as those of `roundIn`: a circle when it is as wide as high. */
export function pill(w: number, h: number, px: number): Vec2[] {
  const r = h / 2, n = 2 * Math.ceil(Math.max(16, 6 * Math.sqrt(r / px)) / 2), out = w / 2 - r;
  return Array.from({ length: n + 2 }, (_, i) => {
    // The two points at the top and at the bottom come twice, once for each end.
    const right = i <= n / 2, a = ((2 * Math.PI) / n) * (right ? i : i - 1) - Math.PI / 2;
    return { x: r * Math.cos(a) + (right ? out : -out), y: r * Math.sin(a) };
  });
}
