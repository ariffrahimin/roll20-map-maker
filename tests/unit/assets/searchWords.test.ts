import { expect, test } from 'vitest';
import { piecesWithWords, searchWords } from '../../../src/assets/searchWords';
import { STARTER_PROPS, STARTER_TEXTURES } from '../../../src/assets/starterArt';

test('every piece with other words is a built-in one, and has none of them twice', () => {
  const known = new Set([...STARTER_TEXTURES, ...Object.keys(STARTER_PROPS)].map((k) => `starter:${k}`));
  expect(piecesWithWords().filter((id) => !known.has(id))).toEqual([]);
  for (const id of piecesWithWords()) {
    const words = searchWords(id);
    expect(words.length, id).toBeGreaterThan(0);
    expect(new Set(words).size, id).toBe(words.length);
    for (const w of words) expect(w, id).toMatch(/^[a-z]+$/);
  }
});

test('only a few built-in pieces are found by their own name alone, and added pictures have no words', () => {
  const without = [...STARTER_TEXTURES, ...Object.keys(STARTER_PROPS)].filter((k) => !searchWords(`starter:${k}`).length).sort();
  expect(without).toEqual(['bar-counter', 'barn', 'door-frame', 'long-table', 'round-table', 'table']);
  expect(searchWords('user:abc')).toEqual([]);
});
