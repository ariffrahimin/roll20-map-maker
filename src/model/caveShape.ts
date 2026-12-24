import { originOf } from './origin';
import { CELLS_PER_SQUARE as CELLS, isEmpty } from './scatterMask';
import type { MapDoc, RoomState, Vec2 } from './types';

/** Squares of margin around the map in the distance grid. */
export const CAVE_PAD = 2;

/** A cave's natural edge, worked out from its painted cells. */
export interface CaveShape {
  /**
   * Closed loops around the cave and around rock islands inside it, in squares. They run on a little past
   * the map's border and into rooms, so that the part anyone sees meets the border and the walls squarely.
   */
  edges: Vec2[][];
  /** The distance grid's size: 8 cells per square, over the map and CAVE_PAD squares around it. */
  cols: number;
  rows: number;
  /** Squares from each cell's centre to the edge: positive in the cave, negative in rock, never past 1 or -1. */
  distance: Float32Array;
}

const PAD = CAVE_PAD * CELLS;
/** Closed loops smaller than this many square squares are left out. */
const MIN_AREA = 0.15;

// The roughness depends only on the place, measured from the map's first corner (see MapDoc.origin). Changing any of
// this would redraw the edge of every saved cave, and move its sight lines, so it has to stay as it is.
const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const noise = (x: number, y: number, s: number) => {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
/** Squares, at most 0.5: how far along `axis` (1: x, 2: y) the place to look at is moved. */
const warp = (x: number, y: number, axis: 1 | 2) =>
  0.34 * (2 * noise(x / 1.3, y / 1.3, axis) - 1) + 0.16 * (2 * noise(x / 0.5, y / 0.5, axis + 7) - 1);
/** Cells: the furthest `warp` can move, which is also how far the two blurs reach. */
const REACH = 4;

/** Sums of the 5x5 cells around each cell. Whole numbers, so a change never shows up anywhere else through rounding. */
function boxSum(src: Int32Array, w: number, h: number): Int32Array {
  const R = 2, rowSums = new Int32Array(src.length), out = new Int32Array(src.length);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let x = 0; x < R; x++) s += src[o + x];
    for (let x = 0; x < w; x++) {
      if (x + R < w) s += src[o + x + R];
      if (x - R - 1 >= 0) s -= src[o + x - R - 1];
      rowSums[o + x] = s;
    }
  }
  const col = new Int32Array(w);
  for (let y = 0; y < R; y++) for (let x = 0; x < w; x++) col[x] += rowSums[y * w + x];
  for (let y = 0; y < h; y++) {
    const add = y + R < h ? (y + R) * w : -1, drop = y - R - 1 >= 0 ? (y - R - 1) * w : -1, o = y * w;
    for (let x = 0; x < w; x++) {
      if (add >= 0) col[x] += rowSums[add + x];
      if (drop >= 0) col[x] -= rowSums[drop + x];
      out[o + x] = col[x];
    }
  }
  return out;
}

/** Spreads the values of known cells into the others, one cell further each step: each takes the mean of its known neighbours. */
function extend(values: Float32Array, known: Uint8Array, w: number, h: number, steps: number): void {
  const last = w * h;
  const near = (i: number) => {
    const x = i % w;
    return [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w < last ? i + w : -1];
  };
  let front: number[] = [];
  for (let i = 0; i < last; i++) if (!known[i] && near(i).some((j) => j >= 0 && known[j] === 1)) front.push(i);
  for (let step = 0; step < steps && front.length; step++) {
    const means = front.map((i) => {
      let sum = 0, n = 0;
      for (const j of near(i)) if (j >= 0 && known[j] === 1) { sum += values[j]; n++; }
      return sum / n;
    });
    front.forEach((i, k) => { values[i] = means[k]; known[i] = 1; });
    const next = new Set<number>();
    for (const i of front) for (const j of near(i)) if (j >= 0 && !known[j]) next.add(j);
    front = [...next];
  }
}

/** How much cave there is at each cell: above 0.5 is cave. Rough, and running on into rooms and past the map's border. */
function field(doc: MapDoc, mask: Uint8Array, w: number, h: number): Float32Array {
  const mapCols = doc.width * CELLS, ids = doc.rooms?.ids, origin = originOf(doc);
  const known = new Uint8Array(w * h), dug = new Int32Array(w * h), open = new Int32Array(w * h);
  for (let y = 0; y < doc.height * CELLS; y++) {
    const row = Math.floor(y / CELLS) * doc.width;
    for (let x = 0; x < mapCols; x++) {
      if (ids?.[row + Math.floor(x / CELLS)]) continue;
      const i = (y + PAD) * w + x + PAD;
      known[i] = open[i] = 1;
      dug[i] = mask[y * mapCols + x];
    }
  }
  // Blurred twice, counting only cells outside rooms and on the map: a wall neither rounds a cave off nor lets
  // what is on its other side show through.
  const sum = boxSum(boxSum(dug, w, h), w, h), weight = boxSum(boxSum(open, w, h), w, h);
  const smooth = new Float32Array(w * h), reached = new Uint8Array(w * h);
  for (let i = 0; i < smooth.length; i++) if (weight[i]) { smooth[i] = sum[i] / weight[i]; reached[i] = 1; }
  extend(smooth, reached, w, h, 2);

  const out = new Float32Array(w * h);
  const around = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => (y * w + x) * REACH));
  for (let y = PAD; y < h - PAD; y++) for (let x = PAD; x < w - PAD; x++) {
    const i = y * w + x;
    if (!known[i]) continue;
    const c = smooth[i];
    if ((c === 0 || c === 1) && around.every((d) => smooth[i + d] === c)) { out[i] = c; continue; }
    // Moving the place to look at keeps a cave in one piece; adding noise to the value would leave crumbs.
    const px = (x - PAD + 0.5) / CELLS - origin.x, py = (y - PAD + 0.5) / CELLS - origin.y;
    const sx = x + warp(px, py, 1) * CELLS, sy = y + warp(px, py, 2) * CELLS;
    const x0 = Math.floor(sx), y0 = Math.floor(sy), u = sx - x0, v = sy - y0, j = y0 * w + x0;
    out[i] = (smooth[j] * (1 - u) + smooth[j + 1] * u) * (1 - v) + (smooth[j + w] * (1 - u) + smooth[j + w + 1] * u) * v;
  }
  extend(out, known, w, h, PAD);
  // Rock all round, so every edge closes.
  for (let x = 0; x < w; x++) out[x] = out[(h - 1) * w + x] = 0;
  for (let y = 0; y < h; y++) out[y * w] = out[y * w + w - 1] = 0;
  return out;
}

/** The loops where `f` crosses 0.5, by marching squares, each with the cave on the same side. */
function loops(f: Float32Array, w: number, h: number): Vec2[][] {
  // Points lie between two neighbouring cells: 2i between cell i and the one right of it, 2i+1 below it.
  // next[a] = b + 1 when a loop runs from point a to point b.
  const next = new Int32Array(2 * w * h), starts: number[] = [];
  const link = (a: number, b: number) => { next[a] = b + 1; starts.push(a); };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x;
    const c = (f[i] > 0.5 ? 1 : 0) | (f[i + 1] > 0.5 ? 2 : 0) | (f[i + w + 1] > 0.5 ? 4 : 0) | (f[i + w] > 0.5 ? 8 : 0);
    if (c === 0 || c === 15) continue;
    const t = 2 * i, r = 2 * (i + 1) + 1, b = 2 * (i + w), l = 2 * i + 1;
    switch (c) {
      case 1: link(l, t); break;
      case 2: link(t, r); break;
      case 3: link(l, r); break;
      case 4: link(r, b); break;
      case 5: link(l, t); link(r, b); break;
      case 6: link(t, b); break;
      case 7: link(l, b); break;
      case 8: link(b, l); break;
      case 9: link(b, t); break;
      case 10: link(t, r); link(b, l); break;
      case 11: link(b, r); break;
      case 12: link(r, l); break;
      case 13: link(r, t); break;
      case 14: link(t, l); break;
    }
  }
  const point = (key: number): Vec2 => {
    const i = key >> 1, down = key & 1, x = i % w, y = (i - x) / w;
    const a = f[i] - 0.5, b = f[down ? i + w : i + 1] - 0.5, t = a / (a - b);
    return { x: (x + 0.5 + (down ? 0 : t)) / CELLS - CAVE_PAD, y: (y + 0.5 + (down ? t : 0)) / CELLS - CAVE_PAD };
  };
  const out: Vec2[][] = [];
  for (const s of starts) {
    if (!next[s]) continue;
    const pts: Vec2[] = [];
    for (let k = s; next[k];) {
      pts.push(point(k));
      const n = next[k] - 1;
      next[k] = 0;
      k = n;
    }
    out.push(pts);
  }
  return out;
}

const area = (p: Vec2[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2;

/** Turns the cells inside a small loop into what is around it. */
function wipe(f: Float32Array, w: number, loop: Vec2[]): void {
  const at = (v: number) => (v + CAVE_PAD) * CELLS - 0.5;
  const xs = loop.map((p) => at(p.x)), ys = loop.map((p) => at(p.y));
  for (let y = Math.ceil(Math.min(...ys)); y <= Math.max(...ys); y++) for (let x = Math.ceil(Math.min(...xs)); x <= Math.max(...xs); x++) {
    let inside = false;
    for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
      if (ys[i] > y !== ys[j] > y && x < xs[i] + ((y - ys[i]) / (ys[j] - ys[i])) * (xs[j] - xs[i])) inside = !inside;
    }
    if (inside) f[y * w + x] = f[y * w + x] > 0.5 ? 0 : 1;
  }
}

function distances(f: Float32Array, edges: Vec2[][], w: number, h: number): Float32Array {
  const out = new Float32Array(w * h).fill(1);
  for (const pts of edges) for (let k = 0; k < pts.length; k++) {
    // In cells, with cell centres on whole numbers.
    const a = pts[k], b = pts[(k + 1) % pts.length];
    const ax = (a.x + CAVE_PAD) * CELLS - 0.5, ay = (a.y + CAVE_PAD) * CELLS - 0.5;
    const dx = (b.x - a.x) * CELLS, dy = (b.y - a.y) * CELLS, len2 = dx * dx + dy * dy || 1e-12;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, ax + dx) - CELLS)), x1 = Math.min(w - 1, Math.floor(Math.max(ax, ax + dx) + CELLS));
    const y0 = Math.max(0, Math.ceil(Math.min(ay, ay + dy) - CELLS)), y1 = Math.min(h - 1, Math.floor(Math.max(ay, ay + dy) + CELLS));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x - ax, py = y - ay;
      let t = (px * dx + py * dy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = px - dx * t, ey = py - dy * t, d = (ex * ex + ey * ey) / (CELLS * CELLS), i = y * w + x;
      if (d < out[i]) out[i] = d;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = f[i] > 0.5 ? Math.sqrt(out[i]) : -Math.sqrt(out[i]);
  return out;
}

function build(doc: MapDoc, mask: Uint8Array): CaveShape {
  const cols = doc.width * CELLS + 2 * PAD, rows = doc.height * CELLS + 2 * PAD;
  const f = field(doc, mask, cols, rows);
  const edges = loops(f, cols, rows).filter((l) => {
    if (area(l) >= MIN_AREA) return true;
    wipe(f, cols, l);
    return false;
  });
  return { edges, cols, rows, distance: distances(f, edges, cols, rows) };
}

/**
 * The last few shapes worked out, newest first. Not a WeakMap by mask: undo history can hold 200 masks, and a
 * shape is about 3 MB on a big map.
 */
let recent: { mask: Uint8Array; ids: RoomState['ids'] | undefined; width: number; height: number; origin: Vec2; shape: CaveShape }[] = [];
const KEEP = 3;

/**
 * The edge of the map's cave; null when nothing is dug. The same object comes back until the cave's cells, the
 * rooms, or the map's size or first corner change.
 */
export function caveShape(doc: MapDoc): CaveShape | null {
  const mask = doc.cave?.mask, ids = doc.rooms?.ids;
  if (!mask) return null;
  const { width, height } = doc, origin = originOf(doc);
  let hit = recent.find((r) => r.mask === mask && r.ids === ids && r.width === width && r.height === height && r.origin.x === origin.x && r.origin.y === origin.y);
  if (!hit) {
    if (isEmpty(mask)) return null;
    hit = { mask, ids, width, height, origin, shape: build(doc, mask) };
  }
  recent = [hit, ...recent.filter((r) => r !== hit)].slice(0, KEEP);
  return hit.shape;
}

/** Squares from `p` (in squares) to the edge, positive in the cave; read between the grid's cells. */
export function distanceAt(s: CaveShape, p: Vec2): number {
  const x = Math.min(s.cols - 1.001, Math.max(0, (p.x + CAVE_PAD) * CELLS - 0.5));
  const y = Math.min(s.rows - 1.001, Math.max(0, (p.y + CAVE_PAD) * CELLS - 0.5));
  const x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, v = y - y0, i = y0 * s.cols + x0, d = s.distance;
  return (d[i] * (1 - u) + d[i + 1] * u) * (1 - v) + (d[i + s.cols] * (1 - u) + d[i + s.cols + 1] * u) * v;
}
