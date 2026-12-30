import { describe, expect, test } from 'vitest';
import { beneathOf } from '../../../src/model/beneath';
import { originOf } from '../../../src/model/origin';
import { secretsMap } from '../../../src/model/secrets';
import type { MapDoc } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';
import { crate, light, name, note } from './items';

const floor = (level: number, open = false, building = 'b') => ({ building, level, ...(open && { open: true as const }) });
/** 12x10 with a roofed room of 6x4 at 2,2. */
function house(level: number, open = false, roof: 'thatch' | null = null): MapDoc {
  const { doc } = new MapBuilder(`Floor ${level}`, 12, 10, 'grass').room(2, 2, 7, 5, { floor: 'wood-planks', ...(roof && { roof }) });
  doc.floor = floor(level, open);
  return doc;
}
const roofed = (doc: MapDoc) => [...(doc.rooms?.roofs ?? [])].flatMap((c, i) => (c ? [`${i % doc.width},${Math.floor(i / doc.width)}`] : []));

describe('what lies beneath', () => {
  test('goes down as long as floors are open, each moved to the same place', () => {
    const top = house(2, true), mid = house(1, true), ground = house(0), cellar = house(-1);
    top.origin = { x: 3, y: 0 };
    mid.origin = { x: 1, y: 2 };
    const b = beneathOf(top, [top, mid, ground, cellar])!;
    expect([b.from, b.d]).toEqual([mid, { x: 2, y: -2 }]);
    expect([b.under!.from, b.under!.d]).toEqual([ground, { x: 1, y: 2 }]);
    expect(b.under!.under).toBeNull();
    expect(beneathOf(ground, [top, mid, ground, cellar])).toBeNull();
    // One in the middle that can't be read is not among them.
    expect(beneathOf(top, [top, ground, cellar])!.from).toBe(ground);
  });

  test('is nothing under the lowest floor, a map of its own, or in another building', () => {
    const low = house(0, true), other = house(-1);
    expect(beneathOf(low, [low])).toBeNull();
    other.floor = floor(-1, false, 'c');
    expect(beneathOf(low, [low, other])).toBeNull();
    expect(beneathOf(new MapBuilder('M', 9, 9, 'grass').doc, [low])).toBeNull();
  });

  test('is what players see of it, without anything written and without lights', () => {
    const top = house(1, true), ground = house(0);
    ground.layers.push({ id: 'gm', kind: 'objects', name: 'GM', gm: true });
    ground.objects.push({ ...crate('seen', 3, 3) }, { ...crate('secret', 4, 4), layer: 'gm' });
    ground.lights.push(light('l', 3, 3));
    ground.names = { items: [name('n', 3, 3)] };
    ground.notes = { items: [note('o', 3, 3)] };
    ground.walls[0].kinds = ['secret'];
    const before = structuredClone(ground), { doc } = beneathOf(top, [top, ground])!;
    expect(doc.objects.map((o) => o.id)).toEqual(['seen']);
    expect(doc.layers.some((l) => l.id === 'gm')).toBe(false);
    expect([doc.lights, doc.names, doc.notes]).toEqual([[], undefined, undefined]);
    expect(doc.walls.flatMap((w) => w.kinds)).not.toContain('secret');
    expect(ground).toEqual(before);
  });

  test('has its roofs, also when they are hidden there, but not where the floor above has rooms', () => {
    const top = house(1, true), ground = house(0, false, 'thatch'), roofs = ground.layers.find((l) => l.kind === 'roofs')!, objects = ground.layers.find((l) => l.kind === 'objects')!;
    roofs.hidden = objects.hidden = true;
    // The ground floor's first corner lies 4 squares further left: its room is 4 wider seen from above.
    ground.origin = { x: -4, y: 0 };
    const before = structuredClone(ground), { doc } = beneathOf(top, [top, ground])!;
    expect(doc.layers.find((l) => l.kind === 'roofs')!.hidden).toBeUndefined();
    expect(doc.layers.find((l) => l.kind === 'objects')!.hidden).toBe(true);
    expect(roofed(ground)).toHaveLength(24);
    // Rooms above at 2..7 are at -2..3 down there.
    expect(roofed(doc)).toEqual(roofed(ground).filter((s) => Number(s.split(',')[0]) > 3));
    expect(ground).toEqual(before);
    delete top.rooms;
    expect(beneathOf(top, [top, ground])!.doc.rooms).toBe(ground.rooms);
  });
});

test('the picture of what is secret has nothing beneath it', () => {
  const top = house(1, true);
  expect('floor' in secretsMap(top)).toBe(false);
  expect(beneathOf(secretsMap(top), [top, house(0)])).toBeNull();
  expect(originOf(secretsMap(top))).toEqual({ x: 0, y: 0 });
});
