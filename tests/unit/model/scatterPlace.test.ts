import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import { distToSegment } from '../../../src/model/geometry';
import { createMap } from '../../../src/model/mapDoc';
import { CELLS_PER_SQUARE, emptyMask } from '../../../src/model/scatterMask';
import { placeArea, type ScatterInstance } from '../../../src/model/scatterPlace';
import { DEFAULT_SETTINGS, PRESETS } from '../../../src/model/scatterPresets';
import type { MapDoc, ScatterArea } from '../../../src/model/types';
import type { Platform } from '../../../src/platform/types';

let lib: AssetLibrary;

beforeAll(async () => {
  lib = new AssetLibrary({} as Platform, async () => null);
  await lib.loadStarter();
});

afterEach(() => vi.restoreAllMocks());

/** Mask with the squares x0 <= x < x1, y0 <= y < y1 painted. */
function rectMask(doc: MapDoc, x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const m = emptyMask(doc);
  const cols = doc.width * CELLS_PER_SQUARE;
  for (let cy = y0 * CELLS_PER_SQUARE; cy < y1 * CELLS_PER_SQUARE; cy++) {
    for (let cx = x0 * CELLS_PER_SQUARE; cx < x1 * CELLS_PER_SQUARE; cx++) m[cy * cols + cx] = 1;
  }
  return m;
}

function makeArea(doc: MapDoc, over: Partial<ScatterArea> = {}): ScatterArea {
  return {
    id: 'area-1', ...DEFAULT_SETTINGS, picks: [...PRESETS.forest], seed: 12345,
    mask: rectMask(doc, 0, 0, doc.width, doc.height), ...over,
  };
}

const map20 = () => createMap({ width: 20, height: 20 });
const byKey = (xs: ScatterInstance[]) => new Map(xs.map((x) => [x.key, x]));

function expectSubset(sub: ScatterInstance[], sup: ScatterInstance[]): void {
  const m = byKey(sup);
  for (const s of sub) expect(m.get(s.key), s.key).toEqual(s);
}

test('the same input gives the same props', () => {
  const spy = vi.spyOn(Math, 'random');
  const doc = map20();
  const area = makeArea(doc, { mask: rectMask(doc, 2, 3, 15, 17) });
  const a = placeArea(doc, area, lib);
  const b = placeArea(doc, area, lib);
  expect(a.length).toBeGreaterThan(0);
  expect(b).toEqual(a);
  expect(spy).not.toHaveBeenCalled();
  const keys = a.map((x) => x.key);
  expect(keys).toEqual([...keys].sort());
});

test('painting more only adds props', () => {
  const doc = map20();
  const small = placeArea(doc, makeArea(doc, { mask: rectMask(doc, 5, 5, 11, 11) }), lib);
  const big = placeArea(doc, makeArea(doc, { mask: rectMask(doc, 3, 3, 13, 13) }), lib);
  expect(small.length).toBeGreaterThan(0);
  expect(big.length).toBeGreaterThan(small.length);
  expectSubset(small, big);
});

test('density changes only add or remove props', () => {
  const doc = map20();
  const mask = rectMask(doc, 2, 2, 18, 18);
  const low = placeArea(doc, makeArea(doc, { mask, density: 0.4 }), lib);
  const high = placeArea(doc, makeArea(doc, { mask, density: 0.8 }), lib);
  expect(low.length).toBeGreaterThan(0);
  expectSubset(low, high);
  // Going back down: the new set is a subset of the old.
  const back = placeArea(doc, makeArea(doc, { mask, density: 0.4 }), lib);
  expectSubset(back, high);
  // And a very low density visibly removes props.
  const sparse = placeArea(doc, makeArea(doc, { mask, density: 0.05 }), lib);
  expect(sparse.length).toBeLessThan(low.length);
  expectSubset(sparse, low);
});

test('density scales the number of props', () => {
  const doc = map20();
  const high = placeArea(doc, makeArea(doc, { density: 1 }), lib).length;
  const low = placeArea(doc, makeArea(doc, { density: 0.3 }), lib).length;
  expect(low).toBeGreaterThan(0);
  expect(high).toBeGreaterThanOrEqual(3 * low);
});

test('the default prop list is a copy of the forest preset', () => {
  expect(DEFAULT_SETTINGS.picks).not.toBe(PRESETS.forest);
  expect(DEFAULT_SETTINGS.picks).toEqual(PRESETS.forest);
});

test('cutting only removes props', () => {
  const doc = map20();
  const full = rectMask(doc, 2, 2, 18, 18);
  const cut = full.slice();
  const cols = doc.width * CELLS_PER_SQUARE;
  // Cut a 4x6-square hole out of the middle.
  for (let cy = 7 * CELLS_PER_SQUARE; cy < 13 * CELLS_PER_SQUARE; cy++) {
    for (let cx = 8 * CELLS_PER_SQUARE; cx < 12 * CELLS_PER_SQUARE; cx++) cut[cy * cols + cx] = 0;
  }
  const before = placeArea(doc, makeArea(doc, { mask: full }), lib);
  const after = placeArea(doc, makeArea(doc, { mask: cut }), lib);
  expect(after.length).toBeLessThan(before.length);
  expectSubset(after, before);
});

test('reshuffle rearranges', () => {
  const doc = map20();
  const a = placeArea(doc, makeArea(doc, { seed: 1 }), lib).map((x) => x.key);
  const b = placeArea(doc, makeArea(doc, { seed: 2 }), lib).map((x) => x.key);
  expect(b).not.toEqual(a);
});

test("props don't stack", () => {
  const doc = map20();
  const xs = placeArea(doc, makeArea(doc, { density: 1 }), lib);
  expect(xs.length).toBeGreaterThan(0);
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const a = xs[i], b = xs[j];
      const d = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
      expect(d, `${a.key} vs ${b.key}`).toBeGreaterThanOrEqual(0.7 * (a.radius + b.radius) - 1e-9);
    }
  }
});

test('no bald patches in the interior', () => {
  const doc = map20();
  // 3x3-square windows, not 2x2: two 2x2-square trees legitimately leave a 2x2 gap between them
  // (spec: "no odd bald patches" means gaps larger than a big prop).
  const B = 3;
  for (const seed of [1, 2, 3, 4, 5]) {
    const xs = placeArea(doc, makeArea(doc, { density: 1, seed }), lib);
    for (let y0 = 2; y0 + B <= doc.height - 2; y0++) {
      for (let x0 = 2; x0 + B <= doc.width - 2; x0++) {
        const hit = xs.some((p) => p.pos.x >= x0 && p.pos.x < x0 + B && p.pos.y >= y0 && p.pos.y < y0 + B);
        expect(hit, `seed ${seed}, window at ${x0},${y0}`).toBe(true);
      }
    }
  }
});

test('edge props thin out', () => {
  const doc = map20();
  const mask = rectMask(doc, 5, 5, 15, 15);
  let edge = 0, inner = 0;
  // 40 seeds, not 10: the expected ratio is about 0.74, and seeds 1..10 alone sample 0.815.
  for (let seed = 1; seed <= 40; seed++) {
    for (const p of placeArea(doc, makeArea(doc, { mask, density: 1, seed }), lib)) {
      const d = Math.min(p.pos.x - 5, 15 - p.pos.x, p.pos.y - 5, 15 - p.pos.y);
      if (d < 1) edge++;
      else inner++;
    }
  }
  const edgeArea = 100 - 8 * 8;
  const innerArea = 8 * 8;
  expect(edge / edgeArea).toBeLessThanOrEqual(0.8 * (inner / innerArea));
});

test("props keep clear of walls, and deleting the wall brings them back", () => {
  const doc = map20();
  const area = makeArea(doc, { density: 1 });
  const noWall = placeArea(doc, area, lib);
  doc.walls.push({ id: 'w1', points: [{ x: 0, y: 10 }, { x: 20, y: 10 }], kinds: ['wall'] });
  const withWall = placeArea(doc, area, lib);
  const a = { x: 0, y: 10 }, b = { x: 20, y: 10 };
  for (const p of withWall) expect(distToSegment(p.pos, a, b), p.key).toBeGreaterThanOrEqual(p.radius);
  const away = noWall.filter((p) => distToSegment(p.pos, a, b) >= p.radius);
  expect(away.length).toBeLessThan(noWall.length);
  expect(withWall).toEqual(away);
  doc.walls = [];
  expect(placeArea(doc, area, lib)).toEqual(noWall);
});

test('missing assets are skipped', () => {
  const doc = map20();
  const xs = placeArea(doc, makeArea(doc, {
    preset: 'custom', picks: [{ asset: 'imported:gone', more: true }, { asset: 'starter:bush', more: false }],
  }), lib);
  expect(xs.length).toBeGreaterThan(0);
  for (const x of xs) expect(x.asset).toBe('starter:bush');
});

test('an empty prop list places nothing', () => {
  const doc = map20();
  expect(placeArea(doc, makeArea(doc, { preset: 'custom', picks: [] }), lib)).toEqual([]);
  expect(placeArea(doc, makeArea(doc, { preset: 'custom', picks: [{ asset: 'imported:gone', more: false }] }), lib)).toEqual([]);
  expect(placeArea(doc, makeArea(doc, { mask: emptyMask(doc) }), lib)).toEqual([]);
});

test('no prop centre lies outside the map', () => {
  const doc = createMap({ width: 7, height: 5 });
  const xs = placeArea(doc, makeArea(doc, { density: 1 }), lib);
  expect(xs.length).toBeGreaterThan(0);
  for (const x of xs) {
    expect(x.pos.x).toBeGreaterThanOrEqual(0);
    expect(x.pos.x).toBeLessThan(doc.width);
    expect(x.pos.y).toBeGreaterThanOrEqual(0);
    expect(x.pos.y).toBeLessThan(doc.height);
  }
});

test('a full 100x100 forest is placed in under 500 ms', () => {
  const doc = createMap({ width: 100, height: 100 });
  const area = makeArea(doc, { density: 1 });
  const t0 = performance.now();
  const xs = placeArea(doc, area, lib);
  const ms = performance.now() - t0;
  console.log(`placeArea 100x100 forest: ${xs.length} instances in ${ms.toFixed(1)} ms`);
  expect(xs.length).toBeGreaterThan(1000);
  expect(ms).toBeLessThan(500);
});
