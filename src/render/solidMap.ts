import { solidSlot } from '../model/squares';
import type { MapDoc } from '../model/types';

/** Squares x0..x1 × y0..y1, inclusive. */
export type SquareSpan = { x0: number; y0: number; x1: number; y1: number };

/**
 * Fill the per-square border data the ground shader reads (RGBA, one texel per square):
 * R = solid slot + 1, or 0 for a mixed square; G = 255 when one of the 8 neighbours is solid with a
 * higher slot, so the shader can skip every square where no border can be drawn.
 * Recomputes R inside `span` and G one square further out, since a change can add or remove a
 * neighbour's border.
 */
export function updateSolidMap(doc: MapDoc, out: Uint8Array, span: SquareSpan): void {
  const w = doc.width, h = doc.height;
  for (let y = span.y0; y <= span.y1; y++) {
    for (let x = span.x0; x <= span.x1; x++) out[(y * w + x) * 4] = solidSlot(doc, { x, y }) + 1;
  }
  const y0 = Math.max(0, span.y0 - 1), y1 = Math.min(h - 1, span.y1 + 1);
  const x0 = Math.max(0, span.x0 - 1), x1 = Math.min(w - 1, span.x1 + 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const own = out[(y * w + x) * 4];
      let higher = false;
      if (own > 0) {
        for (let dy = -1; dy <= 1 && !higher; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            if (out[(ny * w + nx) * 4] > own) { higher = true; break; }
          }
        }
      }
      out[(y * w + x) * 4 + 1] = higher ? 255 : 0;
    }
  }
}
