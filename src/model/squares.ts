import { maskSize, type GroundRect } from './mapDoc';
import { baseGround } from './layers';
import { GROUND_SLOTS, MASK_PX_PER_SQUARE, type GroundState, type MapDoc, type Vec2 } from './types';

/** A whole grid square: x is the column, y the row. */
export type Square = { x: number; y: number };

export const squareAt = (p: Vec2): Square => ({ x: Math.floor(p.x), y: Math.floor(p.y) });

export const inMap = (doc: MapDoc, s: Square): boolean => s.x >= 0 && s.y >= 0 && s.x < doc.width && s.y < doc.height;

/** The size × size block of squares whose top-left is `s`, row by row. */
export function blockSquares(s: Square, size: number): Square[] {
  return rectSquares(s, { x: s.x + size - 1, y: s.y + size - 1 });
}

/** Every square of the box spanned by `a` and `b` (both included, any corner order), row by row. */
export function rectSquares(a: Square, b: Square): Square[] {
  const out: Square[] = [];
  for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++) {
    for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) out.push({ x, y });
  }
  return out;
}

/** Squares on the straight line from `a` to `b`, both included (Bresenham). */
export function lineSquares(a: Square, b: Square): Square[] {
  const out: Square[] = [];
  const dx = Math.abs(b.x - a.x), dy = -Math.abs(b.y - a.y);
  const sx = a.x < b.x ? 1 : -1, sy = a.y < b.y ? 1 : -1;
  let err = dx + dy, x = a.x, y = a.y;
  for (;;) {
    out.push({ x, y });
    if (x === b.x && y === b.y) return out;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

/** The ground slot with the most weight in a square (ties: the lowest slot); -1 for an empty square of an upper paint layer. */
export function dominantSlot(doc: MapDoc, s: Square, ground: GroundState = baseGround(doc)): number {
  const { w: mw } = maskSize(doc);
  const totals = new Array<number>(GROUND_SLOTS).fill(0);
  const [w0, w1] = ground.weights;
  for (let my = s.y * MASK_PX_PER_SQUARE; my < (s.y + 1) * MASK_PX_PER_SQUARE; my++) {
    for (let mx = s.x * MASK_PX_PER_SQUARE; mx < (s.x + 1) * MASK_PX_PER_SQUARE; mx++) {
      const i = (my * mw + mx) * 4;
      for (let c = 0; c < 4; c++) {
        totals[c] += w0[i + c];
        totals[c + 4] += w1[i + c];
      }
    }
  }
  // An upper paint layer's square that is less than half covered counts as empty.
  if (ground !== baseGround(doc) && totals.reduce((a, b) => a + b, 0) < 128 * MASK_PX_PER_SQUARE * MASK_PX_PER_SQUARE) return -1;
  let best = 0;
  for (let k = 1; k < GROUND_SLOTS; k++) if (totals[k] > totals[best]) best = k;
  return best;
}

/** Squares connected to `start` (up, down, left, right) that have the same texture. */
export function floodSquares(doc: MapDoc, start: Square, ground: GroundState = baseGround(doc)): Square[] {
  if (!inMap(doc, start)) return [];
  const slots = new Int8Array(doc.width * doc.height).fill(-2);
  const slotOf = (s: Square) => {
    const i = s.y * doc.width + s.x;
    if (slots[i] === -2) slots[i] = dominantSlot(doc, s, ground);
    return slots[i];
  };
  const target = slotOf(start);
  const seen = new Uint8Array(doc.width * doc.height);
  const out: Square[] = [];
  const stack: Square[] = [start];
  seen[start.y * doc.width + start.x] = 1;
  while (stack.length) {
    const s = stack.pop()!;
    out.push(s);
    for (const n of [{ x: s.x + 1, y: s.y }, { x: s.x - 1, y: s.y }, { x: s.x, y: s.y + 1 }, { x: s.x, y: s.y - 1 }]) {
      if (!inMap(doc, n) || seen[n.y * doc.width + n.x]) continue;
      seen[n.y * doc.width + n.x] = 1;
      if (slotOf(n) === target) stack.push(n);
    }
  }
  return out;
}

/** Makes each in-map square solid in `slot`. Returns the mask area written, or null if no square was in the map. */
export function fillSquares(doc: MapDoc, squares: Square[], slot: number, ground: GroundState = baseGround(doc)): GroundRect | null {
  const { w: mw } = maskSize(doc);
  const [w0, w1] = ground.weights;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of squares) {
    if (!inMap(doc, s)) continue;
    x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y);
    for (let my = s.y * MASK_PX_PER_SQUARE; my < (s.y + 1) * MASK_PX_PER_SQUARE; my++) {
      for (let mx = s.x * MASK_PX_PER_SQUARE; mx < (s.x + 1) * MASK_PX_PER_SQUARE; mx++) {
        const i = (my * mw + mx) * 4;
        for (let c = 0; c < 4; c++) {
          w0[i + c] = c === slot ? 255 : 0;
          w1[i + c] = c + 4 === slot ? 255 : 0;
        }
      }
    }
  }
  if (x0 === Infinity) return null;
  return { mx: x0 * MASK_PX_PER_SQUARE, my: y0 * MASK_PX_PER_SQUARE, w: (x1 - x0 + 1) * MASK_PX_PER_SQUARE, h: (y1 - y0 + 1) * MASK_PX_PER_SQUARE };
}

/** Clears every weight in the in-map squares (upper paint layers: see-through). Returns the mask area written, or null. */
export function eraseSquares(doc: MapDoc, squares: Square[], ground: GroundState): GroundRect | null {
  const { w: mw } = maskSize(doc);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of squares) {
    if (!inMap(doc, s)) continue;
    x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y);
    for (let my = s.y * MASK_PX_PER_SQUARE; my < (s.y + 1) * MASK_PX_PER_SQUARE; my++) {
      const i = (my * mw + s.x * MASK_PX_PER_SQUARE) * 4;
      ground.weights[0].fill(0, i, i + MASK_PX_PER_SQUARE * 4);
      ground.weights[1].fill(0, i, i + MASK_PX_PER_SQUARE * 4);
    }
  }
  if (x0 === Infinity) return null;
  return { mx: x0 * MASK_PX_PER_SQUARE, my: y0 * MASK_PX_PER_SQUARE, w: (x1 - x0 + 1) * MASK_PX_PER_SQUARE, h: (y1 - y0 + 1) * MASK_PX_PER_SQUARE };
}

/** A square counts as solidly one texture when that slot's weight is at least this at every mask pixel. */
export const SOLID_MIN = 250;

/** The slot that solidly fills square `s` (weight ≥ SOLID_MIN at all its mask pixels), or -1 if none or outside the map. */
export function solidSlot(doc: MapDoc, s: Square, ground: GroundState = baseGround(doc)): number {
  if (!inMap(doc, s)) return -1;
  const { w: mw } = maskSize(doc);
  const x0 = s.x * MASK_PX_PER_SQUARE, y0 = s.y * MASK_PX_PER_SQUARE;
  const first = (y0 * mw + x0) * 4;
  let slot = -1;
  for (let k = 0; k < GROUND_SLOTS; k++) if (ground.weights[k >> 2][first + (k & 3)] >= SOLID_MIN) slot = k;
  if (slot < 0) return -1;
  const map = ground.weights[slot >> 2], ch = slot & 3;
  for (let my = y0; my < y0 + MASK_PX_PER_SQUARE; my++) {
    for (let i = (my * mw + x0) * 4 + ch, end = i + MASK_PX_PER_SQUARE * 4; i < end; i += 4) if (map[i] < SOLID_MIN) return -1;
  }
  return slot;
}

/** The in-map squares whose centres lie inside the closed polygon (even-odd rule), row by row. */
export function polygonSquares(doc: MapDoc, corners: Vec2[]): Square[] {
  const out: Square[] = [];
  const n = corners.length;
  if (n < 3) return out;
  for (let y = 0; y < doc.height; y++) {
    const cy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = corners[i], b = corners[(i + 1) % n];
      if ((a.y <= cy) === (b.y <= cy)) continue;
      xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.ceil(xs[k] - 0.5)), x1 = Math.min(doc.width - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
      for (let x = x0; x <= x1; x++) out.push({ x, y });
    }
  }
  return out;
}
