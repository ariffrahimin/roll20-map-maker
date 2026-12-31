import { describe, expect, test } from 'vitest';
import { buildUvtt } from '../../../src/export/uvtt';
import { itemsInBox, type Box } from '../../../src/model/boxSelect';
import { History } from '../../../src/model/history';
import { baseGround, ensureGround } from '../../../src/model/layers';
import { getWeight, setWeights } from '../../../src/model/mapDoc';
import { PATH_POINT_MARGIN } from '../../../src/model/pathStyles';
import { placeItems, type Placed } from '../../../src/model/placeItems';
import { moveBy, putEdge, putObject, putPoint, putSquare, turnBox, type Placement, type TurnWay } from '../../../src/model/placement';
import { roofGroups } from '../../../src/model/roofs';
import { dominantSlot, fillSquares, rectSquares, squareAt, type Square } from '../../../src/model/squares';
import { turnItems } from '../../../src/model/turnItems';
import type { MapDoc, PaintLayer, Vec2 } from '../../../src/model/types';
import { wholeRooms } from '../../../src/model/wholeRooms';
import { MapBuilder } from '../../../src/templates/builder';
import { areaBoxes } from '../../../src/model/areas';
import { grove, wood } from './woods';
import { bytes, checkRooms, crate, edgeName, light, path, roomEdges, snapshot, wall } from './items';

let n = 0;
const nextId = () => `new-${n++}`;
const NO_ROOM = { notice: 'There is no room to turn this on the map' };

/** The box around the house, and its squares: an L, with nothing in its lower right. */
const BOX: Box = { x: 8, y: 6, w: 5, h: 4 };
const L = [...rectSquares({ x: 8, y: 6 }, { x: 12, y: 7 }), ...rectSquares({ x: 8, y: 8 }, { x: 9, y: 9 })];

/** An L-shaped house of two rooms on grass, with doors, a window, a half-painted floor, a bench of hand-drawn wall, furniture, a light and a trail. */
function house(): MapDoc {
  const doc = new MapBuilder('H', 24, 20, 'grass')
    .room(8, 6, 12, 7, { floor: 'wood-planks', roof: 'thatch' }).room(8, 8, 9, 9, { floor: 'flagstone', roof: 'slate', style: 'wood', thickness: 'thick' })
    .opening('door', 8.5, 8).opening('window', 11.5, 6).opening('door', 8, 9.5).opening('opening', 12.5, 8).doc;
  const g = baseGround(doc), slot = g.slots.indexOf('starter:flagstone');
  // Half of square 11, 7 is flagstone, thinning out to the right, up to a slanted edge.
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16 - y; x++) {
      const w = new Array<number>(8).fill(0);
      w[slot] = 255 - x * 9;
      w[g.slots.indexOf('starter:wood-planks')] = x * 9;
      setWeights(doc, 11 * 16 + x, 7 * 16 + y, w);
    }
  }
  doc.objects.push(crate('chair', 12.25, 6.5, { asset: 'starter:chair', rotation: 30 }), crate('pillar', 9.3, 8.6, { asset: 'starter:pillar', rotation: 22.3, flipX: true }), crate('tree', 20, 3));
  doc.lights.push(light('lamp', 8.5, 9.5));
  doc.paths = [path('trail', [8.5, 9.5], [8.5, 6.5], [11, 6.5])];
  doc.walls.push({ ...wall('bench', [10, 6.5], [11, 6.5], [11, 7.25]), kinds: ['wall', 'window'], style: 'rough' });
  return doc;
}
const inHouse = (doc: MapDoc) => itemsInBox(doc, { x: 7.5, y: 5.5, w: 6, h: 5 });

/** Turns `ids`, checks that the plan leaves the map alone and that Undo and Redo work, and leaves them turned. */
function turn(doc: MapDoc, ids: string[], way: TurnWay) {
  const before = snapshot(doc), p = turnItems(doc, ids, way, nextId);
  if (!p || 'notice' in p) throw new Error(`can't turn: ${JSON.stringify(p)}`);
  expect(snapshot(doc)).toEqual(before);
  const h = new History(doc);
  h.apply(p.command);
  expect(p.command.label).toBe(way === 'mirror' ? 'Mirror' : 'Turn');
  const after = snapshot(doc);
  h.undo();
  expect(snapshot(doc)).toEqual(before);
  expect(h.canUndo()).toBe(false);
  h.redo();
  expect(snapshot(doc)).toEqual(after);
  return p;
}
/** Turns once for each way, each time with what the last turn selected. */
function turnAll(doc: MapDoc, ids: string[], ways: TurnWay[]): string[] {
  return ways.reduce((sel, way) => turn(doc, sel, way).ids, ids);
}

const at = (doc: MapDoc, s: Square) => s.y * doc.width + s.x;
const textureAt = (doc: MapDoc, p: Vec2) => baseGround(doc).slots[dominantSlot(doc, squareAt(p))];
/** Each room edge of the map as text, placed by `p`. */
const edgesOf = (doc: MapDoc, p?: Placement) => roomEdges(doc).map((e) => (p ? putEdge(p, e) : e)).map((e) => `${edgeName(e)} ${e.kind} ${e.look.style} ${e.look.thickness}`).sort();
/** What blocks sight in Roll20, with its doors and lights, placed by `p`: every piece on its own, whichever way it runs. */
function sight(doc: MapDoc, p?: Placement): string[] {
  const u = buildUvtt(doc, '', 70);
  const point = (q: Vec2) => { const { x, y } = p ? putPoint(p, q) : q; return `${x.toFixed(4)},${y.toFixed(4)}`; };
  const piece = (a: Vec2, b: Vec2) => [point(a), point(b)].sort().join(' ');
  return [
    ...u.line_of_sight.flatMap((line) => line.slice(1).map((b, i) => `wall ${piece(line[i], b)}`)),
    ...u.portals.map((x) => `portal ${x.closed} ${point(x.position)} ${piece(x.bounds[0], x.bounds[1])}`),
    ...u.lights.map((l) => `light ${point(l.position)} ${l.range}`),
  ].sort();
}

describe('a house', () => {
  test.each(['right', 'left', 'mirror'] as const)('turned %s keeps everything on its square', (way) => {
    const doc = house(), was = house(), p = turnBox(BOX, way);
    // Things that stay would be placed too.
    doc.objects.pop(); was.objects.pop();
    turn(doc, inHouse(doc), way);
    expect(doc.objects).toEqual(was.objects.map((o) => ({ ...o, ...putObject(p, o) })));
    expect(doc.lights).toEqual(was.lights.map((l) => ({ ...l, pos: putPoint(p, l.pos) })));
    expect(doc.paths).toEqual(was.paths!.map((r) => ({ ...r, points: r.points.map((q) => putPoint(p, q)) })));
    for (const [now, old] of [[doc.objects, was.objects], [doc.lights, was.lights]]) {
      now.forEach((o, i) => {
        expect(textureAt(doc, o.pos)).toBe(textureAt(was, old[i].pos));
        const room = doc.rooms!.ids[at(doc, squareAt(o.pos))];
        expect(room).toBeGreaterThan(0);
        expect(room).toBe(was.rooms!.ids[at(was, squareAt(old[i].pos))]);
      });
    }
    // Rooms and roofs lie on the turned squares and nowhere else; the ground left behind is grass.
    const landed = new Map(L.map((s) => [at(doc, putSquare(p, s)), at(was, s)]));
    doc.rooms!.ids.forEach((id, i) => {
      const from = landed.get(i);
      expect(id).toBe(from === undefined ? 0 : was.rooms!.ids[from]);
      expect(doc.rooms!.roofs![i]).toBe(from === undefined ? 0 : was.rooms!.roofs![from]);
      if (from === undefined) expect(baseGround(doc).slots[dominantSlot(doc, { x: i % 24, y: Math.floor(i / 24) })]).toBe('starter:grass');
    });
    expect(edgesOf(doc)).toEqual(edgesOf(was, p));
    checkRooms(doc);
    expect(doc.walls.map((w) => w.id).sort()).toEqual(was.walls.map((w) => w.id).sort());
    expect(doc.walls.find((w) => w.id === 'bench')).toEqual({ ...was.walls.at(-1)!, points: was.walls.at(-1)!.points.map((q) => putPoint(p, q)) });
    expect(sight(doc)).toEqual(sight(was, p));
  });

  test('turned right, its top left corner is its top right one', () => {
    const doc = house();
    turn(doc, inHouse(doc), 'right');
    // 4 wide and 5 tall, from the same corner: the odd half square is left out.
    const shape = Array.from({ length: 7 }, (_, y) => Array.from({ length: 6 }, (_, x) => doc.rooms!.ids[(y + 5) * 24 + x + 7]).join(''));
    expect(shape).toEqual(['000000', '022110', '022110', '000110', '000110', '000110', '000000']);
    expect(roomEdges(doc).filter((e) => e.kind !== 'wall').map((e) => `${edgeName(e)} ${e.kind}`).sort()).toEqual(['h8,6 door', 'v10,10 opening', 'v10,6 door', 'v12,9 window']);
    expect(doc.objects[0]).toMatchObject({ pos: { x: 11.5, y: 10.25 }, rotation: 120, flipX: false });
  });

  test('the floor keeps its texture and turns its shape', () => {
    const was = house(), pixel = (d: MapDoc, mx: number, my: number) => Array.from({ length: 8 }, (_, k) => getWeight(d, k, mx, my));
    // Where pixel x, y of square 11, 7 goes, within the square it lands on.
    const to: Record<TurnWay, (x: number, y: number) => [number, number]> = { right: (x, y) => [15 - y, x], left: (x, y) => [y, 15 - x], mirror: (x, y) => [15 - x, y] };
    for (const way of ['right', 'left', 'mirror'] as const) {
      const doc = house(), s = putSquare(turnBox(BOX, way), { x: 11, y: 7 });
      turn(doc, inHouse(doc), way);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const [tx, ty] = to[way](x, y);
        expect(pixel(doc, s.x * 16 + tx, s.y * 16 + ty)).toEqual(pixel(was, 11 * 16 + x, 7 * 16 + y));
      }
    }
  });

  test('a floor on an upper layer turns there', () => {
    const doc = house(), two: PaintLayer = { id: 'two', kind: 'paint', name: 'Two' };
    doc.layers.splice(1, 0, two);
    const g = ensureGround(doc, two);
    g.slots[5] = 'starter:rug';
    fillSquares(doc, [{ x: 12, y: 6 }], 5, g);
    const p = turn(doc, inHouse(doc), 'right');
    expect(p.ground.map((x) => x.layer)).toEqual(['base', 'two']);
    const covered = rectSquares({ x: 0, y: 0 }, { x: 23, y: 19 }).filter((s) => dominantSlot(doc, s, g) >= 0);
    expect(covered).toEqual([{ x: 11, y: 10 }]);
  });

  test.each([['right', 4], ['left', 4], ['mirror', 2]] as const)('turned %s %s times in the middle of the map, the saved file has the same bytes', (way, times) => {
    const doc = house(), saved = bytes(doc), ids = inHouse(doc);
    let sel = ids;
    for (let i = 0; i < times; i++) {
      sel = turn(doc, sel, way).ids;
      if (!i) expect(bytes(doc)).not.toEqual(saved);
      expect([...sel].sort()).toEqual([...ids].sort());
      expect(wholeRooms(doc, sel)!.squares).toHaveLength(L.length);
    }
    expect(bytes(doc)).toEqual(saved);
  });

  test('a hand-drawn wall over a room\'s own wall goes along with it, and hides nothing of it for good', () => {
    const doc = house();
    // Over the window in the north wall.
    doc.walls.push(wall('over', [10, 6], [13, 6]));
    const was = structuredClone(doc), saved = bytes(doc), ids = inHouse(doc), p = turn(doc, ids, 'right');
    expect(edgesOf(doc)).toEqual(edgesOf(was, turnBox(BOX, 'right')));
    turnAll(doc, p.ids, ['right', 'right', 'right']);
    expect(bytes(doc)).toEqual(saved);
    // One that stays still takes the place of the wall that lands on it.
    doc.walls.at(-1)!.points = [{ x: 0, y: 1 }, { x: 24, y: 1 }];
    const up = placeItems(doc, ids.filter((id) => id !== 'over'), moveBy({ x: 0, y: -5 }), nextId);
    if (!up || 'notice' in up) throw new Error('not moved');
    new History(doc).apply(up.command);
    expect(roomEdges(doc).filter((e) => e.dir === 'h' && e.y === 1)).toEqual([]);
  });

  test('right then left, and mirrored turns that cancel, give the map back', () => {
    const doc = house(), before = snapshot(doc);
    turnAll(doc, inHouse(doc), ['right', 'left']);
    expect(snapshot(doc)).toEqual(before);
    turnAll(doc, inHouse(doc), ['mirror', 'right', 'mirror', 'right']);
    expect(snapshot(doc)).toEqual(before);
  });

  test('a picked roof stays picked where it went', () => {
    const doc = house(), slate = roofGroups(doc).find((r) => r.material === 'slate')!;
    const p = turn(doc, [...inHouse(doc), slate.id], 'right');
    expect(p.ids).toContain(roofGroups(doc).find((r) => r.material === 'slate')!.id);
  });

  test('a wall that runs on past a neighbour turns only with the part that is the room\'s', () => {
    // The wall between the two rooms is gone, so the north and south walls run past both.
    const doc = new MapBuilder('B', 40, 30, 'grass').room(12, 12, 15, 15).room(16, 12, 23, 15).doc;
    doc.walls = [
      ...doc.walls.filter((w) => w.points.every((q) => q.x === 12) || w.points.every((q) => q.x === 24)),
      { ...wall('north', [12, 12], [24, 12]), room: true }, { ...wall('south', [12, 16], [24, 16]), room: true },
    ];
    const left = doc.walls.filter((w) => !w.points.every((q) => q.x === 24)).map((w) => w.id), was = doc.rooms!.ids.slice();
    expect(wholeRooms(doc, left)!.squares).toHaveLength(16);
    turn(doc, left, 'right');
    // A square room about its own middle: its squares are the ones it had.
    expect(doc.rooms!.ids).toEqual(was);
  });

  test('things on a locked layer stay, and are told', () => {
    const doc = house();
    doc.layers.push({ id: 'l', kind: 'objects', name: 'Upstairs', locked: true });
    doc.objects.push(crate('bed', 11.5, 6.5, { layer: 'l' }));
    const p = turn(doc, [...inHouse(doc), 'bed'], 'right');
    expect(p.stayed).toEqual(['Upstairs']);
    expect(doc.objects.at(-1)!.pos).toEqual({ x: 11.5, y: 6.5 });
    doc.layers[0].locked = true;
    expect(turnItems(doc, p.ids, 'right', nextId)).toEqual({ notice: `${doc.layers[0].name} is locked`, blocked: doc.layers[0].id });
  });
});

describe('walls by themselves', () => {
  test('one wall turns a quarter about its own middle, and is no longer the room\'s', () => {
    const doc = house(), top = doc.walls.find((w) => w.room && w.points.every((q) => q.y === 6))!, rooms = structuredClone(doc.rooms);
    doc.walls.push(wall('fence', [15, 12], [20, 12]));
    turn(doc, ['fence'], 'right');
    expect(doc.walls.at(-1)).toEqual(wall('fence', [17, 10], [17, 15]));
    turnAll(doc, ['fence'], ['right', 'right', 'right']);
    expect(doc.walls.at(-1)).toEqual(wall('fence', [15, 12], [20, 12]));
    turn(doc, [top.id], 'right');
    expect(doc.walls.find((w) => w.id === top.id)!.room).toBeUndefined();
    expect(doc.rooms).toEqual(rooms);
  });
  test('walls between grid points turn on whole squares, with furniture', () => {
    const doc = house();
    doc.walls.push(wall('a', [15.5, 12.25], [17.25, 12.25]), wall('b', [15.5, 12.25], [16, 14]));
    doc.objects.push(crate('barrel', 17.5, 13));
    const was = snapshot(doc), p = turnBox({ x: 15, y: 12, w: 3, h: 2 }, 'left');
    const sel = turn(doc, ['a', 'b', 'barrel'], 'left').ids;
    expect(doc.walls.at(-1)!.points).toEqual([{ x: 15.5, y: 12.25 }, { x: 16, y: 14 }].map((q) => putPoint(p, q)));
    expect(doc.objects.at(-1)!.pos).toEqual(putPoint(p, { x: 17.5, y: 13 }));
    turnAll(doc, sel, ['left', 'left', 'left']);
    expect(snapshot(doc)).toEqual(was);
  });
});

describe('at the edge of the map', () => {
  test('a house is pushed back onto it, in whole squares', () => {
    for (const [x, y, way] of [[0, 0, 'right'], [16, 0, 'left'], [0, 17, 'right'], [16, 17, 'left']] as const) {
      const doc = new MapBuilder('E', 24, 20, 'grass').room(x, y, x + 7, y + 2, { roof: 'wood' }).doc;
      turn(doc, doc.walls.map((w) => w.id), way);
      checkRooms(doc);
      const on = [...doc.rooms!.ids].flatMap((id, i) => (id ? [{ x: i % 24, y: Math.floor(i / 24) }] : []));
      expect(on).toHaveLength(24);
      const x0 = Math.min(...on.map((s) => s.x)), y0 = Math.min(...on.map((s) => s.y));
      expect([x0, y0]).toEqual([x + 2, y ? 12 : 0]);
      expect(on).toEqual(rectSquares({ x: x0, y: y0 }, { x: x0 + 2, y: y0 + 7 }));
    }
  });
  test('furniture and lights beside the house are kept on the map, unless they were off it', () => {
    const go = (chair: Vec2) => {
      const doc = new MapBuilder('E', 24, 20, 'grass').room(10, 0, 13, 3).doc;
      doc.objects.push(crate('chair', chair.x, chair.y));
      turn(doc, [...doc.walls.map((w) => w.id), 'chair'], 'left');
      const first = doc.rooms!.ids.findIndex((id) => id > 0);
      return { house: [first % 24, Math.floor(first / 24)], chair: doc.objects[0].pos };
    };
    // Two and a half squares to the right of the room is as far above it once turned left.
    expect(go({ x: 16.5, y: 1.5 })).toEqual({ house: [10, 3], chair: { x: 11.5, y: 0.5 } });
    expect(go({ x: 24.5, y: 1.5 })).toEqual({ house: [10, 0], chair: { x: 11.5, y: -10.5 } });
  });
  test('a house too wide for the map\'s height says so and changes nothing', () => {
    const doc = new MapBuilder('E', 24, 10, 'grass').room(2, 2, 13, 5).doc, before = snapshot(doc), ids = doc.walls.map((w) => w.id);
    expect(turnItems(doc, ids, 'right', nextId)).toEqual(NO_ROOM);
    expect(turnItems(doc, ids, 'left', nextId)).toEqual(NO_ROOM);
    expect(snapshot(doc)).toEqual(before);
    turn(doc, ids, 'mirror');
    // Just as wide as the map is tall fits.
    const tight = new MapBuilder('E', 24, 10, 'grass').room(2, 2, 11, 5).doc;
    turn(tight, tight.walls.map((w) => w.id), 'right');
    checkRooms(tight);
  });
  test('a room and a chair that can only fit one at a time say so', () => {
    const doc = new MapBuilder('E', 24, 6, 'grass').room(2, 1, 5, 4).doc;
    doc.objects.push(crate('chair', 8.5, 2));
    expect(turnItems(doc, [...doc.walls.map((w) => w.id), 'chair'], 'right', nextId)).toEqual(NO_ROOM);
  });
  test('several objects are pushed back by their middles, or say that they do not fit', () => {
    const doc = house();
    doc.objects = [crate('a', 0, 10), crate('b', 0, 14), crate('far', -3, 12)];
    turn(doc, ['a', 'b', 'far'], 'right');
    expect(Math.min(doc.objects[0].pos.x, doc.objects[1].pos.x)).toBe(0);
    // Again and again, they stay on it.
    for (let i = 0; i < 30; i++) {
      turn(doc, ['a', 'b', 'far'], i % 7 ? 'right' : 'mirror');
      for (const o of doc.objects.slice(0, 2)) expect(o.pos.x).toBeGreaterThanOrEqual(0);
    }
    doc.objects = [crate('a', 0, 10), crate('b', 24, 10)];
    let p: Placed | null = null;
    for (let i = 0; i < 6 && !(p && 'notice' in p); i++) {
      p = turnItems(doc, ['a', 'b'], 'right', nextId);
      if (p && 'command' in p) p.command.do(doc);
    }
    expect(p).toEqual(NO_ROOM);
  });
  test('a road that turns past the margin round the map stops there', () => {
    const doc = house(), far = 20 + PATH_POINT_MARGIN;
    doc.walls.push(wall('fence', [10, 10], [12, 10]));
    doc.paths = [path('long', [11, 11], [11 + far, 11])];
    turn(doc, ['fence', 'long'], 'right');
    expect(doc.paths[0].points.map((q) => q.y)).toEqual([10, far]);
  });
});

describe('without walls', () => {
  test('several objects turn as one block, and 24 turns bring them back', () => {
    const doc = house();
    doc.objects = [crate('a', 10, 10, { rotation: 350 }), crate('b', 12, 10, { rotation: 22.3, flipX: true }), crate('c', 11.3, 12.5)];
    doc.lights = [light('l', 9, 9)];
    doc.paths = [path('p', [8, 8], [12, 9])];
    const was = structuredClone(doc), ids = ['a', 'b', 'c', 'l', 'p'];
    const points = (d: MapDoc) => [...d.objects.map((o) => o.pos), ...d.lights.map((l) => l.pos), ...d.paths!.flatMap((r) => r.points)];
    const mean = (d: MapDoc) => { const ps = points(d); return { x: ps.reduce((s, q) => s + q.x, 0) / ps.length, y: ps.reduce((s, q) => s + q.y, 0) / ps.length }; };
    const m = mean(was);
    for (const way of ['right', 'left'] as const) {
      expect(turn(doc, ids, way).ids).toEqual(ids);
      const a = ((way === 'right' ? 15 : -15) * Math.PI) / 180;
      points(doc).forEach((q, i) => {
        const o = points(was)[i], x = o.x - m.x, y = o.y - m.y;
        expect(q.x).toBeCloseTo(m.x + x * Math.cos(a) - y * Math.sin(a), 9);
        expect(q.y).toBeCloseTo(m.y + x * Math.sin(a) + y * Math.cos(a), 9);
      });
      expect(doc.objects.map((o) => o.rotation)).toEqual(way === 'right' ? [5, 37.3, 15] : [335, 7.3, 345]);
      for (let i = 1; i < 24; i++) turn(doc, ids, way);
      points(doc).forEach((q, i) => {
        expect(Math.abs(q.x - points(was)[i].x)).toBeLessThan(1e-9);
        expect(Math.abs(q.y - points(was)[i].y)).toBeLessThan(1e-9);
      });
      expect(doc.objects.map(({ pos: _pos, ...o }) => o)).toEqual(was.objects.map(({ pos: _pos, ...o }) => o));
    }
  });
  test('they mirror about the same middle, and twice gives the map back', () => {
    const doc = house();
    doc.objects = [crate('a', 10, 10, { rotation: 22.3 }), crate('b', 10, 12), crate('c', 11, 12)];
    const before = snapshot(doc);
    turn(doc, ['a', 'b', 'c'], 'mirror');
    const x = doc.objects.map((o) => o.pos.x);
    expect(x[0]).toBeCloseTo(2 * (31 / 3) - 10, 8);
    expect(x[2]).toBeCloseTo(2 * (31 / 3) - 11, 8);
    expect(doc.objects[0]).toMatchObject({ rotation: 337.7, flipX: true });
    expect(doc.objects.map((o) => o.pos.y)).toEqual([10, 12, 12]);
    turn(doc, ['a', 'b', 'c'], 'mirror');
    expect(snapshot(doc)).toEqual(before);
    // Also where the middle has no end of digits.
    for (let i = 0; i < 40; i++) {
      doc.objects = Array.from({ length: 7 }, (_, k) => crate(`o${k}`, (100 + ((i * 37 + k * k * 13) % 97)) / 10, 5 + k));
      const places = structuredClone(doc.objects), ids = places.map((o) => o.id);
      turnAll(doc, ids, ['mirror', 'mirror']);
      expect(doc.objects).toEqual(places);
    }
  });
  test('one object turns and flips as before; one light or road alone does nothing', () => {
    const doc = house(), tree = doc.objects.at(-1)!;
    tree.rotation = 350;
    expect(turn(doc, ['tree'], 'right').ids).toEqual(['tree']);
    expect(doc.objects.at(-1)).toEqual(crate('tree', 20, 3, { rotation: 5 }));
    turnAll(doc, ['tree'], ['left', 'left', 'mirror']);
    // The angle stays: only the picture is flipped.
    expect(doc.objects.at(-1)).toEqual(crate('tree', 20, 3, { rotation: 335, flipX: true }));
    for (const ids of [['lamp'], ['trail'], ['trail', roofGroups(doc)[0].id], ['gone'], []]) {
      for (const way of ['right', 'left', 'mirror'] as const) expect(turnItems(doc, ids, way, nextId)).toBeNull();
    }
    // Of two things, one on a locked layer: the other turns alone.
    doc.layers.push({ id: 'l', kind: 'objects', name: 'L', locked: true });
    doc.objects.push(crate('bed', 5, 5, { layer: 'l' }));
    turn(doc, ['tree', 'bed'], 'right');
    expect(doc.objects.slice(-2).map((o) => o.pos)).toEqual([{ x: 20, y: 3 }, { x: 5, y: 5 }]);
  });
});

describe('names and notes', () => {
  /** The house with its name over the roof and three notes in it. */
  const named = (): MapDoc => {
    const doc = house();
    doc.names = { items: [{ id: 'inn', pos: { x: 10.25, y: 7.1 }, text: 'Inn', letters: 'carved', size: 1.5, color: '#2a1c10', rotation: 30 }] };
    doc.notes = { items: [[8.5, 6.5], [11.4, 7.2], [9, 9]].map(([x, y], i) => ({ id: `n${i + 1}`, pos: { x, y }, number: i + 1, title: `Room ${i + 1}`, text: '' })) };
    return doc;
  };
  const all = (doc: MapDoc) => itemsInBox(doc, { x: BOX.x - 0.5, y: BOX.y - 0.5, w: BOX.w + 1, h: BOX.h + 1 });
  const places = (doc: MapDoc) => [...doc.names!.items, ...doc.notes!.items].map((x) => x.pos);
  const go = (doc: MapDoc, ids: string[], way: TurnWay) => {
    const t = turnItems(doc, ids, way, nextId);
    if (!t || 'notice' in t) throw new Error(JSON.stringify(t));
    const h = new History(doc);
    h.apply(t.command);
    return { h, ids: t.ids };
  };

  test('go with their house: at the same place in it, their letters as they were, and four turns bring them back', () => {
    const doc = named(), before = snapshot(doc), at = places(doc), { names, notes } = doc;
    let ids = all(doc);
    expect(ids).toEqual(expect.arrayContaining(['inn', 'n1', 'n2', 'n3']));
    const p = turnBox(BOX, 'right');
    ids = go(doc, ids, 'right').ids;
    places(doc).forEach((q, i) => { const want = putPoint(p, at[i]); expect(q.x).toBeCloseTo(want.x, 9); expect(q.y).toBeCloseTo(want.y, 9); });
    expect(ids).toEqual(expect.arrayContaining(['inn', 'n1', 'n2', 'n3']));
    expect(doc.names!.items[0]).toEqual({ ...names!.items[0], pos: doc.names!.items[0].pos });
    for (let i = 0; i < 3; i++) ids = go(doc, ids, 'right').ids;
    places(doc).forEach((q, i) => { expect(q.x).toBeCloseTo(at[i].x, 9); expect(q.y).toBeCloseTo(at[i].y, 9); });
    expect(doc.notes!.items.map((n) => [n.number, n.title])).toEqual(notes!.items.map((n) => [n.number, n.title]));
    const twin = named(), { h } = go(twin, all(twin), 'mirror');
    expect(places(twin)[1].x).toBeCloseTo(2 * BOX.x + BOX.w - 8.5, 9);
    expect(twin.names!.items[0].rotation).toBe(30);
    h.undo();
    expect(snapshot(twin)).toEqual(before);
  });

  test('locked notes stay behind, and that is said', () => {
    const doc = named();
    doc.notes!.locked = true;
    const p = placeItems(doc, all(doc), moveBy({ x: 2, y: 3 }), nextId) as Extract<Placed, { command: unknown }>, notes = doc.notes;
    expect(p.stayed).toEqual(['Notes']);
    new History(doc).apply(p.command);
    expect(doc.notes).toEqual(notes);
    expect(doc.names!.items[0].pos).toEqual({ x: 12.25, y: 10.1 });
  });

  test('one name turns where it is and has no mirror; one note has neither; two turn about their middle and stay upright', () => {
    const doc = named();
    go(doc, ['inn'], 'right');
    expect(doc.names!.items[0]).toMatchObject({ rotation: 45, pos: { x: 10.25, y: 7.1 } });
    expect(turnItems(doc, ['inn'], 'mirror', nextId)).toBeNull();
    for (const way of ['left', 'mirror'] as const) expect(turnItems(doc, ['n1'], way, nextId)).toBeNull();
    doc.notes = { items: [{ ...doc.notes!.items[0], pos: { x: 12.25, y: 7.1 } }] };
    go(doc, ['inn', 'n1'], 'mirror');
    expect(places(doc)).toEqual([{ x: 12.25, y: 7.1 }, { x: 10.25, y: 7.1 }]);
    go(doc, ['inn', 'n1'], 'right');
    expect(doc.names!.items[0].rotation).toBe(45);
    expect(places(doc)[0].y).toBeGreaterThan(7.1);
  });
});

describe('scatter areas', () => {
  const boxOf = (doc: MapDoc, id: string) => areaBoxes(doc).get(id);

  test('one alone turns by quarters about its middle, and mirrors, and four turns bring it back', () => {
    const doc = house();
    doc.scatter = [grove(doc, 'wood', 14, 4, 20, 6)];
    const start = snapshot(doc);
    expect(turn(doc, ['wood'], 'right')).toMatchObject({ ids: ['wood'], ground: [], pushed: { x: 0, y: 0 } });
    expect(boxOf(doc, 'wood')).toEqual({ x: 16, y: 2, w: 2, h: 6 });
    turnAll(doc, ['wood'], ['right', 'right', 'right']);
    expect(snapshot(doc)).toEqual(start);

    // Lopsided: a mirror and a turn show. The second disc lies on the right, a quarter below the middle.
    doc.scatter = [wood(doc, 'wood', 17, 12, 2)];
    const [was] = doc.scatter, { x, w } = boxOf(doc, 'wood')!;
    turn(doc, ['wood'], 'mirror');
    const cols = doc.width * 8, at = (q: number, r: number) => was.mask[r * cols + q], end = 2 * x + w;
    expect(doc.scatter[0].mask).toEqual(was.mask.map((_, i) => at(Math.round(end * 8) - 1 - (i % cols), Math.floor(i / cols)) ?? 0));
    expect(doc.scatter[0].mask).not.toEqual(was.mask);
    turn(doc, ['wood'], 'mirror');
    expect(doc.scatter[0].mask).toEqual(was.mask);
  });

  test('a group with one turns by quarters about the box around its areas, and stays on the map', () => {
    const doc = house();
    doc.scatter = [grove(doc, 'a', 14, 12, 18, 14), grove(doc, 'b', 18, 12, 20, 13)];
    doc.objects.push(crate('chest', 13.5, 13, { rotation: 10 }));
    doc.lights.push(light('fire', 21, 12.5));
    // The box is 14..20, 12..14, its middle 17, 13.
    const p = turn(doc, ['chest', 'fire', 'a', 'b'], 'right');
    expect(p.ids).toEqual(['chest', 'fire', 'a', 'b']);
    expect([boxOf(doc, 'a'), boxOf(doc, 'b')]).toEqual([{ x: 16, y: 10, w: 2, h: 4 }, { x: 17, y: 14, w: 1, h: 2 }]);
    expect(doc.objects.at(-1)).toMatchObject({ pos: { x: 17, y: 9.5 }, rotation: 100 });
    expect(doc.lights.at(-1)!.pos).toEqual({ x: 17.5, y: 17 });
  });

  test('with walls the group turns about their box, and what of the area goes over the edge is cut off', () => {
    const doc = house();
    doc.walls.push(wall('fence', [20, 10], [22, 10], [22, 12]));
    doc.scatter = [grove(doc, 'wood', 14, 10, 20, 12)];
    // The fence's box is 20..22, 10..12: the wood on its left ends up above it.
    turn(doc, ['fence', 'wood'], 'right');
    expect(doc.walls.at(-1)!.points).toEqual([{ x: 22, y: 10 }, { x: 22, y: 12 }, { x: 20, y: 12 }]);
    expect(boxOf(doc, 'wood')).toEqual({ x: 20, y: 4, w: 2, h: 6 });
    turn(doc, ['fence', 'wood'], 'mirror');
    turn(doc, ['fence', 'wood'], 'right');
    expect(boxOf(doc, 'wood')).toEqual({ x: 22, y: 10, w: 2, h: 2 });
  });

  test('a house turns with the rubble in it', () => {
    const doc = house();
    doc.scatter = [grove(doc, 'rubble', 8, 6, 10, 10)];
    const p = turn(doc, [...inHouse(doc)], 'right');
    expect(p.ids).toContain('rubble');
    // The house's box is 8..13, 6..10.
    const floor = [...doc.rooms!.ids.keys()].filter((i) => doc.rooms!.ids[i]), { x, y, w, h } = boxOf(doc, 'rubble')!;
    expect([w, h]).toEqual([4, 2]);
    for (const s of rectSquares({ x, y }, { x: x + w - 1, y: y + h - 1 })) expect(floor).toContain(at(doc, s));
  });

  test('at the edge it is pushed back, and one too long for the map stays', () => {
    const doc = house();
    doc.scatter = [grove(doc, 'edge', 10, 0, 16, 2), grove(doc, 'long', 0, 14, 22, 16)];
    const p = turn(doc, ['edge'], 'right');
    expect([boxOf(doc, 'edge'), p.pushed]).toEqual([{ x: 12, y: 0, w: 2, h: 6 }, { x: 0, y: 2 }]);
    expect(turnItems(doc, ['long'], 'left', nextId)).toEqual(NO_ROOM);
  });
});
