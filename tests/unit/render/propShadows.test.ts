import { castsShadow } from '../../../src/render/textures';
import { expect, test } from 'vitest';
import { blurAlpha, shadowPlacement } from '../../../src/render/propShadows';

test('the shadow offset is down-right at any rotation or flip', () => {
  for (const footprint of [{ w: 1, h: 1 }, { w: 2, h: 1 }, { w: 1, h: 2 }, { w: 2.4, h: 2.4 }]) {
    const size = Math.max(footprint.w, footprint.h);
    for (const rotation of [0, 90, 180, 270, 37]) {
      for (const flipX of [false, true]) {
        const pos = { x: 3.5, y: 7.25 };
        const p = shadowPlacement({ pos, rotation, flipX }, footprint);
        const at = `${footprint.w}x${footprint.h} at ${rotation}°${flipX ? ' flipped' : ''}`;
        expect(p.x - pos.x, at).toBeCloseTo(0.04 * size, 10);
        expect(p.y - pos.y, at).toBeCloseTo(0.05 * size, 10);
        expect(p.rotation, at).toBe(rotation);
        expect(p.flipX, at).toBe(flipX);
      }
    }
  }
});

test('blurAlpha spreads a hard edge over the radius and keeps the total', () => {
  // A 20x20 opaque square in the middle of a 40x40 image: 10 px of room all round.
  const w = 40, h = 40, r = 6;
  const a = new Uint8Array(w * h);
  for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) a[y * w + x] = 255;
  const out = blurAlpha(a, w, h, r);
  expect(out.length).toBe(w * h);
  const sum = (xs: Uint8Array) => xs.reduce((s, v) => s + v, 0);
  expect(Math.abs(sum(out) - sum(a)) / sum(a)).toBeLessThan(0.01);
  // Along the middle row: nothing beyond the radius, a smooth rise across the edge, full inside.
  const row = Array.from(out.subarray(20 * w, 21 * w));
  expect(row[10 - r - 1]).toBe(0);
  expect(row[10 - r + 1]).toBeGreaterThan(0);
  expect(row[9]).toBeGreaterThan(40);
  expect(row[9]).toBeLessThan(128);
  expect(row[10]).toBeGreaterThan(128);
  expect(row[10]).toBeLessThan(215);
  expect(row[10 + r]).toBeGreaterThanOrEqual(254);
  for (let x = 10 - r - 1; x < 10 + r; x++) expect(row[x + 1], `rises at ${x}`).toBeGreaterThanOrEqual(row[x]);
  // The same edge on the right, and the same blur up and down.
  for (let x = 0; x < w; x++) expect(row[w - 1 - x], `symmetric at ${x}`).toBe(row[x]);
  const col = Array.from({ length: h }, (_, y) => out[y * w + 20]);
  expect(col).toEqual(row);
});

test('props set into the floor cast no shadow; standing ones and buildings do', () => {
  for (const k of ['stairs-down', 'spiral-stairs', 'spiked-pit', 'pressure-plate', 'trapdoor', 'floor-grate', 'cobweb']) expect(castsShadow(`starter:${k}`), k).toBe(false);
  for (const k of ['crate', 'tree', 'house', 'pillar', 'sarcophagus', 'stairs-up', 'rubble', 'rock-column']) expect(castsShadow(`starter:${k}`), k).toBe(true);
  for (const id of ['starter:grass', 'starter:toString', 'user:abc']) expect(castsShadow(id), id).toBe(false);
});
