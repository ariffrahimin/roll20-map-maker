import { expect, test } from 'vitest';
import { shared } from '../../../src/ui/panel/fields';

const of = (x: { v: unknown }) => x.v;

test('what several things have in common', () => {
  expect(shared([{ v: 3 }], of)).toBe(3);
  expect(shared([{ v: 'a' }, { v: 'a' }], of)).toBe('a');
  expect(shared([{ v: 'a' }, { v: 'b' }], of)).toBe('mixed');
  expect(shared([{ v: 1 }, { v: 1 }, { v: 2 }], of)).toBe('mixed');
  expect(shared([{ v: undefined }, { v: undefined }], of)).toBeUndefined();
  expect(shared([{ v: undefined }, { v: 'plain' }], of)).toBe('mixed');
});

test('sums that differ only by rounding are the same number', () => {
  expect(shared([{ v: 0.1 + 0.2 }, { v: 0.3 }], of)).toBe(0.1 + 0.2);
  expect(shared([{ v: 0.3 }, { v: 0.30001 }], of)).toBe('mixed');
});
