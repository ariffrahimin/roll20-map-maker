import { CELLS_PER_SQUARE, isEmpty } from './scatterMask';
import type { Square } from './squares';
import type { CaveState, MapDoc, Vec2 } from './types';

/**
 * Digs (`value` 1) or fills in (0) the cells within half of `width` squares of the line a→b, in `mask`.
 * Digging leaves room squares alone: a cave stops at a room's walls.
 */
export function stampCave(doc: Pick<MapDoc, 'width' | 'height' | 'rooms'>, mask: Uint8Array, a: Vec2, b: Vec2, width: number, value: 0 | 1): void {
  const r = width / 2, r2 = r * r, cols = doc.width * CELLS_PER_SQUARE, rows = doc.height * CELLS_PER_SQUARE;
  const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - r) * CELLS_PER_SQUARE)), x1 = Math.min(cols, Math.ceil((Math.max(a.x, b.x) + r) * CELLS_PER_SQUARE));
  const y0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - r) * CELLS_PER_SQUARE)), y1 = Math.min(rows, Math.ceil((Math.max(a.y, b.y) + r) * CELLS_PER_SQUARE));
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  const rooms = value ? doc.rooms?.ids : undefined;
  for (let cy = y0; cy < y1; cy++) {
    const py = (cy + 0.5) / CELLS_PER_SQUARE - a.y;
    const row = Math.floor(cy / CELLS_PER_SQUARE) * doc.width;
    for (let cx = x0; cx < x1; cx++) {
      const px = (cx + 0.5) / CELLS_PER_SQUARE - a.x;
      const t = len2 ? Math.min(1, Math.max(0, (px * dx + py * dy) / len2)) : 0;
      if ((px - dx * t) ** 2 + (py - dy * t) ** 2 > r2) continue;
      if (rooms?.[row + Math.floor(cx / CELLS_PER_SQUARE)]) continue;
      mask[cy * cols + cx] = value;
    }
  }
}

/** The cave, or undefined when nothing is dug and rock doesn't fill the map. */
export function tidyCave(c: CaveState): CaveState | undefined {
  return c.fill || !isEmpty(c.mask) ? c : undefined;
}

/** The map's cave with `squares` filled in; the same object when they held no cave. */
export function caveWithout(doc: MapDoc, squares: Square[]): CaveState | undefined {
  const cave = doc.cave;
  if (!cave) return undefined;
  const cols = doc.width * CELLS_PER_SQUARE;
  let mask: Uint8Array | null = null;
  for (const s of squares) {
    if (s.x < 0 || s.y < 0 || s.x >= doc.width || s.y >= doc.height) continue;
    for (let y = 0; y < CELLS_PER_SQUARE; y++) {
      const i = (s.y * CELLS_PER_SQUARE + y) * cols + s.x * CELLS_PER_SQUARE;
      if (isEmpty(cave.mask.subarray(i, i + CELLS_PER_SQUARE))) continue;
      mask ??= cave.mask.slice();
      mask.fill(0, i, i + CELLS_PER_SQUARE);
    }
  }
  return mask ? tidyCave({ ...cave, mask }) : cave;
}

/** A mask as base64 text, one bit per cell. */
export function packCells(mask: Uint8Array): string {
  const bytes = new Uint8Array(Math.ceil(mask.length / 8));
  for (let i = 0; i < mask.length; i++) if (mask[i]) bytes[i >> 3] |= 128 >> (i & 7);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The mask of `length` cells packed in `text`, or null when it isn't one. */
export function unpackCells(text: unknown, length: number): Uint8Array | null {
  if (typeof text !== 'string') return null;
  let s: string;
  try {
    s = atob(text);
  } catch {
    return null;
  }
  if (s.length !== Math.ceil(length / 8)) return null;
  const mask = new Uint8Array(length);
  for (let i = 0; i < length; i++) if (s.charCodeAt(i >> 3) & (128 >> (i & 7))) mask[i] = 1;
  return mask;
}
