import { describe, expect, test } from 'vitest';
import { landArea, liftArea } from '../../../src/model/areas';
import { ensureGround, paintLayers, type Refusal } from '../../../src/model/layers';
import { deleteItems } from '../../../src/model/deleteItems';
import { floorSquares, houseOf, type Floor, type House } from '../../../src/model/house';
import { alongWith, cornersOf, deleteOthers, deleteRest, takeOff } from '../../../src/model/placeHouse';
import { placeItems, type Placed } from '../../../src/model/placeItems';
import { moveBy, placementOn, putEdge, putObject, putPoint, putSquare, type Placement, type TurnWay } from '../../../src/model/placement';
import { playersMap } from '../../../src/model/secrets';
import { dominantSlot, fillSquares, type Square } from '../../../src/model/squares';
import { turnItems, type Turned } from '../../../src/model/turnItems';
import type { FloorStep } from '../../../src/model/history';
import type { Layer, MapDoc, PaintLayer, Vec2 } from '../../../src/model/types';
import { clampDelta } from '../../../src/model/wallEdit';
import { mapEntries } from '../../../src/project/projectFile';
import { MapBuilder } from '../../../src/templates/builder';
import { all, box, building, expectStairs, inn, manor, map, pick, roomsAt, type Box } from './building';
import { checkRooms, crate, edgeName, note, roomEdges, snapshot, wall } from './items';
import { grove } from './woods';

let n = 0;
const newId = () => `new-${n++}`;
type Done = Exclude<Placed, Refusal>;
const docOn = (floors: Floor[], level: number): MapDoc => floors.find((f) => f.level === level)!.doc!;
const openOf = (h: House): MapDoc => h.open.floor.doc;
const layer = (doc: MapDoc, kind: Layer['kind'], patch: Partial<Layer>) => { for (const l of doc.layers) if (l.kind === kind) Object.assign(l, patch); };
const done = (p: Placed | null): Done => { if (!p || 'notice' in p) throw new Error(`refused: ${JSON.stringify(p)}`); return p; };
const says = (p: Placed | null) => (p && 'notice' in p ? p : null);

/** The step on every floor, not run yet. */
const plan = (h: House, p: Placement): Placed => alongWith(done(placeItems(openOf(h), h.open.ids, p, newId, h.open)), h, p, newId);
const planTurn = (h: House, way: TurnWay): Placed => {
  const t = turnItems(openOf(h), h.open.ids, way, newId, cornersOf(h), h.open) as Exclude<Turned, Refusal>;
  return alongWith(done(t), h, t.by!, newId);
};
/** Runs a step on all floors; what it gives back undoes it. */
function run(floors: Floor[], h: House, p: { command: Done['command']; others?: FloorStep[] }): () => void {
  const steps = [{ id: h.open.floor.id, command: p.command }, ...(p.others ?? [])], doc = (id: string) => floors.find((f) => f.id === id)!.doc!;
  for (const s of steps) s.command.do(doc(s.id));
  return () => { for (const s of [...steps].reverse()) s.command.undo(doc(s.id)); };
}
/** What a floor is saved as, without the ids of its walls, which a turn can change. */
const saved = (doc: MapDoc) => Object.fromEntries(Object.entries(mapEntries(doc)).map(([file, data]) => {
  if (!file.endsWith('.json')) return [file, Buffer.from(data).toString('base64')];
  const { walls, ...rest } = JSON.parse(Buffer.from(data).toString()) as MapDoc;
  return [file, { ...rest, walls: walls.map(({ id: _id, ...w }) => JSON.stringify(w)).sort() }];
}));

/** What one piece looks like, so that it can be compared with what lies where it was put. */
function look(doc: MapDoc, squares: Square[], ids: string[]) {
  const at = (s: Square) => s.y * doc.width + s.x, has = new Set(ids), of = <T extends { id: string }>(list: T[] = []) => list.filter((x) => has.has(x.id));
  return {
    rooms: squares.map((s) => doc.rooms?.ids[at(s)] ?? 0), roofs: squares.map((s) => doc.rooms?.roofs?.[at(s)] ?? 0),
    floor: squares.map((s) => paintLayers(doc)[0].ground!.slots[dominantSlot(doc, s)]),
    objects: of(doc.objects), lights: of(doc.lights), paths: of(doc.paths), names: of(doc.names?.items), notes: of(doc.notes?.items),
    areas: of(doc.scatter), drawn: of(doc.walls).filter((w) => !w.room),
  };
}
const edgeText = (e: ReturnType<typeof roomEdges>[number]) => `${edgeName(e)} ${e.kind} ${e.look.style}`;

/** Runs the step and checks each floor's piece where `p` puts it; and that planning alone changed nothing. */
function check(floors: Floor[], h: House, make: () => Placed, p: Placement): () => void {
  const pieces = [h.open, ...h.others], before = pieces.map(({ floor: { doc }, squares, ids }) => ({
    ...structuredClone(look(doc, squares, ids)), edges: roomEdges(doc).filter((e) => squares.some((s) => (e.dir === 'h' ? s.x === e.x && (s.y === e.y || s.y === e.y - 1) : s.y === e.y && (s.x === e.x || s.x === e.x - 1)))),
  }));
  const start = floors.map((f) => snapshot(f.doc!)), step = done(make());
  expect(floors.map((f) => snapshot(f.doc!))).toEqual(start);
  expect(step.others?.map((s) => s.id)).toEqual(h.others.map((x) => x.floor.id));
  const undo = run(floors, h, step);
  pieces.forEach(({ floor: { doc }, shift, squares, ids }, i) => {
    const q = placementOn(p, shift), was = before[i], now = look(doc, squares.map((s) => putSquare(q, s)), ids);
    expect(now.rooms).toEqual(was.rooms);
    expect(now.roofs).toEqual(was.roofs);
    expect(now.floor).toEqual(was.floor);
    expect(now.objects).toEqual(was.objects.map((o) => ({ ...o, ...putObject(q, o) })));
    for (const k of ['lights', 'names', 'notes'] as const) expect(now[k]).toEqual(was[k].map((x) => ({ ...x, pos: putPoint(q, x.pos) })));
    expect(now.paths).toEqual(was.paths.map((x) => ({ ...x, points: x.points.map((v) => putPoint(q, v)) })));
    expect(now.drawn).toEqual(was.drawn.map((x) => ({ ...x, points: x.points.map((v) => putPoint(q, v)) })));
    expect(now.areas).toEqual(was.areas.map((a) => landArea(doc, liftArea(doc, a), q, a.id)));
    const edges = new Set(roomEdges(doc).map(edgeText));
    for (const e of was.edges) expect(edges.has(edgeText({ ...e, ...putEdge(q, e) })), `${doc.floor!.level}: ${edgeText(e)}`).toBe(true);
    if (doc.rooms) checkRooms(doc);
  });
  return undo;
}

const WAYS = ['right', 'left', 'mirror'] as const;

describe('a house goes with all its floors', () => {
  test('the inn, moved: its rooms, walls, floors and things are where it is, and the stairs match', () => {
    const floors = inn(), h = pick(floors, 0)!, start = floors.map((f) => snapshot(f.doc!)), p = moveBy({ x: 2, y: 1 });
    expect(expectStairs(floors)).toBe(4);
    const undo = check(floors, h, () => plan(h, p), p);
    expect(expectStairs(floors)).toBe(4);
    undo();
    expect(floors.map((f) => snapshot(f.doc!))).toEqual(start);
  });

  test.each(WAYS)('the inn, turned %s', (way) => {
    const floors = inn(), h = pick(floors, 0)!, { by } = turnItems(openOf(h), h.open.ids, way, newId, cornersOf(h), h.open) as Exclude<Turned, Refusal>;
    check(floors, h, () => planTurn(h, way), by!);
    expect(expectStairs(floors)).toBe(4);
  });

  test.each([1, 0, -1])('the manor, moved and turned from floor %s', (level) => {
    for (const way of [null, ...WAYS]) {
      const floors = manor(), h = pick(floors, level)!, p = moveBy({ x: -3, y: 4 });
      expect(h.others).toHaveLength(3);
      if (!way) check(floors, h, () => plan(h, p), p);
      else check(floors, h, () => planTurn(h, way), (turnItems(openOf(h), h.open.ids, way, newId, cornersOf(h), h.open) as Exclude<Turned, Refusal>).by!);
      expect(expectStairs(floors)).toBe(6);
    }
  });

  test.each([['right', 4], ['left', 4], ['mirror', 2]] as const)('turned %s %s times every floor is as it was', (way, times) => {
    for (const level of [1, 0, -1]) {
      const floors = manor(), start = floors.map((f) => saved(f.doc!));
      for (let i = 0; i < times; i++) {
        const h = pick(floors, level)!;
        run(floors, h, done(planTurn(h, way)));
        expect(expectStairs(floors)).toBe(6);
        if (i + 1 < times) expect(floors.map((f) => saved(f.doc!))).not.toEqual(start);
      }
      expect(floors.map((f) => saved(f.doc!))).toEqual(start);
    }
  });

  test('there and back every floor is as it was', () => {
    const floors = manor(), start = floors.map((f) => saved(f.doc!));
    for (const d of [{ x: 7, y: -6 }, { x: -9, y: 2 }, { x: 2, y: 4 }]) {
      const h = pick(floors, 0)!;
      run(floors, h, done(plan(h, moveBy(d))));
    }
    expect(floors.map((f) => saved(f.doc!))).toEqual(start);
  });

  test('floors with other first corners and sizes: the same place on both', () => {
    const upper = new MapBuilder('H', 18, 12, 'solid-rock').room(5, 0, 8, 3).doc;
    upper.origin = { x: 3, y: -2 };
    upper.objects.push(crate('box', 6.5, 1.5));
    const lower = roomsAt([2, 2, 5, 5]);
    lower.objects.push(crate('box', 3.5, 3.5));
    const floors = building({ 0: lower, 1: upper });
    for (const make of [(h: House) => plan(h, moveBy({ x: 4, y: 3 })), ...WAYS.map((way) => (h: House) => planTurn(h, way))]) {
      const h = pick(floors, 0)!;
      run(floors, h, done(make(h)));
      const [a, b] = [lower.objects[0].pos, upper.objects[0].pos];
      expect(b).toEqual({ x: a.x + 3, y: a.y - 2 });
      expect(pick(floors, 0)!.others[0].squares).toEqual(pick(floors, 0)!.open.squares.map((s) => ({ x: s.x + 3, y: s.y - 2 })));
    }
  });
});

describe('scatter areas', () => {
  /** A house of two floors in the upper right corner, with rubble in the cellar and a wood beside and in it on the ground. */
  const beside = () => {
    const ground = roomsAt([18, 0, 22, 2]), cellar = roomsAt([18, 0, 22, 2]);
    ground.scatter = [grove(ground, 'wood', 15, 0, 20, 3), grove(ground, 'other', 2, 2, 5, 5)];
    cellar.scatter = [grove(cellar, 'rubble', 18, 0, 20, 1)];
    const floors = building({ 0: ground, [-1]: cellar }), start = floors.map((f) => snapshot(f.doc!));
    return { floors, ground, cellar, start, h: houseOf(floors, 'f0', [...all(ground), 'wood'])! };
  };
  const cells = (doc: MapDoc, id: string) => doc.scatter!.find((a) => a.id === id)!.mask;

  test('a picked wood goes with the house and the rubble on its other floor', () => {
    const { floors, ground, cellar, h, start } = beside(), step = done(plan(h, moveBy({ x: -2, y: 3 })));
    expect(step.ids).toContain('wood');
    const undo = run(floors, h, step);
    expect(cells(ground, 'wood')).toEqual(grove(ground, '', 13, 3, 18, 6).mask);
    expect(cells(ground, 'other')).toEqual(grove(ground, '', 2, 2, 5, 5).mask);
    expect(cells(cellar, 'rubble')).toEqual(grove(cellar, '', 16, 3, 18, 4).mask);
    expect(pick(floors, 0)!.others[0].squares).toEqual(box(16, 3, 20, 5));
    undo();
    expect(floors.map((f) => snapshot(f.doc!))).toEqual(start);
  });

  test("it turns with the house, which stays on every floor's map; what of the wood is beyond the edge is cut off", () => {
    const { floors, ground, cellar, h, start } = beside(), undo = run(floors, h, done(planTurn(h, 'right')));
    // About the middle of the house, 5 × 3 squares, then one step down, back onto the map. The wood's left half is above it now.
    expect(pick(floors, 0)!.open.squares).toEqual(box(19, 0, 21, 4));
    expect(pick(floors, 0)!.others[0].squares).toEqual(box(19, 0, 21, 4));
    expect(cells(cellar, 'rubble')).toEqual(grove(cellar, '', 21, 0, 22, 2).mask);
    expect(cells(ground, 'wood')).toEqual(grove(ground, '', 19, 0, 22, 2).mask);
    undo();
    expect(floors.map((f) => snapshot(f.doc!))).toEqual(start);
  });

  test('a wood that ends up beyond the edge altogether is no longer picked, and the house goes all the same', () => {
    const { floors, ground, h } = beside(), step = done(plan(houseOf(floors, 'f0', [...h.open.ids, 'other'])!, moveBy({ x: -18, y: 0 })));
    expect(step.ids).toContain('wood');
    expect(step.ids).not.toContain('other');
    run(floors, h, step);
    expect(ground.scatter!.map((a) => a.id)).toEqual(['wood']);
    expect(cells(ground, 'wood')).toEqual(grove(ground, '', 0, 0, 2, 3).mask);
    expect(pick(floors, 0)!.others[0].squares).toEqual(box(0, 0, 4, 2));
  });

  test('an area turned by itself says how, too', () => {
    const { ground } = beside(), t = turnItems(ground, ['other'], 'right', newId) as Exclude<Turned, Refusal>;
    expect(putPoint(t.by!, { x: 3.5, y: 3.5 })).toEqual({ x: 3.5, y: 3.5 });
    expect(t.by!.quarters).toBe(1);
  });
});

describe('floor without rooms, and what lies where the house goes', () => {
  const gapAt = (doc: MapDoc, squares: Square[]) => squares.every((s) => dominantSlot(doc, s) === 0);

  test('the paint of a terrace moves, what it leaves is open again, and a room it lands on gives way', () => {
    const top = map(24).paint(3, 3, 6, 6, 'wood-planks').room(12, 3, 15, 6).doc, floors = building({ 0: roomsAt([2, 2, 6, 6]), 1: top }), h = pick(floors, 0)!;
    expect(h.others[0].rooms).toEqual([]);
    const step = done(plan(h, moveBy({ x: 8, y: 1 })));
    expect(step.says).toEqual(['On Upper floor it took the place of other rooms.']);
    run(floors, h, step);
    expect(gapAt(top, box(3, 3, 5, 5))).toBe(true);
    expect(box(11, 4, 13, 6).every((s) => paintLayers(top)[0].ground!.slots[dominantSlot(top, s)] === 'starter:wood-planks')).toBe(true);
    expect(box(12, 3, 15, 6).map((s) => (top.rooms!.ids[s.y * top.width + s.x] ? 1 : 0))).toEqual([1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1]);
    checkRooms(top);
  });

  test('a terrace on a map that never had a room, on an upper paint layer', () => {
    const top = map(24).doc, over: PaintLayer = { id: 'over', kind: 'paint', name: 'Boards' };
    top.layers.splice(1, 0, over);
    const ground = ensureGround(top, over);
    ground.slots[0] = 'starter:wood-planks';
    fillSquares(top, box(3, 3, 5, 5), 0, ground);
    top.walls.push(wall('rail', [3, 3], [6, 3]));
    const floors = building({ 0: roomsAt([2, 2, 6, 6]), 1: top }), h = pick(floors, 0)!, before = saved(top);
    const undo = run(floors, h, done(plan(h, moveBy({ x: 5, y: 2 }))));
    const at = floorSquares(top), want = new Uint8Array(at.length);
    for (const s of box(8, 5, 10, 7)) want[s.y * top.width + s.x] = 1;
    expect(at).toEqual(want);
    expect(top.walls).toEqual([wall('rail', [8, 5], [11, 5])]);
    undo();
    expect(saved(top)).toEqual(before);
  });

  test('a terrace beside its own rooms goes with them, on the open floor too', () => {
    const upper = map(24).room(3, 3, 5, 5).opening('door', 6, 4.5).paint(6, 3, 9, 6, 'wood-planks').doc;
    upper.objects.push(crate('chair', 7.5, 4.5));
    for (const level of [0, 1]) {
      const floors = building({ 0: roomsAt([2, 2, 9, 6]), 1: structuredClone(upper) }), doc = docOn(floors, 1), h = pick(floors, level)!, p = moveBy({ x: 6, y: 5 });
      check(floors, h, () => plan(h, p), p);
      expect(gapAt(doc, box(3, 3, 8, 5))).toBe(true);
      expect(doc.objects[0].pos).toEqual({ x: 13.5, y: 9.5 });
      expect(roomEdges(doc).filter((e) => e.kind === 'door').map(edgeName)).toEqual(['v12,9']);
    }
  });

  test('what goes along on the boards of the open floor is not selected after it, unless it was before', () => {
    const upper = map(24).room(3, 3, 5, 5).paint(6, 3, 9, 6, 'wood-planks').doc;
    upper.objects.push(crate('bed', 4.5, 4.5), crate('chair', 7.5, 4.5), crate('table', 8.5, 4.5));
    upper.walls.push(wall('rail', [7, 7], [10, 7]));
    upper.scatter = [grove(upper, 'ivy', 6, 3, 8, 5)];
    const floors = building({ 0: roomsAt([2, 2, 9, 6]), 1: upper }), h = houseOf(floors, 'f1', [...all(upper), 'table'])!, walls = upper.walls.filter((w) => w.room).map((w) => w.id);
    for (const make of [() => plan(h, moveBy({ x: 6, y: 5 })), () => planTurn(h, 'mirror')]) {
      const step = done(make()), undo = run(floors, h, step), now = upper.walls.filter((w) => w.room).map((w) => w.id);
      expect(now).toHaveLength(walls.length);
      expect([...step.ids].sort()).toEqual([...now, 'bed', 'table'].sort());
      expect(upper.objects.find((o) => o.id === 'chair')!.pos).not.toEqual({ x: 7.5, y: 4.5 });
      undo();
    }
  });

  test('it turns with them on the open floor, and stays on the map with them', () => {
    for (const way of WAYS) {
      const upper = map(24).room(2, 10, 4, 12).paint(5, 10, 15, 13, 'wood-planks').doc, floors = building({ 0: roomsAt([2, 10, 8, 12]), 1: upper }), h = pick(floors, 1)!;
      expect(h.open.boards).toHaveLength(30);
      const { by } = turnItems(upper, h.open.ids, way, newId, cornersOf(h), h.open) as Exclude<Turned, Refusal>;
      check(floors, h, () => planTurn(h, way), by!);
      expect(floorSquares(upper).reduce((a, b) => a + b, 0)).toBe(39);
    }
  });

  test('a terrace that lands on a locked roof is refused', () => {
    const top = map(24).paint(3, 3, 6, 6, 'wood-planks').room(12, 3, 15, 6, { roof: 'slate' }).doc, h = pick(building({ 0: roomsAt([2, 2, 6, 6]), 1: top }), 0)!;
    layer(top, 'roofs', { locked: true });
    expect(says(plan(h, moveBy({ x: 9, y: 0 })))).toEqual({ notice: 'Roofs is locked on Upper floor' });
    expect(says(plan(h, moveBy({ x: 4, y: 0 })))).toBeNull();
  });

  test("around a cellar's old rooms there is rock again, and rooms that go themselves aren't other rooms", () => {
    const cellar = map(24).fillRock().room(2, 2, 6, 6, { floor: 'flagstone' }).doc, floors = building({ 0: roomsAt([2, 2, 6, 6]), [-1]: cellar }), h = pick(floors, 0)!;
    const step = done(plan(h, moveBy({ x: 2, y: 0 })));
    expect(step.says).toBeUndefined();
    run(floors, h, step);
    expect(cellar.cave!.fill).toBe(true);
    expect(box(2, 2, 3, 6).map((s) => [cellar.rooms!.ids[s.y * cellar.width + s.x], dominantSlot(cellar, s)])).toEqual(box(2, 2, 3, 6).map(() => [0, 0]));
  });

  test('a room that has no walls left goes too', () => {
    const cellar = roomsAt([2, 2, 6, 6]);
    cellar.walls = [];
    cellar.objects.push(crate('box', 3.5, 3.5));
    const floors = building({ 0: roomsAt([2, 2, 6, 6]), [-1]: cellar }), h = pick(floors, 0)!;
    run(floors, h, done(plan(h, moveBy({ x: 8, y: 0 }))));
    expect([...cellar.rooms!.ids].flatMap((id, i) => (id ? [i] : []))).toEqual(box(10, 2, 14, 6).map((s) => s.y * cellar.width + s.x));
    expect(cellar.objects[0].pos).toEqual({ x: 11.5, y: 3.5 });
  });
});

describe('secrets on another floor', () => {
  const secret = () => {
    const b = map(24).room(2, 2, 6, 6).room(7, 2, 9, 6).opening('secret', 7, 4.5).opening('door', 2, 4.5).obj('bed', 8.5, 3.5).label(4, 4, 'hall');
    b.gmOnly((x) => x.obj('spiked-pit', 4.5, 5.5).scatter([['bush', false]], (x, y) => x > 3 && x < 5 && y > 3 && y < 5).path('dirt-road', [[3, 3], [6, 3]]));
    b.doc.notes = { items: [note('trap', 5, 5)] };
    const floors = building({ 0: roomsAt([2, 2, 9, 6]), 1: b.doc });
    return { floors, upper: b.doc, h: pick(floors, 0)! };
  };

  test.each([['moved', null], ['turned right', 'right'], ['turned left', 'left'], ['mirrored', 'mirror']] as const)('%s, they go along and the players still see none', (_how, way) => {
    const { floors, upper, h } = secret(), pit = upper.objects.find((o) => o.asset === 'starter:spiked-pit')!, was = { ...pit.pos }, gm = pit.layer!;
    run(floors, h, done(way ? planTurn(h, way) : plan(h, moveBy({ x: 5, y: 4 }))));
    // The GM still has all of it, where the house is now.
    const { squares } = pick(floors, 0)!.others[0], on = ({ x, y }: Vec2) => squares.some((s) => s.x === Math.floor(x) && s.y === Math.floor(y));
    expect(upper.walls.flatMap((w) => w.kinds).filter((k) => k === 'secret')).toHaveLength(1);
    expect(pit.pos).not.toEqual(was);
    expect(on(pit.pos)).toBe(true);
    expect([pit, upper.scatter![0], upper.paths![0]].map((x) => x.layer)).toEqual([gm, gm, gm]);
    const seen = playersMap(upper);
    expect(seen.walls.flatMap((w) => w.kinds).filter((k) => k !== 'wall')).toEqual(['door']);
    expect(seen.layers.some((l) => l.id === gm)).toBe(false);
    expect(seen.objects.map((o) => o.asset)).toEqual(['starter:bed']);
    expect([seen.scatter, seen.paths, seen.notes]).toEqual([[], [], undefined]);
    // As it would be if there had never been a secret door.
    expect(roomEdges(seen).map(edgeText).sort()).toEqual(roomEdges(upper).map((e) => edgeText(e.kind === 'secret' ? { ...e, kind: 'wall' } : e)).sort());
  });
});

describe('all floors or none', () => {
  const two = (level = 1): Floor[] => building({ 0: roomsAt([2, 2, 6, 6]), [level]: map(24).room(2, 2, 6, 6, { roof: 'thatch' }).doc });
  /** The refusal of a move by 8 squares; no floor is any different after it. */
  const refused = (floors: Floor[], p = moveBy({ x: 8, y: 0 })) => {
    const start = floors.map((f) => snapshot(f.doc!)), said = says(plan(pick(floors, 0)!, p));
    expect(floors.map((f) => snapshot(f.doc!))).toEqual(start);
    return said;
  };

  test.each([
    ['walls', { locked: true }, 'Walls is locked on Upper floor'], ['walls', { hidden: true }, 'Walls is hidden on Upper floor'],
    ['roofs', { locked: true }, 'Roofs is locked on Upper floor'], ['paint', { locked: true }, 'Base ground is locked on Upper floor'],
  ] as const)('%s %o on another floor', (kind, patch, notice) => {
    const floors = two();
    layer(docOn(floors, 1), kind, patch);
    // No `blocked`: that layer is on another map.
    expect(refused(floors)).toEqual({ notice });
  });

  test('a floor that is too small', () => {
    const floors = building({ 0: roomsAt([2, 2, 6, 6]), [-1]: new MapBuilder('C', 12, 16, 'solid-rock').room(2, 2, 6, 6).doc });
    expect(refused(floors)).toEqual({ notice: 'There is no room for this on Cellar' });
    expect(refused(floors, moveBy({ x: 5, y: 0 }))).toBeNull();
  });

  test('a turn that has no room on another floor names it, and one that has is pushed back onto that map', () => {
    const low = () => new MapBuilder('C', 24, 9, 'solid-rock').room(2, 2, 11, 5).doc;
    const flat = building({ 0: roomsAt([2, 2, 11, 5]), [-1]: low() });
    expect(says(planTurn(pick(flat, 0)!, 'right'))).toEqual({ notice: 'There is no room for this on Cellar' });
    const fits = building({ 0: roomsAt([2, 2, 7, 5]), [-1]: new MapBuilder('C', 24, 6, 'solid-rock').room(2, 2, 7, 5).doc }), h = pick(fits, 0)!;
    run(fits, h, done(planTurn(h, 'right')));
    expect(pick(fits, 0)!.others[0].squares).toEqual(box(3, 0, 6, 5));
    expect(pick(fits, 0)!.open.squares).toEqual(box(3, 0, 6, 5));
  });

  test('a floor that a placement changes nothing on is a fault, not left out', () => {
    const floors = two(), h = pick(floors, 0)!, placed = done(placeItems(openOf(h), h.open.ids, moveBy({ x: 8, y: 0 }), newId, h.open));
    expect(() => alongWith(placed, h, moveBy({ x: 0, y: 0 }), newId)).toThrow('Upper floor');
  });

  test('what is refused on the open floor is so here, too', () => {
    const floors = two();
    layer(docOn(floors, 0), 'paint', { locked: true });
    const h = pick(floors, 0)!;
    expect(says(placeItems(openOf(h), h.open.ids, moveBy({ x: 8, y: 0 }), newId, h.open))?.notice).toBe('Base ground is locked');
    expect(says(placeItems(openOf(h), h.open.ids, moveBy({ x: 30, y: 0 }), newId, h.open))?.notice).toBe('There is no room for this on the map');
  });
});

describe('what is said', () => {
  test('things on hidden and locked layers stay, by floor', () => {
    const floors = manor(), upper = docOn(floors, 1);
    layer(upper, 'lights', { locked: true });
    layer(upper, 'objects', { hidden: true });
    upper.names!.locked = true;
    const step = done(plan(pick(floors, 0)!, moveBy({ x: 1, y: 0 })));
    expect(step.says).toEqual(['What is on Objects, Lights and Names stayed where it was on Upper floor.']);
    expect(step.stayed).toBeUndefined();
  });

  test('walls drawn by hand on a terrace stay when Walls is locked', () => {
    const top = map(24).paint(3, 3, 6, 6, 'wood-planks').doc;
    top.walls.push(wall('rail', [3, 3], [6, 3]));
    layer(top, 'walls', { locked: true });
    expect(done(plan(pick(building({ 0: roomsAt([2, 2, 6, 6]), 1: top }), 0)!, moveBy({ x: 1, y: 0 }))).says).toEqual(['What is on Walls stayed where it was on Upper floor.']);
  });

  test("another house's terrace that is painted over, but not its own boards or the ground of a floor that isn't open", () => {
    const top = map(24).paint(3, 3, 6, 6, 'wood-planks').paint(12, 3, 16, 6, 'wood-planks').doc, cellar = map(24).room(2, 2, 6, 6).paint(12, 3, 16, 6, 'wood-planks').doc;
    const h = pick(building({ 0: roomsAt([2, 2, 6, 6]), 1: top, [-1]: cellar }), 0)!;
    expect(done(plan(h, moveBy({ x: 7, y: 0 }))).says).toEqual(['On Upper floor it took the place of other rooms.']);
    expect(done(plan(h, moveBy({ x: 6, y: 0 }))).says).toBeUndefined();
    expect(done(plan(h, moveBy({ x: 1, y: 0 }))).says).toBeUndefined();
  });

  test('other rooms that give way on several floors, and a hidden roof', () => {
    const other: Box = [12, 2, 15, 6], floors = building({ 0: roomsAt([2, 2, 6, 6]), 1: map(24).room(2, 2, 6, 6).room(...other, { roof: 'slate' }).hideRoofs().doc, [-1]: roomsAt([2, 2, 6, 6], other) });
    const h = pick(floors, 0)!;
    expect(done(plan(h, moveBy({ x: 8, y: 0 }))).says).toEqual(['On Upper floor and Cellar it took the place of other rooms.', 'Roofs is hidden on Upper floor.']);
    expect(done(plan(h, moveBy({ x: 2, y: 0 }))).says).toBeUndefined();
  });
});

test('the corners of the other floors keep a drag and a turn on each map', () => {
  const upper = new MapBuilder('H', 12, 9, 'solid-rock').room(5, 0, 8, 3).doc;
  upper.origin = { x: 3, y: -2 };
  const h = pick(building({ 0: roomsAt([2, 2, 5, 5]), 1: upper }), 0)!, corners = cornersOf(h);
  const on = { x: -3, y: 2, w: 12, h: 9 };
  expect(corners).toEqual([{ x: 2, y: 2, map: on }, { x: 6, y: 6, map: on }]);
  // The upper floor ends 3 squares to the right of the house and touches its map's top.
  expect(clampDelta(corners, { x: 10, y: -5 }, 24, 16)).toEqual({ x: 3, y: 0 });
  expect(clampDelta([{ x: 2, y: 2 }, { x: 6, y: 6 }, ...corners], { x: -9, y: 9 }, 24, 16)).toEqual({ x: -2, y: 5 });
  expect(clampDelta([{ x: 2, y: 2 }, { x: 6, y: 6 }] as Vec2[], { x: -9, y: 90 }, 24, 16)).toEqual({ x: -2, y: 10 });
});

describe('deleting the other floors', () => {
  const removal = (h: House) => { const s = deleteOthers(h, newId); if ('notice' in s) throw new Error(s.notice); return s; };
  const steps = (h: House) => removal(h).steps;

  test('takes their rooms, walls and things, opens open floors again, and leaves the open floor alone', () => {
    const floors = manor(), h = pick(floors, 0)!, start = floors.map((f) => snapshot(f.doc!)), todo = steps(h);
    expect(floors.map((f) => snapshot(f.doc!))).toEqual(start);
    expect(todo.map((s) => s.id).sort()).toEqual(['f-1', 'f1', 'f2']);
    for (const s of todo) s.command.do(floors.find((f) => f.id === s.id)!.doc!);
    expect(snapshot(docOn(floors, 0))).toEqual(start[floors.findIndex((f) => f.level === 0)]);
    for (const level of [2, 1, -1]) {
      const doc = docOn(floors, level);
      expect([doc.objects, doc.walls, doc.lights, doc.paths ?? [], doc.names?.items ?? [], doc.notes?.items ?? []].flat()).toEqual([]);
      expect((doc.scatter ?? []).map((a) => a.id)).toEqual(level === -1 ? ['pebbles'] : []);
      expect(floorSquares(doc).some((v) => v)).toBe(false);
    }
    // As when a room is deleted by hand, its paint stays where nothing lies beneath.
    const cellar = docOn(floors, -1);
    expect(paintLayers(cellar)[0].ground!.slots[dominantSlot(cellar, { x: 15, y: 12 })]).toBe('starter:flagstone');
    for (const s of todo) s.command.undo(floors.find((f) => f.id === s.id)!.doc!);
    expect(floors.map((f) => snapshot(f.doc!))).toEqual(start);
  });

  test('still works when the house on the open floor is gone, and leaves what is no part of the house', () => {
    const floors = building({ 0: roomsAt([2, 2, 6, 6]), 1: roomsAt([2, 2, 6, 6], [12, 2, 15, 5]) }), h = pick(floors, 0)!, upper = docOn(floors, 1);
    (deleteItems(openOf(h), h.open.ids, newId) as Done['command']).do(openOf(h));
    steps(h)[0].command.do(upper);
    expect([...floorSquares(upper)].flatMap((v, i) => (v ? [i] : []))).toEqual(box(12, 2, 15, 5).map((s) => s.y * upper.width + s.x));
    checkRooms(upper);
  });

  test('says what stays on hidden and locked layers, by floor', () => {
    const floors = manor(), upper = docOn(floors, 1), attic = docOn(floors, 2), cellar = docOn(floors, -1);
    expect(removal(pick(floors, 0)!).says).toEqual([]);
    layer(upper, 'lights', { locked: true });
    layer(upper, 'objects', { hidden: true });
    upper.names!.locked = true;
    layer(attic, 'objects', { locked: true });
    const { steps: todo, says } = removal(pick(floors, 0)!);
    expect(says).toEqual(['What is on Objects, Lights and Names stayed where it was on Upper floor.', 'What is on Objects stayed where it was on Attic.']);
    for (const s of todo) s.command.do(floors.find((f) => f.id === s.id)!.doc!);
    expect([upper.objects.length, upper.lights.length, attic.objects.length, cellar.objects.length]).toEqual([2, 1, 2, 0]);
  });

  test('paint on a hidden layer is said where paint is taken away, on open floors only', () => {
    const painted = (level: number) => {
      const doc = map(24).room(2, 2, 6, 6).doc, over: PaintLayer = { id: 'over', kind: 'paint', name: 'Carpets' };
      doc.layers.splice(1, 0, over);
      const ground = ensureGround(doc, over);
      ground.slots[1] = 'starter:wood-planks';
      fillSquares(doc, box(3, 3, 5, 5), 1, ground);
      over.hidden = true;
      return removal(pick(building({ 0: roomsAt([2, 2, 6, 6]), [level]: doc }), 0)!).says;
    };
    expect(painted(1)).toEqual(['What is on Carpets stayed where it was on Upper floor.']);
    expect(painted(-1)).toEqual([]);
  });

  test('a room without walls goes too; a locked layer on one floor stops all of it', () => {
    const cellar = roomsAt([2, 2, 6, 6]);
    cellar.walls = [];
    const floors = building({ 0: roomsAt([2, 2, 6, 6]), 1: roomsAt([2, 2, 6, 6]), [-1]: cellar }), h = pick(floors, 0)!;
    steps(h).find((s) => s.id === 'f-1')!.command.do(structuredClone(cellar));
    for (const [kind, notice] of [['walls', 'Walls is locked on Upper floor'], ['paint', 'Base ground is locked on Upper floor']] as const) {
      layer(docOn(floors, 1), kind, { locked: true });
      expect(deleteOthers(h, newId)).toEqual({ notice });
      layer(docOn(floors, 1), kind, { locked: undefined });
    }
    const todo = steps(h).find((s) => s.id === 'f-1')!;
    todo.command.do(cellar);
    expect(cellar.rooms!.ids.some((id) => id)).toBe(false);
  });
});

describe('the open floor when all of a house goes', () => {
  /** A step that is there. */
  const step = (c: ReturnType<typeof takeOff>) => { if (!c || 'notice' in c) throw new Error(`refused: ${JSON.stringify(c)}`); return c; };
  const paint = (doc: MapDoc) => Buffer.from(ensureGround(doc, paintLayers(doc)[0]).weights[0]).toString('base64');

  test('its rooms, things and boards go in one step, and an open floor is open there again', () => {
    const floors = manor(), h = pick(floors, 1)!, doc = openOf(h), before = saved(doc), c = step(takeOff(h.open, h.open.ids, newId));
    c.do(doc);
    expect(floorSquares(doc).some((x) => x)).toBe(false);
    expect([doc.walls, doc.objects, doc.lights, doc.scatter ?? [], doc.paths ?? [], doc.names?.items ?? [], doc.notes?.items ?? []].flat()).toEqual([]);
    c.undo(doc);
    expect(saved(doc)).toEqual(before);
  });

  test('a ground floor keeps its paint, and what is not named stays', () => {
    const h = pick(manor(), 0)!, doc = openOf(h), bed = doc.objects.find((o) => o.asset === 'starter:bed')!.id, was = paint(doc);
    step(takeOff(h.open, h.open.ids.filter((id) => id !== bed), newId)).do(doc);
    expect(doc.objects.map((o) => o.id)).toEqual([bed]);
    expect(paint(doc)).toBe(was);
  });

  /** A room beside a terrace with a crate on it, over a ground floor. */
  const terrace = () => {
    const up = map(24).room(3, 3, 7, 8).paint(8, 3, 14, 8, 'wood-planks').doc;
    up.objects.push(crate('pot', 12.5, 5.5));
    return building({ 1: up, 0: roomsAt([2, 2, 15, 9]) });
  };
  const deleteAll = (floors: Floor[], level: number) => {
    const h = pick(floors, level)!;
    (deleteItems(openOf(h), h.open.ids.filter((id) => !h.open.along.includes(id)), newId) as Done['command']).do(openOf(h));
    return { h, rest: deleteRest(h, newId) };
  };

  test('whichever floor it is deleted from, the same is left of it', () => {
    const left = [0, 1].map((level) => {
      const floors = terrace(), { h, rest } = deleteAll(floors, level);
      if ('notice' in rest) throw new Error(rest.notice);
      rest.open?.do(openOf(h));
      for (const s of rest.steps) s.command.do(floors.find((f) => f.id === s.id)!.doc!);
      expect(rest.says).toEqual([]);
      return floors.map((f) => [floorSquares(f.doc!).filter((x) => x).length, f.doc!.walls.length, f.doc!.objects.length, paint(f.doc!)]);
    });
    expect(left[1]).toEqual(left[0]);
    expect(left[1].map((f) => f.slice(0, 3))).toEqual([[0, 0, 0], [0, 0, 0]]);
  });

  test('a locked layer under the boards of the open floor stops all of it, and what a hidden one keeps is named', () => {
    const locked = terrace();
    layer(docOn(locked, 1), 'paint', { locked: true });
    expect(deleteAll(locked, 1).rest).toEqual({ notice: 'Base ground is locked', blocked: paintLayers(docOn(locked, 1))[0].id });
    const hidden = terrace();
    layer(docOn(hidden, 1), 'objects', { hidden: true });
    expect(deleteAll(hidden, 1).rest).toMatchObject({ says: ['What is on Objects stayed where it was on Upper floor.'] });
  });
});

test('a placement on another floor puts the same place in the same place', () => {
  const shift = { x: 3, y: -2 }, q = { x: 4.5, y: 7 };
  for (const mirror of [false, true]) for (const quarters of [0, 1, 2, 3] as const) {
    const p: Placement = { mirror, quarters, d: { x: 5, y: -1 } }, to = putPoint(p, q);
    expect(putPoint(placementOn(p, shift), { x: q.x + shift.x, y: q.y + shift.y })).toEqual({ x: to.x + shift.x, y: to.y + shift.y });
  }
});
