import { expect, test } from 'vitest';
import { distToSegment } from '../../../src/model/geometry';
import { buildPathIndex, pathBounds, pathIndexFor, smoothPath } from '../../../src/model/pathGeometry';
import { createMap } from '../../../src/model/mapDoc';
import { defaultPathSettings } from '../../../src/model/pathStyles';
import type { MapPath, Vec2 } from '../../../src/model/types';

const mk = (id: string, points: Vec2[], width = 2): MapPath => ({ id, points, ...defaultPathSettings(), width });
const finite = (l: Vec2[]) => l.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

test('the smooth line passes through every point', () => {
  const pts = [{ x: 0, y: 0 }, { x: 4, y: 3 }, { x: 8, y: -1 }, { x: 9, y: 6 }, { x: 15, y: 5 }];
  const s = smoothPath(pts);
  for (const p of pts) expect(Math.min(...s.map((q) => Math.hypot(q.x - p.x, q.y - p.y)))).toBeLessThan(1e-6);
  expect(s[0]).toEqual(pts[0]);
  expect(s[s.length - 1]).toEqual(pts[pts.length - 1]);
});

// Independent oracle: centripetal Catmull-Rom via the Barry-Goldman pyramid, sampled 4000 times per span.
function oracle(pts: Vec2[]): Vec2[] {
  const n = pts.length;
  const P = [{ x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y }, ...pts, { x: 2 * pts[n - 1].x - pts[n - 2].x, y: 2 * pts[n - 1].y - pts[n - 2].y }];
  const out: Vec2[] = [];
  for (let i = 1; i < n; i++) {
    const q = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const t = [0];
    for (let k = 1; k < 4; k++) t.push(t[k - 1] + Math.sqrt(Math.hypot(q[k].x - q[k - 1].x, q[k].y - q[k - 1].y)));
    const L = (a: Vec2, b: Vec2, ta: number, tb: number, u: number): Vec2 => {
      const w = (u - ta) / (tb - ta);
      return { x: a.x * (1 - w) + b.x * w, y: a.y * (1 - w) + b.y * w };
    };
    for (let j = 0; j <= 4000; j++) {
      const u = t[1] + ((t[2] - t[1]) * j) / 4000;
      const a1 = L(q[0], q[1], t[0], t[1], u), a2 = L(q[1], q[2], t[1], t[2], u), a3 = L(q[2], q[3], t[2], t[3], u);
      out.push(L(L(a1, a2, t[0], t[2], u), L(a2, a3, t[1], t[3], u), t[1], t[2], u));
    }
  }
  return out;
}

test('the smooth line stays within 0.05 of the true curve', () => {
  const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 3, y: 4 }, { x: 40, y: 2 }];
  const s = smoothPath(pts);
  let worst = 0;
  for (const p of oracle(pts)) {
    let d = Infinity;
    for (let i = 1; i < s.length; i++) d = Math.min(d, distToSegment(p, s[i - 1], s[i]));
    worst = Math.max(worst, d);
  }
  expect(worst).toBeLessThan(0.05);
});

test('two points give a straight line', () => {
  const s = smoothPath([{ x: 0, y: 0 }, { x: 5, y: 0 }]);
  expect(s.length).toBeGreaterThanOrEqual(2);
  for (const p of s) expect(p.y).toBe(0);
});

test('degenerate points give a finite centre line', () => {
  for (const pts of [
    [{ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 1 }],
    [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 3, y: 0 }],
    [{ x: 0, y: 0 }, { x: 1e-9, y: 0 }, { x: 3, y: 1 }, { x: 3, y: 1.0000001 }],
  ]) {
    const s = smoothPath(pts);
    expect(s.length).toBeGreaterThan(0);
    expect(finite(s)).toBe(true);
    const b = pathBounds(mk('d', pts));
    expect([b.x0, b.y0, b.x1, b.y1].every(Number.isFinite)).toBe(true);
    expect(() => buildPathIndex([mk('d', pts)]).onPath({ x: 1, y: 1 })).not.toThrow();
  }
});

test('pathBounds expands the smooth line by half the width', () => {
  const b = pathBounds(mk('p', [{ x: 2, y: 3 }, { x: 6, y: 3 }], 2));
  expect(b).toEqual({ x0: 1, y0: 2, x1: 7, y1: 4 });
});

test('onPath is true within half the width and false beyond', () => {
  const idx = buildPathIndex([mk('p', [{ x: 0, y: 5 }, { x: 10, y: 5 }], 2)]);
  expect(idx.onPath({ x: 5, y: 5.99 })).toBe(true);
  expect(idx.onPath({ x: 5, y: 4.01 })).toBe(true);
  expect(idx.onPath({ x: 5, y: 6.01 })).toBe(false);
  expect(idx.onPath({ x: 11.01, y: 5 })).toBe(false);
  expect(idx.onPath({ x: -3, y: -3 })).toBe(false);
});

test('hit returns the topmost path', () => {
  const a = mk('a', [{ x: 0, y: 5 }, { x: 10, y: 5 }]);
  const b = mk('b', [{ x: 0, y: 5 }, { x: 10, y: 5 }]);
  const idx = buildPathIndex([a, b]);
  expect(idx.hit({ x: 5, y: 5 }, 0)).toBe(b);
  expect(buildPathIndex([b, a]).hit({ x: 5, y: 5 }, 0)).toBe(a);
  expect(idx.hit({ x: 5, y: 9 }, 0)).toBeNull();
  const thin = mk('t', [{ x: 0, y: 5 }, { x: 10, y: 5 }], 0.25);
  expect(buildPathIndex([thin]).hit({ x: 5, y: 5.5 }, 0)).toBeNull();
  expect(buildPathIndex([thin]).hit({ x: 5, y: 5.5 }, 0.6)).toBe(thin);
});

test('pathIndexFor caches until the path references change', () => {
  const d = createMap({ width: 10, height: 10 });
  d.paths = [mk('a', [{ x: 0, y: 5 }, { x: 10, y: 5 }])];
  const i0 = pathIndexFor(d);
  expect(pathIndexFor(d)).toBe(i0);
  d.paths = [{ ...d.paths[0] }];
  expect(pathIndexFor(d)).not.toBe(i0);
  delete d.paths;
  expect(pathIndexFor(d).onPath({ x: 1, y: 1 })).toBe(false);
});

test('pathIndexFor gives a new index after a removal or a reorder', () => {
  const d = createMap({ width: 10, height: 10 });
  const a = mk('a', [{ x: 0, y: 2 }, { x: 10, y: 2 }]);
  const b = mk('b', [{ x: 0, y: 6 }, { x: 10, y: 6 }]);
  d.paths = [a, b];
  const i0 = pathIndexFor(d);
  d.paths.reverse();
  const i1 = pathIndexFor(d);
  expect(i1).not.toBe(i0);
  expect(i1.hit({ x: 5, y: 2 }, 0)).toBe(a);
  d.paths.splice(0, 1);
  const i2 = pathIndexFor(d);
  expect(i2).not.toBe(i1);
  expect(i2.onPath({ x: 5, y: 6 })).toBe(false);
  expect(i2.onPath({ x: 5, y: 2 })).toBe(true);
});

test('a held index still answers for the paths it was built from after in-place edits', () => {
  const d = createMap({ width: 10, height: 10 });
  const a = mk('a', [{ x: 0, y: 2 }, { x: 10, y: 2 }]);
  const b = mk('b', [{ x: 0, y: 6 }, { x: 10, y: 6 }]);
  const c = mk('c', [{ x: 0, y: 9 }, { x: 10, y: 9 }]);
  d.paths = [a, b, c];
  const held = pathIndexFor(d);
  d.paths.splice(0, 2); // a and b deleted in place
  d.paths.push(mk('z', [{ x: 0, y: 0 }, { x: 10, y: 0 }]));
  expect(held.hit({ x: 5, y: 2 }, 0)).toBe(a);
  expect(held.hit({ x: 5, y: 6 }, 0)).toBe(b);
  expect(held.hit({ x: 5, y: 9 }, 0)).toBe(c);
  expect(held.onPath({ x: 5, y: 0 })).toBe(false);
});

test('a query only visits nearby segments', () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const paths = Array.from({ length: 30 }, (_, i) => {
    let x = rnd() * 100, y = rnd() * 100;
    const pts: Vec2[] = [];
    for (let k = 0; k < 50; k++) {
      pts.push({ x, y });
      x = Math.min(100, Math.max(0, x + (rnd() - 0.5) * 4));
      y = Math.min(100, Math.max(0, y + (rnd() - 0.5) * 4));
    }
    return mk(`p${i}`, pts);
  });
  const idx = buildPathIndex(paths);
  const t0 = performance.now();
  let n = 0;
  for (let i = 0; i < 10000; i++) if (idx.onPath({ x: rnd() * 100, y: rnd() * 100 })) n++;
  const ms = performance.now() - t0;
  console.log(`10000 onPath queries: ${ms.toFixed(1)} ms (${n} on a path)`);
  expect(ms).toBeLessThan(50);
  expect(n).toBeGreaterThan(0);
});

test('the index agrees with a brute-force check', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const paths = Array.from({ length: 5 }, (_, i) => mk(`p${i}`, Array.from({ length: 8 }, () => ({ x: rnd() * 30, y: rnd() * 30 })), 0.5 + rnd() * 3));
  const idx = buildPathIndex(paths);
  for (let i = 0; i < 2000; i++) {
    const pos = { x: rnd() * 30, y: rnd() * 30 };
    let want = false;
    for (const p of paths) {
      const s = smoothPath(p.points);
      for (let k = 1; k < s.length; k++) if (distToSegment(pos, s[k - 1], s[k]) <= p.width / 2) want = true;
    }
    expect(idx.onPath(pos)).toBe(want);
  }
});

test('hit reaches the ragged outer edge; onPath stays at half the width', () => {
  // width 2, edges 0.5: half 1, ragged 0.25, soft 0.2 -> drawn extent 1.35.
  const idx = buildPathIndex([mk('a', [{ x: 0, y: 5 }, { x: 10, y: 5 }])].map((p) => ({ ...p, edges: 0.5 })));
  expect(idx.hit({ x: 5, y: 6.3 }, 0)?.id).toBe('a');
  expect(idx.hit({ x: 5, y: 6.4 }, 0)).toBeNull();
  expect(idx.onPath({ x: 5, y: 6.3 })).toBe(false);
});
