import type { MapDoc, Vec2 } from './types';

/** Mask resolution: cells per map square, along each axis. */
export const CELLS_PER_SQUARE = 8;

/** A rectangle of mask cells. */
export type CellRect = { x: number; y: number; w: number; h: number };

type Dims = Pick<MapDoc, 'width' | 'height'>;

const cols = (doc: Dims) => doc.width * CELLS_PER_SQUARE;
const rows = (doc: Dims) => doc.height * CELLS_PER_SQUARE;

export function emptyMask(doc: Dims): Uint8Array {
  return new Uint8Array(cols(doc) * rows(doc));
}

/** True when the point (in squares) is inside the mask; false outside the map. */
export function maskAt(doc: Dims, mask: Uint8Array, p: Vec2): boolean {
  const cx = Math.floor(p.x * CELLS_PER_SQUARE);
  const cy = Math.floor(p.y * CELLS_PER_SQUARE);
  if (cx < 0 || cy < 0 || cx >= cols(doc) || cy >= rows(doc)) return false;
  return mask[cy * cols(doc) + cx] === 1;
}

/** Clipped bounding rect of a round brush, or null when it lies fully outside the map. */
export function brushCells(doc: Dims, centre: Vec2, diameter: number): CellRect | null {
  const r = diameter / 2;
  const x0 = Math.max(0, Math.floor((centre.x - r) * CELLS_PER_SQUARE));
  const y0 = Math.max(0, Math.floor((centre.y - r) * CELLS_PER_SQUARE));
  const x1 = Math.min(cols(doc), Math.ceil((centre.x + r) * CELLS_PER_SQUARE));
  const y1 = Math.min(rows(doc), Math.ceil((centre.y + r) * CELLS_PER_SQUARE));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Sets the cells whose centres lie within the brush circle. */
export function stamp(doc: Dims, mask: Uint8Array, centre: Vec2, diameter: number, value: 0 | 1): void {
  const rect = brushCells(doc, centre, diameter);
  if (!rect) return;
  const r = diameter / 2;
  const w = cols(doc);
  for (let cy = rect.y; cy < rect.y + rect.h; cy++) {
    const dy = (cy + 0.5) / CELLS_PER_SQUARE - centre.y;
    for (let cx = rect.x; cx < rect.x + rect.w; cx++) {
      const dx = (cx + 0.5) / CELLS_PER_SQUARE - centre.x;
      if (dx * dx + dy * dy <= r * r) mask[cy * w + cx] = value;
    }
  }
}

export function readCells(doc: Dims, mask: Uint8Array, r: CellRect): Uint8Array {
  const out = new Uint8Array(r.w * r.h);
  const w = cols(doc);
  for (let y = 0; y < r.h; y++) {
    const s = (r.y + y) * w + r.x;
    out.set(mask.subarray(s, s + r.w), y * r.w);
  }
  return out;
}

export function writeCells(doc: Dims, mask: Uint8Array, r: CellRect, data: Uint8Array): void {
  const w = cols(doc);
  for (let y = 0; y < r.h; y++) mask.set(data.subarray(y * r.w, (y + 1) * r.w), (r.y + y) * w + r.x);
}

export function unionRect(a: CellRect | null, b: CellRect | null): CellRect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Tight bounding rect of the set cells, or null when the mask is empty. */
export function maskBounds(doc: Dims, mask: Uint8Array): CellRect | null {
  const w = cols(doc);
  let x0 = w, y0 = rows(doc), x1 = -1, y1 = -1;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function isEmpty(mask: Uint8Array): boolean {
  for (let i = 0; i < mask.length; i++) if (mask[i]) return false;
  return true;
}
