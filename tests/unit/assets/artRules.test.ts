import { expect, test } from 'vitest';
import { artVersions, artWords, castsShadow, describeArt, isPackArt, liesUnder, outlineOf } from '../../../src/assets/artRules';
import { starterVersions } from '../../../src/assets/starterArt';
import { piece } from './packPiece';

test('built-in art keeps its rules', () => {
  expect(starterVersions('starter:crate')).toBeGreaterThan(1);
  expect(artVersions('starter:crate')).toBe(starterVersions('starter:crate'));
  expect([liesUnder('starter:large-rug'), liesUnder('starter:crate')]).toEqual([true, false]);
  expect([castsShadow('starter:crate'), castsShadow('starter:cobweb'), castsShadow('user:abc')]).toEqual([true, false, false]);
  expect([isPackArt('starter:crate'), isPackArt('user:abc'), isPackArt('pack:test:x')]).toEqual([false, false, true]);
});

test('a pack picture has the rules it came with', () => {
  const outline = [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]];
  describeArt(piece('tree', { words: ['oak'], outline }), 3);
  describeArt(piece('circle', { flat: true, under: true }), 1);
  describeArt(piece('lawn', { category: 'ground' }), 1);
  expect([artVersions('pack:test:tree'), castsShadow('pack:test:tree'), liesUnder('pack:test:tree')]).toEqual([3, true, false]);
  expect([artWords('pack:test:tree'), outlineOf('pack:test:tree')]).toEqual([['oak'], outline]);
  expect([castsShadow('pack:test:circle'), liesUnder('pack:test:circle')]).toEqual([false, true]);
  expect(castsShadow('pack:test:lawn')).toBe(false);
});

test('a pack picture nobody knows has none', () => {
  expect([artVersions('pack:test:gone'), castsShadow('pack:test:gone'), liesUnder('pack:test:gone')]).toEqual([0, false, false]);
  expect([artWords('pack:test:gone'), outlineOf('pack:test:gone')]).toEqual([[], undefined]);
});

test('rules told again replace the older ones', () => {
  describeArt(piece('again', { flat: true }), 1);
  describeArt(piece('again'), 2);
  expect([castsShadow('pack:test:again'), artVersions('pack:test:again')]).toEqual([true, 2]);
});
