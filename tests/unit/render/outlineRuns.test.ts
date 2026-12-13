import { expect, test } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { CELLS_PER_SQUARE, emptyMask, stamp } from '../../../src/model/scatterMask';
import type { ScatterArea } from '../../../src/model/types';
import { outlineRuns } from '../../../src/render/mapRenderer';

const N = CELLS_PER_SQUARE;
const area = (mask: Uint8Array) => ({ id: 'a', mask }) as unknown as ScatterArea;

/** Every unit cell edge between a set cell and an unset one (or the map's edge), as "x0,y0,x1,y1" in cells. */
function unitEdges(cols: number, rows: number, m: Uint8Array): Set<string> {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows && m[y * cols + x] === 1;
  const out = new Set<string>();
  for (let y = 0; y <= rows; y++) for (let x = 0; x < cols; x++) if (at(x, y - 1) !== at(x, y)) out.add(`${x},${y},${x + 1},${y}`);
  for (let x = 0; x <= cols; x++) for (let y = 0; y < rows; y++) if (at(x - 1, y) !== at(x, y)) out.add(`${x},${y},${x},${y + 1}`);
  return out;
}

/** The runs split back into unit edges; fails on overlapping runs or runs that could have merged. */
function runEdges(runs: Float32Array): Set<string> {
  const out = new Set<string>();
  const ends = new Set<string>();
  for (let i = 0; i < runs.length; i += 4) {
    const [x0, y0, x1, y1] = [runs[i], runs[i + 1], runs[i + 2], runs[i + 3]].map((v) => Math.round(v * N));
    const horiz = y0 === y1;
    expect(horiz || x0 === x1).toBe(true);
    for (const e of [`${horiz ? 'h' : 'v'}${x0},${y0}`, `${horiz ? 'h' : 'v'}${x1},${y1}`]) {
      // A shared end of two collinear runs means they should have been one run.
      expect(ends.has(e), e).toBe(false);
      ends.add(e);
    }
    for (let k = horiz ? x0 : y0; k < (horiz ? x1 : y1); k++) {
      const e = horiz ? `${k},${y0},${k + 1},${y0}` : `${x0},${k},${x0},${k + 1}`;
      expect(out.has(e), e).toBe(false);
      out.add(e);
    }
  }
  return out;
}

function check(width: number, height: number, paint: (m: Uint8Array, cols: number) => void): Float32Array {
  const doc = createMap({ width, height });
  const m = emptyMask(doc);
  paint(m, width * N);
  const runs = outlineRuns(doc, area(m));
  expect(runEdges(runs)).toEqual(unitEdges(width * N, height * N, m));
  return runs;
}

test('an empty mask has no outline', () => {
  expect(check(3, 2, () => {})).toHaveLength(0);
});

test('a full mask is outlined by the map edge, one run per side', () => {
  expect(check(3, 2, (m) => m.fill(1))).toHaveLength(16);
});

test('an L shape, a hole and single cells at the edges', () => {
  check(4, 3, (m, cols) => {
    for (let y = 2; y < 20; y++) for (let x = 3; x < 9; x++) m[y * cols + x] = 1;
    for (let y = 14; y < 20; y++) for (let x = 9; x < 25; x++) m[y * cols + x] = 1;
  });
  check(4, 4, (m, cols) => {
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) m[y * cols + x] = x > 9 && x < 15 && y > 11 && y < 20 ? 0 : 1;
  });
  check(2, 2, (m, cols) => {
    m[0] = m[cols - 1] = m[(2 * N - 1) * cols] = m[2 * N * cols - 1] = 1;
    m[5 * cols + 6] = 1;
  });
});

test('brush strokes, painted and cut', () => {
  for (let t = 0; t < 40; t++) {
    check(3 + (t % 5), 2 + (t % 4), (m, cols) => {
      const doc = { width: cols / N, height: m.length / cols / N };
      if (t % 3 === 0) m.fill(1);
      for (let k = 0; k < 6; k++) {
        const r = Math.sin(t * 7 + k * 13) * 0.5 + 0.5, q = Math.cos(t * 3 + k * 5) * 0.5 + 0.5;
        stamp(doc, m, { x: r * doc.width, y: q * doc.height }, 0.3 + 2 * ((r + q) % 1), k % 3 === 2 ? 0 : 1);
      }
    });
  }
});
