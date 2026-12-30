import { expect, test } from 'vitest';
import { NAME_COLORS } from '../../../src/model/texts';
import { noteBox } from '../../../src/model/texts';
import { edgeOf } from '../../../src/render/letters';

test('light letters have a dark edge and dark ones a light edge', () => {
  expect(NAME_COLORS.map(edgeOf)).toEqual(['#1d140b', '#fbf3df', '#fbf3df', '#fbf3df', '#fbf3df']);
  expect(edgeOf('#ffffff')).toBe('#1d140b');
  expect(edgeOf('#000000')).toBe('#fbf3df');
  expect(['#1d140b', '#fbf3df']).toContain(edgeOf('#808080'));
});

test('the mark of a note grows wider with its digits, never higher', () => {
  const of = [1, 12, 123, 12345].map(noteBox);
  expect(new Set(of.map((b) => b.h)).size).toBe(1);
  expect(of[0].w).toBe(of[0].h);
  expect(of[2].w).toBeGreaterThan(of[1].w);
  expect(of[3].w).toBeGreaterThan(of[2].w);
});
