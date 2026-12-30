import { describe, expect, it, test } from 'vitest';
import { describeArt } from '../../../src/assets/artRules';
import { piece } from '../assets/packPiece';
import { AssetLibrary } from '../../../src/assets/library';
import type { AssetMeta } from '../../../src/assets/types';
import { paintSlots } from '../../../src/model/floorSlot';
import { baseGround } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import { chooseSlotFor, filterAssets, groupLabel, hintFor, matches, matchesRoom, shownName, sizeText } from '../../../src/ui/libraryFilter';
import type { Platform } from '../../../src/platform/types';

const items = [
  { id: 'starter:table', name: 'Table', group: 'Starter' },
  { id: 'starter:chair', name: 'Chair', group: 'Starter' },
  { id: 'user:1', name: 'Tavern sign', group: 'My art' },
];
const library = async () => {
  const l = new AssetLibrary({} as Platform, async () => null);
  await l.loadStarter();
  return l;
};
const added = (name: string, width = 256, height = 256): AssetMeta => ({ id: 'user:x', name, category: 'object', group: '', pxPerSquare: 256, width, height });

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
  it('finds built-in pieces by other words, by group, and by every word typed', async () => {
    const l = await library(), find = (q: string, tab: 'object' | 'ground' = 'object') => filterAssets(l.list(tab), q, null).map((m) => m.id.slice(8)).sort();
    const fire = ['brazier', 'campfire', 'forge', 'hearth', 'stove', 'torch-stand'];
    expect(find('fire')).toEqual(fire);
    expect(find('FIRE ')).toEqual(fire);
    expect(find('stone bridge')).toEqual(['stone-bridge']);
    expect(find('furniture')).toEqual(l.list('object').filter((m) => m.group === 'Furniture').map((m) => m.id.slice(8)).sort());
    expect(find('basics')).toEqual(['barrel', 'crate', 'door-frame', 'statue', 'torch-stand']);
    for (const q of ['(', '.', '\\', '[a', '*']) expect(find(q), q).toEqual([]);
    expect(find('wood-pl', 'ground')).toEqual(['wood-planks']);
    // Only the start of another word counts, and every word has to be found.
    expect(find('ire')).toEqual(['campfire']);
    expect(find('fire zzz')).toEqual([]);
    expect(find('door')).toEqual(['door-frame', 'trapdoor']);
  });
});

describe('what the Library shows', () => {
  it('names groups and pictures for the GM', () => {
    expect(['Starter', '', 'My art'].map(groupLabel)).toEqual(['Basics', 'Imported', 'My art']);
    expect(['Oak.png', 'Oak.JPG', 'a.b.jpeg', 'x.webp', 'Mr. Tree', '.png', 'png'].map((n) => shownName(added(n)))).toEqual(['Oak', 'Oak', 'a.b', 'x', 'Mr. Tree', '.png', 'png']);
    expect(shownName({ id: 'starter:house', name: 'House' })).toBe('House');
    expect(matches(added('Oak.png'), 'png')).toBe(false);
    expect(['art', 'my', 'rt'].map((q) => matches({ ...added('Oak.png'), group: 'My art/Trees' }, q))).toEqual([true, true, false]);
  });
  it('gives sizes in squares', async () => {
    const l = await library();
    expect(sizeText(l.get('starter:house')!)).toBe('6 × 8');
    expect(sizeText(added('a', 300, 200))).toBe('1.2 × 0.8');
    expect(sizeText(added('a', 4, 2560))).toBe('0.1 × 10');
  });
  it('points to the tool for things that are not pictures', () => {
    expect(hintFor('window')?.go).toEqual({ tool: 'wall', kind: 'window' });
    expect(hintFor(' Oak DOORS')?.go).toEqual({ tool: 'wall', kind: 'door' });
    for (const q of ['secret', 'secret door', 'hidden door', 'Door, secret']) expect(hintFor(q), q).toMatchObject({ text: 'Doors, windows and openings are in the Walls tool.', go: { tool: 'wall', kind: 'secret' } });
    expect(hintFor('roof')?.go).toEqual({ tool: 'room', shape: 'box' });
    for (const q of ['floor', 'floors']) expect(hintFor(q), q).toMatchObject({ go: { tool: 'room', shape: 'box' }, floors: true });
    for (const q of ['upstairs', 'cellar', 'basement', 'attic']) expect([hintFor(q)?.floors, hintFor(q)?.go], q).toEqual([true, undefined]);
    for (const q of ['room', 'roof', 'hatch']) expect(hintFor(q)?.floors, q).toBeUndefined();
    expect(hintFor('cave')?.go).toEqual({ tool: 'room', shape: 'cave' });
    expect(hintFor('river')?.go).toEqual({ tool: 'path' });
    expect(hintFor('lamp')?.go).toEqual({ tool: 'light' });
    expect(hintFor('forest')?.go).toEqual({ tool: 'scatter' });
    for (const q of ['text', 'name', 'names', 'label']) expect(hintFor(q), q).toEqual(expect.objectContaining({ text: 'Names and notes are in the Text tool.', button: 'Open Text', go: { tool: 'text', kind: 'name' } }));
    for (const q of ['note', 'notes', 'number']) expect(hintFor(q)?.go, q).toEqual({ tool: 'text', kind: 'note' });
    for (const q of ['do', '', '  ', 'trapdoor', 'chair', 'doorway']) expect(hintFor(q), q).toBeNull();
  });
});

describe('matchesRoom', () => {
  const bar = { name: 'Tavern bar', words: ['inn', 'pub', 'taproom'] };
  it('goes by the name, or by the start of its other words', () => {
    for (const q of ['tav', 'BAR', 'ern', 'inn', 'pub bar', 'tap', '', ' ']) expect(matchesRoom(bar, q), q).toBe(true);
    for (const q of ['room', 'nn', 'tavern jail', 'x']) expect(matchesRoom(bar, q), q).toBe(false);
    expect(matchesRoom({ name: 'My inn' }, 'inn')).toBe(true);
    expect(matchesRoom({ name: 'Bar' }, 'inn')).toBe(false);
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

test('a pack piece is found by its name, its pack and the start of its other words', () => {
  const m = piece('organ', { name: 'Pipe organ', group: 'Haunted Valley', words: ['music', 'castle'] });
  describeArt(m, 1);
  expect(['organ', 'haunted', 'mus', 'castle organ', 'astle', 'drum'].map((q) => matches(m, q))).toEqual([true, true, true, true, false, false]);
});

test('a texture never goes where an open floor is open', () => {
  const doc = createMap({ width: 5, height: 5, baseTexture: 'starter:solid-rock' });
  expect(paintSlots(doc, baseGround(doc))).toBe(baseGround(doc).slots);
  doc.floor = { building: 'b', level: 1, open: true };
  const slots = paintSlots(doc, baseGround(doc));
  expect(chooseSlotFor(slots, 'starter:solid-rock')).toEqual({ slot: 1 });
  baseGround(doc).slots[0] = null;
  expect(chooseSlotFor(paintSlots(doc, baseGround(doc)), 'starter:dirt')).toEqual({ slot: 1 });
  expect(paintSlots(doc, { slots: [null] })).toEqual([null]);
});
