import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { STARTER_FLAT, STARTER_PROPS, STARTER_ROOF_TEXTURES, STARTER_RUGS, STARTER_TEXTURES, STARTER_UNDER, starterImageUrl, starterSize, starterVersions } from '../../../src/assets/starterArt';
import { DUNGEON } from '../art/dungeonSet';
import { FURNITURE, MOVED_TO_FURNITURE } from '../art/furnitureSet';
import { MOVED_TO_OUTDOORS, OUTDOORS } from '../art/outdoorSet';

const manifest = JSON.parse(readFileSync(new URL('../../../src/assets/starter/manifest.json', import.meta.url), 'utf8')) as {
  entries: { file: string; id: string; version: number; width: number; height: number }[];
};
const ids = [...STARTER_TEXTURES, ...STARTER_ROOF_TEXTURES, ...Object.keys(STARTER_PROPS)].map((k) => `starter:${k}`);

test('sizes come from the manifest and version counts from the files', () => {
  expect(starterVersions('starter:tree')).toBe(3);
  expect(starterVersions('starter:crate')).toBe(2);
  expect(starterVersions('starter:well')).toBe(1);
  const table = manifest.entries.find((e) => e.id === 'starter:table')!;
  expect(starterSize('starter:table', 0)).toEqual({ width: table.width, height: table.height });
  // The second tree is the manifest's tree entry at the second version.
  const tree2 = manifest.entries.find((e) => e.file === 'tree-2.webp')!;
  expect(starterSize('starter:tree', 1)).toEqual({ width: tree2.width, height: tree2.height });
  expect(starterSize('starter:grass', 0)).toEqual({ width: 1536, height: 1536 });

  for (const id of ['user:abc', 'starter:nope', 'starter:', 'grass']) {
    expect(starterVersions(id)).toBe(0);
    expect(starterSize(id, 0)).toBeUndefined();
    expect(starterImageUrl(id, 0)).toBeUndefined();
  }
  expect(starterSize('starter:tree', 3)).toBeUndefined();
  expect(starterSize('starter:well', -1)).toBeUndefined();
  expect(starterImageUrl('starter:crate', 2)).toBeUndefined();
  expect(starterImageUrl('starter:crate', 0.5)).toBeUndefined();
});

test('every starter id has a url for each version', () => {
  expect(ids).toHaveLength(105);
  const urls = new Set<string>();
  let images = 0;
  for (const id of ids) {
    const n = starterVersions(id);
    expect(n, id).toBeGreaterThan(0);
    for (let v = 0; v < n; v++) {
      const url = starterImageUrl(id, v);
      expect(url, `${id} #${v}`).toMatch(/\.webp($|\?)/);
      expect(starterSize(id, v), `${id} #${v}`).toBeDefined();
      urls.add(url!);
      images++;
    }
    expect(starterImageUrl(id, n)).toBeUndefined();
  }
  expect(urls.size).toBe(images);
  expect(images).toBe(12 + 4 + 23 + 9 + 30 + 25 + 22);
});

test('the dungeon props are in their own group, at the sizes they were painted for', () => {
  for (const [kind, [w, h, versions]] of Object.entries(DUNGEON)) {
    expect(STARTER_PROPS[kind], kind).toMatchObject({ w, h, group: 'Dungeon' });
    expect(starterVersions(`starter:${kind}`), kind).toBe(versions);
  }
});

test('the furniture is in its own group, with the everyday pieces that belong there', () => {
  for (const [kind, [w, h]] of Object.entries(FURNITURE)) expect(STARTER_PROPS[kind], kind).toMatchObject({ w, h, group: 'Furniture' });
  const group = Object.keys(STARTER_PROPS).filter((k) => STARTER_PROPS[k].group === 'Furniture');
  expect(group.sort()).toEqual([...Object.keys(FURNITURE), ...MOVED_TO_FURNITURE].sort());
});

test('the outdoor pieces are in their own group, with the trees and stones that belong there', () => {
  for (const [kind, [w, h]] of Object.entries(OUTDOORS)) expect(STARTER_PROPS[kind], kind).toMatchObject({ w, h, group: 'Outdoors' });
  const group = Object.keys(STARTER_PROPS).filter((k) => STARTER_PROPS[k].group === 'Outdoors');
  expect(group.sort()).toEqual([...Object.keys(OUTDOORS), ...MOVED_TO_OUTDOORS].sort());
});

test('bridges and jetties go under things like rugs do, but stand up and cast a shadow', () => {
  const decks = ['starter:wooden-bridge', 'starter:stone-bridge', 'starter:jetty'];
  expect([...STARTER_UNDER].sort()).toEqual([...STARTER_RUGS, ...decks].sort());
  for (const id of decks) expect(STARTER_FLAT.has(id), id).toBe(false);
});

test('rugs lie flat, so they cast no shadow', () => {
  expect([...STARTER_RUGS].sort()).toEqual(['starter:carpet-runner', 'starter:large-rug', 'starter:round-rug']);
  for (const id of STARTER_RUGS) expect(STARTER_FLAT.has(id), id).toBe(true);
});
