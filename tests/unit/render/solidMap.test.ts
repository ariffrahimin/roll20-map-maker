import { expect, test } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { fillSquares } from '../../../src/model/squares';
import { updateSolidMap, wallEdges } from '../../../src/render/solidMap';
import { baseGround } from '../../../src/model/layers';

const at = (out: Uint8Array, w: number, x: number, y: number) => ({ r: out[(y * w + x) * 4], g: out[(y * w + x) * 4 + 1] });
const bAt = (out: Uint8Array, w: number, x: number, y: number) => out[(y * w + x) * 4 + 2];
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
  baseGround(d).weights[0][(1 * 16 * 64 + 1 * 16) * 4] = 100;      // blend one pixel of square (1,1)
  baseGround(d).weights[0][(1 * 16 * 64 + 1 * 16) * 4 + 1] = 155;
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

test('wall bits and no flag across a wall', () => {
  const d = createMap({ width: 6, height: 5 });
  fillSquares(d, [{ x: 2, y: 2 }], 1);
  d.walls.push({ id: 'w', points: [{ x: 2, y: 0 }, { x: 2, y: 5 }], kinds: ['wall'] });
  const walls = wallEdges(d);
  expect(walls.v.length).toBe(7 * 5);
  expect(walls.h.length).toBe(6 * 6);
  for (let y = 0; y < 5; y++) expect(walls.v[y * 7 + 2], `v at 2,${y}`).toBe(1);
  expect([...walls.h].every((b) => b === 0)).toBe(true);
  const out = new Uint8Array(6 * 5 * 4);
  updateSolidMap(d, out, all(6, 5), walls);
  expect(bAt(out, 6, 1, 2) & 4).toBe(4);                         // its right edge is walled
  expect(bAt(out, 6, 2, 2) & 1).toBe(1);                         // the higher square's left edge too
  expect(at(out, 6, 1, 2).g).toBe(0);                            // the higher square is across the wall
  expect(at(out, 6, 1, 1).g).toBe(0);                            // diagonal: the corner touches the wall
  expect(at(out, 6, 1, 3).g).toBe(0);
  expect(at(out, 6, 2, 1).g).toBe(255);                          // straight below, no wall between
  expect(at(out, 6, 3, 2).g).toBe(255);
  expect(bAt(out, 6, 4, 2)).toBe(0);
  updateSolidMap(d, out, all(6, 5));                             // the default reads the doc's walls
  expect(at(out, 6, 1, 2).g).toBe(0);
});

test('a short wall blocks only the edges it lies on, and its corner only the diagonals there', () => {
  const d = createMap({ width: 6, height: 5 });
  fillSquares(d, [{ x: 2, y: 2 }], 1);
  d.walls.push({ id: 'w', points: [{ x: 3, y: 3 }, { x: 4, y: 3 }], kinds: ['door'] });   // below (3,2)
  const out = new Uint8Array(6 * 5 * 4);
  updateSolidMap(d, out, all(6, 5));
  expect(bAt(out, 6, 3, 2)).toBe(8);
  expect(bAt(out, 6, 3, 3)).toBe(2);
  expect(at(out, 6, 3, 3).g).toBe(0);                            // (2,2) is diagonal, the corner (3,3) has a wall
  expect(at(out, 6, 1, 3).g).toBe(255);                          // the other diagonal is open
  expect(at(out, 6, 3, 2).g).toBe(255);                          // edge neighbour, its left edge is open
});

test('off-grid walls don\'t count', () => {
  const d = createMap({ width: 6, height: 5 });
  fillSquares(d, [{ x: 2, y: 2 }], 1);
  d.walls.push({ id: 'w', points: [{ x: 2.5, y: 0 }, { x: 2.5, y: 5 }], kinds: ['wall'] });
  d.walls.push({ id: 'd', points: [{ x: 0, y: 0 }, { x: 3, y: 3 }], kinds: ['wall'] });
  const walls = wallEdges(d);
  expect([...walls.h, ...walls.v].every((b) => b === 0)).toBe(true);
  const out = new Uint8Array(6 * 5 * 4);
  updateSolidMap(d, out, all(6, 5), walls);
  for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) expect(bAt(out, 6, x, y)).toBe(0);
  expect(at(out, 6, 1, 2).g).toBe(255);
});

test('ground that is open is no texture: nothing reaches into it, and it reaches into nothing', () => {
  const d = createMap({ width: 6, height: 5 });
  fillSquares(d, [{ x: 2, y: 2 }], 1);
  const out = new Uint8Array(6 * 5 * 4);
  updateSolidMap(d, out, all(6, 5), wallEdges(d), baseGround(d), true);
  expect(at(out, 6, 2, 2)).toEqual({ r: 2, g: 0 });
  expect(at(out, 6, 1, 2)).toEqual({ r: 0, g: 0 });
  expect(at(out, 6, 5, 4)).toEqual({ r: 0, g: 0 });
});
