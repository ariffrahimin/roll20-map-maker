import { expect, test } from 'vitest';
import { DEFAULT_WALL_LOOK, WALL_STYLE_LABELS, WALL_THICKNESS_LABELS, lookOf, wallWidth } from '../../../src/model/wallLook';

test('a wall with no look is plain and standard', () => {
  expect(lookOf({})).toEqual({ style: 'plain', thickness: 'standard' });
  expect(lookOf({ style: 'wood' })).toEqual({ style: 'wood', thickness: 'standard' });
});

test('new walls default to standard masonry', () => {
  expect(DEFAULT_WALL_LOOK).toEqual({ style: 'masonry', thickness: 'standard' });
});

test('widths per style and thickness', () => {
  expect([wallWidth({ style: 'plain', thickness: 'thin' }), wallWidth({ style: 'plain', thickness: 'standard' }), wallWidth({ style: 'plain', thickness: 'thick' })]).toEqual([0.12, 0.24, 0.44]);
  for (const style of ['masonry', 'rough', 'wood'] as const) {
    expect([wallWidth({ style, thickness: 'thin' }), wallWidth({ style, thickness: 'standard' }), wallWidth({ style, thickness: 'thick' })]).toEqual([0.16, 0.32, 0.55]);
  }
});

test('labels', () => {
  expect(WALL_STYLE_LABELS).toEqual({ plain: 'Plain', masonry: 'Masonry', rough: 'Rough stone', wood: 'Wood', battlement: 'Battlements' });
  expect(WALL_THICKNESS_LABELS).toEqual({ thin: 'Thin', standard: 'Standard', thick: 'Thick' });
});

test('battlements are a textured style with textured widths', () => {
  expect(WALL_STYLE_LABELS.battlement).toBe('Battlements');
  expect([wallWidth({ style: 'battlement', thickness: 'thin' }), wallWidth({ style: 'battlement', thickness: 'standard' }), wallWidth({ style: 'battlement', thickness: 'thick' })]).toEqual([0.16, 0.32, 0.55]);
  expect(lookOf({ style: 'battlement' })).toEqual({ style: 'battlement', thickness: 'standard' });
});

test('a style or thickness not known here, as from a newer version, is drawn plain and standard', () => {
  const odd = (style: unknown, thickness: unknown) => lookOf({ style, thickness } as Parameters<typeof lookOf>[0]);
  expect(odd('brick', 'huge')).toEqual({ style: 'plain', thickness: 'standard' });
  expect(odd('toString', 'constructor')).toEqual({ style: 'plain', thickness: 'standard' });
  expect(odd(null, 5)).toEqual({ style: 'plain', thickness: 'standard' });
  expect(odd('wood', 'huge')).toEqual({ style: 'wood', thickness: 'standard' });
});
