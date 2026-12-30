import { describe, expect, test } from 'vitest';
import { floorOrder, floorShift, insertLevel, newFloorName, readFloor, setOpenFloor, shortFloorName, tidyFloors } from '../../../src/model/floors';
import { History } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import type { FloorOf } from '../../../src/model/types';

const at = (id: string, level: number, building = 'b', open?: true) => ({ id, floor: { building, level, ...(open && { open }) } as FloorOf });
const levels = (maps: { id: string; floor?: FloorOf }[]) => Object.fromEntries([...tidyFloors(maps)].map(([id, f]) => [id, f?.level]));

describe('readFloor', () => {
  test('takes a whole floor, and nothing it does not know', () => {
    expect(readFloor({ building: 'b', level: 1, open: true })).toEqual({ building: 'b', level: 1, open: true });
    expect(readFloor({ building: 'b', level: -2, open: 1, more: 3 })).toEqual({ building: 'b', level: -2 });
  });
  test.each([null, 7, 'b', [], {}, { building: 'b' }, { building: 'b', level: 1.5 }, { building: 'b', level: '1' }, { building: 'b', level: 1e9 }, { building: 'b', level: NaN }, { building: '', level: 1 }, { building: 4, level: 1 }, { building: 'x'.repeat(65), level: 1 }])('%j is none', (raw) => {
    expect(readFloor(raw)).toBeUndefined();
  });
});

describe('tidyFloors', () => {
  test('closes up around the ground floor', () => {
    expect(levels([at('up', 2), at('ground', 0), at('down', -3)])).toEqual({ up: 1, ground: 0, down: -1 });
  });
  test('without a ground floor the next one above it is, else the highest cellar', () => {
    expect(levels([at('a', 3), at('b', 2)])).toEqual({ a: 1, b: 0 });
    expect(levels([at('a', 2), at('b', -1)])).toEqual({ a: 0, b: -1 });
    expect(levels([at('a', -1), at('b', -2)])).toEqual({ a: 0, b: -1 });
  });
  test('two of one level stand one above the other', () => {
    expect(levels([at('top', 2), at('one', 1), at('two', 1), at('ground', 0)])).toEqual({ top: 3, one: 2, two: 1, ground: 0 });
    expect(levels([at('one', 0), at('two', 0)])).toEqual({ one: 1, two: 0 });
    expect(levels([at('ground', 0), at('one', -1), at('two', -1)])).toEqual({ ground: 0, one: -1, two: -2 });
  });
  test('a building of one map ends, and each building is for itself', () => {
    expect(tidyFloors([at('a', 1, 'x', true), { id: 'n' }, at('b', 0, 'y'), at('c', 1, 'y', true)])).toEqual(new Map([['a', undefined], ['n', undefined], ['b', { building: 'y', level: 0 }], ['c', { building: 'y', level: 1, open: true }]]));
  });
});

test('floorOrder puts a building where its first map is, highest first', () => {
  expect(floorOrder([{ id: 'n' }, at('g', 0), at('x', 0, 'c'), { id: 'm' }, at('u', 1), at('d', -1), at('y', 1, 'c')])).toEqual(['n', 'u', 'g', 'd', 'y', 'x', 'm']);
});

test('insertLevel makes room directly above or below', () => {
  const after = (level: number, way: 'above' | 'below') => {
    const r = insertLevel(level, way);
    return [r.level, [2, 1, 0, -1, -2].map((l) => r.moved(l))];
  };
  expect(after(0, 'above')).toEqual([1, [3, 2, 0, -1, -2]]);
  expect(after(0, 'below')).toEqual([-1, [2, 1, 0, -2, -3]]);
  expect(after(-1, 'above')).toEqual([-1, [2, 1, 0, -2, -3]]);
  expect(after(1, 'below')).toEqual([1, [3, 2, 0, -1, -2]]);
  expect(after(1, 'above')).toEqual([2, [3, 1, 0, -1, -2]]);
  expect(after(-1, 'below')).toEqual([-2, [2, 1, 0, -1, -3]]);
});

describe('names', () => {
  const inn = 'The Crossing Inn';
  test('of new floors', () => {
    const made = (level: number, taken: string[] = []) => newFloorName(inn, level, taken).slice(inn.length);
    expect([1, 2, 3, 4, 9].map((l) => made(l))).toEqual([', upper floor', ', second upper floor', ', third upper floor', ', upper floor 4', ', upper floor 9']);
    expect([-1, -2, -3, -4].map((l) => made(l))).toEqual([', cellar', ', lower cellar', ', lower cellar 2', ', lower cellar 3']);
    expect(made(1, [`${inn}, upper floor`])).toBe(', second upper floor');
    expect(made(-1, [`${inn}, Cellar`, `${inn}, lower cellar`])).toBe(', lower cellar 2');
  });
  test('as the Floors list shows them', () => {
    const all = [`${inn}, upper floor`, inn, `${inn}, cellar`];
    const short = (name: string, level: number, names = all) => shortFloorName(name, level, names.filter((n) => n !== name));
    expect(short(all[0], 1)).toBe('Upper floor');
    expect(short(inn, 0)).toBe('Ground floor');
    expect(short(all[2], -1)).toBe('Cellar');
    expect(short('Attic', 1, ['Attic', inn])).toBe('Attic');
    const renamed = [all[0], 'Tavern', all[2]];
    expect(renamed.map((n, i) => short(n, 1 - i, renamed))).toEqual(['Upper floor', 'Tavern', 'Cellar']);
  });
});

test('floorShift leads from a place on one floor to the same on another', () => {
  expect(floorShift({}, { origin: { x: 3, y: -2 } })).toEqual({ x: 3, y: -2 });
  expect(floorShift({ origin: { x: 3, y: -2 } }, {})).toEqual({ x: -3, y: 2 });
});

test('what lies around a floor is a step for Undo', () => {
  const doc = createMap({}), h = new History(doc);
  h.apply(setOpenFloor(true));
  expect('floor' in doc).toBe(false);
  doc.floor = { building: 'b', level: 1, open: true };
  h.apply(setOpenFloor(false));
  expect(doc.floor).toEqual({ building: 'b', level: 1 });
  // Another floor came between meanwhile.
  doc.floor = { ...doc.floor, level: 2 };
  h.undo();
  expect(doc.floor).toEqual({ building: 'b', level: 2, open: true });
  h.redo();
  expect(doc.floor).toEqual({ building: 'b', level: 2 });
});
