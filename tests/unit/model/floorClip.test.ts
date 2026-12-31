import { describe, expect, test } from 'vitest';
import { GAP, copyFloor, pasteFloor, putFloor, type FloorClip } from '../../../src/model/floorClip';
import { batch } from '../../../src/model/commands';
import { History } from '../../../src/model/history';
import { baseGround, baseLayer, ensureGround } from '../../../src/model/layers';
import { createMap, getWeight, maskSize, setWeights } from '../../../src/model/mapDoc';
import { floorSlotFor } from '../../../src/model/floorSlot';
import { fillSquares, rectSquares, solidSlot, type Square } from '../../../src/model/squares';
import type { GroundState, MapDoc, PaintLayer } from '../../../src/model/types';

/** Adds a paint layer with `asset` in its first slot, `amount` of 255 over square `s`. */
function addPaint(doc: MapDoc, id: string, asset: string, s: Square, amount: number): PaintLayer {
  const layer: PaintLayer = { id, kind: 'paint', name: id };
  doc.layers.splice(1, 0, layer);
  const g = ensureGround(doc, layer);
  g.slots[0] = asset;
  square(s, (mx, my) => setWeights(doc, mx, my, [amount, 0, 0, 0, 0, 0, 0, 0], g));
  return layer;
}
function square(s: Square, f: (mx: number, my: number) => void): void {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) f(s.x * 16 + x, s.y * 16 + y);
}
/** Weight of each texture at a mask pixel, by name. */
function at(doc: MapDoc, mx: number, my: number, g: GroundState = baseGround(doc)): Record<string, number> {
  const out: Record<string, number> = {};
  g.slots.forEach((a, k) => { const w = getWeight(doc, k, mx, my, g); if (a && w) out[a] = w; });
  return out;
}
const one = { w: 1, h: 1 };
function paste(doc: MapDoc, c: FloorClip, squares: Square[], to: Square, layer = baseLayer(doc)) {
  const p = pasteFloor(doc, [{ floor: c, squares, at: to }], layer);
  if ('notice' in p) throw new Error(p.notice);
  const h = new History(doc);
  h.apply(batch('Paste', p.commands));
  return { h, rect: p.rect };
}
/** A 6x6 map with a soft edge between stone and wood in square (1, 1). */
function soft(): MapDoc {
  const doc = createMap({ width: 6, height: 6, baseTexture: 'starter:stone' }), g = baseGround(doc);
  g.slots[3] = 'starter:wood';
  square({ x: 1, y: 1 }, (mx, my) => { const w = (mx - 16) * 16 + (my % 2); setWeights(doc, mx, my, [255 - w, 0, 0, w, 0, 0, 0, 0], g); });
  return doc;
}

test('a floor on two layers is copied as it looks', () => {
  const doc = createMap({ width: 8, height: 8, baseTexture: 'starter:dirt' });
  const top = addPaint(doc, 'moss', 'starter:grass', { x: 1, y: 1 }, 102);
  const c = copyFloor(doc, rectSquares({ x: 1, y: 1 }, { x: 2, y: 1 }), { x: 1, y: 1 }, { w: 2, h: 1 });
  expect(c.textures).toEqual(['starter:dirt', 'starter:grass']);
  expect([c.weights[0][0], c.weights[1][0]]).toEqual([153, 102]);
  expect([c.weights[0][16], c.weights[1][16]]).toEqual([255, 0]);
  top.hidden = true;
  expect(copyFloor(doc, [{ x: 1, y: 1 }], { x: 1, y: 1 }, one).textures).toEqual(['starter:dirt']);
  top.hidden = false;
  baseLayer(doc).hidden = true;
  expect(copyFloor(doc, [{ x: 1, y: 1 }], { x: 1, y: 1 }, one).textures).toEqual(['starter:dirt', 'starter:grass']);
});

test('weights of a copied floor always sum to 255, and one texture on two layers is one', () => {
  const doc = soft();
  addPaint(doc, 'a', 'starter:moss', { x: 1, y: 1 }, 77);
  addPaint(doc, 'b', 'starter:wood', { x: 1, y: 1 }, 33);
  const c = copyFloor(doc, [{ x: 1, y: 1 }], { x: 1, y: 1 }, one);
  expect([...c.textures].sort()).toEqual(['starter:moss', 'starter:stone', 'starter:wood']);
  for (let i = 0; i < 256; i++) expect(c.weights.reduce((sum, w) => sum + w[i], 0)).toBe(255);
});

test('a soft edge survives a copy to a map whose textures are in other places', () => {
  const doc = soft(), other = createMap({ width: 9, height: 9, baseTexture: 'starter:wood' });
  const c = copyFloor(doc, [{ x: 1, y: 1 }], { x: 1, y: 1 }, one), before = structuredClone(other);
  const { h, rect } = paste(other, c, [{ x: 7, y: 2 }], { x: 7, y: 2 });
  expect(rect).toEqual({ mx: 112, my: 32, w: 16, h: 16 });
  square({ x: 0, y: 0 }, (x, y) => expect(at(other, 112 + x, 32 + y)).toEqual(at(doc, 16 + x, 16 + y)));
  expect(at(other, 111, 32)).toEqual({ 'starter:wood': 255 });
  h.undo();
  expect(other).toEqual(before);
});

test('only the squares named are painted', () => {
  const doc = soft(), other = createMap({ width: 9, height: 9, baseTexture: 'starter:sand' });
  const from = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 2 }];
  const c = copyFloor(doc, from, { x: 1, y: 1 }, { w: 2, h: 2 });
  paste(other, c, from.map((s) => ({ x: s.x + 3, y: s.y + 3 })), { x: 4, y: 4 });
  const { w, h } = maskSize(other);
  for (let my = 0; my < h; my++) for (let mx = 0; mx < w; mx++) {
    const x = Math.floor(mx / 16), y = Math.floor(my / 16);
    const copied = (x === 4 && y === 4) || (x === 5 && y === 4) || (x === 4 && y === 5);
    if ('starter:sand' in at(other, mx, my) === copied) throw new Error(`wrong at ${mx}, ${my}`);
  }
});

test('an upper layer is covered fully, also when nothing was painted on it yet', () => {
  const doc = soft(), other = createMap({ width: 9, height: 9 });
  const layer: PaintLayer = { id: 'up', kind: 'paint', name: 'Up' };
  other.layers.splice(1, 0, layer);
  const c = copyFloor(doc, [{ x: 1, y: 1 }], { x: 1, y: 1 }, one);
  expect(pasteFloor(other, [{ floor: c, squares: [{ x: 3, y: 3 }], at: { x: 3, y: 3 } }], layer)).toHaveProperty('commands');
  expect(layer.ground).toBeUndefined();
  paste(other, c, [{ x: 3, y: 3 }], { x: 3, y: 3 }, layer);
  expect(at(other, 48 + 5, 48, layer.ground)).toEqual(at(doc, 16 + 5, 16));
  expect(at(other, 48, 47, layer.ground)).toEqual({});
  expect(at(other, 48, 48)).toEqual({ 'starter:grass': 255 });
});

test('with no free place for a texture nothing is painted, and the layer is named', () => {
  const doc = soft(), other = createMap({ width: 9, height: 9, baseTexture: 'starter:wood' }), g = baseGround(other);
  const c = copyFloor(doc, [{ x: 1, y: 1 }], { x: 1, y: 1 }, one);
  for (let k = 1; k < 8; k++) g.slots[k] = `starter:t${k}`;
  const before = structuredClone(other);
  expect(pasteFloor(other, [{ floor: c, squares: [{ x: 3, y: 3 }], at: { x: 3, y: 3 } }], baseLayer(other))).toEqual({ notice: 'There is no room on Base ground for the textures of this floor' });
  expect(other).toEqual(before);
  // Two new textures need two free places.
  g.slots[0] = 'starter:t0'; g.slots[7] = null;
  expect(pasteFloor(other, [{ floor: c, squares: [{ x: 3, y: 3 }], at: { x: 3, y: 3 } }], baseLayer(other))).toHaveProperty('notice');
});

describe('on an open floor', () => {
  const ROCK = 'starter:solid-rock', BOARDS = 'starter:wood-planks';
  /** 8x8, open all over but for boards in 1,1 to 3,2 with a gap at 2,1 and real rock at 2,2. */
  function open(): MapDoc {
    const doc = createMap({ width: 8, height: 8, baseTexture: ROCK });
    doc.floor = { building: 'b', level: 1, open: true };
    Object.assign(baseGround(doc).slots, { 1: BOARDS, 2: ROCK });
    fillSquares(doc, rectSquares({ x: 1, y: 1 }, { x: 3, y: 2 }), 1);
    fillSquares(doc, [{ x: 2, y: 1 }], 0);
    fillSquares(doc, [{ x: 2, y: 2 }], 2);
    return doc;
  }
  const house = rectSquares({ x: 1, y: 1 }, { x: 3, y: 2 }), size = { w: 3, h: 2 };
  const slotsAt = (doc: MapDoc, squares: Square[]) => squares.map((s) => solidSlot(doc, s));

  test('a floor is laid in the slots that are left, never where it is open', () => {
    const doc = open();
    expect(floorSlotFor(doc, ROCK)).toEqual({ slot: 2, assign: false });
    baseGround(doc).slots[2] = null;
    expect(floorSlotFor(doc, ROCK)).toEqual({ slot: 2, assign: true });
    baseGround(doc).slots[0] = null;
    expect(floorSlotFor(doc, 'starter:dirt')).toEqual({ slot: 2, assign: true });
    // Another layer, and a floor with its own ground, as on any map.
    expect(floorSlotFor(doc, ROCK, { slots: [ROCK] })).toEqual({ slot: 0, assign: false });
    baseGround(doc).slots[0] = ROCK;
    doc.floor = { building: 'b', level: 1 };
    expect(floorSlotFor(doc, ROCK)).toEqual({ slot: 0, assign: false });
  });

  test('a gap is copied as a gap and rock as rock', () => {
    const c = copyFloor(open(), house, { x: 1, y: 1 }, size);
    expect(c.textures).toEqual([GAP, BOARDS, ROCK]);
    expect([c.weights[0][16], c.weights[2][16], c.weights[2][16 * 48 + 16]]).toEqual([255, 0, 255]);
  });

  test('a gap stays one on an open floor and is rock on any other', () => {
    const doc = open(), c = copyFloor(doc, house, { x: 1, y: 1 }, size), to = rectSquares({ x: 4, y: 5 }, { x: 6, y: 6 });
    paste(doc, c, to, { x: 4, y: 5 });
    expect(slotsAt(doc, to)).toEqual([1, 0, 1, 1, 2, 1]);
    const plain = createMap({ width: 8, height: 8 });
    paste(plain, c, to, { x: 4, y: 5 });
    expect(baseGround(plain).slots.slice(0, 4)).toEqual(['starter:grass', ROCK, BOARDS, null]);
    expect(slotsAt(plain, to)).toEqual([2, 1, 2, 2, 1, 2]);
    const above = addPaint(doc, 'top', ROCK, { x: 0, y: 0 }, 0);
    paste(doc, c, to, { x: 4, y: 5 }, above);
    expect(to.map((s) => solidSlot(doc, s, above.ground!))).toEqual([1, 0, 1, 1, 0, 1]);
  });

  test('a house that is turned keeps its gap and its rock apart', () => {
    const doc = open(), c = putFloor({ d: { x: 0, y: 0 }, quarters: 1, mirror: false }, copyFloor(doc, house, { x: 1, y: 1 }, size)), to = rectSquares({ x: 5, y: 4 }, { x: 6, y: 6 });
    paste(doc, c, to, { x: 5, y: 4 });
    expect(slotsAt(doc, to)).toEqual([1, 1, 2, 0, 1, 1]);
  });
});

test('two floors are painted in one go, and the same texture of both shares a place', () => {
  const doc = createMap({ width: 9, height: 9, baseTexture: 'starter:moss' }), full = new Uint8ClampedArray(256).fill(255), rest = new Uint8ClampedArray(256).fill(55), most = new Uint8ClampedArray(256).fill(200);
  const a: FloorClip = { ...one, textures: ['starter:wood'], weights: [full] }, b: FloorClip = { ...one, textures: ['starter:stone', 'starter:wood'], weights: [most, rest] };
  const before = structuredClone(doc), p = pasteFloor(doc, [{ floor: a, squares: [{ x: 1, y: 5 }], at: { x: 1, y: 5 } }, { floor: b, squares: [{ x: 4, y: 2 }], at: { x: 4, y: 2 } }], baseLayer(doc));
  if ('notice' in p) throw new Error(p.notice);
  expect(p.rect).toEqual({ mx: 16, my: 32, w: 64, h: 64 });
  const h = new History(doc);
  h.apply(batch('Paste', p.commands));
  expect(baseGround(doc).slots.filter((s) => s)).toEqual(['starter:moss', 'starter:wood', 'starter:stone']);
  expect(at(doc, 16, 80)).toEqual({ 'starter:wood': 255 });
  expect(at(doc, 79, 47)).toEqual({ 'starter:stone': 200, 'starter:wood': 55 });
  expect(at(doc, 32, 80)).toEqual({ 'starter:moss': 255 });
  h.undo();
  expect(doc).toEqual(before);
});
