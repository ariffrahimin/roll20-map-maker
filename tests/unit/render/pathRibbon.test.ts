import { expect, test } from 'vitest';
import { distToSegment } from '../../../src/model/geometry';
import type { Vec2 } from '../../../src/model/types';
import { buildRibbon, lineBounds, pathShape, ribbonLine, type Ribbon } from '../../../src/render/pathRibbon';

/** Distance from p to a polyline (or a point). */
function distToLine(p: Vec2, line: Vec2[]): number {
  if (line.length === 1) return Math.hypot(p.x - line[0].x, p.y - line[0].y);
  let d = Infinity;
  for (let i = 0; i + 1 < line.length; i++) d = Math.min(d, distToSegment(p, line[i], line[i + 1]));
  return d;
}

/**
 * What the coverage pass computes at p: the smallest interpolated distance over the triangles that
 * contain p (MAX blending keeps the largest "inside" value), or Infinity when no triangle does.
 */
function drawnDistance(r: Ribbon, p: Vec2): number {
  let best = Infinity;
  const P = r.positions, L = r.locals;
  for (let t = 0; t < r.indices.length; t += 3) {
    const [a, b, c] = [r.indices[t], r.indices[t + 1], r.indices[t + 2]];
    const ax = P[a * 2], ay = P[a * 2 + 1], bx = P[b * 2], by = P[b * 2 + 1], cx = P[c * 2], cy = P[c * 2 + 1];
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(det) < 1e-12) continue;
    const wa = ((by - cy) * (p.x - cx) + (cx - bx) * (p.y - cy)) / det;
    const wb = ((cy - ay) * (p.x - cx) + (ax - cx) * (p.y - cy)) / det;
    const wc = 1 - wa - wb;
    if (wa < -1e-9 || wb < -1e-9 || wc < -1e-9) continue;
    const lx = wa * L[a * 2] + wb * L[b * 2] + wc * L[c * 2];
    const ly = wa * L[a * 2 + 1] + wb * L[b * 2 + 1] + wc * L[c * 2 + 1];
    best = Math.min(best, Math.hypot(lx, ly));
  }
  return best;
}

/** Deterministic pseudo-random numbers in [0, 1). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const shape = pathShape({ width: 2, edges: 0.5, bank: false });

const cases: [string, Vec2[]][] = [
  ['a straight road', [{ x: 2, y: 5 }, { x: 10, y: 5 }]],
  ['a winding road', [{ x: 1, y: 1 }, { x: 4, y: 6 }, { x: 7, y: 2 }, { x: 9, y: 8 }]],
  ['a hairpin', [{ x: 2, y: 2 }, { x: 8, y: 2 }, { x: 2, y: 2.5 }]],
  ['repeated and near-repeated points', [{ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 5.001, y: 5 }, { x: 10, y: 5 }, { x: 10, y: 5 }]],
  ['a single spot', [{ x: 3, y: 3 }, { x: 3, y: 3 }]],
];

for (const [name, points] of cases) {
  test(`${name}: every spot near the line gets its true distance to it`, () => {
    const line = ribbonLine(points);
    const r = buildRibbon(line, shape);
    const b = lineBounds(line, shape.reach);
    const rand = rng(7);
    let checked = 0;
    for (let i = 0; i < 4000; i++) {
      const p = { x: b.x0 + rand() * (b.x1 - b.x0), y: b.y0 + rand() * (b.y1 - b.y0) };
      const d = distToLine(p, line);
      if (d > shape.extent) continue;
      checked++;
      // Neighbouring pieces overlap by 0.002 squares, where the distance may be that much short.
      expect(Math.abs(drawnDistance(r, p) - d), `at ${p.x},${p.y}`).toBeLessThan(2.1e-3);
    }
    expect(checked).toBeGreaterThan(200);
  });

  test(`${name}: no vertex is far from the line and none is NaN (no spikes)`, () => {
    const line = ribbonLine(points);
    const r = buildRibbon(line, shape);
    for (let i = 0; i < r.positions.length; i += 2) {
      const p = { x: r.positions[i], y: r.positions[i + 1] };
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      // A kite's far corner is reach / cos(22.5 degrees) from its centre.
      expect(distToLine(p, line)).toBeLessThanOrEqual(shape.reach / Math.cos(Math.PI / 8) + 1e-5);
    }
    for (const v of r.locals) expect(Number.isFinite(v)).toBe(true);
  });
}

test('the shape follows the look: ragged by edges x width / 4, soft min(0.2, width / 4), bank min(0.35, width / 4)', () => {
  expect(pathShape({ width: 3, edges: 0.5, bank: true })).toMatchObject({ halfWidth: 1.5, ragged: 0.375, soft: 0.2, bank: 0.35 });
  expect(pathShape({ width: 0.5, edges: 1, bank: true })).toMatchObject({ halfWidth: 0.25, ragged: 0.125, soft: 0.125, bank: 0.125 });
  expect(pathShape({ width: 2, edges: 0, bank: false })).toMatchObject({ ragged: 0, bank: 0 });
});

test('a ribbon has few triangles beyond its segments (no overdraw from per-point discs)', () => {
  const pts = Array.from({ length: 50 }, (_, i) => ({ x: i * 2, y: 10 + 3 * Math.sin(i) }));
  const line = ribbonLine(pts);
  const r = buildRibbon(line, pathShape({ width: 2, edges: 0.5, bank: false }));
  // Two per segment, plus small fans at bends and both ends.
  expect(r.indices.length / 3).toBeLessThanOrEqual((line.length - 1) * 2 + (line.length - 2) * 2 + 16);
});

/** How deep p lies inside the triangle it is deepest in (0 on an edge, negative outside all). */
function depthInside(r: Ribbon, p: Vec2): number {
  let best = -Infinity;
  const at = (i: number): Vec2 => ({ x: r.positions[i * 2], y: r.positions[i * 2 + 1] });
  for (let t = 0; t < r.indices.length; t += 3) {
    const v = [at(r.indices[t]), at(r.indices[t + 1]), at(r.indices[t + 2])];
    const turn = Math.sign((v[1].x - v[0].x) * (v[2].y - v[0].y) - (v[1].y - v[0].y) * (v[2].x - v[0].x));
    let d = Infinity;
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3];
      d = Math.min(d, (turn * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x))) / Math.hypot(b.x - a.x, b.y - a.y));
    }
    best = Math.max(best, d);
  }
  return best;
}

// Edges that only touch, with a corner of one in the middle of the other, let single pixels of the ground through.
for (const [name, points] of cases.slice(0, 4)) {
  test(`${name}: neighbouring pieces overlap, so no pixel falls between them`, () => {
    const line = ribbonLine(points);
    const r = buildRibbon(line, shape);
    for (let i = 0; i < line.length; i++) {
      for (const [a, b] of [[line[i - 1], line[i]], [line[i], line[i + 1]]]) {
        if (!a || !b) continue;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
        for (const f of [-0.9, -0.5, -0.1, 0.1, 0.5, 0.9]) {
          const p = { x: line[i].x + n.x * f * shape.reach, y: line[i].y + n.y * f * shape.reach };
          expect(depthInside(r, p), `at point ${i}, ${f} across`).toBeGreaterThan(5e-4);
        }
      }
    }
  });
}
