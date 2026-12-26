import type { Graphics } from 'pixi.js';

/** Widths of a mark's line and of the edge under it, in screen pixels. */
const LINE_PX = 2;
const EDGE_PX = 5;

/**
 * Strokes the outline that `draw` adds to `g` as a mark: a line in one colour over a wider one in the opposite tone, so
 * that one of the two shows on any ground. `px` is the size of a screen pixel in `g`'s units. Corners are pointed, and
 * cut off where they are sharper than 60°: rounding them takes twice as long to draw with hundreds of things picked.
 */
export function strokeMarked(g: Graphics, draw: (g: Graphics) => void, px: number, line: number, edge: number): void {
  for (const [width, color] of [[EDGE_PX, edge], [LINE_PX, line]]) {
    draw(g);
    g.stroke({ width: width * px, color, cap: 'square', join: 'miter', miterLimit: 2 });
  }
}
