import { describe, expect, test } from 'vitest';
import { History } from '../../../src/model/history';
import { setRoofMaterial } from '../../../src/model/commands';
import { createMap } from '../../../src/model/mapDoc';
import { roofAt, roofGroupById, roofGroups, ROOF_MATERIALS, ROOF_LABELS, roofCode, roofMaterial } from '../../../src/model/roofs';
import { planRoomChange } from '../../../src/model/rooms';
import { rectSquares } from '../../../src/model/squares';
import type { MapDoc } from '../../../src/model/types';
import type { RoofMaterial } from '../../../src/model/roofs';

const box = (x0: number, y0: number, x1: number, y1: number) => rectSquares({ x: x0, y: y0 }, { x: x1, y: y1 });

function apply(doc: MapDoc, squares: ReturnType<typeof box>, mode: 'add' | 'erase', roof: RoofMaterial | null = null) {
  doc.rooms = planRoomChange(doc, squares, mode, roof).next;
}

describe('roof materials', () => {
  test('materials, labels and codes', () => {
    expect(ROOF_MATERIALS).toEqual(['thatch', 'slate', 'wood', 'flat']);
    expect(ROOF_LABELS).toEqual({ thatch: 'Thatch', slate: 'Slate', wood: 'Wood shingles', flat: 'Flat stone' });
    expect(ROOF_MATERIALS.map(roofCode)).toEqual([1, 2, 3, 4]);
    expect(roofCode(null)).toBe(0);
    expect([0, 1, 4, 5].map(roofMaterial)).toEqual([null, 'thatch', 'flat', null]);
  });

  test('making a room with a roof records it on every square', () => {
    const d = createMap({ width: 10, height: 10 });
    apply(d, box(2, 3, 4, 4), 'add', 'slate');
    const roofs = d.rooms!.roofs!;
    for (let i = 0; i < 100; i++) {
      const x = i % 10, y = Math.floor(i / 10);
      expect(roofs[i]).toBe(x >= 2 && x <= 4 && y >= 3 && y <= 4 ? 2 : 0);
    }
  });

  test('a room with no roof leaves no roofs data', () => {
    const d = createMap({ width: 10, height: 10 });
    apply(d, box(2, 3, 4, 4), 'add');
    expect(d.rooms!.roofs).toBeUndefined();
  });

  test('None over a roofed room clears those squares', () => {
    const d = createMap({ width: 10, height: 10 });
    apply(d, box(2, 2, 5, 5), 'add', 'thatch');
    apply(d, box(2, 2, 3, 5), 'add', null);
    expect(d.rooms!.roofs![2 * 10 + 2]).toBe(0);
    expect(d.rooms!.roofs![2 * 10 + 4]).toBe(1);
    apply(d, box(4, 2, 5, 5), 'add', null);
    expect(d.rooms!.roofs).toBeUndefined();
  });

  test('erasing clears roofs', () => {
    const d = createMap({ width: 10, height: 10 });
    apply(d, box(2, 2, 5, 5), 'add', 'wood');
    apply(d, box(2, 2, 2, 5), 'erase');
    expect(d.rooms!.roofs![2 * 10 + 2]).toBe(0);
    expect(d.rooms!.roofs![2 * 10 + 3]).toBe(3);
    apply(d, box(3, 2, 5, 5), 'erase');
    expect(d.rooms!.roofs).toBeUndefined();
  });

  test('touching squares of one material make one group, different materials two', () => {
    const d = createMap({ width: 12, height: 10 });
    apply(d, box(0, 0, 1, 1), 'add', 'thatch');
    apply(d, box(2, 0, 3, 1), 'add', 'slate');
    expect(roofGroups(d).map((g) => [g.material, g.squares.length])).toEqual([['thatch', 4], ['slate', 4]]);
    const e = createMap({ width: 12, height: 10 });
    apply(e, box(0, 5, 1, 6), 'add', 'thatch');
    apply(e, box(2, 5, 3, 5), 'add', null);
    apply(e, box(4, 5, 5, 6), 'add', 'thatch');
    const groups = roofGroups(e);
    expect(groups.map((g) => g.id)).toEqual(['roof:60', 'roof:64']);
    expect(roofGroupById(e, 'roof:64')!.squares).toEqual([64, 65, 76, 77]);
    expect(roofGroupById(e, 'roof:61')).toBeNull();
  });

  test('roofAt covers the overhang', () => {
    const d = createMap({ width: 10, height: 10 });
    apply(d, box(2, 2, 3, 3), 'add', 'slate');
    expect(roofAt(d, { x: 1.8, y: 2.5 })?.id).toBe('roof:22');
    expect(roofAt(d, { x: 1.7, y: 2.5 })).toBeNull();
    expect(roofAt(d, { x: 4.2, y: 4.2 })?.id).toBe('roof:22');
    expect(roofAt(d, { x: 3, y: 3 })?.material).toBe('slate');
  });

  test('setRoofMaterial changes the whole group and undoes', () => {
    const d = createMap({ width: 10, height: 10 });
    apply(d, box(2, 2, 4, 3), 'add', 'thatch');
    const history = new History(d);
    expect(setRoofMaterial(d, 'roof:99', 'slate')).toBeNull();
    const c = setRoofMaterial(d, 'roof:22', 'slate')!;
    expect(c.label).toBe('Change roof');
    history.apply(c);
    expect(roofGroups(d).map((g) => [g.material, g.squares.length])).toEqual([['slate', 6]]);
    const r = setRoofMaterial(d, 'roof:22', null)!;
    expect(r.label).toBe('Remove roof');
    history.apply(r);
    expect(roofGroups(d)).toEqual([]);
    expect(d.rooms!.ids[2 * 10 + 2]).not.toBe(0);
    history.undo();
    history.undo();
    expect(roofGroups(d).map((g) => g.material)).toEqual(['thatch']);
  });
});
