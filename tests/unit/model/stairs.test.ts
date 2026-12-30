import { expect, test } from 'vitest';
import { waysOf } from '../../../src/model/stairs';

test('where each piece leads', () => {
  expect(['stairs-up', 'stairs-down', 'trapdoor', 'spiral-stairs', 'crate'].map((a) => waysOf(`starter:${a}`))).toEqual([['above'], ['below'], ['below'], ['above', 'below'], []]);
  expect(waysOf('user:stairs-up')).toEqual([]);
});
