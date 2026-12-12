/** Integer hash → 0..1, stable for a given seed. */
export function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const mod = (a: number, n: number) => ((a % n) + n) % n;

/**
 * Value noise that repeats every `period` units on both axes.
 * Octave 0 has 4 lattice cells per period; each further octave doubles them.
 * Returns values in 0..1.
 */
export function tileableNoise(seed: number, period: number, octaves: number): (x: number, y: number) => number {
  let norm = 0;
  for (let k = 0; k < octaves; k++) norm += 0.5 ** k;
  return (x, y) => {
    let total = 0;
    for (let k = 0; k < octaves; k++) {
      const cells = 4 * 2 ** k;
      const u = mod((x / period) * cells, cells);
      const v = mod((y / period) * cells, cells);
      const x0 = Math.floor(u), y0 = Math.floor(v);
      const x1 = (x0 + 1) % cells, y1 = (y0 + 1) % cells;
      const fx = smooth(u - x0), fy = smooth(v - y0);
      const s = seed * 31 + k;
      const a = hash2(x0, y0, s), b = hash2(x1, y0, s), c = hash2(x0, y1, s), d = hash2(x1, y1, s);
      const top = a + (b - a) * fx;
      const bottom = c + (d - c) * fx;
      total += (top + (bottom - top) * fy) * 0.5 ** k;
    }
    return total / norm;
  };
}

/**
 * Tileable cellular (Voronoi) noise: one feature point per cell on a `cells` x `cells` grid.
 * Returns distances to the nearest and second-nearest point (in cell units) and the nearest cell's id.
 */
export function tileableCells(seed: number, period: number, cells: number) {
  return (x: number, y: number): { d1: number; d2: number; id: number } => {
    const u = mod((x / period) * cells, cells);
    const v = mod((y / period) * cells, cells);
    const cx = Math.floor(u), cy = Math.floor(v);
    let d1 = Infinity, d2 = Infinity, id = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const gx = cx + ox, gy = cy + oy;
        const wx = mod(gx, cells), wy = mod(gy, cells);
        const px = gx + 0.15 + 0.7 * hash2(wx, wy, seed);
        const py = gy + 0.15 + 0.7 * hash2(wx, wy, seed + 1);
        const d = Math.hypot(px - u, py - v);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          id = wy * cells + wx;
        } else if (d < d2) d2 = d;
      }
    }
    return { d1, d2, id };
  };
}
