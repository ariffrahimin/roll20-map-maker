import { describe, expect, test } from 'vitest';
import { createMap, getWeight, setWeights } from '../../../src/model/mapDoc';
import { SOLID_MIN, blockSquares, dominantSlot, eraseSquares, fillSquares, floodSquares, lineSquares, polygonSquares, rectSquares, solidSlot, squareAt } from '../../../src/model/squares';
import { ensureGround } from '../../../src/model/layers';
import type { PaintLayer } from '../../../src/model/types';

test('fillSquares makes each square solid in the slot and returns its mask rect', () => {
  const d = createMap({ width: 4, height: 3 });           // all slot 0 (grass)
  const r = fillSquares(d, [{ x: 1, y: 1 }], 2);
  expect(r).toEqual({ mx: 16, my: 16, w: 16, h: 16 });
  expect(getWeight(d, 2, 16, 16)).toBe(255);
  expect(getWeight(d, 2, 31, 31)).toBe(255);
  expect(getWeight(d, 0, 31, 31)).toBe(0);
  expect(getWeight(d, 2, 32, 16)).toBe(0);                 // the next square is untouched
  expect(getWeight(d, 0, 15, 16)).toBe(255);
});

test('fillSquares skips squares outside the map and returns null when none are inside', () => {
  const d = createMap({ width: 4, height: 3 });
  expect(fillSquares(d, [{ x: -1, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }], 1)).toBeNull();
  expect(fillSquares(d, blockSquares({ x: 3, y: 2 }, 3), 1)).toEqual({ mx: 48, my: 32, w: 16, h: 16 });
});

test('blockSquares, rectSquares and lineSquares', () => {
  expect(blockSquares({ x: 2, y: 5 }, 2)).toEqual([{ x: 2, y: 5 }, { x: 3, y: 5 }, { x: 2, y: 6 }, { x: 3, y: 6 }]);
  expect(rectSquares({ x: 3, y: 2 }, { x: 2, y: 3 })).toEqual([{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }]);
  expect(lineSquares({ x: 0, y: 0 }, { x: 3, y: 1 })).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 1 }, { x: 3, y: 1 }]);
  expect(lineSquares({ x: 2, y: 2 }, { x: 2, y: 2 })).toEqual([{ x: 2, y: 2 }]);
  expect(squareAt({ x: 2.99, y: 0.01 })).toEqual({ x: 2, y: 0 });
});

test('floodSquares stops at a different texture and the map edge', () => {
  const d = createMap({ width: 5, height: 3 });
  fillSquares(d, rectSquares({ x: 2, y: 0 }, { x: 2, y: 2 }), 1);   // a column of slot 1 splits the map
  const left = floodSquares(d, { x: 0, y: 1 });
  expect(left).toHaveLength(6);
  expect(left.every((s) => s.x < 2)).toBe(true);
  expect(floodSquares(d, { x: -1, y: 0 })).toEqual([]);
});

test('dominantSlot picks the slot with the most weight in a blended square', () => {
  const d = createMap({ width: 2, height: 1 });
  for (let my = 0; my < 16; my++) for (let mx = 0; mx < 16; mx++) {
    setWeights(d, mx, my, mx < 10 ? [0, 0, 255, 0, 0, 0, 0, 0] : [255, 0, 0, 0, 0, 0, 0, 0]);
  }
  expect(dominantSlot(d, { x: 0, y: 0 })).toBe(2);
  expect(floodSquares(d, { x: 0, y: 0 })).toEqual([{ x: 0, y: 0 }]);
});

test('flood fill covers a whole 100 x 100 map', () => {
  const d = createMap({ width: 100, height: 100 });
  expect(floodSquares(d, { x: 50, y: 50 })).toHaveLength(10000);
});

describe('solidSlot', () => {
  const pixel = (slot: number, w: number, rest: number) => {
    const ws = new Array(8).fill(0);
    ws[slot] = w;
    ws[0] += rest;
    return ws;
  };

  test('solidSlot is 0 on a fresh map and the filled slot after fillSquares', () => {
    const d = createMap({ width: 5, height: 4 });
    expect(solidSlot(d, { x: 2, y: 1 })).toBe(0);
    fillSquares(d, [{ x: 2, y: 1 }], 3);
    expect(solidSlot(d, { x: 2, y: 1 })).toBe(3);
    expect(solidSlot(d, { x: 1, y: 1 })).toBe(0);
  });

  test('solidSlot is -1 when any pixel of the square is blended', () => {
    const d = createMap({ width: 5, height: 4 });
    fillSquares(d, [{ x: 2, y: 1 }], 3);
    setWeights(d, 2 * 16 + 15, 1 * 16 + 15, pixel(3, 200, 55));
    expect(solidSlot(d, { x: 2, y: 1 })).toBe(-1);
  });

  test('solidSlot accepts small rounding (weight 250) and is -1 outside the map', () => {
    const d = createMap({ width: 5, height: 4 });
    fillSquares(d, [{ x: 0, y: 0 }], 2);
    for (let my = 0; my < 16; my++) for (let mx = 0; mx < 16; mx++) if ((mx + my) % 2) setWeights(d, mx, my, pixel(2, SOLID_MIN, 255 - SOLID_MIN));
    expect(SOLID_MIN).toBe(250);
    expect(solidSlot(d, { x: 0, y: 0 })).toBe(2);
    expect(solidSlot(d, { x: -1, y: 0 })).toBe(-1);
    expect(solidSlot(d, { x: 5, y: 0 })).toBe(-1);
  });
});

test('polygonSquares fills an L shape by square centres', () => {
  const d = createMap({ width: 5, height: 5 });
  const corners = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 3 }, { x: 0, y: 3 }];
  expect(polygonSquares(d, corners)).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }]);
});

test('flood fill on an upper layer stops at painted squares', () => {
  const doc = createMap({ width: 5, height: 1 });
  const layer: PaintLayer = { id: 'p2', kind: 'paint', name: 'P' };
  const g = ensureGround(doc, layer);
  fillSquares(doc, [{ x: 2, y: 0 }], 0, g);
  expect(dominantSlot(doc, { x: 0, y: 0 }, g)).toBe(-1);
  expect(dominantSlot(doc, { x: 2, y: 0 }, g)).toBe(0);
  expect(floodSquares(doc, { x: 0, y: 0 }, g).map((s) => s.x).sort()).toEqual([0, 1]);
  expect(floodSquares(doc, { x: 2, y: 0 }, g).map((s) => s.x)).toEqual([2]);
});

test('eraseSquares clears every weight in the squares', () => {
  const doc = createMap({ width: 3, height: 1 });
  const g = ensureGround(doc, { id: 'p2', kind: 'paint', name: 'P' });
  fillSquares(doc, [{ x: 0, y: 0 }, { x: 1, y: 0 }], 3, g);
  expect(eraseSquares(doc, [{ x: 1, y: 0 }], g)).toEqual({ mx: 16, my: 0, w: 16, h: 16 });
  expect(getWeight(doc, 3, 16 + 5, 5, g)).toBe(0);
  expect(getWeight(doc, 3, 5, 5, g)).toBe(255);
});
