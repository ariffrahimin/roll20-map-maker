import type { Graphics } from 'pixi.js';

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
  const n = Math.max(16, Math.ceil(6 * Math.sqrt(r / px)));
  return g.poly(Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n; return [x + r * Math.cos(a), y + r * Math.sin(a)]; }).flat());
}
