import { expect, test } from 'vitest';
import {
  brushCells, CELLS_PER_SQUARE, emptyMask, isEmpty, maskAt, maskBounds, readCells, stamp, writeCells,
} from '../../../src/model/scatterMask';
import { createMap } from '../../../src/model/mapDoc';

test('stamp marks the cells inside the brush circle', () => {
  const doc = createMap({ width: 10, height: 10 });
  const mask = emptyMask(doc);
  expect(mask.length).toBe(80 * 80);
  stamp(doc, mask, { x: 5, y: 5 }, 2, 1);
  expect(maskAt(doc, mask, { x: 5, y: 5 })).toBe(true);
  expect(maskAt(doc, mask, { x: 5.9, y: 5 })).toBe(true);
  expect(maskAt(doc, mask, { x: 6.1, y: 5 })).toBe(false);
  let expected = 0;
  for (let cy = 0; cy < 80; cy++) {
    for (let cx = 0; cx < 80; cx++) {
      const dx = (cx + 0.5) / CELLS_PER_SQUARE - 5;
      const dy = (cy + 0.5) / CELLS_PER_SQUARE - 5;
      if (dx * dx + dy * dy <= 1) expected++;
    }
  }
  let count = 0;
  for (const v of mask) count += v;
  expect(count).toBe(expected);
  stamp(doc, mask, { x: 5, y: 5 }, 2, 0);
  expect(isEmpty(mask)).toBe(true);
});

test('painting past the map edge is clipped', () => {
  const doc = createMap({ width: 10, height: 10 });
  const mask = emptyMask(doc);
  expect(brushCells(doc, { x: -0.5, y: 3 }, 2)!.x).toBe(0);
  expect(() => stamp(doc, mask, { x: -0.5, y: 3 }, 2, 1)).not.toThrow();
  expect(maskAt(doc, mask, { x: -0.2, y: 3 })).toBe(false);
  expect(maskAt(doc, mask, { x: 0.2, y: 3 })).toBe(true);
  expect(brushCells(doc, { x: -5, y: -5 }, 2)).toBeNull();
  expect(() => stamp(doc, mask, { x: -5, y: -5 }, 2, 1)).not.toThrow();
});

test('readCells and writeCells round-trip a rect', () => {
  const doc = createMap({ width: 10, height: 10 });
  const mask = emptyMask(doc);
  stamp(doc, mask, { x: 5, y: 5 }, 3, 1);
  const r = { x: 30, y: 32, w: 20, h: 12 };
  const data = readCells(doc, mask, r);
  expect(data.length).toBe(240);
  const other = emptyMask(doc);
  writeCells(doc, other, r, data);
  expect(readCells(doc, other, r)).toEqual(data);
  writeCells(doc, other, r, new Uint8Array(240));
  expect(isEmpty(other)).toBe(true);
});

test('maskBounds and isEmpty', () => {
  const doc = createMap({ width: 10, height: 10 });
  const mask = emptyMask(doc);
  expect(isEmpty(mask)).toBe(true);
  expect(maskBounds(doc, mask)).toBeNull();
  writeCells(doc, mask, { x: 3, y: 4, w: 2, h: 1 }, new Uint8Array([1, 1]));
  writeCells(doc, mask, { x: 10, y: 9, w: 1, h: 1 }, new Uint8Array([1]));
  expect(isEmpty(mask)).toBe(false);
  expect(maskBounds(doc, mask)).toEqual({ x: 3, y: 4, w: 8, h: 6 });
});
