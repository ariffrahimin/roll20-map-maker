import { describe, expect, it } from 'vitest';
import { PACKS } from '../../../tools/art/packs';
import { HAUNTED_VALLEY_GROUPS } from '../../../tools/art/packs/hauntedValley';
import { PIECES, buildPrompt } from '../../../tools/art/pieces';
import { allJobs } from '../../../tools/art/plan';

describe.each(Object.entries(PACKS))('art pack %s', (id, pieces) => {
  it('has an id that is safe in a file name and an address', () => {
    expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it('names every piece once, and none like a starter piece', () => {
    const names = pieces.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => PIECES.some((p) => p.name === n))).toEqual([]);
  });

  it('names nothing from published adventures', () => {
    const words = JSON.stringify([id, allJobs(pieces).map((j) => [j.piece.name, buildPrompt(j.piece, j.version)])]);
    expect(words).not.toMatch(/strahd|barovia|ravenloft|vistani|zarovich|vallaki|dungeons (&|and) dragons|d&d|wizards of the coast/i);
  });
});

describe('Haunted Valley', () => {
  it('has the 100 pieces and 112 pictures of its design, by group', () => {
    expect(Object.fromEntries(Object.entries(HAUNTED_VALLEY_GROUPS).map(([g, p]) => [g, p.length]))).toEqual({
      Grounds: 9, Graveyard: 16, Castle: 22, Crypt: 14, Ritual: 8, Village: 17, Wilds: 14,
    });
    expect(allJobs(PACKS['haunted-valley'])).toHaveLength(112);
  });
});
