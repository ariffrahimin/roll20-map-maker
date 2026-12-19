import { describe, expect, it } from 'vitest';
import { chooseSlotFor, filterAssets } from '../../../src/ui/libraryFilter';

const items = [
  { name: 'Table', group: 'Starter' },
  { name: 'Chair', group: 'Starter' },
  { name: 'Tavern sign', group: 'My art' },
];

describe('filterAssets', () => {
  it('keeps names containing the query, ignoring case', () => {
    expect(filterAssets(items, 'tab', null).map((i) => i.name)).toEqual(['Table']);
    expect(filterAssets(items, 'TAV', null).map((i) => i.name)).toEqual(['Tavern sign']);
  });
  it('keeps only the chosen group', () => {
    expect(filterAssets(items, '', 'My art').map((i) => i.name)).toEqual(['Tavern sign']);
    expect(filterAssets(items, 'ta', 'Starter').map((i) => i.name)).toEqual(['Table']);
  });
  it('an empty or blank query with no group keeps everything', () => {
    expect(filterAssets(items, '', null)).toEqual(items);
    expect(filterAssets(items, '   ', null)).toEqual(items);
  });
});

describe('chooseSlotFor', () => {
  const empty = () => Array<string | null>(8).fill(null);
  it('takes the first free slot for a texture not on the map', () => {
    const s = empty();
    s[0] = 'starter:grass';
    expect(chooseSlotFor(s, 'starter:dirt')).toEqual({ slot: 1 });
  });
  it('reuses the slot already holding the texture', () => {
    const s = empty();
    s[0] = 'starter:grass';
    s[1] = 'starter:dirt';
    expect(chooseSlotFor(s, 'starter:dirt')).toEqual({ slot: 1 });
  });
  it('a gap in the middle is used before later free slots', () => {
    const s = empty();
    s[0] = 'starter:grass';
    s[2] = 'starter:sand';
    expect(chooseSlotFor(s, 'starter:dirt')).toEqual({ slot: 1 });
  });
  it('says full when all 8 hold other textures', () => {
    const s = Array.from({ length: 8 }, (_, i) => `t:${i}`);
    expect(chooseSlotFor(s, 'starter:dirt')).toEqual({ full: true });
    expect(chooseSlotFor(s, 't:5')).toEqual({ slot: 5 });
  });
});
