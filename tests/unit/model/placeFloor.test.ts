import { describe, expect, test } from 'vitest';
import { batch } from '../../../src/model/commands';
import { History } from '../../../src/model/history';
import { baseGround, baseLayer, ensureGround } from '../../../src/model/layers';
import { createMap, getWeight, setWeights } from '../../../src/model/mapDoc';
import { placeFloor } from '../../../src/model/placeFloor';
import { moveBy } from '../../../src/model/placement';
import { fillSquares, rectSquares, type Square } from '../../../src/model/squares';
import type { MapDoc, PaintLayer, Vec2 } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';
import { snapshot } from './items';

type Box4 = [x0: number, y0: number, x1: number, y1: number];
const box = ([x0, y0, x1, y1]: Box4) => rectSquares({ x: x0, y: y0 }, { x: x1, y: y1 });
/** A new paint layer on top of the others. */
function addPaint(doc: MapDoc, name: string): PaintLayer {
  const layer: PaintLayer = { id: name, kind: 'paint', name };
  doc.layers.splice(doc.layers.filter((l) => l.kind === 'paint').length, 0, layer);
  return layer;
}
/** Paints squares of a layer solid with a texture, taking the first free slot for a new one. */
function fill(doc: MapDoc, layer: PaintLayer, texture: string, ...boxes: Box4[]): void {
  const g = ensureGround(doc, layer), have = g.slots.indexOf(texture), slot = have < 0 ? g.slots.indexOf(null) : have;
  g.slots[slot] = texture;
  fillSquares(doc, boxes.flatMap(box), slot, g);
}
/** What a layer has at a mask pixel: weight per texture. */
function at(doc: MapDoc, layer: PaintLayer, mx: number, my: number): Record<string, number> {
  const out: Record<string, number> = {};
  layer.ground?.slots.forEach((a, k) => { const w = getWeight(doc, k, mx, my, layer.ground); if (w) out[a!] = w; });
  return out;
}
/** Every mask pixel of the squares has exactly this on the layer. */
function expectAll(doc: MapDoc, layer: PaintLayer, squares: Square[], want: Record<string, number>): void {
  for (const s of squares) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const have = at(doc, layer, s.x * 16 + x, s.y * 16 + y);
    if (JSON.stringify(have) !== JSON.stringify(want)) throw new Error(`${layer.name} at square ${s.x},${s.y}: ${JSON.stringify(have)}, not ${JSON.stringify(want)}`);
  }
}
/** Moves the floor, checks that Undo and Redo give the same maps, and leaves it moved. */
function move(doc: MapDoc, squares: Square[], d: Vec2) {
  const before = snapshot(doc), p = placeFloor(doc, squares, moveBy(d));
  if ('notice' in p) throw new Error(p.notice);
  expect(snapshot(doc)).toEqual(before);
  const h = new History(doc);
  h.apply(batch('Move', p.commands));
  const after = snapshot(doc);
  h.undo();
  expect(snapshot(doc)).toEqual(before);
  h.redo();
  expect(snapshot(doc)).toEqual(after);
  return p.ground;
}
const solid = (t: string) => ({ [t]: 255 });
const HOUSE: Box4 = [2, 2, 5, 4], FAR: Vec2 = { x: 8, y: 6 }, THERE: Box4 = [10, 8, 13, 10];
const map = (base = 'grass') => createMap({ width: 20, height: 16, baseTexture: base });

describe('what goes along', () => {
  test('a floor on the base', () => {
    const doc = map(), base = baseLayer(doc);
    fill(doc, base, 'wood', HOUSE);
    const ground = move(doc, box(HOUSE), FAR);
    expectAll(doc, base, box(HOUSE), solid('grass'));
    expectAll(doc, base, box(THERE), solid('wood'));
    expectAll(doc, base, box([0, 0, 19, 1]), solid('grass'));
    expect(ground).toEqual([
      { rect: { mx: 32, my: 32, w: 64, h: 48 }, layer: 'base' },
      { rect: { mx: 160, my: 128, w: 64, h: 48 }, layer: 'base' },
    ]);
  });
  test('a floor on layer 2 over grass leaves the base alone in both places', () => {
    const doc = map(), base = baseLayer(doc), two = addPaint(doc, 'two');
    fill(doc, two, 'wood', HOUSE);
    fill(doc, base, 'sand', THERE);
    const before = structuredClone(base), ground = move(doc, box(HOUSE), FAR);
    expect(base).toEqual(before);
    expectAll(doc, two, box(HOUSE), {});
    expectAll(doc, two, box(THERE), solid('wood'));
    expect(new Set(ground.map((g) => g.layer))).toEqual(new Set(['two']));
  });
  test('wood on the base with a rug on layer 2: both go, and both places are cleared', () => {
    const doc = map(), base = baseLayer(doc), two = addPaint(doc, 'two');
    fill(doc, base, 'wood', HOUSE);
    fill(doc, two, 'rug', [3, 3, 4, 3]);
    // Something painted where it lands doesn't lie over the floor.
    fill(doc, two, 'mud', THERE);
    move(doc, box(HOUSE), FAR);
    expectAll(doc, base, box(HOUSE), solid('grass'));
    expectAll(doc, two, box(HOUSE), {});
    expectAll(doc, base, box(THERE), solid('wood'));
    expectAll(doc, two, box([11, 9, 12, 9]), solid('rug'));
    expectAll(doc, two, box([10, 8, 13, 8]), {});
  });
  test('half a floor on layer 2 over grass, dropped on water: the grass goes along', () => {
    const doc = map(), base = baseLayer(doc), two = addPaint(doc, 'two');
    fill(doc, two, 'wood', [2, 2, 3, 4]);
    fill(doc, base, 'water', [8, 6, 19, 15]);
    move(doc, box(HOUSE), FAR);
    expectAll(doc, base, box(THERE), solid('grass'));
    expectAll(doc, base, box(HOUSE), solid('grass'));
    expectAll(doc, two, box([10, 8, 11, 10]), solid('wood'));
    expectAll(doc, two, box([12, 8, 13, 10]), {});
    expectAll(doc, base, box([9, 8, 9, 10]), solid('water'));
  });
  test('a floor hidden under another floor goes too', () => {
    const doc = map(), base = baseLayer(doc), two = addPaint(doc, 'two');
    fill(doc, base, 'stone', HOUSE);
    fill(doc, two, 'wood', HOUSE);
    move(doc, box(HOUSE), FAR);
    expectAll(doc, base, box(HOUSE), solid('grass'));
    expectAll(doc, base, box(THERE), solid('stone'));
    expectAll(doc, two, box(THERE), solid('wood'));
  });
  describe('ground that only runs on under a floor on layer 2 stays, in both places', () => {
    /** Grass up to x = 3 and water from x = 4, with the floor of the house over it on layer 2. */
    const shore = () => {
      const doc = map(), base = baseLayer(doc), two = addPaint(doc, 'two');
      fill(doc, base, 'water', [4, 0, 19, 15]);
      fill(doc, two, 'wood', HOUSE);
      return { doc, base, two };
    };
    test.each([false, true])('a shoreline (base locked: %s)', (locked) => {
      const { doc, base, two } = shore();
      if (locked) base.locked = true;
      const before = structuredClone(base.ground!.weights), ground = move(doc, box(HOUSE), FAR);
      base.ground!.weights.forEach((w, i) => expect(Buffer.from(w).equals(Buffer.from(before[i]))).toBe(true));
      expect(new Set(ground.map((g) => g.layer))).toEqual(new Set(['two']));
      expectAll(doc, two, box(THERE), solid('wood'));
      expectAll(doc, two, box(HOUSE), {});
    });
    test('a soft brush edge', () => {
      const { doc, base } = shore();
      // Mostly grass still, so the main texture of the square is one that lies beside the house.
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) setWeights(doc, 2 * 16 + x, 3 * 16 + y, [255 - x * 6, x * 6, 0, 0, 0, 0, 0, 0]);
      const before = structuredClone(base.ground!.weights);
      move(doc, box(HOUSE), FAR);
      base.ground!.weights.forEach((w, i) => expect(Buffer.from(w).equals(Buffer.from(before[i]))).toBe(true));
    });
    test('but one square of a texture that lies nowhere beside it takes that layer along', () => {
      const { doc, base } = shore();
      fill(doc, base, 'stone', [3, 3, 3, 3]);
      move(doc, box(HOUSE), FAR);
      expectAll(doc, base, box([11, 9, 11, 9]), solid('stone'));
      expectAll(doc, base, box(HOUSE), solid('grass'));
    });
  });
  test('two layers that cover the floor only together both go, and what is below stays', () => {
    const doc = map(), base = baseLayer(doc), two = addPaint(doc, 'two'), three = addPaint(doc, 'three');
    fill(doc, two, 'wood', [2, 2, 3, 4]);
    fill(doc, three, 'stone', [4, 2, 5, 4]);
    fill(doc, base, 'water', THERE);
    move(doc, box(HOUSE), FAR);
    expectAll(doc, base, box(THERE), solid('water'));
    expectAll(doc, two, box([10, 8, 11, 10]), solid('wood'));
    expectAll(doc, three, box([12, 8, 13, 10]), solid('stone'));
  });
  test('soft edges are copied weight for weight', () => {
    const doc = map(), base = baseLayer(doc), g = baseGround(doc);
    g.slots[1] = 'wood'; g.slots[6] = 'stone';
    for (const s of box(HOUSE)) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const a = (s.x * 5 + x * 3) % 100, b = (s.y * 7 + y * 5) % 100;
      setWeights(doc, s.x * 16 + x, s.y * 16 + y, [255 - a - b, a, 0, 0, 0, 0, b, 0]);
    }
    const was = structuredClone(doc);
    move(doc, box(HOUSE), { x: 1, y: 1 });
    for (let my = 32; my < 80; my++) for (let mx = 32; mx < 96; mx++) expect(at(doc, base, mx + 16, my + 16)).toEqual(at(was, baseLayer(was), mx, my));
    expectAll(doc, base, [...box([2, 2, 5, 2]), ...box([2, 3, 2, 4])], solid('grass'));
  });
  test('a shape that is not a box leaves its notch alone in both places', () => {
    const doc = map(), base = baseLayer(doc), ell = [...box([2, 2, 5, 3]), ...box([2, 4, 3, 6])];
    fillSquares(doc, ell, 1); baseGround(doc).slots[1] = 'wood';
    fill(doc, base, 'mud', [5, 6, 5, 6]);
    fill(doc, base, 'sand', [8, 6, 19, 15]);
    move(doc, ell, FAR);
    expectAll(doc, base, box([5, 6, 5, 6]), solid('mud'));
    expectAll(doc, base, box([12, 10, 13, 12]), solid('sand'));
    expectAll(doc, base, box([10, 10, 11, 12]), solid('wood'));
    expectAll(doc, base, ell, solid('grass'));
  });
});

describe('what is left behind', () => {
  test('beside a pond and a field the longer side wins', () => {
    const doc = map(), base = baseLayer(doc);
    fill(doc, base, 'wood', HOUSE);
    fill(doc, base, 'water', [0, 0, 1, 15]);
    fill(doc, base, 'field', [6, 0, 19, 15], [2, 0, 5, 1]);
    move(doc, box(HOUSE), FAR);
    expectAll(doc, base, box(HOUSE), solid('field'));
  });
  test('a square in an inner corner counts for each side it touches', () => {
    const doc = map(), ell = [{ x: 3, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 1 }], base = baseLayer(doc);
    // Touching sides: 3,1 twice, then 2,0 and 5,0 and 5,1 and 4,2 once each.
    fill(doc, base, 'mud', [3, 1, 3, 1]);
    fill(doc, base, 'water', [2, 0, 2, 0]);
    fill(doc, base, 'sand', [5, 0, 5, 0]);
    fill(doc, base, 'clay', [5, 1, 5, 1]);
    move(doc, ell, { x: 6, y: 6 });
    expectAll(doc, base, ell, solid('mud'));
  });
  test('the floor of a room beside it counts only when nothing else touches it', () => {
    const left = box([0, 0, 3, 5]);
    // The second map has one more row, of grass, below both rooms.
    for (const [height, want] of [[6, 'starter:marble'], [7, 'starter:grass']] as const) {
      const doc = new MapBuilder('N', 12, height, 'grass').room(4, 0, 11, 5, { floor: 'marble' }).room(0, 0, 3, 5, { floor: 'wood' }).doc;
      move(doc, left, { x: 4, y: 0 });
      expectAll(doc, baseLayer(doc), left, solid(want));
    }
  });
  test('a floor that fills the map has nothing beside it, and nowhere to go', () => {
    const doc = createMap({ width: 6, height: 4, baseTexture: 'grass' });
    fill(doc, baseLayer(doc), 'wood', [0, 0, 5, 3]);
    fill(doc, addPaint(doc, 'two'), 'rug', [0, 0, 0, 0]);
    expect(placeFloor(doc, box([0, 0, 5, 3]), moveBy({ x: 0, y: 0 }))).toEqual({ commands: [], ground: [] });
  });
});

describe('layers', () => {
  test('a hidden paint layer is not touched, and does not count as cover', () => {
    const doc = map(), base = baseLayer(doc), two = addPaint(doc, 'two');
    fill(doc, base, 'stone', HOUSE);
    fill(doc, two, 'wood', HOUSE);
    two.hidden = true; two.locked = true;
    const before = structuredClone(two);
    move(doc, box(HOUSE), FAR);
    expect(two).toEqual(before);
    expectAll(doc, base, box(THERE), solid('stone'));
  });
  test('a locked layer that goes along stops it, one below or untouched does not', () => {
    const doc = map(), base = baseLayer(doc), two = addPaint(doc, 'two'), three = addPaint(doc, 'three');
    fill(doc, two, 'wood', HOUSE);
    fill(doc, three, 'river', [0, 12, 19, 13]);
    base.locked = true; three.locked = true;
    move(structuredClone(doc), box(HOUSE), FAR);
    // Landing on the river would lie under it.
    expect(placeFloor(doc, box(HOUSE), moveBy({ x: 0, y: 10 }))).toMatchObject({ notice: 'three is locked' });
    two.locked = true;
    expect(placeFloor(doc, box(HOUSE), moveBy(FAR))).toMatchObject({ notice: 'two is locked' });
  });
  test('places that overlap share one patch, and what lies between them stays', () => {
    const doc = map(), base = baseLayer(doc);
    fill(doc, base, 'wood', HOUSE);
    fill(doc, base, 'mud', [6, 2, 6, 2]);
    expect(move(doc, box(HOUSE), { x: 1, y: 1 })).toEqual([{ rect: { mx: 32, my: 32, w: 80, h: 64 }, layer: 'base' }]);
    expectAll(doc, base, box([6, 2, 6, 2]), solid('mud'));
    expectAll(doc, base, box([3, 3, 6, 5]), solid('wood'));
    expectAll(doc, base, [...box([2, 2, 5, 2]), ...box([2, 3, 2, 4]), { x: 2, y: 5 }], solid('grass'));
  });
});
