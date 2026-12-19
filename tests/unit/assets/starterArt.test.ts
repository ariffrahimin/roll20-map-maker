import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { STARTER_PROPS, STARTER_TEXTURES, starterImageUrl, starterSize, starterVersions } from '../../../src/assets/starterArt';

const manifest = JSON.parse(readFileSync(new URL('../../../src/assets/starter/manifest.json', import.meta.url), 'utf8')) as {
  entries: { file: string; id: string; version: number; width: number; height: number }[];
};
// The building pieces' art is painted in a later step of the buildings plan (Task 8), which adds them here.
const ids = [...STARTER_TEXTURES, ...Object.keys(STARTER_PROPS).filter((k) => STARTER_PROPS[k].group !== 'Buildings')].map((k) => `starter:${k}`);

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
  expect(ids).toHaveLength(25);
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
  expect(images).toBe(10 + 23);
});
