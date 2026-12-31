import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import { distToSegment } from '../../../src/model/geometry';
import { createMap } from '../../../src/model/mapDoc';
import { CELLS_PER_SQUARE, emptyMask, stamp } from '../../../src/model/scatterMask';
import { hash01, placeArea, type ScatterInstance } from '../../../src/model/scatterPlace';
import { starterVersions } from '../../../src/assets/starterArt';
import { DEFAULT_SETTINGS, PRESETS } from '../../../src/model/scatterPresets';
import { defaultPathSettings } from '../../../src/model/pathStyles';
import type { MapDoc, MapPath, ScatterArea, Vec2 } from '../../../src/model/types';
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

test('the dungeon presets, and every preset uses art that exists', () => {
  expect(PRESETS.rubble).toEqual([{ asset: 'starter:rubble', more: true }, { asset: 'starter:bones', more: false }, { asset: 'starter:rock', more: false }]);
  expect(PRESETS.cave).toEqual([{ asset: 'starter:mushrooms', more: true }, { asset: 'starter:stalagmites', more: false }, { asset: 'starter:crystals', more: false }]);
  for (const picks of Object.values(PRESETS)) for (const p of picks) expect(starterVersions(p.asset), p.asset).toBeGreaterThan(0);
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

/** A single brush-2 stamp at (10, 10). */
function dotMask(doc: MapDoc): Uint8Array {
  const m = emptyMask(doc);
  stamp(doc, m, { x: 10, y: 10 }, 2, 1);
  return m;
}

/** A 3-square brush-2 stroke along y = 10, stamped every 0.5 squares as the Scatter tool does. */
function stripMask(doc: MapDoc): Uint8Array {
  const m = emptyMask(doc);
  for (let x = 8.5; x <= 11.5; x += 0.5) stamp(doc, m, { x, y: 10 }, 2, 1);
  return m;
}

test('a small new patch always shows a prop', () => {
  const doc = map20();
  const dot = dotMask(doc), strip = stripMask(doc);
  const emptyDot: number[] = [], emptyStrip: number[] = [];
  for (let seed = 1; seed <= 300; seed++) {
    if (!placeArea(doc, makeArea(doc, { mask: dot, seed }), lib).length) emptyDot.push(seed);
    if (!placeArea(doc, makeArea(doc, { mask: strip, seed }), lib).length) emptyStrip.push(seed);
  }
  expect(emptyDot).toEqual([]);
  expect(emptyStrip).toEqual([]);
});

/** The edge factor placement uses: share of 8 ring points (radius 1 square) inside the mask. */
function ringShare(doc: MapDoc, mask: Uint8Array, x: number, y: number): number {
  const cols = doc.width * CELLS_PER_SQUARE;
  let n = 0;
  for (let k = 0; k < 8; k++) {
    const px = x + Math.cos((k * Math.PI) / 4), py = y + Math.sin((k * Math.PI) / 4);
    if (px >= 0 && py >= 0 && px < doc.width && py < doc.height && mask[Math.floor(py * CELLS_PER_SQUARE) * cols + Math.floor(px * CELLS_PER_SQUARE)] === 1) n++;
  }
  return n / 8;
}

/** True when a prop passes the normal rule: density hash under density x edge factor. */
const showsNormally = (doc: MapDoc, area: ScatterArea, p: ScatterInstance) => {
  const [i, j] = p.key.split(',').map(Number);
  return hash01(area.seed, i, j, 7) < area.density * (0.2 + 0.8 * ringShare(doc, area.mask, p.pos.x, p.pos.y));
};

/** A short wall across `p`: it blocks a prop centred there and little else. */
const wallAt = (p: { x: number; y: number }, id: string) => ({ id, points: [{ x: p.x - 0.05, y: p.y }, { x: p.x + 0.05, y: p.y }], kinds: ['wall' as const] });

test('the fallback adds nothing when props show normally', () => {
  const doc = map20();
  const mask = rectMask(doc, 4, 4, 12, 10);
  for (const seed of [1, 2, 3]) {
    const area = makeArea(doc, { mask, seed });
    const xs = placeArea(doc, area, lib);
    expect(xs.length).toBeGreaterThan(1);
    expect(new Set(xs.map((p) => p.key)).size).toBe(xs.length);
    for (const p of xs) expect(showsNormally(doc, area, p), p.key).toBe(true);
    // The rect is interior, so a full mask at density 1 shows every stacking survivor in it.
    expectSubset(xs, placeArea(doc, makeArea(doc, { seed, density: 1 }), lib));
  }
});

test('walls only hide the fallback prop', () => {
  const doc = map20();
  // A sparse dot whose only prop is the fallback (it doesn't pass the normal rule).
  const seed = Array.from({ length: 50 }, (_, k) => k + 1).find((seed) => {
    const a = makeArea(doc, { mask: dotMask(doc), seed, density: 0.05 });
    const xs = placeArea(doc, a, lib);
    return xs.length === 1 && !showsNormally(doc, a, xs[0]);
  })!;
  expect(seed).toBeDefined();
  const area = makeArea(doc, { mask: dotMask(doc), seed, density: 0.05 });
  const [lone] = placeArea(doc, area, lib);
  // A wall over it hides it; no other prop takes its place.
  doc.walls.push(wallAt(lone.pos, 'w'));
  expect(placeArea(doc, area, lib)).toEqual([]);
  doc.walls = [];
  expect(placeArea(doc, area, lib)).toEqual([lone]);
  // Walls every 0.25 squares across the dot: still nothing.
  for (let y = 8.5; y <= 11.5; y += 0.25) doc.walls.push({ id: `w${y}`, points: [{ x: 8, y }, { x: 12, y }], kinds: ['wall'] });
  expect(placeArea(doc, area, lib)).toEqual([]);
});

test('an area whose props are all behind walls shows nothing', () => {
  const doc = map20();
  const area = makeArea(doc, { mask: rectMask(doc, 4, 4, 8, 8), seed: 1 });
  const xs = placeArea(doc, area, lib);
  expect(xs.length).toBeGreaterThan(0);
  xs.forEach((p, k) => doc.walls.push(wallAt(p.pos, `w${k}`)));
  expect(placeArea(doc, area, lib)).toEqual([]);
});

test('the fallback is deterministic', () => {
  const doc = map20();
  for (let seed = 1; seed <= 20; seed++) {
    const area = makeArea(doc, { mask: dotMask(doc), seed });
    const a = placeArea(doc, area, lib);
    expect(a.length).toBeGreaterThan(0);
    expect(placeArea(doc, { ...area, mask: area.mask.slice() }, lib)).toEqual(a);
  }
});

const pathOf = (id: string, points: Vec2[], width = 2): MapPath => ({ id, points, ...defaultPathSettings(), width });

test('props whose centre is on a path are hidden', () => {
  const doc = map20();
  const area = makeArea(doc, { density: 1 });
  const without = placeArea(doc, area, lib);
  doc.paths = [pathOf('p', [{ x: 0, y: 10 }, { x: 20, y: 10 }], 2)];
  const withPath = placeArea(doc, area, lib);
  expect(withPath.length).toBeGreaterThan(0);
  expect(withPath.length).toBeLessThan(without.length);
  for (const p of withPath) expect(Math.abs(p.pos.y - 10), p.key).toBeGreaterThan(1);
  // Props away from the path are untouched.
  const far = (xs: ScatterInstance[]) => xs.filter((p) => Math.abs(p.pos.y - 10) > 1);
  expect(withPath).toEqual(far(without));
  expect(without.some((p) => Math.abs(p.pos.y - 10) <= 1)).toBe(true);
});

test('a path only hides props', () => {
  const doc = map20();
  const area = makeArea(doc, { density: 0.6 });
  const without = placeArea(doc, area, lib);
  doc.paths = [pathOf('p', [{ x: 2, y: 3 }, { x: 9, y: 12 }, { x: 18, y: 8 }], 3)];
  const withPath = placeArea(doc, area, lib);
  expect(withPath.length).toBeLessThan(without.length);
  expectSubset(withPath, without);
});

test('the fallback is chosen before paths and only hidden by them', () => {
  const doc = map20();
  const area = makeArea(doc, { mask: dotMask(doc), seed: 3 });
  const [lone] = placeArea(doc, area, lib);
  expect(lone).toBeDefined();
  doc.paths = [pathOf('p', [{ x: 0, y: 10 }, { x: 20, y: 10 }], 8)];
  expect(placeArea(doc, area, lib)).toEqual([]);
  doc.paths = [];
  expect(placeArea(doc, area, lib)).toEqual([lone]);
});

test('spots counted from elsewhere are those of a map whose first corner is there', () => {
  const doc = map20(), corner = map20(), mask = rectMask(doc, 4, 4, 16, 16);
  corner.origin = { x: 3, y: -2 };
  const there = placeArea(corner, makeArea(corner, { mask }), lib);
  expect(placeArea(doc, makeArea(doc, { mask, at: { x: 3, y: -2 } }), lib)).toEqual(there);
  expect(placeArea(corner, makeArea(corner, { mask, at: { x: -3, y: 2 } }), lib)).toEqual(placeArea(doc, makeArea(doc, { mask }), lib));
  // Also between squares.
  const half = placeArea(doc, makeArea(doc, { mask, at: { x: 0.5, y: 0 } }), lib);
  expect(half.length).toBeGreaterThan(5);
  expect(half).not.toEqual(placeArea(doc, makeArea(doc, { mask }), lib));
});
