import { expect, test } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { originOf, putOrigin } from '../../../src/model/origin';

test('a map has its first corner at 0, 0 until it is put elsewhere', () => {
  const doc = createMap({ width: 5, height: 5 });
  expect('origin' in doc).toBe(false);
  expect(originOf(doc)).toEqual({ x: 0, y: 0 });
  putOrigin(doc, { x: 3, y: -2 });
  expect(doc.origin).toEqual({ x: 3, y: -2 });
  putOrigin(doc, { x: 0, y: -0 });
  expect('origin' in doc).toBe(false);
});
