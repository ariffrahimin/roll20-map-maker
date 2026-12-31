import { Sprite, Texture } from 'pixi.js';
import { beforeAll, expect, test } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import { createMap } from '../../../src/model/mapDoc';
import { putOrigin } from '../../../src/model/origin';
import { CELLS_PER_SQUARE, emptyMask } from '../../../src/model/scatterMask';
import { drawZ, fieldBuilds } from '../../../src/model/scatterPlace';
import { PRESETS } from '../../../src/model/scatterPresets';
import type { ScatterArea } from '../../../src/model/types';
import type { Platform } from '../../../src/platform/types';
import { ScatterLayer, stripOf } from '../../../src/render/scatterLayer';

let lib: AssetLibrary;
beforeAll(async () => {
  lib = new AssetLibrary({} as Platform, async () => null);
  await lib.loadStarter();
});

const textures = { peek: () => Texture.EMPTY, get: async () => Texture.EMPTY, missing: Texture.EMPTY, peekShadow: () => null } as never;

test('re-placing many areas after a wall change rebuilds no stacking field', () => {
  const doc = createMap({ width: 100, height: 100 });
  const cols = doc.width * CELLS_PER_SQUARE;
  // Ten small patches with distinct seeds: ten distinct fields, more than a small shared cache holds.
  doc.scatter = Array.from({ length: 10 }, (_, k): ScatterArea => {
    const mask = emptyMask(doc);
    for (let cy = 0; cy < 4 * CELLS_PER_SQUARE; cy++) {
      for (let cx = 0; cx < 4 * CELLS_PER_SQUARE; cx++) mask[(cy + 8 * k * CELLS_PER_SQUARE) * cols + cx + 8 * k * CELLS_PER_SQUARE] = 1;
    }
    return { id: `a${k}`, preset: 'forest', picks: [...PRESETS.forest], density: 0.6, sizeMin: 0.8, sizeMax: 1.2, seed: 1000 + k, mask };
  });
  const layer = new ScatterLayer(lib, textures);
  layer.sync(doc);
  for (let k = 0; k < 10; k++) expect(layer.instancesOf(`a${k}`).length, `a${k}`).toBeGreaterThan(0);

  const built = fieldBuilds();
  doc.walls.push({ id: 'w1', points: [{ x: 50, y: 0 }, { x: 50, y: 100 }], kinds: ['wall'] });
  const t0 = performance.now();
  layer.sync(doc);
  const ms = performance.now() - t0;
  doc.walls.pop(); // undo
  layer.sync(doc);
  console.log(`re-placing 10 areas after a wall change: ${ms.toFixed(1)} ms`);
  expect(fieldBuilds()).toBe(built);
  layer.destroy();
});

test('a strip holds whole rows, also left of and above the first corner', () => {
  // `+ 0`: strips are found in a Map, where -0 is 0.
  const strip = (key: string) => stripOf(drawZ(key)) + 0;
  for (const row of [-49, -48, -1, 0, 47, 48, 96]) {
    expect(strip(`-1,${row}`), `row ${row}`).toBe(strip(`0,${row}`));
    expect(strip(`-200,${row}`), `row ${row}`).toBe(strip(`200,${row}`));
  }
  expect(strip('0,48')).toBe(strip('0,47') + 1);
  expect(strip('0,0')).toBe(strip('0,-1') + 1);
  expect(strip('0,0')).toBe(strip('0,47'));
});

test('shadows stay beneath every prop left of and above the first corner', () => {
  const doc = createMap({ width: 12, height: 10 });
  putOrigin(doc, { x: 6, y: 5 });
  doc.scatter = [{ id: 'a', preset: 'forest', picks: [...PRESETS.forest], density: 1, sizeMin: 0.8, sizeMax: 1.2, seed: 1, mask: emptyMask(doc).fill(1) }];
  const layer = new ScatterLayer(lib, textures);
  layer.sync(doc);
  const strips = layer.children[0].children;
  expect(strips.length).toBeGreaterThan(1);
  for (const strip of strips) {
    strip.sortChildren();
    expect(strip.children[0]).not.toBeInstanceOf(Sprite);
    expect(strip.children.slice(1).every((c) => c instanceof Sprite)).toBe(true);
  }
  layer.destroy();
});

test('a copied area is drawn with the drawings of the one it was copied from', () => {
  const doc = createMap({ width: 12, height: 10 }), a: ScatterArea = { id: 'a', preset: 'forest', picks: [...PRESETS.forest], density: 1, sizeMin: 0.8, sizeMax: 1.2, seed: 1, mask: emptyMask(doc).fill(1) };
  const drawn = (area: ScatterArea) => {
    const asked: string[] = [], layer = new ScatterLayer(lib, { ...(textures as object), peek: (id: string, version: number) => { asked.push(`${id} ${version}`); return Texture.EMPTY; } } as never);
    layer.sync({ ...doc, scatter: [area] });
    layer.destroy();
    return asked;
  };
  expect(drawn(a).length).toBeGreaterThan(20);
  expect(drawn({ ...a, id: 'copy', look: 'a' })).toEqual(drawn(a));
  expect(drawn({ ...a, id: 'copy' })).not.toEqual(drawn(a));
});
