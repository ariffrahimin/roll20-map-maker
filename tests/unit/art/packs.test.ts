import { describe, expect, it } from 'vitest';
import { PACKS } from '../../../tools/art/packs';
import { HAUNTED_VALLEY_GROUPS } from '../../../tools/art/packs/hauntedValley';
import { PIECES, buildPrompt } from '../../../tools/art/pieces';
import { allJobs } from '../../../tools/art/plan';
import { PRIVATE_PIECES } from '../../../tools/packs/sources';
import { ADVENTURE_NAMES } from './adventureNames';

const ALL = { ...PACKS, ...PRIVATE_PIECES };

describe.each(Object.entries(ALL))('art pack %s', (id, pieces) => {
  it('has an id that is safe in a file name and an address', () => {
    expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it('names every piece once, and none like a starter piece or one of another pack', () => {
    const names = pieces.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    const others = [PIECES, ...Object.entries(ALL).filter(([other]) => other !== id).map(([, p]) => p)].flat();
    expect(names.filter((n) => others.some((p) => p.name === n))).toEqual([]);
  });

  it('names nothing from published adventures', () => {
    const words = JSON.stringify([id, allJobs(pieces).map((j) => [j.piece.name, buildPrompt(j.piece, j.version)])]);
    expect(words).not.toMatch(ADVENTURE_NAMES);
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
