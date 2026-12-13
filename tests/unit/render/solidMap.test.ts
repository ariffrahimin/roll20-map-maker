import { expect, test } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { fillSquares } from '../../../src/model/squares';
import { updateSolidMap } from '../../../src/render/solidMap';

const at = (out: Uint8Array, w: number, x: number, y: number) => ({ r: out[(y * w + x) * 4], g: out[(y * w + x) * 4 + 1] });
const all = (w: number, h: number) => ({ x0: 0, y0: 0, x1: w - 1, y1: h - 1 });

test('squares next to a higher solid texture are flagged; others are not', () => {
  const d = createMap({ width: 6, height: 5 });
  fillSquares(d, [{ x: 2, y: 2 }], 1);
  const out = new Uint8Array(6 * 5 * 4);
  updateSolidMap(d, out, all(6, 5));
  expect(at(out, 6, 2, 2)).toEqual({ r: 2, g: 0 });            // the higher square itself
  for (const [x, y] of [[1, 1], [2, 1], [3, 1], [1, 2], [3, 2], [1, 3], [2, 3], [3, 3]]) {
    expect(at(out, 6, x, y), `at ${x},${y}`).toEqual({ r: 1, g: 255 });   // its 8 neighbours
  }
  expect(at(out, 6, 0, 0)).toEqual({ r: 1, g: 0 });            // far away
  expect(at(out, 6, 4, 2)).toEqual({ r: 1, g: 0 });
});

test('mixed squares are neither solid nor flagged', () => {
  const d = createMap({ width: 4, height: 4 });
  fillSquares(d, [{ x: 2, y: 1 }], 1);
  d.ground.weights[0][(1 * 16 * 64 + 1 * 16) * 4] = 100;      // blend one pixel of square (1,1)
  d.ground.weights[0][(1 * 16 * 64 + 1 * 16) * 4 + 1] = 155;
  const out = new Uint8Array(4 * 4 * 4);
  updateSolidMap(d, out, all(4, 4));
  expect(at(out, 4, 1, 1)).toEqual({ r: 0, g: 0 });
});

test('updating a span also refreshes the flags one square around it', () => {
  const d = createMap({ width: 6, height: 5 });
  const out = new Uint8Array(6 * 5 * 4);
  fillSquares(d, [{ x: 2, y: 2 }], 1);
  updateSolidMap(d, out, all(6, 5));
  fillSquares(d, [{ x: 2, y: 2 }], 0);                          // painted back to grass
  updateSolidMap(d, out, { x0: 2, y0: 2, x1: 2, y1: 2 });
  expect(at(out, 6, 2, 2)).toEqual({ r: 1, g: 0 });
  expect(at(out, 6, 1, 1)).toEqual({ r: 1, g: 0 });
  expect(at(out, 6, 3, 3)).toEqual({ r: 1, g: 0 });
});
