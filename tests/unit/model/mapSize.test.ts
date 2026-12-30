import { describe, expect, test, vi } from 'vitest';
import { buildUvtt } from '../../../src/export/uvtt';
import { stampCave } from '../../../src/model/caves';
import { addLight, addObject, addPath, addWall, paintArea, paintGround, setCave, setRooms, updateObject } from '../../../src/model/commands';
import { segmentsOf } from '../../../src/model/geometry';
import { History, type Command } from '../../../src/model/history';
import { addLayer } from '../../../src/model/layerCommands';
import { baseGround, ensureGround, paintLayers } from '../../../src/model/layers';
import { createMap, getWeight, readGroundRect } from '../../../src/model/mapDoc';
import { keptAfterSize, lossesOf, resizeMap, sameChange, shiftOf, sidesOf, type Counted, type Keep, type SizeChange } from '../../../src/model/mapSize';
import { planRoomChange } from '../../../src/model/rooms';
import { applyEdgeChanges, unitEdges } from '../../../src/model/roomWalls';
import { brushCells, CELLS_PER_SQUARE as C, emptyMask, maskAt, readCells, stamp } from '../../../src/model/scatterMask';
import { fillSquares, rectSquares, solidSlot } from '../../../src/model/squares';
import type { MapDoc, PaintLayer, ScatterArea } from '../../../src/model/types';
import { loadProject, saveProject } from '../../../src/project/projectFile';
import { TEMPLATES } from '../../../src/templates/templates';
import { itemsInBox } from '../../../src/model/boxSelect';
import { crate, house, light, name, note, path, wall } from './items';

let ids = 0;
const newId = () => `n${ids++}`;
const to = (width: number, height: number, keepX: Keep = 0, keepY: Keep = 0): SizeChange => ({ width, height, keepX, keepY });
const none: Counted = { objects: 0, lights: 0, walls: 0, rooms: 0, paths: 0, areas: 0, names: 0, notes: 0 };

const area = (doc: MapDoc, id: string, x: number, y: number, size: number): ScatterArea => {
  const mask = emptyMask(doc);
  stamp(doc, mask, { x, y }, size, 1);
  return { id, preset: 'forest', picks: [{ asset: 'starter:tree', more: false }], density: 1, sizeMin: 1, sizeMax: 1, seed: 7, mask };
};

/** A house with one of everything around it, and an upper paint layer. */
function full(): MapDoc {
  const doc = house();
  doc.objects.push(crate('a', 4, 4), crate('b', 15.25, 12.5, { rotation: 30, z: 1 }));
  doc.lights.push(light('l', 8, 3));
  doc.walls.push(wall('hand', [14, 9], [18, 9], [18, 13.5]));
  doc.paths = [path('road', [0, 10], [12, 11], [24, 10])];
  doc.scatter = [area(doc, 's', 18, 5, 4)];
  const mask = emptyMask(doc);
  stampCave(doc, mask, { x: 4, y: 15 }, { x: 9, y: 16 }, 3, 1);
  doc.cave = { mask };
  const upper: PaintLayer = { id: 'up', kind: 'paint', name: 'Upper' };
  doc.layers.splice(1, 0, upper, { id: 'unused', kind: 'paint', name: 'Unused' });
  const g = ensureGround(doc, upper);
  g.slots[2] = 'starter:sand';
  fillSquares(doc, [{ x: 20, y: 2 }], 2, g);
  return doc;
}

test.each([
  [20, 30, 0, 0], [20, 30, 1, 5], [20, 25, 1, 2], [20, 15, 1, -2], [20, 15, 2, -5], [20, 25, 2, 5], [20, 19, 1, 0],
])('from %i to %i keeping %i moves by %i', (from, size, keep, by) => {
  expect(shiftOf({ width: from, height: 10 }, { width: size, height: 10, keepX: keep as Keep, keepY: 0 }).x).toBe(by);
  expect(shiftOf({ width: 10, height: from }, { width: 10, height: size, keepX: 0, keepY: keep as Keep }).y).toBe(by);
});

test('the sides say how many squares come or go on each', () => {
  expect(sidesOf({ width: 20, height: 20 }, to(25, 15, 1, 1))).toEqual({ left: 2, right: 3, top: -2, bottom: -3 });
  expect(sidesOf({ width: 20, height: 20 }, to(20, 19, 1, 1))).toEqual({ left: 0, right: 0, top: 0, bottom: -1 });
  expect(sidesOf({ width: 20, height: 20 }, to(30, 15, 0, 2))).toEqual({ left: 0, right: 10, top: -5, bottom: 0 });
});

test('another floor gets the same squares on the same sides, within the limits', () => {
  const open = { width: 24, height: 16 }, other = { width: 30, height: 20 };
  expect(sameChange(open, to(28, 16, 2, 0), other)).toEqual(to(34, 20, 2, 0));
  const middle = to(27, 13, 1, 1);
  expect(sidesOf(other, sameChange(open, middle, other))).toEqual(sidesOf(open, middle));
  expect(sameChange(open, to(100, 1), other)).toEqual(to(100, 5));
  expect(sameChange(open, to(4, 1), { width: 10, height: 100 })).toEqual(to(1, 85));
  expect(sameChange(open, to(24, 16, 2, 2), other)).toEqual(to(30, 20, 2, 2));
});

test('the same size is no step, and a size that no map may have is refused', () => {
  const doc = house();
  expect(resizeMap(doc, to(24, 20, 2, 1), newId)).toBeNull();
  for (const n of [0, 101, 2.5, NaN]) expect(() => resizeMap(doc, to(n, 20), newId)).toThrow(RangeError);
});

/** Every part of `now` as in `before`, `dx`, `dy` further on, and the squares around it new. */
function expectMoved(before: MapDoc, now: MapDoc, dx: number, dy: number): void {
  const at = (p: { x: number; y: number }) => ({ x: p.x + dx, y: p.y + dy });
  expect(now.objects).toEqual(before.objects.map((o) => ({ ...o, pos: at(o.pos) })));
  expect(now.lights).toEqual(before.lights.map((l) => ({ ...l, pos: at(l.pos) })));
  expect(now.walls).toEqual(before.walls.map((w) => ({ ...w, points: w.points.map(at) })));
  expect(now.paths).toEqual(before.paths?.map((p) => ({ ...p, points: p.points.map(at) })));
  const { width: w, height: h } = before, W = now.width, H = now.height;
  const r = before.rooms!, n = now.rooms!;
  const wrong: string[] = [];
  const check = (what: string, x: number, y: number, a: unknown, b: unknown) => { if (a !== b) wrong.push(`${what} ${x},${y}: ${a} not ${b}`); };
  for (let y = 0; y <= H; y++) for (let x = 0; x <= W; x++) {
    const ox = x - dx, oy = y - dy, inX = ox >= 0 && ox < w, inY = oy >= 0 && oy < h;
    if (x < W && y < H) {
      check('id', x, y, n.ids[y * W + x], inX && inY ? r.ids[oy * w + ox] : 0);
      check('roof', x, y, n.roofs![y * W + x], inX && inY ? r.roofs![oy * w + ox] : 0);
      if (inX && inY) for (const [i, l] of paintLayers(before).entries()) {
        const g = paintLayers(now)[i].ground;
        if (l.ground) check(`layer ${i}`, x, y, solidSlot(now, { x, y }, g), solidSlot(before, { x: ox, y: oy }, l.ground));
      } else {
        check('base', x, y, solidSlot(now, { x, y }), 0);
        check('upper', x, y, readGroundRect(now, { mx: x * 16, my: y * 16, w: 16, h: 16 }, paintLayers(now)[1].ground).some((p) => p.some((v) => v !== 0)), false);
      }
    }
    if (x < W) check('h', x, y, n.h[y * W + x], inX && oy >= 0 && oy <= h ? r.h[oy * w + ox] : 0);
    if (y < H) check('v', x, y, n.v[y * (W + 1) + x], inY && ox >= 0 && ox <= w ? r.v[oy * (w + 1) + ox] : 0);
  }
  for (let y = 0; y < H * C; y++) for (let x = 0; x < W * C; x++) {
    const p = { x: (x + 0.5) / C, y: (y + 0.5) / C }, q = { x: p.x - dx, y: p.y - dy };
    check('cave', p.x, p.y, maskAt(now, now.cave!.mask, p), maskAt(before, before.cave!.mask, q));
    check('area', p.x, p.y, maskAt(now, now.scatter![0].mask, p), maskAt(before, before.scatter![0].mask, q));
  }
  expect(wrong).toEqual([]);
}

test('growing on all sides moves everything and paints new squares with the base', () => {
  const doc = full(), before = structuredClone(doc);
  resizeMap(doc, to(31, 25, 1, 1), newId)!.do(doc);
  expect([doc.width, doc.height, doc.origin]).toEqual([31, 25, { x: 3, y: 2 }]);
  expectMoved(before, doc, 3, 2);
  // Soft paint is moved pixel by pixel, both splat maps alike.
  expect(readGroundRect(doc, { mx: 48, my: 32, w: 24 * 16, h: 20 * 16 })).toEqual(baseGround(before).weights);
  expect(baseGround(doc).weights[1]).toHaveLength(31 * 25 * 256 * 4);
  expect(getWeight(doc, 0, 0, 0)).toBe(255);
  expect('ground' in doc.layers[2]).toBe(false);
  expect(doc.layers.map((l) => l.id)).toEqual(before.layers.map((l) => l.id));
});

test('new squares take the first texture the base uses', () => {
  const doc = createMap({ width: 2, height: 2 }), g = baseGround(doc);
  g.slots = [null, null, null, null, null, 'starter:sand', null, 'starter:dirt'];
  resizeMap(doc, to(3, 2), newId)!.do(doc);
  expect(solidSlot(doc, { x: 2, y: 1 })).toBe(5);
  expect(solidSlot(doc, { x: 1, y: 1 })).toBe(0);
});

test('growing back to the first size gives the first map', () => {
  const doc = full(), before = structuredClone(doc);
  resizeMap(doc, to(27, 20, 2), newId)!.do(doc);
  expect(doc.origin).toEqual({ x: 3, y: 0 });
  resizeMap(doc, to(24, 20, 2), newId)!.do(doc);
  expect(doc).toEqual(before);
  expect('origin' in doc).toBe(false);
});

test('rock that fills the map fills the new squares; a cave cut off whole is no cave', () => {
  const doc = createMap({ width: 10, height: 10 }), mask = emptyMask(doc);
  stampCave(doc, mask, { x: 8, y: 8 }, { x: 8, y: 8 }, 2, 1);
  doc.cave = { mask, fill: true };
  const h = new History(doc);
  h.apply(resizeMap(doc, to(5, 5), newId)!);
  expect(doc.cave).toEqual({ mask: new Uint8Array(40 * 40), fill: true });
  h.undo();
  doc.cave = { mask };
  h.apply(resizeMap(doc, to(5, 5), newId)!);
  expect('cave' in doc).toBe(false);
  h.undo();
  expect(doc.cave).toEqual({ mask });
});

describe('cutting', () => {
  /** Rooms of 2..9 by 2..6 in thick wood, and a stone one below. */
  const rooms = () => {
    const doc = createMap({ width: 20, height: 14 });
    for (const [a, b, look] of [[{ x: 2, y: 2 }, { x: 9, y: 6 }, { style: 'wood', thickness: 'thick' }], [{ x: 2, y: 9 }, { x: 5, y: 11 }, { style: 'rough', thickness: 'thin' }]] as const) {
      const { next, added, removed } = planRoomChange(doc, rectSquares(a, b), 'add', 'slate');
      setRooms(next, applyEdgeChanges(doc.walls, added, removed, newId, look)).do(doc);
    }
    return doc;
  };
  /** The room edges the flags name, and those the walls run along. */
  const edges = (doc: MapDoc) => {
    const { width: w, rooms: r } = doc, flags: string[] = [];
    r!.h.forEach((v, i) => v && flags.push(`h${i % w},${Math.floor(i / w)}`));
    r!.v.forEach((v, i) => v && flags.push(`v${i % (w + 1)},${Math.floor(i / (w + 1))}`));
    return { flags: flags.sort(), walls: doc.walls.flatMap((x) => unitEdges(x)!).map((e) => `${e.dir}${e.x},${e.y}`).sort() };
  };

  test.each([
    ['right', to(6, 14), (x: number) => x === 6], ['left', to(14, 14, 2), (x: number) => x === 0],
  ])('a room cut in two on the %s is closed by a wall in its own look', (_side, c, onCut) => {
    const doc = rooms();
    // One side in another look: the wall along the cut takes the look most of the outline has.
    const top = doc.walls.find((w) => w.points.every((p) => p.y === 2))!;
    top.style = 'masonry';
    resizeMap(doc, c, newId)!.do(doc);
    const { flags, walls } = edges(doc);
    expect(walls).toEqual(flags);
    const cut = doc.walls.filter((w) => w.style === 'wood' && w.points.every((p) => onCut(p.x)));
    expect(cut).toHaveLength(1);
    expect(cut[0]).toMatchObject({ room: true, thickness: 'thick', kinds: ['wall'] });
    expect(cut[0].points.map((p) => p.y).sort()).toEqual([2, 7]);
    expect(doc.rooms!.roofs!.every((r, i) => !r === !doc.rooms!.ids[i])).toBe(true);
  });

  test.each([
    ['at the top', to(20, 10, 0, 2), ['h2,0', 'h9,0']],
    ['at the bottom', to(20, 10), ['h2,10', 'h5,10']],
    ['at a corner', to(16, 10, 2, 2), ['h0,0', 'h5,0', 'v0,0', 'v0,2', 'v0,5', 'v0,7']],
  ])('rooms cut %s have a wall wherever their squares end', (_side, c, onCut) => {
    const doc = rooms();
    resizeMap(doc, c, newId)!.do(doc);
    const { flags, walls } = edges(doc);
    expect(walls).toEqual(flags);
    expect(walls).toEqual(expect.arrayContaining(onCut));
    // Every side of a room square without the same room beyond it.
    const { width: w, height: h, rooms: r } = doc, id = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : r!.ids[y * w + x]);
    const ends: string[] = [];
    for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) {
      if (id(x, y) !== id(x, y - 1)) ends.push(`h${x},${y}`);
      if (id(x, y) !== id(x - 1, y)) ends.push(`v${x},${y}`);
    }
    expect(walls).toEqual(ends.sort());
  });

  test('a room wall standing on the cut line keeps its door and its look', () => {
    const doc = rooms();
    doc.walls.push({ ...wall('inner', [5, 2], [5, 4], [5, 5], [5, 7]), kinds: ['wall', 'door', 'wall'], room: true, style: 'rough', thickness: 'thin' });
    resizeMap(doc, to(5, 14), newId)!.do(doc);
    const cut = doc.walls.filter((w) => w.points.every((p) => p.x === 5) && w.points[0].y < 8);
    expect(cut.map((w) => [w.id, w.kinds, w.points.map((p) => p.y), w.style, w.thickness])).toEqual([['inner', ['wall', 'door', 'wall'], [2, 4, 5, 7], 'rough', 'thin']]);
    const { flags, walls } = edges(doc);
    expect(walls).toEqual(flags);
  });

  test('a room with hand-drawn walls around it is closed in their look', () => {
    const doc = rooms();
    doc.walls = [{ ...wall('ring', [2, 2], [10, 2], [10, 7], [2, 7], [2, 2]), style: 'battlement' }];
    resizeMap(doc, to(6, 14), newId)!.do(doc);
    expect(doc.walls.filter((w) => w.room)).toMatchObject([{ style: 'battlement', points: [{ x: 6, y: 2 }, { x: 6, y: 7 }] }]);
    expect(doc.walls[0]).toMatchObject({ id: 'ring', points: [{ x: 2, y: 2 }, { x: 6, y: 2 }] });
    expect(doc.walls[1]).toMatchObject({ points: [{ x: 6, y: 7 }, { x: 2, y: 7 }, { x: 2, y: 2 }] });
  });

  test('walls keep their ids when no room is cut', () => {
    const doc = rooms(), was = doc.walls.map((w) => w.id);
    resizeMap(doc, to(10, 12), newId)!.do(doc);
    expect(doc.walls.map((w) => w.id)).toEqual(was);
    expect(edges(doc).walls).toEqual(edges(doc).flags);
  });

  test('what goes and what is cut is counted', () => {
    const doc = house(30, 20);
    doc.layers.find((l) => l.kind === 'lights')!.hidden = true;
    doc.layers.push({ id: 'far', kind: 'objects', name: 'Far', hidden: true, locked: true });
    for (let i = 0; i < 14; i++) doc.objects.push(crate(`o${i}`, 22 + (i % 7), 3 + i, i % 2 ? { layer: 'far' } : {}));
    doc.objects.push(crate('near', 9, 9));
    doc.lights.push(light('in', 8, 4), light('out1', 25, 4), light('out2', 12, 4));
    doc.walls.push(wall('cut', [3, 15], [20, 15]), wall('gone', [15, 3], [15, 9]), wall('stays', [1, 12], [8, 12]));
    doc.paths = [path('cut', [0, 18], [30, 18]), path('gone', [20, 1], [29, 12]), path('stays', [1, 13], [8, 13])];
    doc.scatter = [area(doc, 'cut', 9, 16, 4), area(doc, 'gone', 25, 16, 4), area(doc, 'stays', 3, 9, 2)];
    // The second room is 7..10 wide, so 9 cuts it; the first one stays.
    const c = to(9, 20);
    expect(lossesOf(doc, c)).toEqual({
      gone: { ...none, objects: 14, lights: 2, walls: 1, paths: 1, areas: 1 },
      cut: { ...none, walls: 1, rooms: 1, paths: 1, areas: 1 },
    });
    expect(lossesOf(doc, to(6, 20)).gone.rooms).toBe(1);
    expect(lossesOf(doc, to(6, 20)).cut.rooms).toBe(1);
    expect(lossesOf(doc, to(40, 30, 1, 1))).toEqual({ gone: none, cut: none });
    resizeMap(doc, c, newId)!.do(doc);
    expect(doc.objects.map((o) => o.id)).toEqual(['near']);
    expect(doc.lights.map((l) => l.id)).toEqual(['in']);
    expect(doc.walls.filter((w) => !w.room).map((w) => w.id)).toEqual(['cut', 'stays']);
    expect(doc.paths!.map((p) => p.id)).toEqual(['cut', 'stays']);
    expect(doc.paths![0].points).toEqual([{ x: 0, y: 18 }, { x: 30, y: 18 }]);
    expect(doc.scatter!.map((a) => a.id)).toEqual(['cut', 'stays']);
    expect(lossesOf(doc, to(9, 30))).toEqual({ gone: none, cut: none });
  });

  test('a room wall standing away from its room is counted and cut like any other', () => {
    const doc = rooms();
    doc.walls.push({ ...wall('stray', [12, 1], [16, 1]), room: true });
    expect(lossesOf(doc, to(14, 14)).cut).toEqual({ ...none, walls: 1 });
    expect(lossesOf(doc, to(11, 14)).gone).toEqual({ ...none, walls: 1 });
    resizeMap(doc, to(14, 14), newId)!.do(doc);
    expect(doc.walls.find((w) => w.id === 'stray')!.points).toEqual([{ x: 12, y: 1 }, { x: 14, y: 1 }]);
  });

  test('a road counts by its whole width, round ends and bends included', () => {
    const doc = createMap({ width: 20, height: 20 });
    const lost = (...ps: [number, number][]) => {
      doc.paths = [path('p', ...ps)]; // two squares wide
      const { gone, cut } = lossesOf(doc, to(10, 20));
      return gone.paths ? 'gone' : cut.paths ? 'cut' : 'whole';
    };
    expect(lost([2, 5], [9, 5])).toBe('whole');
    expect(lost([2, 5], [9.1, 5])).toBe('cut');
    expect(lost([10.9, 5], [15, 5])).toBe('cut');
    expect(lost([11, 5], [15, 5])).toBe('gone');
    expect(lost([8.5, 5], [8.8, 10], [8.5, 15])).toBe('whole');
    expect(lost([6, 5], [8.9, 9], [8.9, 11], [6, 15])).toBe('cut');
    // Past the new map's corner, close enough to show there or not.
    const corner = (...ps: [number, number][]) => { doc.paths = [path('p', ...ps)]; return lossesOf(doc, to(10, 10)); };
    expect(corner([15, 6], [6, 15])).toEqual({ gone: none, cut: { ...none, paths: 1 } });
    expect(corner([16, 6], [6, 16])).toEqual({ gone: { ...none, paths: 1 }, cut: none });
    // Off the map before: nothing is lost.
    expect(lost([22, 5], [30, 5])).toBe('whole');
    expect(lost([2, 25], [18, 25])).toBe('whole');
  });

  test('things on the new edge stay, things already off the map are left alone', () => {
    const doc = createMap({ width: 20, height: 20 });
    doc.objects = [crate('edge', 10, 5), crate('past', 10.01, 5), crate('off', 21, 5), crate('above', 3, -1), crate('oldEdge', 20, 20)];
    doc.lights = [light('edge', 4, 10), light('past', 4, 10.5), light('off', -2, 3)];
    doc.walls = [wall('edge', [10, 2], [10, 8]), wall('off', [22, 1], [25, 1]), wall('partlyOff', [2, -3], [2, 5]), wall('past', [11, 2], [11, 8])];
    doc.paths = [path('off', [25, 2], [25, 9])];
    const c = to(10, 10);
    expect(lossesOf(doc, c)).toEqual({ gone: { ...none, objects: 2, lights: 1, walls: 1 }, cut: none });
    resizeMap(doc, c, newId)!.do(doc);
    expect(doc.objects.map((o) => o.id)).toEqual(['edge', 'off', 'above']);
    expect(doc.lights.map((l) => l.id)).toEqual(['edge', 'off']);
    expect(doc.walls).toEqual([wall('edge', [10, 2], [10, 8]), wall('off', [22, 1], [25, 1]), wall('partlyOff', [2, -3], [2, 5])]);
    expect(doc.paths).toHaveLength(1);
  });

  test('the last area and road take their lists with them, and Undo brings them back', () => {
    const doc = createMap({ width: 20, height: 20 });
    doc.scatter = [area(doc, 's', 15, 15, 3)];
    doc.paths = [path('p', [14, 14], [18, 18])];
    const before = structuredClone(doc), h = new History(doc);
    h.apply(resizeMap(doc, to(10, 10), newId)!);
    expect('scatter' in doc || 'paths' in doc).toBe(false);
    h.undo();
    expect(doc).toEqual(before);
  });
});

test('a road point far off the map stays within what a file may hold', () => {
  const doc = createMap({ width: 20, height: 20 });
  doc.paths = [path('p', [2, 2], [1020, -1000])];
  resizeMap(doc, to(10, 10, 2, 2), newId)!.do(doc);
  resizeMap(doc, to(100, 10, 2, 0), newId)!.do(doc);
  resizeMap(doc, to(1, 1, 0, 2), newId)!.do(doc);
  expect(() => loadProject(saveProject(doc, new Map()))).not.toThrow();
});

test('undo puts back the very parts that were there, redo the very new ones', () => {
  const doc = full(), h = new History(doc);
  const parts = () => [doc.objects, doc.objects[0], doc.lights[0], doc.walls[0], doc.paths![0], doc.scatter![0], doc.rooms, doc.cave, ...paintLayers(doc).map((l) => l.ground)];
  const hand = () => doc.walls.find((w) => w.id === 'hand')!;
  const layers = [...doc.layers], old = parts(), oldHand = hand();
  h.apply(resizeMap(doc, to(20, 18, 2, 1), newId)!);
  const cut = parts();
  // Tools write into what is on the map, so nothing of it is shared with what the step holds.
  cut.forEach((p, i) => p && expect(p).not.toBe(old[i]));
  expect(hand()).not.toBe(oldHand);
  expect(hand().points).not.toBe(oldHand.points);
  expect(hand().kinds).not.toBe(oldHand.kinds);
  h.undo();
  parts().forEach((p, i) => expect(p).toBe(old[i]));
  h.redo();
  parts().forEach((p, i) => expect(p).toBe(cut[i]));
  doc.layers.forEach((l, i) => expect(l).toBe(layers[i]));
});

test('a paint layer first used after the change is put away by Undo and comes back by Redo', () => {
  const doc = createMap({ width: 6, height: 6 }), h = new History(doc);
  h.apply(addLayer({ id: 'up', kind: 'paint', name: 'Up' }, 1));
  h.apply(resizeMap(doc, to(8, 8), newId)!);
  const rect = { mx: 0, my: 0, w: 1, h: 1 };
  h.apply(paintGround(rect, [new Uint8ClampedArray(4), new Uint8ClampedArray(4)], [new Uint8ClampedArray([0, 255, 0, 0]), new Uint8ClampedArray(4)], 'up'));
  h.undo(); h.undo();
  expect('ground' in doc.layers[1]).toBe(false);
  h.redo(); h.redo();
  expect(getWeight(doc, 1, 0, 0, (doc.layers[1] as PaintLayer).ground)).toBe(255);
});

test('undo and redo through size changes, painting, rooms and moves', () => {
  // Zip entries carry the time.
  vi.useFakeTimers({ now: new Date('2026-01-01T12:00:00') });
  try {
    let seed = 20261224;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
    const doc = createMap({ width: 10, height: 8 }), h = new History(doc, 1000);
    // Used from the start: undoing a layer's first stroke leaves it an empty ground, size change or not.
    const up: PaintLayer = { id: 'up', kind: 'paint', name: 'Up' };
    doc.layers.splice(1, 0, up);
    ensureGround(doc, up);
    const somewhere = () => ({ x: rnd() * doc.width, y: rnd() * doc.height });
    const steps: (() => Command | null)[] = [
      () => {
        const c: SizeChange = { width: int(1, 14), height: int(1, 14), keepX: int(0, 2) as Keep, keepY: int(0, 2) as Keep };
        const lost = lossesOf(doc, c), n = { objects: doc.objects.length, lights: doc.lights.length, paths: doc.paths?.length ?? 0, areas: doc.scatter?.length ?? 0, rooms: new Set(doc.rooms?.ids.filter((i) => i)).size };
        const cmd = resizeMap(doc, c, newId);
        // What was counted is what goes.
        cmd?.do(doc);
        const left = { objects: doc.objects.length, lights: doc.lights.length, paths: doc.paths?.length ?? 0, areas: doc.scatter?.length ?? 0, rooms: new Set(doc.rooms?.ids.filter((i) => i)).size };
        for (const k of Object.keys(n) as (keyof typeof n)[]) expect(n[k] - left[k], k).toBe(lost.gone[k]);
        cmd?.undo(doc);
        return cmd;
      },
      () => {
        const layer = paintLayers(doc)[int(0, 1)], g = structuredClone(layer.ground!);
        const x = int(0, doc.width - 1), y = int(0, doc.height - 1), rect = { mx: x * 16, my: y * 16, w: 16, h: 16 };
        const before = readGroundRect(doc, rect, g);
        fillSquares(doc, [{ x, y }], int(0, 7), g);
        return paintGround(rect, before, readGroundRect(doc, rect, g), layer.id);
      },
      () => {
        const a = { x: int(0, doc.width - 1), y: int(0, doc.height - 1) }, b = { x: a.x + int(0, 4), y: a.y + int(0, 4) };
        const { next, added, removed } = planRoomChange(doc, rectSquares(a, b), rnd() < 0.8 ? 'add' : 'erase', rnd() < 0.5 ? 'thatch' : null);
        return setRooms(next, applyEdgeChanges(doc.walls, added, removed, newId, { style: 'wood', thickness: 'thick' }));
      },
      () => { const p = somewhere(); return addObject(crate(newId(), p.x, p.y)); },
      () => (doc.objects.length ? updateObject(doc.objects[int(0, doc.objects.length - 1)].id, { pos: somewhere(), rotation: int(0, 359) }) : null),
      () => { const p = somewhere(); return addLight(light(newId(), p.x, p.y)); },
      () => { const p = somewhere(), q = somewhere(); return rnd() < 0.5 ? addWall(wall(newId(), [p.x, p.y], [q.x, q.y])) : addPath(path(newId(), [p.x, p.y], [q.x, q.y])); },
      () => {
        const mask = doc.cave?.mask.slice() ?? emptyMask(doc);
        stampCave(doc, mask, somewhere(), somewhere(), 2, 1);
        return setCave({ ...doc.cave, mask });
      },
      () => {
        const a = doc.scatter?.[0], p = somewhere();
        if (!a) return { label: 'Add', do: (d) => void (d.scatter = [area(d, 'wood', d.width / 2, d.height / 2, 3)]), undo: (d) => void delete d.scatter };
        const r = brushCells(doc, p, 2)!, mask = a.mask.slice();
        stamp(doc, mask, p, 2, 1);
        return paintArea(a.id, r, readCells(doc, a.mask, r), readCells(doc, mask, r));
      },
    ];
    const save = () => Buffer.from(saveProject(doc, new Map())).toString('base64');
    const saved = [save()];
    let sizes = 0;
    while (saved.length <= 300) {
      const pick = rnd() < 0.2 ? 0 : int(1, steps.length - 1), c = steps[pick]();
      if (!c) continue;
      if (pick === 0) sizes++;
      h.apply(c);
      saved.push(save());
    }
    expect(sizes).toBeGreaterThan(30);
    expect(() => loadProject(saveProject(doc, new Map()))).not.toThrow();
    const wrong: string[] = [];
    for (let round = 0; round < 2; round++) {
      for (let i = 299; i >= 0; i--) { h.undo(); if (save() !== saved[i]) wrong.push(`undo to ${i}`); }
      expect(h.canUndo()).toBe(false);
      for (let i = 1; i <= 300; i++) { h.redo(); if (save() !== saved[i]) wrong.push(`redo to ${i}`); }
    }
    expect(wrong).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
}, 120_000);

test('the step counts the memory it holds', () => {
  const doc = full(), r = doc.rooms!;
  const held = paintLayers(doc).reduce((n, l) => n + (l.ground ? l.ground.weights[0].byteLength * 2 : 0), 0)
    + doc.scatter![0].mask.byteLength + doc.cave!.mask.byteLength + r.ids.byteLength + r.h.byteLength + r.v.byteLength + r.roofs!.byteLength;
  const h = new History(doc);
  h.apply(resizeMap(doc, to(100, 100), newId)!);
  expect(Math.abs(h.bytes / held - 1)).toBeLessThan(0.01);
  // The same after Undo and Redo.
  const bytes = h.bytes;
  h.undo(); h.redo();
  expect(h.bytes).toBe(bytes);
});

describe('the Roll20 file moves with the map', () => {
  test.each(TEMPLATES.map((t) => [t.id, t] as const))('%s', (_id, t) => {
    const doc = t.build();
    // The cave's own lines follow from the ground around it; this is about what is stored.
    const file = () => { const { cave: _cave, ...d } = doc; return buildUvtt(d, '', 70); };
    const before = file(), at = (p: { x: number; y: number }) => ({ x: p.x + 4, y: p.y + 3 });
    resizeMap(doc, to(doc.width + 4, doc.height + 3, 2, 2), newId)!.do(doc);
    const now = file();
    expect(now.resolution.map_size).toEqual({ x: t.width + 4, y: t.height + 3 });
    const near = (a: { x: number; y: number }[], b: { x: number; y: number }[]) => a.length === b.length && a.every((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y) < 1e-6);
    expect(now.line_of_sight).toHaveLength(before.line_of_sight.length);
    now.line_of_sight.forEach((l, i) => expect(near(l, before.line_of_sight[i].map(at)), `line ${i}`).toBe(true));
    expect(now.portals).toHaveLength(before.portals.length);
    now.portals.forEach((p, i) => {
      const o = before.portals[i];
      expect(near([p.position, ...p.bounds], [o.position, ...o.bounds].map(at)), `portal ${i}`).toBe(true);
      expect([p.closed, p.rotation.toFixed(6)]).toEqual([o.closed, o.rotation.toFixed(6)]);
    });
    expect(now.lights).toHaveLength(before.lights.length);
    now.lights.forEach((l, i) => {
      expect(near([l.position], [at(before.lights[i].position)]), `light ${i}`).toBe(true);
      expect({ ...l, position: 0 }).toEqual({ ...before.lights[i], position: 0 });
    });
  });
});

test.each(TEMPLATES.map((t) => [t.id, t] as const))('%s cut in the middle opens again, with nothing past its edge', (_id, t) => {
  const doc = t.build(), h = new History(doc), c = to(Math.ceil(t.width / 2), Math.ceil(t.height / 2), 1, 1);
  const lost = lossesOf(doc, c), n = { objects: doc.objects.length, hand: doc.walls.filter((w) => !w.room).length, paths: doc.paths?.length ?? 0 };
  h.apply(resizeMap(doc, c, newId)!);
  expect(doc.objects).toHaveLength(n.objects - lost.gone.objects);
  expect(new Set(doc.walls.filter((w) => !w.room).map((w) => w.id)).size).toBeGreaterThanOrEqual(n.hand - lost.gone.walls);
  expect(doc.paths?.length ?? 0).toBe(n.paths - lost.gone.paths);
  for (const { a, b } of doc.walls.flatMap(segmentsOf)) for (const p of [a, b]) expect(p.x >= 0 && p.y >= 0 && p.x <= c.width && p.y <= c.height).toBe(true);
  expect(new Set(doc.walls.map((w) => w.id)).size).toBe(doc.walls.length);
  expect(loadProject(saveProject(doc, new Map())).doc.origin).toEqual(shiftOf(t, c));
});

test('1x1 and 100x100 work', () => {
  const doc = full(), before = structuredClone(doc), h = new History(doc);
  const opens = () => expect(loadProject(saveProject(doc, new Map())).doc).toMatchObject({ width: doc.width, height: doc.height });
  for (const keep of [0, 1, 2] as const) {
    h.apply(resizeMap(doc, to(1, 1, keep, keep), newId)!);
    opens();
    h.apply(resizeMap(doc, to(100, 100, keep, keep), newId)!);
    opens();
    h.undo();
    h.undo();
    expect(doc).toEqual(before);
  }
});

test('when a cut gives the walls of a picked room other ids, nothing stays picked: the furniture would move alone', () => {
  const make = () => { const doc = full(); return { doc, rooms: doc.walls.filter((w) => w.room).map((w) => w.id), walls: doc.walls }; };
  const cut = to(9, 20), kept = (doc: MapDoc, ids: string[], c: SizeChange) => { const { walls } = doc; new History(doc).apply(resizeMap(doc, c, newId)!); return keptAfterSize(doc, walls, ids); };
  const a = make(), whole = itemsInBox(a.doc, { x: 1.5, y: 1.5, w: 10, h: 6 });
  expect(whole).toEqual(expect.arrayContaining([...a.rooms, 'a', 'l']));
  expect(kept(a.doc, whole, cut)).toEqual([]);
  // One wall that changes, or that stays beside a room that is cut, is enough. One of the other room only is what it was.
  const at = (doc: MapDoc, f: (p: { x: number; y: number }) => boolean) => doc.walls.filter((w) => w.room && w.points.every(f)).map((w) => w.id);
  for (const [f, stays] of [[(p) => p.x === 11, false], [(p) => p.x === 7, false], [(p) => p.x === 2, true]] as [(p: { x: number }) => boolean, boolean][]) {
    const b = make(), side = at(b.doc, f);
    expect(side).toHaveLength(1);
    expect(kept(b.doc, [...side, 'a'], cut)).toEqual(stays ? [...side, 'a'] : []);
  }
  // A house that stands on hand-drawn walls keeps those of its own when it is cut, but gets a new one, which isn't picked.
  const h = make(), row = at(h.doc, (p) => p.x === 7);
  h.doc.walls = h.doc.walls.filter((w) => !w.room || row.includes(w.id));
  expect(kept(h.doc, [...row, 'a'], cut)).toEqual([]);
  // Without a room wall what is still there stays, also when a wall drawn by hand is cut off, and roofs go by square.
  const c = make();
  expect(kept(c.doc, ['a', 'hand', 'b', 'roof:50'], cut)).toEqual(['a']);
  // More squares, or fewer where no room is, leave the house as it was.
  for (const change of [to(30, 25, 2, 2), to(12, 20)]) {
    const d = make();
    expect(kept(d.doc, [...d.rooms, 'a'], change)).toEqual([...d.rooms, 'a']);
  }
});

test('names and notes outside the new size go, the others move along, and the marks of the lists stay', () => {
  const doc = createMap({ width: 20, height: 20 });
  doc.names = { hidden: true, items: [name('in', 12, 12), name('out', 2, 12)] };
  doc.notes = { locked: true, items: [note('n1', 3, 3), note('n2', 12, 19, { number: 2 }), note('n3', 1, 1, { number: 3 })] };
  const before = structuredClone(doc), c = to(10, 20, 2, 2);
  expect(lossesOf(doc, c)).toEqual({ gone: { ...none, names: 1, notes: 2 }, cut: none });
  const h = new History(doc);
  h.apply(resizeMap(doc, c, newId)!);
  expect(doc.names).toEqual({ hidden: true, items: [name('in', 2, 12)] });
  expect(doc.notes).toEqual({ locked: true, items: [note('n2', 2, 19, { number: 2 })] });
  h.undo();
  expect([doc.names, doc.notes]).toEqual([before.names, before.notes]);
  // Without any left and without a mark there is no list.
  doc.names = { items: [name('out', 2, 12)] };
  delete doc.notes;
  h.apply(resizeMap(doc, c, newId)!);
  expect(['names' in doc, 'notes' in doc]).toEqual([false, false]);
  h.undo();
  expect([doc.names?.items.length, 'notes' in doc]).toEqual([1, false]);
});
