import { expect, test } from 'vitest';
import { tileableNoise } from '../../../src/assets/noise';

test('noise tiles on both axes', () => {
  const f = tileableNoise(1, 64, 4);
  for (const [x, y] of [[0, 0], [3.3, 7.1], [63.9, 12]]) {
    expect(f(x + 64, y)).toBeCloseTo(f(x, y), 10);
    expect(f(x, y + 64)).toBeCloseTo(f(x, y), 10);
  }
});

test('noise stays within 0..1 and varies', () => {
  const f = tileableNoise(7, 128, 3);
  const vals: number[] = [];
  for (let y = 0; y < 128; y += 3) for (let x = 0; x < 128; x += 3) vals.push(f(x, y));
  expect(Math.min(...vals)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...vals)).toBeLessThanOrEqual(1);
  expect(Math.max(...vals) - Math.min(...vals)).toBeGreaterThan(0.3);
});

test('different seeds give different noise', () => {
  expect(tileableNoise(1, 64, 2)(10.5, 10.5)).not.toBe(tileableNoise(2, 64, 2)(10.5, 10.5));
});

test('cellular noise tiles on both axes', async () => {
  const { tileableCells } = await import('../../../src/assets/noise');
  const f = tileableCells(92, 128, 5);
  for (const [x, y] of [[0, 0], [10.3, 77], [127.9, 5]]) {
    expect(f(x + 128, y)).toEqual(f(x, y));
    expect(f(x, y + 128)).toEqual(f(x, y));
  }
});
