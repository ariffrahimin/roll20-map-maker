import { expect, test } from 'vitest';
import { History } from '../../../src/model/history';
import { ensureGround } from '../../../src/model/layers';
import { getWeight, setWeights } from '../../../src/model/mapDoc';
import { floorOf, roofOf, setFloor, setRoof } from '../../../src/model/roomSettings';
import { fillSquares, rectSquares, type Square } from '../../../src/model/squares';
import type { Layer, MapDoc, PaintLayer } from '../../../src/model/types';
import { house, snapshot } from './items';

const LEFT = rectSquares({ x: 2, y: 2 }, { x: 6, y: 6 }), RIGHT = rectSquares({ x: 7, y: 2 }, { x: 10, y: 6 });
const WOOD = 'starter:wood-planks', SLABS = 'starter:flagstone', GRASS = 'starter:grass', STONE = 'starter:cobblestone', DIRT = 'starter:dirt';
const layer = (doc: MapDoc, kind: Layer['kind'], patch: Partial<Layer>) => { for (const l of doc.layers) if (l.kind === kind) Object.assign(l, patch); };
const px = (s: Square) => [s.x * 16 + 8, s.y * 16 + 8] as const;

/** A paint layer over the base, painted with `asset` in `squares`. */
function upper(doc: MapDoc, asset: string, squares: Square[], id = 'upper'): PaintLayer {
  const l: PaintLayer = { id, kind: 'paint', name: `Paint ${id}` }, ground = ensureGround(doc, l);
  ground.slots[0] = asset;
  fillSquares(doc, squares, 0, ground);
  doc.layers.splice(doc.layers.findIndex((x) => x.kind !== 'paint'), 0, l);
  return l;
}
function floor(doc: MapDoc, squares: Square[], asset: string) {
  const c = setFloor(doc, squares, asset);
  if (!c || 'notice' in c) throw new Error(c ? c.notice : 'nothing');
  return c;
}

test('the floor of a room, of two that differ, and of no squares', () => {
  const doc = house();
  expect(floorOf(doc, LEFT)).toBe(WOOD);
  expect(floorOf(doc, RIGHT)).toBe(SLABS);
  expect(floorOf(doc, [...LEFT, ...RIGHT])).toBe('mixed');
  expect(floorOf(doc, [])).toBeNull();
});

test('the floor is the topmost one that shows and covers more than half', () => {
  const doc = house(), top = upper(doc, DIRT, LEFT);
  expect(floorOf(doc, LEFT)).toBe(DIRT);
  expect(floorOf(doc, [...LEFT, ...RIGHT])).toBe('mixed');
  setWeights(doc, ...px(LEFT[0]), [127, 0, 0, 0, 0, 0, 0, 0], top.ground);
  expect(floorOf(doc, LEFT)).toBe('mixed');
  setWeights(doc, ...px(LEFT[0]), [100, 28, 0, 0, 0, 0, 0, 0], top.ground);
  expect(floorOf(doc, LEFT)).toBe(DIRT);
  top.hidden = true;
  expect(floorOf(doc, LEFT)).toBe(WOOD);
});

test('a new floor fills the squares and nothing outside them, and Undo and Redo go both ways', () => {
  const doc = house(), before = snapshot(doc), history = new History(doc), c = floor(doc, LEFT, STONE);
  // Working out the step leaves the map alone.
  expect(snapshot(doc)).toEqual(before);
  expect(c).toMatchObject({ layer: 'base', rect: { mx: 32, my: 32, w: 80, h: 80 } });
  history.apply(c.command);
  const after = snapshot(doc), slot = (doc.layers[0] as PaintLayer).ground!.slots.indexOf(STONE);
  expect(floorOf(doc, LEFT)).toBe(STONE);
  for (const [x, y] of [[32, 32], [111, 32], [32, 111], [111, 111]]) expect(getWeight(doc, slot, x, y)).toBe(255);
  for (const [x, y] of [[31, 40], [112, 40], [40, 31], [40, 112]]) expect(getWeight(doc, slot, x, y)).toBe(0);
  history.undo();
  expect(snapshot(doc)).toEqual(before);
  history.redo();
  expect(snapshot(doc)).toEqual(after);
});

test('squares between two rooms that are not picked keep their floor', () => {
  const doc = house(), ends = [...rectSquares({ x: 2, y: 2 }, { x: 3, y: 3 }), ...rectSquares({ x: 9, y: 5 }, { x: 10, y: 6 })];
  floor(doc, ends, STONE).command.do(doc);
  expect(floorOf(doc, ends)).toBe(STONE);
  expect(floorOf(doc, rectSquares({ x: 4, y: 2 }, { x: 6, y: 6 }))).toBe(WOOD);
  expect(floorOf(doc, rectSquares({ x: 7, y: 2 }, { x: 8, y: 6 }))).toBe(SLABS);
});

test('a floor goes on the topmost visible layer with paint there, so it shows', () => {
  const doc = house(), top = upper(doc, DIRT, LEFT), above = upper(doc, DIRT, RIGHT, 'above'), before = snapshot(doc), base = snapshot({ ...doc, layers: [doc.layers[0]] });
  const c = floor(doc, LEFT, STONE);
  expect(c.layer).toBe('upper');
  c.command.do(doc);
  expect(floorOf(doc, LEFT)).toBe(STONE);
  expect(snapshot({ ...doc, layers: [doc.layers[0]] })).toEqual(base);
  expect(above.ground!.slots).not.toContain(STONE);
  c.command.undo(doc);
  expect(snapshot(doc)).toEqual(before);
  // A thin edge of paint counts: it would lie over a floor painted below it.
  fillSquares(doc, RIGHT, 0, above.ground);
  setWeights(doc, 32, 32, [1, 0, 0, 0, 0, 0, 0, 0], above.ground);
  expect(floor(doc, LEFT, STONE).layer).toBe('above');
  above.hidden = true;
  expect(floor(doc, LEFT, STONE).layer).toBe('upper');
  top.hidden = true;
  expect(floor(doc, LEFT, STONE).layer).toBe('base');
});

test('the same floor again is no step, and a locked or full layer says why', () => {
  const doc = house(), base = doc.layers[0] as PaintLayer;
  expect(setFloor(doc, LEFT, WOOD)).toBeNull();
  expect(setFloor(doc, [], STONE)).toBeNull();
  base.ground!.slots = base.ground!.slots.map((s, i) => s ?? `user:${i}`);
  expect(setFloor(doc, LEFT, STONE)).toEqual({ notice: 'Base ground already has 8 textures. Pick one that is on the map.' });
  expect(floor(doc, LEFT, GRASS).layer).toBe('base');
  base.locked = true;
  expect(setFloor(doc, LEFT, STONE)).toEqual({ notice: 'Base ground is locked', blocked: 'base' });
});

test('the roof of a room, of two that differ, and none', () => {
  const doc = house();
  expect(roofOf(doc, [...LEFT, ...RIGHT])).toBe('thatch');
  doc.rooms!.roofs![2 * doc.width + 7] = 0;
  expect(roofOf(doc, RIGHT)).toBe('mixed');
  delete doc.rooms!.roofs;
  expect(roofOf(doc, LEFT)).toBeNull();
  delete doc.rooms;
  expect(roofOf(doc, LEFT)).toBeNull();
});

test('a roof changes over the squares only, also to none and when Roofs is hidden; a locked one says so', () => {
  const doc = house(), before = snapshot(doc);
  for (const hidden of [undefined, true] as const) {
    if (hidden) layer(doc, 'roofs', { hidden });
    for (const roof of ['slate', null] as const) {
      const was = snapshot(doc), c = setRoof(doc, LEFT, roof);
      if (!c || 'notice' in c) throw new Error('no step');
      c.do(doc);
      expect(roofOf(doc, LEFT)).toBe(roof);
      expect(roofOf(doc, RIGHT)).toBe('thatch');
      c.undo(doc);
      expect(snapshot(doc)).toEqual(was);
    }
  }
  layer(doc, 'roofs', { hidden: undefined, locked: true });
  expect(setRoof(doc, LEFT, 'slate')).toEqual({ notice: 'Roofs is locked', blocked: 'roofs' });
  layer(doc, 'roofs', { locked: undefined });
  expect(setRoof(doc, LEFT, 'thatch')).toBeNull();
  expect(snapshot(doc)).toEqual(before);
  delete doc.rooms;
  expect(setRoof(doc, LEFT, 'slate')).toBeNull();
});
