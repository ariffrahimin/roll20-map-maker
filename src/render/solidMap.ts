import { segmentsOf } from '../model/geometry';
import { baseGround } from '../model/layers';
import { solidSlot } from '../model/squares';
import type { GroundState, MapDoc } from '../model/types';

/** Squares x0..x1 × y0..y1, inclusive. */
export type SquareSpan = { x0: number; y0: number; x1: number; y1: number };

/** Walled unit grid edges, laid out like `RoomState.h` and `.v`: 1 where a wall segment lies on the edge. */
export type WallEdges = { h: Uint8Array; v: Uint8Array };

const EPS = 1e-6;
const onLine = (v: number) => Math.abs(v - Math.round(v)) < EPS;

/**
 * Which unit grid edges carry a wall (any kind, room or hand-drawn). A segment marks every edge it
 * covers for some length; segments that don't lie on a grid line (diagonal or off-grid) are skipped.
 */
export function wallEdges(doc: MapDoc): WallEdges {
  const w = doc.width, ht = doc.height;
  const h = new Uint8Array(w * (ht + 1)), v = new Uint8Array((w + 1) * ht);
  for (const wall of doc.walls) {
    for (const { a, b } of segmentsOf(wall)) {
      if (Math.abs(a.x - b.x) < EPS && onLine(a.x)) {
        const x = Math.round(a.x);
        if (x < 0 || x > w) continue;
        const from = Math.max(0, Math.floor(Math.min(a.y, b.y) + EPS)), to = Math.min(ht, Math.ceil(Math.max(a.y, b.y) - EPS));
        for (let y = from; y < to; y++) v[y * (w + 1) + x] = 1;
      } else if (Math.abs(a.y - b.y) < EPS && onLine(a.y)) {
        const y = Math.round(a.y);
        if (y < 0 || y > ht) continue;
        const from = Math.max(0, Math.floor(Math.min(a.x, b.x) + EPS)), to = Math.min(w, Math.ceil(Math.max(a.x, b.x) - EPS));
        for (let x = from; x < to; x++) h[y * w + x] = 1;
      }
    }
  }
  return { h, v };
}

/**
 * Fill the per-square border data the ground shader reads (RGBA, one texel per square):
 * R = solid slot + 1, or 0 for a mixed square; G = 255 when one of the 8 neighbours is solid with a
 * higher slot and not cut off by a wall, so the shader can skip every square where no border can be
 * drawn; B = the square's own walled edges (1 left, 2 top, 4 right, 8 bottom).
 * An edge neighbour is cut off when the edge between them is walled; a diagonal one when any of the
 * 4 edges meeting at the shared corner is.
 * Recomputes R and B inside `span` and G one square further out, since a change can add or remove a
 * neighbour's border. `open`: slot 0 is see-through (see isOpenGround), so a square solid in it counts as mixed.
 */
export function updateSolidMap(doc: MapDoc, out: Uint8Array, span: SquareSpan, walls: WallEdges = wallEdges(doc), ground: GroundState = baseGround(doc), open = false): void {
  const w = doc.width, h = doc.height;
  const H = walls.h, V = walls.v, vw = w + 1;
  for (let y = span.y0; y <= span.y1; y++) {
    for (let x = span.x0; x <= span.x1; x++) {
      const i = (y * w + x) * 4;
      const slot = solidSlot(doc, { x, y }, ground);
      out[i] = open && !slot ? 0 : slot + 1;
      out[i + 2] = V[y * vw + x] | (H[y * w + x] << 1) | (V[y * vw + x + 1] << 2) | (H[(y + 1) * w + x] << 3);
    }
  }
  /** Is the step from square (x,y) to (x+dx,y+dy), both on the map, crossed by a wall? */
  const blocked = (x: number, y: number, dx: number, dy: number): boolean => {
    if (dy === 0) return V[y * vw + x + (dx > 0 ? 1 : 0)] === 1;
    if (dx === 0) return H[(y + (dy > 0 ? 1 : 0)) * w + x] === 1;
    const cx = x + (dx > 0 ? 1 : 0), cy = y + (dy > 0 ? 1 : 0);   // the shared corner
    return (H[cy * w + cx - 1] | H[cy * w + cx] | V[(cy - 1) * vw + cx] | V[cy * vw + cx]) === 1;
  };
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
            if (out[(ny * w + nx) * 4] > own && !blocked(x, y, dx, dy)) { higher = true; break; }
          }
        }
      }
      out[(y * w + x) * 4 + 1] = higher ? 255 : 0;
    }
  }
}
