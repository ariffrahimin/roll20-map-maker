import { describe, expect, test } from 'vitest';
import { createMap, getWeight, maskSize, setWeights } from '../../../src/model/mapDoc';
import { baseGround } from '../../../src/model/layers';

describe('createMap', () => {
  test('defaults to 30x20 with base texture filling slot 0', () => {
    const d = createMap({});
    expect([d.width, d.height]).toEqual([30, 20]);
    expect(d.name).toBe('Untitled map');
    expect(baseGround(d).slots).toHaveLength(8);
    expect(baseGround(d).slots[0]).toBe('starter:grass');
    expect(baseGround(d).slots.slice(1).every((s: string | null) => s === null)).toBe(true);
    expect(baseGround(d).weights[0].length).toBe(30 * 16 * 20 * 16 * 4);
    expect(baseGround(d).weights[1].length).toBe(30 * 16 * 20 * 16 * 4);
    expect(getWeight(d, 0, 0, 0)).toBe(255);
    expect(getWeight(d, 0, 30 * 16 - 1, 20 * 16 - 1)).toBe(255);
    expect(getWeight(d, 3, 5, 5)).toBe(0);
    expect(getWeight(d, 4, 5, 5)).toBe(0);
  });

  test('rejects sizes outside 1..100', () => {
    expect(() => createMap({ width: 0 })).toThrow(RangeError);
    expect(() => createMap({ height: 101 })).toThrow(RangeError);
    expect(() => createMap({ width: 2.5 })).toThrow(RangeError);
    expect(createMap({ width: 100, height: 100 }).width).toBe(100);
    expect(createMap({ width: 1, height: 1 }).height).toBe(1);
  });

  test('uses given name and base texture', () => {
    const d = createMap({ name: 'Crypt', baseTexture: 'starter:flagstone' });
    expect(d.name).toBe('Crypt');
    expect(baseGround(d).slots[0]).toBe('starter:flagstone');
  });

  test('starts with no objects, walls or lights', () => {
    const d = createMap({});
    expect(d.version).toBe(2);
    expect(d.objects).toEqual([]);
    expect(d.walls).toEqual([]);
    expect(d.lights).toEqual([]);
  });
});

describe('weights', () => {
  test('maskSize is 16 mask px per square', () => {
    expect(maskSize(createMap({ width: 3, height: 2 }))).toEqual({ w: 48, h: 32 });
  });

  test('setWeights writes across both splat maps', () => {
    const d = createMap({ width: 2, height: 2 });
    setWeights(d, 1, 1, [0, 0, 0, 0, 0, 255, 0, 0]);
    expect(getWeight(d, 5, 1, 1)).toBe(255);
    expect(getWeight(d, 0, 1, 1)).toBe(0);
    expect(getWeight(d, 0, 0, 1)).toBe(255);
  });
});

test('bordersOn is true for a new map and when borders is missing, false only for false', async () => {
  const { bordersOn } = await import('../../../src/model/mapDoc');
  const d = createMap({});
  expect('borders' in baseGround(d)).toBe(false);
  expect(bordersOn(d)).toBe(true);
  baseGround(d).borders = true;
  expect(bordersOn(d)).toBe(true);
  baseGround(d).borders = false;
  expect(bordersOn(d)).toBe(false);
});
