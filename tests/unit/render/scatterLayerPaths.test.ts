import { Texture } from 'pixi.js';
import { expect, test } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import { createMap } from '../../../src/model/mapDoc';
import { defaultPathSettings } from '../../../src/model/pathStyles';
import { CELLS_PER_SQUARE, emptyMask } from '../../../src/model/scatterMask';
import { placeArea } from '../../../src/model/scatterPlace';
import { DEFAULT_SETTINGS, PRESETS } from '../../../src/model/scatterPresets';
import type { MapDoc, MapPath, ScatterArea, Vec2 } from '../../../src/model/types';
import type { Platform } from '../../../src/platform/types';
import { ScatterLayer } from '../../../src/render/scatterLayer';

const tex = { peek: () => Texture.EMPTY, get: async () => Texture.EMPTY, missing: Texture.EMPTY, peekShadow: () => null } as never;

function area(doc: MapDoc, id: string, x0: number, y0: number, x1: number, y1: number): ScatterArea {
  const mask = emptyMask(doc);
  const cols = doc.width * CELLS_PER_SQUARE;
  for (let cy = y0 * CELLS_PER_SQUARE; cy < y1 * CELLS_PER_SQUARE; cy++) for (let cx = x0 * CELLS_PER_SQUARE; cx < x1 * CELLS_PER_SQUARE; cx++) mask[cy * cols + cx] = 1;
  return { id, ...DEFAULT_SETTINGS, density: 1, picks: [...PRESETS.forest], seed: 7, mask };
}
const path = (id: string, points: Vec2[], width = 2): MapPath => ({ id, points, ...defaultPathSettings(), width });

async function setup() {
  const lib = new AssetLibrary({} as Platform, async () => null);
  await lib.loadStarter();
  const doc = createMap({ width: 80, height: 20 });
  doc.scatter = [area(doc, 'left', 0, 0, 20, 20), area(doc, 'right', 60, 0, 80, 20)];
  const layer = new ScatterLayer(lib, tex);
  return { lib, doc, layer };
}

test('a path change re-places only nearby areas', async () => {
  const { doc, layer } = await setup();
  layer.sync(doc);
  const base = layer.placements();
  expect(base).toBe(2);
  doc.paths = [path('p', [{ x: 5, y: 10 }, { x: 15, y: 10 }])];
  layer.sync(doc);
  expect(layer.placements()).toBe(base + 1);
  // Untouched paths and areas cost nothing.
  layer.sync(doc);
  expect(layer.placements()).toBe(base + 1);
  // Editing the path replaces it with a new object: still only the left area.
  doc.paths = [path('p', [{ x: 5, y: 12 }, { x: 15, y: 12 }])];
  layer.sync(doc);
  expect(layer.placements()).toBe(base + 2);
  layer.destroy();
});

test('moving a path away brings its props back', async () => {
  const { lib, doc, layer } = await setup();
  const clear = placeArea(doc, doc.scatter![0], lib);
  doc.paths = [path('p', [{ x: 0, y: 10 }, { x: 20, y: 10 }], 4)];
  layer.sync(doc);
  expect(layer.instancesOf('left').length).toBeLessThan(clear.length);
  doc.paths = [path('p', [{ x: 40, y: 10 }, { x: 50, y: 10 }], 4)];
  layer.sync(doc);
  expect(layer.instancesOf('left')).toEqual(clear);
  layer.destroy();
});

test('path edits re-check only props near the path, and match a fresh placement', async () => {
  const { lib, doc, layer } = await setup();
  layer.sync(doc);
  const full = layer.fullPlacements();
  const clear = placeArea(doc, doc.scatter![0], lib);
  const edits: MapPath[][] = [
    [path('p', [{ x: 5, y: 10 }, { x: 15, y: 10 }])],
    [path('p', [{ x: 5, y: 12 }, { x: 18, y: 3 }], 3)],
    // A second path, running off the map and across both areas.
    [path('p', [{ x: 5, y: 12 }, { x: 18, y: 3 }], 3), path('q', [{ x: -5, y: 2 }, { x: 85, y: 19 }], 1)],
    [path('q', [{ x: -5, y: 2 }, { x: 85, y: 19 }], 1)],
    [path('q', [{ x: 62, y: 2 }, { x: 79, y: 19 }, { x: 70, y: 5 }], 5)],
    [],
  ];
  let hid = false;
  for (const ps of edits) {
    if (ps.length) doc.paths = ps;
    else delete doc.paths;
    layer.sync(doc);
    for (const a of doc.scatter!) expect(layer.instancesOf(a.id), `${a.id} after ${ps.map((p) => p.id)}`).toEqual(placeArea(doc, a, lib));
    hid ||= layer.instancesOf('left').length < clear.length;
  }
  expect(hid, 'the paths hid some props').toBe(true);
  expect(layer.fullPlacements(), 'path edits never place an area again').toBe(full);
  // Walls still place again.
  doc.walls.push({ id: 'w', points: [{ x: 2, y: 2 }, { x: 10, y: 2 }], kinds: ['wall'] });
  doc.paths = [path('p', [{ x: 5, y: 10 }, { x: 15, y: 10 }])];
  layer.sync(doc);
  expect(layer.fullPlacements()).toBeGreaterThan(full);
  for (const a of doc.scatter!) expect(layer.instancesOf(a.id)).toEqual(placeArea(doc, a, lib));
  layer.destroy();
});
