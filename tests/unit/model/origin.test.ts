import { createHash } from 'node:crypto';
import { beforeAll, expect, test } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import { caveShape } from '../../../src/model/caveShape';
import { stampCave } from '../../../src/model/caves';
import { createMap } from '../../../src/model/mapDoc';
import { resizeMap } from '../../../src/model/mapSize';
import { originOf, putOrigin } from '../../../src/model/origin';
import { emptyMask } from '../../../src/model/scatterMask';
import { drawZ, placeArea, type ScatterInstance } from '../../../src/model/scatterPlace';
import { DEFAULT_SETTINGS, PRESETS } from '../../../src/model/scatterPresets';
import type { MapDoc, Vec2 } from '../../../src/model/types';
import type { Platform } from '../../../src/platform/types';
import { templateById } from '../../../src/templates/templates';
import { movedTwin } from '../../movedTwin';

let lib: AssetLibrary;
beforeAll(async () => {
  lib = new AssetLibrary({} as Platform, async () => null);
  await lib.loadStarter();
});

/** 20x16 squares, all of it wood, with a cave at least 3 squares from every edge and a wall in the wood. */
function small(seed = 1): MapDoc {
  const doc = createMap({ width: 20, height: 16 });
  const dug = emptyMask(doc);
  stampCave(doc, dug, { x: 6, y: 6 }, { x: 13.3, y: 9.7 }, 3.2, 1);
  stampCave(doc, dug, { x: 13.3, y: 9.7 }, { x: 14, y: 6 }, 2, 1);
  doc.cave = { mask: dug };
  doc.scatter = [{ id: 'wood', ...DEFAULT_SETTINGS, picks: [...PRESETS.forest], density: 1, seed, mask: emptyMask(doc).fill(1) }];
  doc.walls.push({ id: 'w', points: [{ x: 5, y: 12 }, { x: 14, y: 12 }], kinds: ['wall'] });
  return doc;
}

/** Without the last digits, which a sum of a fraction and a whole number can't keep. */
const rounded = (p: Vec2): Vec2 => ({ x: Math.round(p.x * 1e9) / 1e9, y: Math.round(p.y * 1e9) / 1e9 });
const shifted = (loops: Vec2[][], dx: number, dy: number) => loops.map((l) => l.map((p) => rounded({ x: p.x + dx, y: p.y + dy })));

test('a map has its first corner at 0, 0 until it is put elsewhere', () => {
  const doc = createMap({ width: 5, height: 5 });
  expect('origin' in doc).toBe(false);
  expect(originOf(doc)).toEqual({ x: 0, y: 0 });
  putOrigin(doc, { x: 3, y: -2 });
  expect(doc.origin).toEqual({ x: 3, y: -2 });
  putOrigin(doc, { x: 0, y: -0 });
  expect('origin' in doc).toBe(false);
});

test('a cave keeps its edge', () => {
  const doc = small();
  const edges = caveShape(doc)!.edges;
  expect(edges.flat().length).toBeGreaterThan(100);
  expect(shifted(caveShape(movedTwin(doc, 3, 2, 23, 18))!.edges, 0, 0)).toEqual(shifted(edges, 3, 2));
});

/** Without its 2 left columns and its top row. */
function cutTwin(doc: MapDoc): MapDoc {
  const twin = structuredClone(doc);
  resizeMap(twin, { width: doc.width - 2, height: doc.height - 1, keepX: 2, keepY: 2 }, () => 'new')!.do(twin);
  expect(twin.origin).toEqual({ x: -2, y: -1 });
  return twin;
}

test('a cave keeps its edge when squares are cut on the left and at the top', () => {
  const doc = small();
  expect(shifted(caveShape(cutTwin(doc))!.edges, 2, 1)).toEqual(shifted(caveShape(doc)!.edges, 0, 0));
});

test('a cave is worked out again when only the first corner moved', () => {
  const doc = small();
  const was = caveShape(doc)!.edges;
  putOrigin(doc, { x: 1, y: 0 });
  expect(caveShape(doc)!.edges).not.toEqual(was);
  putOrigin(doc, { x: 0, y: 0 });
  expect(caveShape(doc)!.edges).toEqual(was);
});

test('scatter more than 3 squares from the old edge keeps every prop', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const doc = small(seed), big = movedTwin(doc, 3, 2, 23, 18);
    const inside = (p: Vec2) => p.x > 3 && p.y > 3 && p.x < 17 && p.y < 13;
    const before = placeArea(doc, doc.scatter![0], lib).filter((i) => inside(i.pos));
    const after = placeArea(big, big.scatter![0], lib).filter((i) => inside({ x: i.pos.x - 3, y: i.pos.y - 2 }));
    expect(before.length, `seed ${seed}`).toBeGreaterThan(20);
    expect(after, `seed ${seed}`).toEqual(before.map((i) => ({ ...i, pos: { x: i.pos.x + 3, y: i.pos.y + 2 } })));
  }
});

test('scatter more than 3 squares from the cut keeps every prop', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const doc = small(seed), cut = cutTwin(doc);
    const inside = (p: Vec2) => p.x > 5 && p.y > 4 && p.x < 17 && p.y < 13;
    const before = placeArea(doc, doc.scatter![0], lib).filter((i) => inside(i.pos));
    const after = placeArea(cut, cut.scatter![0], lib).filter((i) => inside({ x: i.pos.x + 2, y: i.pos.y + 1 }));
    expect(before.length, `seed ${seed}`).toBeGreaterThan(20);
    expect(after, `seed ${seed}`).toEqual(before.map((i) => ({ ...i, pos: { x: i.pos.x - 2, y: i.pos.y - 1 } })));
  }
});

test('spots left of and above the first corner come first in the drawing order', () => {
  const doc = createMap({ width: 12, height: 10 });
  putOrigin(doc, { x: 5, y: 4 });
  const area = { id: 'a', ...DEFAULT_SETTINGS, picks: [...PRESETS.forest], density: 1, seed: 4, mask: emptyMask(doc).fill(1) };
  const props = placeArea(doc, area, lib);
  const cell = (i: ScatterInstance) => i.key.split(',').map(Number);
  expect(props.some((p) => cell(p)[0] < 0) && props.some((p) => cell(p)[1] < 0)).toBe(true);
  const drawn = [...props].sort((a, b) => drawZ(a.key) - drawZ(b.key));
  expect(drawn).toEqual([...props].sort((a, b) => cell(a)[1] - cell(b)[1] || cell(a)[0] - cell(b)[0]));
});

/** Of everything a map's scatter areas and cave work out to. */
function hashOf(doc: MapDoc): string {
  const h = createHash('sha256').update(JSON.stringify((doc.scatter ?? []).map((a) => placeArea(doc, a, lib))));
  const s = caveShape(doc);
  if (s) h.update(JSON.stringify([s.cols, s.rows, s.edges])).update(new Uint8Array(s.distance.buffer));
  return h.digest('hex');
}

test('without an origin nothing changes', () => {
  // Recorded before maps had an origin. Another value means that saved maps are drawn differently.
  expect(hashOf(templateById('alder-bridge')!.build())).toBe('cf71a759e39d6fb2dd6e461079726cde792acad75584144107930254d28a00d7');
  expect(hashOf(templateById('glimmer-cave')!.build())).toBe('77e69a52ffb93021ba9b9a4a23f8dc375cb555b7af24f98ae0da6b69fe3eddec');
});
