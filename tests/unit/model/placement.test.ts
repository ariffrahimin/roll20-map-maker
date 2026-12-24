import { describe, expect, test } from 'vitest';
import type { Box } from '../../../src/model/boxSelect';
import { moveBy, putEdge, putGrid, putObject, putOutline, putPoint, putSquare, andThen, tidyAngle, turnBox, type Placement, type TurnWay } from '../../../src/model/placement';
import type { RoomOutline } from '../../../src/model/roomClip';
import type { Edge } from '../../../src/model/rooms';
import type { WallEdge } from '../../../src/model/roomWalls';
import type { PlacedObject, Vec2 } from '../../../src/model/types';

/** mulberry32: numbers in [0, 1) from a seed. */
function random(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = random(7);
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const somePlacement = (): Placement => ({ mirror: rand() < 0.5, quarters: int(0, 3) as Placement['quarters'], d: { x: int(-9, 9), y: int(-9, 9) } });

/** All eight mirror and turn combinations, each with a step. */
const ALL: Placement[] = [false, true].flatMap((mirror) => ([0, 1, 2, 3] as const).map((quarters) => ({ mirror, quarters, d: { x: 7, y: -3 } })));

const object = (pos: Vec2, rotation: number, flipX: boolean): PlacedObject => ({ id: 'o', asset: 'starter:chair', pos, rotation, scale: 1.5, flipX, z: 0 });

/** Where the four corners of a w×h picture end up: flipped first, then turned, then set at pos. */
function corners(o: Pick<PlacedObject, 'pos' | 'rotation' | 'flipX'>, w: number, h: number): Vec2[] {
  const a = (o.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([cx, cy]) => {
    const x = (o.flipX ? -cx : cx) / 2, y = cy / 2;
    return { x: o.pos.x + x * cos - y * sin, y: o.pos.y + x * sin + y * cos };
  });
}

/** The box around the placed corners of a box. */
function placedBox(p: Placement, b: Box): Box {
  const a = putPoint(p, { x: b.x, y: b.y }), c = putPoint(p, { x: b.x + b.w, y: b.y + b.h });
  return { x: Math.min(a.x, c.x), y: Math.min(a.y, c.y), w: Math.abs(a.x - c.x), h: Math.abs(a.y - c.y) };
}

/** `ways` one after the other on a box. */
function turns(box: Box, ways: TurnWay[]): { box: Box; all: Placement } {
  let b = box, all = moveBy({ x: 0, y: 0 });
  for (const way of ways) {
    const p = turnBox(b, way);
    b = placedBox(p, b);
    all = andThen(all, p);
  }
  return { box: b, all };
}

describe('placement', () => {
  test('a point is mirrored, then turned clockwise, then moved', () => {
    const d = { x: 0, y: 0 };
    expect(putPoint({ mirror: false, quarters: 1, d }, { x: 1, y: 0 })).toEqual({ x: 0, y: 1 });
    expect(putPoint({ mirror: false, quarters: 3, d }, { x: 1, y: 0 })).toEqual({ x: 0, y: -1 });
    expect(putPoint({ mirror: true, quarters: 0, d }, { x: 1, y: 0 })).toEqual({ x: -1, y: 0 });
    expect(putPoint({ mirror: true, quarters: 1, d: { x: 10, y: 20 } }, { x: 1, y: 2 })).toEqual({ x: 8, y: 19 });
  });

  test('moveBy only moves', () => {
    const d = { x: 3, y: -2 };
    expect(moveBy(d)).toEqual({ mirror: false, quarters: 0, d });
    expect(putPoint(moveBy(d), { x: 1, y: 1 })).toEqual({ x: 4, y: -1 });
  });

  test('no result is -0', () => {
    for (const p of ALL) {
      const still = { ...p, d: { x: -0, y: -0 } };
      const q = putPoint(still, { x: 0, y: 0 });
      expect(q).toEqual({ x: 0, y: 0 });
      expect(andThen(still, still).d).toEqual({ x: 0, y: 0 });
      expect(putObject(still, object({ x: 0, y: 0 }, 0, p.mirror)).rotation).toBe(p.quarters * 90);
    }
    for (const way of ['left', 'right', 'mirror'] as const) {
      expect(turnBox({ x: 0, y: 0, w: 0, h: 0 }, way).d).toEqual({ x: 0, y: 0 });
    }
  });

  test('a square lands on the square its corners land on', () => {
    for (const p of ALL) {
      for (const s of [{ x: 0, y: 0 }, { x: 4, y: 2 }, { x: -3, y: 5 }]) {
        const c = putPoint(p, { x: s.x + 0.5, y: s.y + 0.5 });
        expect(putSquare(p, s)).toEqual({ x: c.x - 0.5, y: c.y - 0.5 });
      }
    }
  });

  test('an edge lands between its placed ends, from the smaller one, and keeps kind and look', () => {
    for (const p of ALL) {
      for (const e of [{ dir: 'h', x: 4, y: 2 }, { dir: 'v', x: -3, y: 5 }] as Edge[]) {
        const wall: WallEdge = { ...e, kind: 'door', look: { style: 'wood' } };
        const ends = (f: Edge) => [{ x: f.x, y: f.y }, f.dir === 'h' ? { x: f.x + 1, y: f.y } : { x: f.x, y: f.y + 1 }];
        const want = ends(e).map((q) => putPoint(p, q)).sort((a, b) => a.x - b.x || a.y - b.y);
        const got = putEdge(p, wall);
        expect(ends(got)).toEqual(want);
        expect([got.kind, got.look]).toEqual(['door', { style: 'wood' }]);
      }
    }
  });

  test('an object is drawn where its corners are placed', () => {
    for (const p of ALL) {
      for (const [rotation, flipX] of [[0, false], [15, false], [90, true], [345, true]] as const) {
        const o = object({ x: 2.25, y: 3.5 }, rotation, flipX);
        const got = putObject(p, o);
        expect(got.rotation).toBeGreaterThanOrEqual(0);
        expect(got.rotation).toBeLessThan(360);
        expect(got.flipX).toBe(flipX !== p.mirror);
        const want = corners(o, 2, 1).map((q) => putPoint(p, q));
        corners(got, 2, 1).forEach((q, i) => {
          expect(q.x).toBeCloseTo(want[i].x, 9);
          expect(q.y).toBeCloseTo(want[i].y, 9);
        });
      }
    }
  });

  test('four turns, two mirrors, and turns by 15 degrees give an angle and a place back exactly', () => {
    for (const rotation of [0, 22.3, 0.1, 359.999, 137.123456, 89.7, 45]) {
      const o = object({ x: 3.3, y: 0.1 }, rotation, false);
      for (const ways of [['right', 'right', 'right', 'right'], ['left', 'left', 'left', 'left'], ['mirror', 'mirror']] as TurnWay[][]) {
        let got = o, box: Box = { x: 1, y: 1, w: 4, h: 3 };
        for (const way of ways) {
          const p = turnBox(box, way);
          got = { ...got, ...putObject(p, got) };
          box = placedBox(p, box);
        }
        expect(got).toEqual(o);
      }
      let a = rotation;
      for (let i = 0; i < 24; i++) { a = tidyAngle(a + 15); expect(a).toBeLessThan(360); }
      expect(a).toBe(rotation);
      // Moving doesn't touch the angle, whatever it is.
      expect(putObject(moveBy({ x: 1, y: 0 }), object({ x: 0, y: 0 }, rotation / 7, true)).rotation).toBe(rotation / 7);
    }
  });

  test('a grid turns with its squares', () => {
    // 3 by 2: 1 2 3 / 4 5 6
    const grid = Uint8Array.of(1, 2, 3, 4, 5, 6), d = { x: 5, y: -4 };
    const put = (mirror: boolean, quarters: Placement['quarters']) => [...putGrid({ mirror, quarters, d }, grid, 3, 2)];
    expect(put(false, 0)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(put(false, 1)).toEqual([4, 1, 5, 2, 6, 3]);
    expect(put(false, 2)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(put(false, 3)).toEqual([3, 6, 2, 5, 1, 4]);
    expect(put(true, 0)).toEqual([3, 2, 1, 6, 5, 4]);
    expect(put(true, 1)).toEqual([6, 3, 5, 2, 4, 1]);
    expect([...putGrid({ mirror: false, quarters: 1, d }, Uint8Array.of(1, 2, 3), 1, 3)]).toEqual([3, 2, 1]);
  });

  test('an outline is placed point by point', () => {
    const outline: RoomOutline = { boxes: [{ x: 1, y: 2, w: 3, h: 1 }, { x: 1, y: 3, w: 1, h: 1 }], lines: [[1, 2, 4, 2], [1, 2, 1, 4]] };
    for (const p of ALL) {
      const got = putOutline(p, outline);
      expect(got.boxes).toEqual(outline.boxes.map((b) => placedBox(p, b)));
      expect(got.lines).toEqual(outline.lines.map(([x0, y0, x1, y1]) => {
        const [a, b] = [putPoint(p, { x: x0, y: y0 }), putPoint(p, { x: x1, y: y1 })].sort((m, n) => m.x - n.x || m.y - n.y);
        return [a.x, a.y, b.x, b.y];
      }));
    }
  });

  test('four turns, two mirrors, and right then left give the box back', () => {
    for (let w = 1; w <= 6; w++) {
      for (let h = 1; h <= 6; h++) {
        const box = { x: 3, y: 5, w, h };
        for (const ways of [['right', 'right', 'right', 'right'], ['left', 'left', 'left', 'left'], ['mirror', 'mirror'], ['right', 'left'], ['left', 'right']] as TurnWay[][]) {
          const got = turns(box, ways);
          expect(got.box).toEqual(box);
          expect(got.all).toEqual(moveBy({ x: 0, y: 0 }));
        }
        expect(turns(box, ['right', 'right']).all).toEqual(turns(box, ['left', 'left']).all);
      }
    }
  });

  test('a turned box has swapped sides, on whole squares about the same middle', () => {
    for (let w = 1; w <= 6; w++) {
      for (let h = 1; h <= 6; h++) {
        const box = { x: 3, y: 5, w, h };
        const at = { x: 3 + Math.trunc((w - h) / 2), y: 5 + Math.trunc((h - w) / 2) };
        for (const way of ['right', 'left'] as const) {
          const p = turnBox(box, way);
          expect(p.quarters).toBe(way === 'right' ? 1 : 3);
          const got = placedBox(p, box);
          expect(got).toEqual({ x: at.x + 0, y: at.y + 0, w: h, h: w });
          expect(Object.values(got).every(Number.isInteger)).toBe(true);
        }
        const mirrored = turnBox(box, 'mirror');
        expect(mirrored.mirror).toBe(true);
        expect(placedBox(mirrored, box)).toEqual(box);
      }
    }
  });

  test('andThen is one after the other', () => {
    for (let i = 0; i < 200; i++) {
      const a = somePlacement(), b = somePlacement(), both = andThen(a, b);
      const q = { x: int(-20, 20) / 4, y: int(-20, 20) / 4 };
      expect(putPoint(both, q)).toEqual(putPoint(b, putPoint(a, q)));
      const s = { x: int(-9, 9), y: int(-9, 9) };
      expect(putSquare(both, s)).toEqual(putSquare(b, putSquare(a, s)));
      const e: Edge = { dir: rand() < 0.5 ? 'h' : 'v', ...s };
      expect(putEdge(both, e)).toEqual(putEdge(b, putEdge(a, e)));
      const o = object(q, int(0, 23) * 15, rand() < 0.5);
      expect(putObject(both, o)).toEqual(putObject(b, { ...o, ...putObject(a, o) }));
    }
  });
});
