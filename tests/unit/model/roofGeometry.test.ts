import { describe, expect, test } from 'vitest';
import { facetAt, roofEaves, roofEdges, roofHeight, roofTriangles, type RoofEdge } from '../../../src/model/roofGeometry';
import type { RoofGroup } from '../../../src/model/roofs';
import type { Vec2 } from '../../../src/model/types';

const W = 20;
/** A group from square coordinates on a 20-wide map. */
const group = (cells: [number, number][]): RoofGroup => ({
  id: 'roof:0', material: 'thatch', squares: cells.map(([x, y]) => y * W + x).sort((a, b) => a - b),
});
const rect = (x0: number, y0: number, w: number, h: number): [number, number][] => {
  const out: [number, number][] = [];
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) out.push([x, y]);
  return out;
};
const key = ([a, b]: [Vec2, Vec2]) => {
  const p = [a, b].map((q) => `${+q.x.toFixed(6)},${+q.y.toFixed(6)}`).sort();
  return `${p[0]}-${p[1]}`;
};
const lineKeys = (lines: [Vec2, Vec2][]) => lines.map(key).sort();
const L = (ax: number, ay: number, bx: number, by: number): [Vec2, Vec2] => [{ x: ax, y: ay }, { x: bx, y: by }];
const area = (t: { pts: [Vec2, Vec2, Vec2] }) => {
  const [a, b, c] = t.pts;
  return Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
};
const centroid = (t: { pts: [Vec2, Vec2, Vec2] }): Vec2 => ({ x: (t.pts[0].x + t.pts[1].x + t.pts[2].x) / 3, y: (t.pts[0].y + t.pts[1].y + t.pts[2].y) / 3 });
const perp = (e: RoofEdge, p: Vec2) => (e.a.y === e.b.y ? Math.abs(p.y - e.a.y) : Math.abs(p.x - e.a.x));

describe('roof geometry', () => {
  test('a rectangle has four slopes and a ridge', () => {
    const g = group(rect(0, 0, 4, 2));
    const edges = roofEdges(g.squares, W);
    expect(edges).toHaveLength(4);
    expect(edges[facetAt(edges, { x: 2, y: 0.4 })]).toEqual({ a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, down: 'n' });
    expect(roofHeight(edges, { x: 2, y: 1 })).toBe(1);
    const { lines } = roofTriangles(g, W);
    expect(lineKeys(lines)).toEqual(lineKeys([
      L(1, 1, 3, 1), L(-0.25, -0.25, 1, 1), L(4.25, -0.25, 3, 1), L(4.25, 2.25, 3, 1), L(-0.25, 2.25, 1, 1),
    ]));
  });

  test('a square comes to a point', () => {
    const { lines } = roofTriangles(group(rect(0, 0, 2, 2)), W);
    // The four hips meet at (1,1); opposite hips are one straight line, so they come as two diagonals.
    expect(lineKeys(lines)).toEqual(lineKeys([L(-0.25, -0.25, 2.25, 2.25), L(2.25, -0.25, -0.25, 2.25)]));
  });

  test('an L shape has a valley', () => {
    const g = group([[0, 0], [1, 0], [0, 1]]);
    const edges = roofEdges(g.squares, W);
    const { lines } = roofTriangles(g, W);
    // The valley (0.5,0.5)–(1,1) continues the corner hip from (−0.25,−0.25) and the overhang's mitre to (1.25,1.25): one line.
    expect(lineKeys(lines)).toContain(key(L(-0.25, -0.25, 1.25, 1.25)));
    expect(edges[facetAt(edges, { x: 0.9, y: 0.6 })]).toEqual({ a: { x: 1, y: 1 }, b: { x: 2, y: 1 }, down: 's' });
    expect(edges[facetAt(edges, { x: 0.6, y: 0.9 })]).toEqual({ a: { x: 1, y: 1 }, b: { x: 1, y: 2 }, down: 'e' });
  });

  test('a ring around a courtyard slopes into it', () => {
    const cells = rect(0, 0, 4, 4).filter(([x, y]) => !(x >= 1 && x <= 2 && y >= 1 && y <= 2));
    const g = group(cells);
    const edges = roofEdges(g.squares, W);
    expect(edges).toHaveLength(8);
    expect(edges[facetAt(edges, { x: 0.9, y: 2 })]).toEqual({ a: { x: 1, y: 1 }, b: { x: 1, y: 3 }, down: 'e' });
    const { triangles } = roofTriangles(g, W);
    for (const t of triangles) {
      const c = centroid(t);
      expect(c.x > 1.25 && c.x < 2.75 && c.y > 1.25 && c.y < 2.75).toBe(false);
    }
  });

  test('the overhang reaches a quarter square', () => {
    const { triangles } = roofTriangles(group(rect(3, 3, 3, 2)), W);
    expect(triangles.reduce((s, t) => s + area(t), 0)).toBeCloseTo(3.5 * 2.5, 9);
  });

  test("every facet is a plane at the roof's height", () => {
    let seed = 12345;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let n = 0; n < 40; n++) {
      // A random blob grown from (4,4), so it is one 4-connected group.
      const set = new Set<string>(['4,4']);
      const size = 3 + Math.floor(rand() * 30);
      while (set.size < size) {
        const cells = [...set].map((s) => s.split(',').map(Number));
        const [x, y] = cells[Math.floor(rand() * cells.length)];
        const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(rand() * 4)];
        if (x + dx >= 0 && x + dx < 8 && y + dy >= 0 && y + dy < 8) set.add(`${x + dx},${y + dy}`);
      }
      const g = group([...set].map((s) => s.split(',').map(Number) as [number, number]));
      const { edges, triangles, lines } = roofTriangles(g, W);
      const inside = (p: Vec2) => set.has(`${Math.floor(p.x)},${Math.floor(p.y)}`);
      for (const t of triangles) {
        const c = centroid(t);
        expect(t.edge).toBeGreaterThanOrEqual(0);
        if (inside(c)) expect(Math.abs(perp(edges[t.edge], c) - roofHeight(edges, c))).toBeLessThan(1e-9);
      }
      for (const [a, b] of lines) {
        const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
        expect(dx === 0 || dy === 0 || Math.abs(dx - dy) < 1e-9).toBe(true);
        for (const v of [a.x, a.y, b.x, b.y]) expect(Math.abs(v * 4 - Math.round(v * 4))).toBeLessThan(1e-9);
      }
    }
  });

  test('roofTriangles builds a 50x50 roof quickly', () => {
    const cells = rect(0, 0, 50, 50);
    const g: RoofGroup = { id: 'roof:0', material: 'slate', squares: cells.map(([x, y]) => y * 50 + x) };
    roofTriangles(g, 50);
    const t0 = performance.now();
    roofTriangles(g, 50);
    expect(performance.now() - t0).toBeLessThan(150);
  });
});

test('cells wholly on one slope are merged along their row', () => {
  // A 5x5 roof with overhang is 22x22 quarter-square cells, 1936 triangles before merging.
  const { triangles } = roofTriangles(group(rect(2, 2, 5, 5)), W);
  expect(triangles.length).toBeLessThan(400);
  const area = triangles.reduce((s, t) => {
    const [a, b, c] = t.pts;
    return s + Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
  }, 0);
  expect(area).toBeCloseTo(5.5 * 5.5, 9);
});

test('the eaves are the outline of the squares, further out all round: corners meet, and a courtyard gets smaller', () => {
  const eaves = (squares: [number, number][]) => roofEaves(roofEdges(squares.map(([x, y]) => y * 10 + x), 10), 0.25).map(({ p, q }) => `${p.x},${p.y} ${q.x},${q.y}`).sort();
  expect(eaves([[2, 3], [3, 3]])).toEqual(['1.75,2.75 1.75,4.25', '1.75,2.75 4.25,2.75', '1.75,4.25 4.25,4.25', '4.25,2.75 4.25,4.25']);
  // An L: the inner corner stays with both its eaves.
  expect(eaves([[2, 2], [2, 3], [3, 3]])).toEqual([
    '1.75,1.75 1.75,4.25', '1.75,1.75 3.25,1.75', '1.75,4.25 4.25,4.25', '3.25,1.75 3.25,2.75', '3.25,2.75 4.25,2.75', '4.25,2.75 4.25,4.25',
  ]);
  const ring: [number, number][] = [[2, 2], [3, 2], [4, 2], [2, 3], [4, 3], [2, 4], [3, 4], [4, 4]];
  expect(eaves(ring)).toEqual(expect.arrayContaining(['3.25,3.25 3.25,3.75', '3.25,3.25 3.75,3.25', '3.25,3.75 3.75,3.75', '3.75,3.25 3.75,3.75']));
  expect(eaves(ring)).toHaveLength(8);
});
