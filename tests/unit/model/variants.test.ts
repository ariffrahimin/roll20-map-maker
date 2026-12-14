import { expect, test } from 'vitest';
import { hashString, versionOf } from '../../../src/model/variants';

test('objects without a variant show a stable automatic version', () => {
  expect(versionOf('starter:tree', 'obj-1')).toBe(versionOf('starter:tree', 'obj-1'));
  const seen = new Set<number>();
  for (let i = 0; i < 100; i++) {
    const v = versionOf('starter:tree', `o${i}`);
    expect(Number.isInteger(v) && v >= 0 && v < 3).toBe(true);
    seen.add(v);
  }
  expect([...seen].sort()).toEqual([0, 1, 2]);
  expect(hashString('abc')).toBe(hashString('abc'));
});

test('a bad variant falls back to the automatic version', () => {
  const auto = versionOf('starter:tree', 'o7');
  for (const bad of ['2', -1, 1.5, 99, null, undefined, NaN, {}]) expect(versionOf('starter:tree', 'o7', bad)).toBe(auto);
});

test('a stored variant wins', () => {
  for (const v of [0, 1, 2]) expect(versionOf('starter:tree', 'o7', v)).toBe(v);
  expect(versionOf('starter:crate', 'o7', 1)).toBe(1);
});

test('single-version and imported assets are version 0', () => {
  expect(versionOf('starter:chest', 'o7')).toBe(0);
  expect(versionOf('starter:chest', 'o7', 1)).toBe(0);
  expect(versionOf('user:abc', 'o7')).toBe(0);
  expect(versionOf('user:abc', 'o7', 2)).toBe(0);
});
