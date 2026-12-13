import { describe, expect, test } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { planRoomChange } from '../../../src/model/rooms';
import { rectSquares } from '../../../src/model/squares';
import type { MapDoc } from '../../../src/model/types';

const box = (x0: number, y0: number, x1: number, y1: number) => rectSquares({ x: x0, y: y0 }, { x: x1, y: y1 });

/** Applies a change to the doc, as the tool will. */
function apply(doc: MapDoc, squares: ReturnType<typeof box>, mode: 'add' | 'erase') {
  const plan = planRoomChange(doc, squares, mode);
  doc.rooms = plan.next;
  return plan;
}

describe('planRoomChange', () => {
  test('a box room on an empty map gets its outline as room edges', () => {
    const d = createMap({ width: 10, height: 10 });
    const { next, added, removed } = planRoomChange(d, box(2, 1, 4, 2), 'add');
    expect(added.length).toBe(10);
    expect(removed.length).toBe(0);
    expect(next.h[1 * 10 + 2]).toBe(1);
    expect(next.v[1 * 11 + 5]).toBe(1);
    expect(next.v[1 * 11 + 3]).toBe(0);
    const ids = box(2, 1, 4, 2).map((s) => next.ids[s.y * 10 + s.x]);
    expect(ids[0]).not.toBe(0);
    expect(new Set(ids).size).toBe(1);
  });

  test('touching rooms share one edge', () => {
    const d = createMap({ width: 10, height: 10 });
    apply(d, box(2, 2, 3, 3), 'add');
    const idA = d.rooms!.ids[2 * 10 + 2];
    const { next, added, removed } = planRoomChange(d, box(4, 2, 5, 3), 'add');
    expect(next.v[2 * 11 + 4]).toBe(1);
    expect(next.v[3 * 11 + 4]).toBe(1);
    const at4 = (e: { dir: string; x: number }) => e.dir === 'v' && e.x === 4;
    expect(added.some(at4)).toBe(false);
    expect(removed.some(at4)).toBe(false);
    expect(next.ids[2 * 10 + 4]).not.toBe(idA);
  });

  test('overlap merges locally', () => {
    const d = createMap({ width: 10, height: 10 });
    apply(d, box(1, 1, 3, 3), 'add');
    apply(d, box(4, 1, 6, 3), 'add');
    const { next, added, removed } = planRoomChange(d, box(2, 2, 5, 2), 'add');
    expect(removed).toEqual([{ dir: 'v', x: 4, y: 2 }]);
    expect(added).toEqual([]);
    expect(next.v[1 * 11 + 4]).toBe(1);
    expect(next.v[3 * 11 + 4]).toBe(1);
    const ids = new Set([...box(1, 1, 3, 3), ...box(4, 1, 6, 3), ...box(2, 2, 5, 2)].map((s) => next.ids[s.y * 10 + s.x]));
    expect(ids.size).toBe(1);
    expect([...ids][0]).not.toBe(0);
  });

  test('map edge counts as outside', () => {
    const d = createMap({ width: 10, height: 10 });
    apply(d, box(0, 0, 1, 0), 'add');
    expect(d.rooms!.h[0]).toBe(1);
    expect(d.rooms!.v[0]).toBe(1);
    const { next } = planRoomChange(d, box(0, 0, 1, 0), 'erase');
    expect(next.h.every((f) => f === 0)).toBe(true);
    expect(next.v.every((f) => f === 0)).toBe(true);
    expect(next.ids.every((i) => i === 0)).toBe(true);
  });

  test('erasing part of a room puts a wall where the room now ends', () => {
    const d = createMap({ width: 10, height: 10 });
    apply(d, box(1, 1, 4, 1), 'add');
    const { next, added } = planRoomChange(d, box(3, 1, 4, 1), 'erase');
    expect(next.v[1 * 11 + 3]).toBe(1);
    expect(added).toEqual([{ dir: 'v', x: 3, y: 1 }]);
    expect(next.h[1 * 10 + 3]).toBe(0);
    expect(next.h[2 * 10 + 4]).toBe(0);
    expect(next.v[1 * 11 + 5]).toBe(0);
    expect(next.ids[1 * 10 + 3]).toBe(0);
    expect(next.ids[1 * 10 + 2]).not.toBe(0);
  });

  test('planRoomChange does not modify the doc', () => {
    const d = createMap({ width: 10, height: 10 });
    planRoomChange(d, box(2, 2, 3, 3), 'add');
    expect(d.rooms).toBeUndefined();
  });

  test('a 100x100 room is planned in under 1000 ms', () => {
    const d = createMap({ width: 100, height: 100 });
    const sq = box(0, 0, 99, 99);
    let t = performance.now();
    apply(d, sq, 'add');
    expect(performance.now() - t).toBeLessThan(1000);
    t = performance.now();
    planRoomChange(d, sq, 'erase');
    expect(performance.now() - t).toBeLessThan(1000);
  });
});
