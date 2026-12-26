import { describe, expect, it, test } from 'vitest';
import {
  paintCoverage,
  setWallLook,
  replaceWall,
  addArea, deleteArea, paintArea, updateArea,
  addLight, addObject, addWall, deleteLight, deleteObjects, deleteWall, paintGround, paintWeights,
  canReorder, placeOpening, reorderObjects, setRooms, setSegmentKind, updateLight, updateObject,
} from '../../../src/model/commands';
import { History } from '../../../src/model/history';
import { createMap, getWeight, readGroundRect, setWeights } from '../../../src/model/mapDoc';
import { brushCells, emptyMask, readCells, stamp } from '../../../src/model/scatterMask';
import type { MapDoc, ObjectsLayer, PlacedObject, ScatterArea, Wall, WallKind } from '../../../src/model/types';
import { baseGround } from '../../../src/model/layers';

const obj = (id: string, z = 0): PlacedObject => ({ id, asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z });
/** The ids as they are drawn, lowest first. */
const order = (d: MapDoc) => [...d.objects].sort((p, q) => p.z - q.z).map((o) => o.id).join('');
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const snapshot = (d: MapDoc) => JSON.stringify(d, (_k, v) => (v instanceof Uint8ClampedArray || v instanceof Uint8Array ? Array.from(v) : v));

test('paintWeights keeps sum 255 and moves toward slot', () => {
  const r = paintWeights([255, 0, 0, 0, 0, 0, 0, 0], 2, 0.5);
  expect(sum(r)).toBe(255);
  expect(r[2]).toBe(128);
  expect(r[0]).toBe(127);
  expect(paintWeights([0, 0, 255, 0, 0, 0, 0, 0], 2, 1)).toEqual([0, 0, 255, 0, 0, 0, 0, 0]);
  expect(paintWeights([255, 0, 0, 0, 0, 0, 0, 0], 7, 1)).toEqual([0, 0, 0, 0, 0, 0, 0, 255]);
});

test('paintWeights scales other slots proportionally', () => {
  const r = paintWeights([100, 100, 55, 0, 0, 0, 0, 0], 3, 0.2);
  expect(sum(r)).toBe(255);
  expect(r[3]).toBe(51);
  expect(r[0]).toBe(r[1]);
  expect(r[0]).toBeGreaterThan(r[2]);
});

test('paintWeights with amount 0 changes nothing', () => {
  expect(paintWeights([200, 55, 0, 0, 0, 0, 0, 0], 1, 0)).toEqual([200, 55, 0, 0, 0, 0, 0, 0]);
});

test('paintGround undo restores exact bytes', () => {
  const d = createMap({ width: 2, height: 2 });
  const original = snapshot(d);
  const rect = { mx: 3, my: 4, w: 5, h: 2 };
  const before = readGroundRect(d, rect);
  const work = createMap({ width: 2, height: 2 });
  for (let y = 4; y < 6; y++) for (let x = 3; x < 8; x++) setWeights(work, x, y, [0, 255, 0, 0, 0, 0, 0, 0]);
  const after = readGroundRect(work, rect);
  const h = new History(d);
  h.apply(paintGround(rect, before, after));
  expect(getWeight(d, 1, 3, 4)).toBe(255);
  expect(getWeight(d, 0, 7, 5)).toBe(0);
  expect(getWeight(d, 0, 2, 4)).toBe(255);
  h.undo();
  expect(snapshot(d)).toBe(original);
});

test('object commands: update, reorder, delete with undo', () => {
  const d = createMap({});
  const h = new History(d);
  h.apply(addObject(obj('a', 0)));
  h.apply(addObject(obj('b', 1)));
  h.apply(addObject(obj('c', 2)));
  h.apply(updateObject('a', { rotation: 45, pos: { x: 3, y: 3 } }));
  expect(d.objects[0]).toMatchObject({ rotation: 45, pos: { x: 3, y: 3 } });
  h.undo();
  expect(d.objects[0]).toMatchObject({ rotation: 0, pos: { x: 1, y: 1 } });
  h.apply(reorderObjects(d, ['a'], 'top')!);
  expect(order(d)).toBe('bca');
  h.undo();
  expect(d.objects.find((o) => o.id === 'a')!.z).toBe(0);
  h.apply(reorderObjects(d, ['c'], 'down')!);
  expect(order(d)).toBe('acb');
  h.apply(deleteObjects(['a', 'b']));
  expect(d.objects.map((o) => o.id)).toEqual(['c']);
  h.undo();
  expect(d.objects.map((o) => o.id)).toEqual(['a', 'b', 'c']);
});

test('setSegmentKind changes one segment and undo restores', () => {
  const d = createMap({});
  const h = new History(d);
  h.apply(addWall({ id: 'w', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }], kinds: ['wall', 'wall', 'wall'] }));
  h.apply(setSegmentKind('w', 1, 'door'));
  expect(d.walls[0].kinds).toEqual(['wall', 'door', 'wall']);
  h.undo();
  expect(d.walls[0].kinds).toEqual(['wall', 'wall', 'wall']);
  h.apply(deleteWall('w'));
  expect(d.walls).toEqual([]);
  h.undo();
  expect(d.walls).toHaveLength(1);
});

test('light commands with undo', () => {
  const d = createMap({});
  const h = new History(d);
  h.apply(addLight({ id: 'l', pos: { x: 1, y: 1 }, radius: 6, color: '#ffd9a0', intensity: 0.8 }));
  h.apply(updateLight('l', { radius: 3 }));
  expect(d.lights[0].radius).toBe(3);
  h.undo();
  expect(d.lights[0].radius).toBe(6);
  h.apply(deleteLight('l'));
  expect(d.lights).toEqual([]);
  h.undo();
  expect(d.lights[0].id).toBe('l');
});

test('reorder up/down works when objects share the same z', () => {
  const d = createMap({});
  const h = new History(d);
  h.apply(addObject(obj('a', 0)));
  h.apply(addObject(obj('b', 0)));
  h.apply(reorderObjects(d, ['a'], 'up')!);
  expect(d.objects.find((o) => o.id === 'a')!.z).toBeGreaterThan(d.objects.find((o) => o.id === 'b')!.z);
  h.apply(reorderObjects(d, ['a'], 'down')!);
  expect(d.objects.find((o) => o.id === 'a')!.z).toBeLessThan(d.objects.find((o) => o.id === 'b')!.z);
});

test('canReorder: whether forward or back would change anything', () => {
  const d = createMap({});
  expect(canReorder(d, 'a', 'up')).toBe(false);
  // b and c share a z: the later one is on top.
  d.objects.push(obj('c', 5), obj('a', 0), obj('b', 5));
  const can = (dir: 'up' | 'down') => ['a', 'b', 'c'].filter((id) => canReorder(d, id, dir)).join('');
  expect([can('up'), can('down')]).toEqual(['ac', 'bc']);
  for (const id of ['a', 'b', 'c']) for (const dir of ['up', 'down'] as const) {
    const h = new History(d), was = order(d), c = reorderObjects(d, [id], dir);
    expect(c !== null, `${id} ${dir}`).toBe(canReorder(d, id, dir));
    if (!c) continue;
    h.apply(c);
    expect(order(d), `${id} ${dir}`).not.toBe(was);
    h.undo();
    expect(order(d)).toBe(was);
  }
});

test('reorderObjects: one place or all the way, a group in its own order, and null when nothing moves', () => {
  const to = (zs: number[], ids: string, way: 'up' | 'down' | 'top' | 'bottom') => {
    const d = createMap({});
    d.objects.push(...zs.map((z, i) => obj('abcde'[i], z)));
    const was = snapshot(d), c = reorderObjects(d, ids, way), h = new History(d);
    if (!c) return null;
    h.apply(c);
    const now = order(d);
    h.undo();
    expect(snapshot(d)).toBe(was);
    h.redo();
    expect(order(d)).toBe(now);
    return now;
  };
  const five = [0, 1, 2, 3, 4];
  expect(to(five, 'ab', 'up')).toBe('cabde');
  expect(to(five, 'bd', 'up')).toBe('acbed');
  expect(to(five, 'be', 'up')).toBe('acbde');
  expect(to(five, 'de', 'up')).toBeNull();
  expect(to(five, 'abcde', 'up')).toBeNull();
  expect(to(five, 'de', 'down')).toBe('abdec');
  expect(to(five, 'ad', 'down')).toBe('abdce');
  expect(to(five, 'ab', 'down')).toBeNull();
  expect(to(five, 'ca', 'top')).toBe('bdeac');
  expect(to(five, 'de', 'top')).toBeNull();
  expect(to(five, 'eb', 'bottom')).toBe('beacd');
  expect(to(five, 'ab', 'bottom')).toBeNull();
  expect(to(five, '', 'top')).toBeNull();
  // The same z: the later one is on top.
  expect(to([0, 0, 0, 0], 'a', 'up')).toBe('bacd');
  expect(to([0, 0, 0, 0], 'd', 'down')).toBe('abdc');
  expect(to([3, 0, 0, 7], 'b', 'top')).toBe('cadb');
});

test('an order step keeps to the layer of each object: what lies on another layer neither counts nor changes', () => {
  const d = createMap({}), first = d.layers.find((l): l is ObjectsLayer => l.kind === 'objects')!;
  d.layers.splice(d.layers.indexOf(first) + 1, 0, { ...first, id: 'o2', name: 'Upstairs' });
  first.locked = true;
  // a has no layer of its own, so it is on the first one.
  d.objects.push(obj('a', 0), { ...obj('b', 1), layer: 'o2' }, { ...obj('x', 2), layer: first.id }, { ...obj('c', 3), layer: 'o2' }, { ...obj('y', 9), layer: first.id });
  for (const way of ['down', 'bottom'] as const) expect(reorderObjects(d, ['b'], way), way).toBeNull();
  for (const way of ['up', 'top'] as const) expect(reorderObjects(d, ['c'], way), way).toBeNull();
  expect([canReorder(d, 'b', 'down'), canReorder(d, 'b', 'up'), canReorder(d, 'c', 'up'), canReorder(d, 'c', 'down')]).toEqual([false, true, false, true]);
  const z = (id: string) => d.objects.find((o) => o.id === id)!.z;
  for (const [id, way] of [['b', 'up'], ['b', 'down'], ['b', 'top'], ['b', 'bottom']] as const) {
    new History(d).apply(reorderObjects(d, [id], way)!);
    expect(z('b') > z('c'), way).toBe(way === 'up' || way === 'top');
    expect(['a', 'x', 'y'].map(z), way).toEqual([0, 2, 9]);
  }
});

// The aim is 100 ms for each; the limit leaves room for whatever else the machine is doing.
test.skipIf(!!process.env.CI)('3000 objects change their order, and back and again, in no time', () => {
  const d = createMap({});
  for (let i = 0; i < 3000; i++) d.objects.push(obj(`o${i}`, i));
  const h = new History(d), ids = d.objects.filter((_, i) => i % 2 === 0).map((o) => o.id);
  const time = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t; };
  for (const way of ['up', 'down', 'top', 'bottom'] as const) {
    const ms = [time(() => h.apply(reorderObjects(d, ids, way)!)), time(() => h.undo()), time(() => h.redo())];
    expect(Math.max(...ms), `${way} ${ms.map(Math.round)}`).toBeLessThan(400);
  }
});

test('setGroundSlot assigns a texture and undo restores it', async () => {
  const { setGroundSlot } = await import('../../../src/model/commands');
  const d = createMap({});
  const h = new History(d);
  h.apply(setGroundSlot(2, 'starter:water'));
  expect(baseGround(d).slots[2]).toBe('starter:water');
  h.apply(setGroundSlot(0, 'starter:dirt'));
  expect(baseGround(d).slots[0]).toBe('starter:dirt');
  h.undo();
  h.undo();
  expect(baseGround(d).slots[0]).toBe('starter:grass');
  expect(baseGround(d).slots[2]).toBe(null);
});

test('paintGround reports the memory its before/after copies hold', async () => {
  const { paintGround } = await import('../../../src/model/commands');
  const d = createMap({ width: 4, height: 4 });
  const rect = { mx: 0, my: 0, w: 8, h: 8 };
  const c = paintGround(rect, readGroundRect(d, rect), readGroundRect(d, rect));
  expect(c.bytes).toBe(8 * 8 * 4 * 2 * 2);
});

test('setBorders turns borders off and undo brings back the missing key', async () => {
  const { setBorders } = await import('../../../src/model/commands');
  const { bordersOn } = await import('../../../src/model/mapDoc');
  const d = createMap({});
  const h = new History(d);
  h.apply(setBorders(false));
  expect(bordersOn(d)).toBe(false);
  expect(h.dirty).toBe(true);
  h.undo();
  expect('borders' in baseGround(d)).toBe(false);
  expect(bordersOn(d)).toBe(true);
  h.redo();
  expect(baseGround(d).borders).toBe(false);
});

test('setRooms is one undo step and restores walls and missing rooms', () => {
  const d = createMap({ width: 4, height: 4 });
  const w0: Wall = { id: 'a', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], kinds: ['wall'] };
  d.walls = [w0];
  const next = { ids: new Uint16Array(16), h: new Uint8Array(20), v: new Uint8Array(20) };
  const w1: Wall = { id: 'b', points: [{ x: 1, y: 1 }, { x: 2, y: 1 }], kinds: ['wall'], room: true };
  const h = new History(d);
  const c = setRooms(next, [w0, w1]);
  expect(c.label).toBe('Change rooms');
  h.apply(c);
  // first room: previous rooms undefined counts 0; 64 per wall in both the old (1) and new (2) lists
  expect(c.bytes).toBe(16 * 2 + 20 + 20 + 64 * 3);
  expect(d.rooms).toBe(next);
  expect(d.walls).toEqual([w0, w1]);
  h.undo();
  expect('rooms' in d).toBe(false);
  expect(d.walls).toEqual([w0]);
  h.redo();
  expect(d.rooms).toBe(next);
  expect(d.walls).toHaveLength(2);
});

test("batch reports the sum of its commands' bytes", async () => {
  const { batch } = await import('../../../src/model/commands');
  const d = createMap({ width: 4, height: 4 });
  const rect = { mx: 0, my: 0, w: 8, h: 8 };
  const p = paintGround(rect, readGroundRect(d, rect), readGroundRect(d, rect));
  const next = { ids: new Uint16Array(16), h: new Uint8Array(20), v: new Uint8Array(20) };
  const r = setRooms(next, []);
  const b = batch('x', [p, r]);
  new History(d).apply(b);
  expect(b.bytes).toBe((p.bytes ?? 0) + (r.bytes ?? 0));
  expect(r.bytes).toBeGreaterThan(0);
});

const area = (d: MapDoc): ScatterArea => ({
  id: 'a1', preset: 'forest', picks: [{ asset: 'starter:tree', more: true }], density: 0.6,
  sizeMin: 0.8, sizeMax: 1.2, seed: 7, mask: emptyMask(d),
});

function stroke(d: MapDoc, id: string) {
  const a = d.scatter!.find((x) => x.id === id)!;
  const r = brushCells(d, { x: 5, y: 5 }, 2)!;
  const before = readCells(d, a.mask, r);
  const work = new Uint8Array(a.mask);
  stamp(d, work, { x: 5, y: 5 }, 2, 1);
  const after = readCells(d, work, r);
  return paintArea(id, r, before, after);
}

test('addArea, paintArea and deleteArea undo exactly', () => {
  const d = createMap({ width: 10, height: 10 });
  const h = new History(d);
  const s0 = snapshot(d);
  expect('scatter' in d).toBe(false);
  h.apply(addArea(area(d)));
  const s1 = snapshot(d);
  h.apply(stroke(d, 'a1'));
  const s2 = snapshot(d);
  expect(s2).not.toBe(s1);
  h.apply(deleteArea('a1'));
  expect('scatter' in d).toBe(false);
  h.undo();
  expect(snapshot(d)).toBe(s2);
  h.undo();
  expect(snapshot(d)).toBe(s1);
  h.undo();
  expect(snapshot(d)).toBe(s0);
  expect('scatter' in d).toBe(false);
  h.redo();
  h.redo();
  expect(snapshot(d)).toBe(s2);
});

test('deleteArea undo re-inserts at the same index', () => {
  const d = createMap({ width: 4, height: 4 });
  const h = new History(d);
  for (const id of ['a', 'b', 'c']) h.apply(addArea({ ...area(d), id }));
  h.apply(deleteArea('b'));
  expect(d.scatter!.map((x) => x.id)).toEqual(['a', 'c']);
  h.undo();
  expect(d.scatter!.map((x) => x.id)).toEqual(['a', 'b', 'c']);
});

test('area commands replace the area object', () => {
  const d = createMap({ width: 10, height: 10 });
  const h = new History(d);
  h.apply(addArea(area(d)));
  const a0 = d.scatter![0];
  h.apply(stroke(d, 'a1'));
  const a1 = d.scatter![0];
  expect(a1).not.toBe(a0);
  h.apply(updateArea('a1', { density: 0.9, preset: 'custom' }));
  const a2 = d.scatter![0];
  expect(a2).not.toBe(a1);
  expect(a2.density).toBe(0.9);
  h.undo();
  expect(d.scatter![0]).not.toBe(a2);
  expect(d.scatter![0].density).toBe(0.6);
  expect(d.scatter![0].preset).toBe('forest');
});

test('paintArea bytes count only the rect', () => {
  const d = createMap({ width: 10, height: 10 });
  const r = { x: 0, y: 0, w: 16, h: 16 };
  const c = paintArea('a1', r, new Uint8Array(256), new Uint8Array(256));
  expect(c.bytes).toBe(512);
  expect(addArea(area(d)).bytes).toBe(80 * 80);
});

test('replaceWall swaps a wall in place and undo restores it, room link included', () => {
  const doc = createMap({ width: 10, height: 10 });
  doc.walls.push({ id: 'x', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], kinds: ['wall'] });
  doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 3, y: 1 }], kinds: ['wall'], room: true });
  const h = new History(doc);
  h.apply(replaceWall({ id: 'w', points: [{ x: 2, y: 2 }, { x: 4, y: 2 }], kinds: ['door'] }, 'Move wall'));
  expect(doc.walls[1]).toEqual({ id: 'w', points: [{ x: 2, y: 2 }, { x: 4, y: 2 }], kinds: ['door'] });
  h.undo();
  expect(doc.walls[1]).toEqual({ id: 'w', points: [{ x: 1, y: 1 }, { x: 3, y: 1 }], kinds: ['wall'], room: true });
});

test('setWallLook restyles walls in one step and undo removes fields that were absent', () => {
  const doc = createMap({ width: 10, height: 10 });
  doc.walls.push({ id: 'a', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], kinds: ['wall'] });
  doc.walls.push({ id: 'b', points: [{ x: 0, y: 2 }, { x: 1, y: 2 }], kinds: ['wall'], style: 'rough', thickness: 'thin' });
  doc.walls.push({ id: 'c', points: [{ x: 0, y: 4 }, { x: 1, y: 4 }], kinds: ['wall'] });
  const before = structuredClone(doc.walls);
  const h = new History(doc);
  h.apply(setWallLook(['a', 'b'], { style: 'wood' }));
  expect(doc.walls[0]).toEqual({ ...before[0], style: 'wood' });
  expect(doc.walls[1]).toEqual({ ...before[1], style: 'wood' });
  expect(doc.walls[2]).toEqual(before[2]);
  expect(h.canUndo()).toBe(true);
  h.undo();
  expect(doc.walls).toEqual(before);
  expect('style' in doc.walls[0]).toBe(false);
  h.apply(setWallLook(['c'], { thickness: 'thick' }));
  expect(doc.walls[2]).toEqual({ ...before[2], thickness: 'thick' });
});

describe('paintCoverage (upper paint layers)', () => {
  const zeros = () => new Array(8).fill(0);
  it('paints onto an empty pixel', () => {
    const out = paintCoverage(zeros(), 2, 0.5);
    expect(Math.abs(out[2] - 127.5)).toBeLessThanOrEqual(0.5);
    expect(out.filter((_, i) => i !== 2).every((v) => v === 0)).toBe(true);
  });
  it('erase lowers coverage', () => {
    const px = zeros();
    px[2] = 255;
    const out = paintCoverage(px, 'erase', 0.5);
    expect(Math.abs(out[2] - 127.5)).toBeLessThanOrEqual(0.5);
    expect(out.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(255);
  });
  it('never pushes the sum past 255', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let n = 0; n < 200; n++) {
      const px = zeros();
      let left = 255;
      for (let i = 0; i < 8; i++) { const v = Math.floor(rnd() * (left + 1) * 0.5); px[i] = v; left -= v; }
      const out = paintCoverage(px, rnd() < 0.2 ? 'erase' : Math.floor(rnd() * 8), rnd());
      expect(out.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(255);
      expect(out.every((v) => v >= 0 && Number.isInteger(v))).toBe(true);
    }
  });
});

describe('commands on a wall leave the arrays they were given alone', () => {
  const given = () => {
    const kinds: WallKind[] = ['wall'], points = [{ x: 0, y: 0 }, { x: 4, y: 0 }];
    const doc = createMap({});
    doc.walls = [{ id: 'w', points, kinds }];
    return { doc, kinds, points };
  };

  it('placeOpening', () => {
    const { doc, kinds, points } = given(), h = new History(doc);
    h.apply(placeOpening('w', 0, { x: 1, y: 0 }, { x: 2, y: 0 }, 'door'));
    expect(doc.walls[0].kinds).toEqual(['wall', 'door', 'wall']);
    expect(doc.walls[0].points.map((p) => p.x)).toEqual([0, 1, 2, 4]);
    expect(kinds).toEqual(['wall']);
    expect(points).toHaveLength(2);
    h.undo();
    expect(doc.walls[0]).toEqual({ id: 'w', points, kinds: ['wall'] });
    h.redo();
    expect(doc.walls[0].kinds).toEqual(['wall', 'door', 'wall']);
  });

  it('setSegmentKind', () => {
    const { doc, kinds } = given(), h = new History(doc);
    h.apply(setSegmentKind('w', 0, 'door'));
    expect(doc.walls[0].kinds).toEqual(['door']);
    expect(kinds).toEqual(['wall']);
    h.undo();
    expect(doc.walls[0].kinds).toEqual(['wall']);
    h.redo();
    expect(doc.walls[0].kinds).toEqual(['door']);
  });
});
