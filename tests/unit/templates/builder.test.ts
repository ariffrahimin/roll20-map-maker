import { describe, expect, it } from 'vitest';
import { MapBuilder } from '../../../src/templates/builder';
import { roofGroups } from '../../../src/model/roofs';
import { baseGround } from '../../../src/model/layers';
import { getWeight } from '../../../src/model/mapDoc';
import { segmentsOf } from '../../../src/model/geometry';
import { maskAt } from '../../../src/model/scatterMask';
import { playersMap } from '../../../src/model/secrets';
import { NEW_NAME, namesOf, notesOf } from '../../../src/model/texts';
import { MASK_PX_PER_SQUARE } from '../../../src/model/types';

const centre = (s: number) => s * MASK_PX_PER_SQUARE + MASK_PX_PER_SQUARE / 2;
const roomed = () => new MapBuilder('T', 12, 10, 'grass').room(2, 2, 5, 4, { floor: 'flagstone', style: 'masonry', roof: 'slate' });

describe('MapBuilder', () => {
  it('room makes floors, walls and a roof like the Rooms tool', () => {
    const { doc } = roomed();
    expect(doc.rooms).toBeDefined();
    const groups = roofGroups(doc);
    expect(groups).toHaveLength(1);
    expect(groups[0].material).toBe('slate');
    expect(groups[0].squares).toHaveLength(12);
    expect(doc.walls.length).toBeGreaterThan(0);
    for (const w of doc.walls) {
      expect(w.room).toBe(true);
      expect(w.style).toBe('masonry');
    }
    const g = baseGround(doc);
    const slot = g.slots.indexOf('starter:flagstone');
    expect(slot).toBeGreaterThanOrEqual(0);
    expect(getWeight(doc, slot, centre(3), centre(3))).toBe(255);
    expect(getWeight(doc, slot, centre(0), centre(0))).toBe(0);
  });

  it('opening turns the wall under the point into a door', () => {
    const b = roomed().opening('door', 3.5, 5);
    const doors = b.doc.walls.flatMap(segmentsOf).filter((s) => s.kind === 'door');
    expect(doors).toHaveLength(1);
    const [d] = doors;
    expect(d.a.y).toBe(5);
    expect(d.b.y).toBe(5);
    for (const x of [d.a.x, d.b.x]) {
      expect(x).toBeGreaterThanOrEqual(3);
      expect(x).toBeLessThanOrEqual(4);
    }
    expect(() => b.opening('door', 9, 9)).toThrow();
  });

  it('two builds are identical', () => {
    const build = () =>
      roomed()
        .opening('window', 3.5, 2)
        .obj('crate', 8, 8, 15, 1, 1)
        .light(4, 4, 5)
        .scatter([['tree', true], ['bush', false]], (x, y) => x > 9 && y > 6)
        .path('dirt-road', [[0, 7], [12, 7.5]]).doc;
    expect(build()).toEqual(build());
  });

  it('scatter marks the mask where inside holds', () => {
    const { doc } = new MapBuilder('T', 12, 10, 'grass').scatter([['rock', true]], (x) => x < 1);
    const area = doc.scatter![0];
    const cols = 12 * 8;
    expect(area.mask.length).toBe(cols * 10 * 8);
    expect(area.mask[0]).toBe(1);
    expect(area.mask[5 * 8]).toBe(0);
    expect(area.picks).toEqual([{ asset: 'starter:rock', more: true }]);
  });

  it('path takes a style\'s defaults, or a custom texture and width', () => {
    const { doc } = new MapBuilder('T', 12, 10, 'sand')
      .path('river', [[0, 2], [12, 2]])
      .path('custom', [[3, 6], [8, 6]], { texture: 'grass', width: 6, edges: 1 });
    expect(doc.paths![0]).toMatchObject({ style: 'river', texture: 'starter:water', width: 3, bank: true });
    expect(doc.paths![1]).toMatchObject({ style: 'custom', texture: 'starter:grass', width: 6, edges: 1, bank: false });
  });

  it('paintSoft blends a texture in by the amount at each mask pixel', () => {
    const { doc } = new MapBuilder('T', 4, 4, 'sand').paintSoft('water', (x) => (x < 1 ? 1 : x < 2 ? 0.5 : 0));
    const g = baseGround(doc);
    const water = g.slots.indexOf('starter:water'), sand = g.slots.indexOf('starter:sand');
    const px = (sq: number) => sq * MASK_PX_PER_SQUARE + 3;
    expect(getWeight(doc, water, px(0), px(2))).toBe(255);
    expect(getWeight(doc, sand, px(0), px(2))).toBe(0);
    expect(Math.abs(getWeight(doc, water, px(1), px(2)) - 128)).toBeLessThanOrEqual(1);
    expect(getWeight(doc, water, px(1), px(2)) + getWeight(doc, sand, px(1), px(2))).toBe(255);
    expect(getWeight(doc, water, px(3), px(2))).toBe(0);
    expect(getWeight(doc, sand, px(3), px(2))).toBe(255);
  });

  it('cave digs with a floor, rock puts rock back, and a room takes the place of the cave under it', () => {
    const { doc } = new MapBuilder('T', 16, 12, 'grass').cave([[3, 6], [10, 6]], 4).rock([[5, 6]], 1.5).room(8, 4, 11, 7);
    const dug = (x: number, y: number) => maskAt(doc, doc.cave!.mask, { x, y });
    expect([dug(3, 6), dug(5, 6), dug(9, 6)]).toEqual([true, false, false]);
    expect(doc.cave!.fill).toBeUndefined();
    const g = baseGround(doc), rock = g.slots.indexOf('starter:cave-rock');
    expect(getWeight(doc, rock, 3 * MASK_PX_PER_SQUARE, 6 * MASK_PX_PER_SQUARE)).toBe(255);
    expect(new MapBuilder('T', 16, 12, 'grass').cave([[3, 6]], 4, null).doc.layers[0]).toMatchObject({ ground: { slots: ['starter:grass', null, null, null, null, null, null, null] } });
    expect(new MapBuilder('T', 16, 12, 'grass').cave([[3, 6]], 4).fillRock().doc.cave!.fill).toBe(true);
  });

  it('rooms makes one room of several rectangles, with no wall between them', () => {
    const { doc } = new MapBuilder('T', 12, 12, 'grass').rooms([[4, 1, 6, 9], [2, 4, 8, 6]], { floor: 'flagstone' });
    const length = doc.walls.flatMap(segmentsOf).reduce((n, { a, b }) => n + Math.hypot(b.x - a.x, b.y - a.y), 0);
    expect(length).toBe(2 * (9 + 7));
  });

  it('takes the art of a pack by its whole id', () => {
    const { doc } = new MapBuilder('T', 4, 4, 'pack:some-pack:moor').obj('pack:some-pack:owl', 1, 1);
    expect(baseGround(doc).slots[0]).toBe('pack:some-pack:moor');
    expect(doc.objects[0].asset).toBe('pack:some-pack:owl');
  });

  describe('what the GM knows', () => {
    const trap = () => new MapBuilder('T', 12, 10, 'grass')
      .gmOnly((b) => b.obj('pit', 3, 3).obj('chest', 4, 4)).obj('crate', 5, 5)
      .gmOnly((b) => b.scatter([['rock', true]], (x) => x > 9).path('trail', [[1, 8], [5, 8]]))
      .note(3, 3, 'The pit', 'It is deep.').note(4, 4, 'The chest', 'It is empty.')
      .label(6, 2, 'The Old Yard').label(6, 8, 'Gate', { size: 0.6, letters: 'carved' });

    it('lies on one layer that players never get', () => {
      const { doc } = trap(), secret = doc.layers.filter((l) => l.kind === 'objects' && l.gm);
      expect(secret.map((l) => l.name)).toEqual(['GM only']);
      const on = (x: { layer?: string }) => x.layer === secret[0].id;
      expect([doc.objects.map(on), doc.scatter!.map(on), doc.paths!.map(on)]).toEqual([[true, true, false], [true], [true]]);
      const seen = playersMap(doc);
      expect([seen.objects.map((o) => o.asset), seen.scatter?.length ?? 0, seen.paths?.length ?? 0, notesOf(seen)]).toEqual([['starter:crate'], 0, 0, []]);
    });

    it('notes are numbered as they come, and names are for everyone', () => {
      const { doc } = trap();
      expect(notesOf(doc).map((n) => [n.number, n.title, n.text, n.pos.x])).toEqual([[1, 'The pit', 'It is deep.', 3], [2, 'The chest', 'It is empty.', 4]]);
      expect(namesOf(playersMap(doc))).toMatchObject([{ ...NEW_NAME, text: 'The Old Yard', pos: { x: 6, y: 2 } }, { ...NEW_NAME, text: 'Gate', size: 0.6, letters: 'carved' }]);
    });

    it('is the same every time', () => expect(trap().doc).toEqual(trap().doc));
  });
});
