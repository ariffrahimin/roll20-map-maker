import { describe, expect, test } from 'vitest';
import { clipIds, copyItems, landing, outlineOf, pasteAt, pasteBy, turnClip, withoutArt, type Clip } from '../../../src/model/clipboard';
import type { Command, FloorStep, NewFloor } from '../../../src/model/history';
import { floorSquares, houseOf, type Floor, type House, type Piece } from '../../../src/model/house';
import { copyFloor } from '../../../src/model/floorClip';
import { copyHouse, pasteOthers } from '../../../src/model/houseClip';
import { baseGround, ensureGround, layerById, objectLayers, paintLayers, type Refusal } from '../../../src/model/layers';
import { createMap, getWeight, setWeights } from '../../../src/model/mapDoc';
import { alongWith, cornersOf, deleteOthers } from '../../../src/model/placeHouse';
import { type TurnWay } from '../../../src/model/placement';
import { playersMap } from '../../../src/model/secrets';
import { dominantSlot, type Square } from '../../../src/model/squares';
import { targetsOf } from '../../../src/model/targets';
import { turnItems, type Turned } from '../../../src/model/turnItems';
import type { Layer, MapDoc, ObjectsLayer, PaintLayer, Vec2 } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';
import { all, box, building, expectStairs, inn, manor, map, pick, roomsAt, type Box } from './building';
import { checkRooms, crate, note, roomEdges, snapshot, wall } from './items';
import { grove } from './woods';

let n = 0;
const newId = () => `new-${n++}`;
const docOn = (floors: Floor[], level: number): MapDoc => floors.find((f) => f.level === level)!.doc!;
const layer = (doc: MapDoc, kind: Layer['kind'], patch: Partial<Layer>) => { for (const l of doc.layers) if (l.kind === kind) Object.assign(l, patch); };
const plain = (doc: MapDoc, level = 0): Floor[] => [{ id: `f${level}`, level, name: 'Village', doc }];
const ok = <T extends object>(p: T | Refusal): T => { if ('notice' in p) throw new Error(`refused: ${p.notice}`); return p as T; };
const why = (p: object) => ('notice' in p ? p : null);

type Others = { steps: FloorStep[]; added: NewFloor[]; says: string[] };
/** Sets the clip down on `level` moved by `d`, on every floor; what comes out are the floors then, their ids and levels as the project would give them. */
function setDown(clip: Clip, d: Vec2, floors: Floor[], level = 0): { floors: Floor[]; undo(): void } & Others {
  const open = floors.find((f) => f.level === level)!, others = ok<Others>(pasteOthers(clip, d, floors, open.id, newId)), first = ok(pasteBy(open.doc!, clip, d, targetsOf(open.doc!), newId)) as { command: Command };
  const run = [{ doc: open.doc!, command: first.command }, ...others.steps.map((s) => ({ doc: floors.find((f) => f.id === s.id)!.doc!, command: s.command }))];
  const now = [...floors];
  for (const { doc, way, command } of others.added) {
    const levels = now.map((f) => f.level), at = way === 'above' ? Math.max(...levels) + 1 : Math.min(...levels) - 1;
    doc.floor = { building: 'b', level: at, ...(at > 0 && { open: true as const }) };
    now.push({ id: `new${at}`, level: at, name: `New ${at}`, doc });
    run.push({ doc, command });
  }
  for (const f of now) f.doc!.floor ??= { building: 'b', level: f.level };
  for (const { doc, command } of run) command.do(doc);
  return { ...others, floors: now, undo: () => { for (const { doc, command } of run.slice().reverse()) command.undo(doc); } };
}

const r = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
/** All there is on some squares of a map, as text, seen from `from` and without ids. */
function seen(doc: MapDoc, squares: Square[], from: Vec2) {
  const on = new Set(squares.map((s) => `${s.x},${s.y}`)), at = (p: Vec2) => `${r(p.x - from.x)},${r(p.y - from.y)}`, has = (p: Vec2) => on.has(`${Math.floor(p.x)},${Math.floor(p.y)}`);
  const near = (p: Vec2) => [[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([x, y]) => has({ x: p.x + x / 2, y: p.y + y / 2 }));
  const beside = (e: { dir: 'h' | 'v'; x: number; y: number }) => has(e) || has(e.dir === 'h' ? { x: e.x, y: e.y - 1 } : { x: e.x - 1, y: e.y });
  const cells = (mask: Uint8Array) => [...mask].flatMap((v, i) => { const p = { x: (i % (doc.width * 8)) / 8, y: Math.floor(i / (doc.width * 8)) / 8 }; return v && has(p) ? [`${r(p.x - from.x)},${r(p.y - from.y)}`] : []; }).sort().join(' ');
  const rows = [...squares].sort((a, b) => a.y - b.y || a.x - b.x), numbers = new Map<number, number>([[0, 0]]);
  return {
    squares: rows.map((s) => {
      const i = s.y * doc.width + s.x, id = doc.rooms?.ids[i] ?? 0;
      if (!numbers.has(id)) numbers.set(id, numbers.size);
      return `${at(s)} room ${numbers.get(id)} roof ${doc.rooms?.roofs?.[i] ?? 0}`;
    }),
    walls: roomEdges(doc).filter(beside).map((e) => `${e.dir} ${at(e)} ${e.kind} ${e.look.style} ${e.look.thickness}`).sort(),
    drawn: doc.walls.filter((w) => !w.room && w.points.every(near)).map((w) => `${w.points.map(at)} ${w.kinds} ${w.style}`).sort(),
    objects: doc.objects.filter((o) => has(o.pos)).map((o) => `${o.asset} ${at(o.pos)} ${r(o.rotation)} ${o.flipX} ${o.scale} ${!!(layerById(doc, o.layer ?? '') as ObjectsLayer | undefined)?.gm}`).sort(),
    lights: doc.lights.filter((l) => has(l.pos)).map((l) => `${at(l.pos)} ${l.radius}`).sort(),
    paths: (doc.paths ?? []).filter((p) => p.points.every(near)).map((p) => `${p.points.map(at)}`).sort(),
    texts: [...(doc.names?.items ?? []).map((x) => ({ ...x, t: x.text })), ...(doc.notes?.items ?? []).map((x) => ({ ...x, t: x.title }))].filter((x) => has(x.pos)).map((x) => `${at(x.pos)} ${x.t}`).sort(),
    areas: (doc.scatter ?? []).map((a) => cells(a.mask)).filter((c) => c).sort(),
  };
}
/** The texture that a square mostly has; "open" where an open floor is. */
const floorAt = (doc: MapDoc, s: Square) => { const g = baseGround(doc), k = dominantSlot(doc, s); return doc.floor?.open && !k && paintLayers(doc).length === 1 ? 'open' : g.slots[k]; };
const cornerOf = (squares: Square[]): Vec2 => ({ x: Math.min(...squares.map((s) => s.x)), y: Math.min(...squares.map((s) => s.y)) });
/** Every floor of a house, by how far it is above the open one, seen from the open one's corner. */
function wholeHouse(h: House) {
  const c = cornerOf(h.open.squares), of = ({ floor: { doc }, squares, shift }: Piece) => ({
    ...seen(doc, squares, { x: c.x + shift.x, y: c.y + shift.y }), floor: [...squares].sort((a, b) => a.y - b.y || a.x - b.x).map((s) => floorAt(doc, s)),
  });
  return Object.fromEntries([h.open, ...h.others].map((p) => [p.floor.level - h.open.floor.level, of(p)]));
}
const sorted = (h: ReturnType<typeof wholeHouse>) => JSON.parse(JSON.stringify(h, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v)));
const same = (a: House, b: House) => expect(sorted(wholeHouse(a))).toEqual(sorted(wholeHouse(b)));
const levels = (floors: Floor[]) => floors.map((f) => f.level).sort((a, b) => a - b);

describe('copying a house', () => {
  test('each floor is a clip of its own, by how far it is above or below the one in the hand', () => {
    const { clip, leftOut, says } = copyHouse(pick(inn(), 0)!);
    expect([leftOut, says]).toEqual([false, []]);
    expect(clip.others!.map((o) => o.by).sort()).toEqual([-1, 1]);
    expect(copyHouse(pick(inn(), 1)!).clip.others!.map((o) => o.by).sort()).toEqual([-1, -2]);
    expect(copyHouse(pick(inn(), -1)!).clip.others!.map((o) => o.by).sort()).toEqual([1, 2]);
  });

  test('what is done to the maps afterwards does not reach it', () => {
    const floors = manor(), { clip } = copyHouse(pick(floors, 0)!), target = plain(map(30, 30).doc);
    const look = (c: Clip): unknown => snapshot({ ...c, from: null, secret: [...(c.secret ?? [])], others: c.others?.map((o) => ({ ...o, clip: look(o.clip) })) } as unknown as MapDoc), before = look(clip);
    const spoil = (v: unknown, done = new Set<unknown>()): void => {
      if (!v || typeof v !== 'object' || done.has(v)) return;
      done.add(v);
      if (ArrayBuffer.isView(v)) return void (v as Uint8Array).fill(9);
      for (const [k, x] of Object.entries(v)) if (typeof x === 'number') (v as Record<string, number>)[k] = 77; else spoil(x, done);
    };
    const house = pick(manor(), 0)!;
    for (const f of floors) for (const [k, v] of Object.entries(f.doc!)) if (k !== 'layers') spoil(v);
    expect(look(clip)).toEqual(before);
    const { floors: now } = setDown(clip, { x: 0, y: 0 }, target);
    same(pick(now, 0)!, house);
  });

  test('what stays on hidden and locked layers is said, by floor; the rooms come with their walls all the same', () => {
    const floors = manor(), upper = docOn(floors, 1), cellar = docOn(floors, -1);
    layer(upper, 'objects', { hidden: true });
    layer(upper, 'lights', { locked: true });
    layer(cellar, 'walls', { hidden: true });
    layer(docOn(floors, 0), 'lights', { hidden: true });
    const { clip, says, leftOut } = copyHouse(pick(floors, 0)!), at = (by: number) => clip.others!.find((o) => o.by === by)!.clip;
    expect(says).toEqual(['What is on Lights was left out on Ground floor.', 'What is on Objects and Lights was left out on Upper floor.']);
    expect(leftOut).toBe(false);
    expect([at(1).objects, at(1).lights, clip.lights]).toEqual([[], [], []]);
    expect(at(-1).rooms!.walls.length).toBeGreaterThan(0);
  });

  test('of a closed layer of walls only those drawn by hand stay behind, and that is what is said', () => {
    const floors = building({ 0: roomsAt([2, 2, 9, 9]), 1: map(24).room(2, 2, 9, 9).obj('crate', 7, 7).doc }), upper = docOn(floors, 1);
    upper.walls.push({ id: 'screen', points: [{ x: 4, y: 4 }, { x: 4, y: 6 }], kinds: ['wall'] });
    layer(upper, 'walls', { locked: true });
    const copy = () => copyHouse(pick(floors, 0)!), { clip, says } = copy();
    expect(says).toEqual(['The walls drawn by hand on Upper floor were left out.']);
    // All around the room of 8 × 8, square by square.
    expect([clip.others![0].clip.rooms!.walls.length, clip.others![0].clip.walls]).toEqual([32, []]);
    layer(upper, 'objects', { hidden: true });
    expect(copy().says).toEqual(['What is on Objects was left out on Upper floor, and so were the walls drawn by hand.']);
  });

  test('a picked roof of a room that stays is left out, as with any copy', () => {
    const doc = map(24).room(2, 2, 5, 5).room(12, 2, 15, 5, { roof: 'slate' }).doc, floors = building({ 0: doc, 1: roomsAt([2, 2, 5, 5]) }), roof = `roof:${2 * 24 + 12}`;
    const h = houseOf(floors, 'f0', [...pick(floors, 0, [3, 3])!.open.ids, roof])!;
    expect(copyHouse(h).leftOut).toBe(true);
    expect(copyItems(doc, h.open.ids).leftOut).toBe(true);
  });

  test('a hidden base ground is copied as a floor needs one, and is not said to be left out', () => {
    const floors = building({ 0: roomsAt([2, 2, 5, 5]), 1: map(24).room(2, 2, 5, 5, { floor: 'flagstone' }).doc });
    layer(docOn(floors, 1), 'paint', { hidden: true });
    const { clip, says } = copyHouse(pick(floors, 0)!);
    expect(says).toEqual([]);
    expect(clip.others![0].clip.rooms!.floor.textures).toEqual(['starter:flagstone']);
  });

  test('boards without a room come with their gaps and what lies on them, on the open floor too', () => {
    const upper = map(24).room(3, 3, 5, 5).paint(6, 3, 9, 6, 'wood-planks').doc;
    upper.objects.push(crate('chair', 7.5, 4.5));
    const h = pick(building({ 0: roomsAt([2, 2, 9, 6]), 1: upper }), 1)!, { clip } = copyHouse(h);
    expect({ ...clip.boards, on: [...clip.boards!.on], floor: clip.boards!.floor.textures }).toEqual({ x: 6, y: 3, w: 3, h: 3, on: Array(9).fill(1), floor: ['starter:wood-planks'] });
    expect(clipIds(clip)).toContain('chair');
    // They are shown in the hand, too.
    expect(outlineOf(clip)!.boxes.filter((b) => b.x === 6)).toEqual([3, 4, 5].map((y) => ({ x: 6, y, w: 3, h: 1 })));
  });
});

describe('setting it down', () => {
  test.each([0, 1, -1])('three squares beside itself every floor is as it was (from floor %s)', (level) => {
    const floors = inn(), start = floors.map((f) => snapshot(f.doc!)), h = pick(floors, level)!, { clip } = copyHouse(h);
    const first = wholeHouse(h), c = cornerOf(h.open.squares), d = { x: 3, y: 0 };
    const { added, undo } = setDown(clip, d, floors, level);
    expect(added).toEqual([]);
    const now = h.others.map((p) => seen(p.floor.doc, p.squares.map((s) => ({ x: s.x + 3, y: s.y })), { x: c.x + p.shift.x + 3, y: c.y + p.shift.y }));
    h.others.forEach((p, i) => {
      const was = first[p.floor.level - level], { squares, walls, objects } = now[i];
      expect(squares).toEqual(was.squares);
      // Upstairs its left wall lands on one that was drawn by hand there, which stands for it. `checkRooms` sees that none is missing.
      expect(was.walls).toEqual(expect.arrayContaining(walls));
      expect(was.walls.length - walls.length).toBe(p.floor.level === 1 ? 3 : 0);
      expect(objects).toEqual(expect.arrayContaining(was.objects));
    });
    for (const f of floors) checkRooms(f.doc!);
    undo();
    expect(floors.map((f) => snapshot({ ...f.doc! }))).toEqual(start);
  });

  test('on a map without floors: those it lacks are added, open above and rock below', () => {
    const h = pick(manor(), 0)!, { clip } = copyHouse(h), village = createMap({ width: 26, height: 22, baseTexture: 'starter:grass' });
    const { added, steps, floors } = setDown(clip, { x: -5, y: -4 }, plain(village));
    expect(steps).toEqual([]);
    expect(added.map((a) => a.way)).toEqual(['above', 'above', 'below']);
    expect(levels(floors)).toEqual([-1, 0, 1, 2]);
    for (const { doc } of added) expect([doc.width, doc.height]).toEqual([26, 22]);
    const there = pick(floors, 0)!;
    same(there, h);
    expect(expectStairs(floors)).toBe(6);
    const upper = docOn(floors, 1), cellar = docOn(floors, -1);
    expect(floorSquares(upper).reduce((a, b) => a + b, 0)).toBe(h.others.find((p) => p.floor.level === 1)!.squares.length);
    expect([cellar.cave!.fill, floorAt(cellar, { x: 1, y: 1 })]).toEqual([true, 'starter:cave-rock']);
    for (const f of floors) if (f.level < 2) checkRooms(f.doc!);
  });

  test.each(['right', 'left', 'mirror'] as TurnWay[])('turned %s in the hand it is the house turned on its map', (way) => {
    for (const level of [0, 1, -1]) {
      const floors = manor(), h = pick(floors, level)!, { clip } = copyHouse(h), turned = turnClip(clip, way);
      const t = turnItems(h.open.floor.doc, h.open.ids, way, newId, cornersOf(h), h.open) as Exclude<Turned, Refusal>, along = alongWith(t, h, t.by!, newId) as Exclude<Turned, Refusal>;
      along.command.do(h.open.floor.doc);
      for (const s of along.others!) s.command.do(floors.find((f) => f.id === s.id)!.doc!);
      const doc = map(30, 30).doc, d = ok(landing(doc, turned, { x: 15, y: 15 })) as Vec2, now = setDown(turned, d, plain(doc));
      // Each piece as it lies on its own map now, and in the same place on the floor as many levels up or down from the new map.
      const was = pick(floors, level)!, a = cornerOf(was.open.squares), b = cornerOf([...floorSquares(doc)].flatMap((v, i) => (v ? [{ x: i % doc.width, y: Math.floor(i / doc.width) }] : [])));
      expect(was.others).toHaveLength(3);
      for (const p of [was.open, ...was.others]) {
        const there = docOn(now.floors, p.floor.level - level), squares = p.squares.map((s) => ({ x: s.x - a.x + b.x, y: s.y - a.y + b.y }));
        expect(seen(there, squares, b)).toEqual(seen(p.floor.doc, p.squares, a));
        expect(squares.map((s) => floorAt(there, s))).toEqual(p.squares.map((s) => floorAt(p.floor.doc, s)));
      }
      expect(expectStairs(now.floors)).toBe(6);
    }
  });

  test('four turns in the hand are none', () => {
    const { clip } = copyHouse(pick(manor(), 0)!);
    let t = clip;
    for (let i = 0; i < 4; i++) t = turnClip(t, 'right');
    const a = setDown(clip, { x: 1, y: 2 }, plain(map(30, 30).doc)), b = setDown(t, { x: 1, y: 2 }, plain(map(30, 30).doc));
    same(pick(b.floors, 0)!, pick(a.floors, 0)!);
  });

  test('on another floor of a building it goes as many floors up and down from there', () => {
    const { clip } = copyHouse(pick(inn(), 0)!);
    const blank = () => building({ 1: map(40, 40).doc, 0: map(40, 40).doc, [-1]: map(40, 40).doc });
    const up = setDown(clip, { x: 0, y: 0 }, blank(), 1), down = setDown(clip, { x: 0, y: 0 }, blank(), -1);
    expect([up.steps.map((s) => s.id), up.added.map((a) => a.way), levels(up.floors)]).toEqual([['f0'], ['above'], [-1, 0, 1, 2]]);
    expect([down.steps.map((s) => s.id), down.added.map((a) => a.way), levels(down.floors)]).toEqual([['f0'], ['below'], [-2, -1, 0, 1]]);
    // What lay under the open air lies on rock now, and the other way round.
    expect(docOn(up.floors, 2).floor!.open).toBe(true);
    expect(docOn(down.floors, -2).cave!.fill).toBe(true);
  });

  test('only what is missing is added', () => {
    const { clip } = copyHouse(pick(inn(), 0)!), { steps, added } = setDown(clip, { x: 0, y: 0 }, building({ 1: map(40, 40).doc, 0: map(40, 40).doc }));
    expect([steps.map((s) => s.id), added.map((a) => a.way)]).toEqual([['f1'], ['below']]);
  });

  test('a floor between two of the house that it has nothing on is added empty', () => {
    const { clip } = copyHouse(pick(manor(), 0)!), gap: Clip = { ...clip, others: clip.others!.filter((o) => o.by !== 1) };
    const { added, floors } = setDown(gap, { x: 0, y: 0 }, plain(map(30, 30).doc));
    expect(added.map((a) => a.way)).toEqual(['above', 'above', 'below']);
    expect(floorSquares(docOn(floors, 1)).some((v) => v)).toBe(false);
    expect(floorSquares(docOn(floors, 2)).some((v) => v)).toBe(true);
  });

  test('floors with other first corners and sizes, copied and there: the same place on each', () => {
    const upper = new MapBuilder('H', 18, 12, 'solid-rock').room(5, 0, 8, 3).doc, lower = roomsAt([2, 2, 5, 5]);
    upper.origin = { x: 3, y: -2 };
    upper.objects.push(crate('box', 6.5, 1.5));
    const { clip } = copyHouse(pick(building({ 0: lower, 1: upper }), 0)!), above = new MapBuilder('T', 20, 20, 'solid-rock').doc, below = map(24).doc;
    above.origin = { x: -1, y: 4 };
    setDown(clip, { x: 6, y: 1 }, building({ 0: below, 1: above }));
    const on = (doc: MapDoc) => [...doc.rooms!.ids].flatMap((id, i) => (id ? [{ x: i % doc.width, y: Math.floor(i / doc.width) }] : []));
    expect(on(below)).toEqual(box(8, 3, 11, 6));
    expect(on(above)).toEqual(box(7, 7, 10, 10));
    expect(above.objects[0].pos).toEqual({ x: 8.5, y: 8.5 });
  });

  test('turned in the hand, floors with other first corners stay over each other', () => {
    const upper = new MapBuilder('H', 18, 12, 'solid-rock').room(5, 0, 8, 3).doc, lower = roomsAt([2, 2, 5, 5]);
    upper.origin = { x: 3, y: -2 };
    upper.objects.push(crate('box', 6.5, 0.5));
    lower.objects.push(crate('box', 3.5, 2.5));
    const { clip } = copyHouse(pick(building({ 0: lower, 1: upper }), 0)!);
    for (const way of ['right', 'left', 'mirror'] as const) {
      const ground = map(24).doc, { floors } = setDown(turnClip(clip, way), { x: 5, y: 3 }, plain(ground));
      expect(docOn(floors, 1).objects[0].pos).toEqual(ground.objects[0].pos);
      expect(docOn(floors, 1).rooms!.ids).toEqual(ground.rooms!.ids);
    }
  });

  test('it takes the place of what is there, and says so of floors out of sight', () => {
    const { clip } = copyHouse(pick(building({ 0: roomsAt([2, 2, 6, 6]), 1: roomsAt([2, 2, 6, 6]), [-1]: roomsAt([2, 2, 6, 6]) }), 0)!);
    const floors = building({ 0: map(24).doc, 1: map(24).room(8, 2, 12, 5, { roof: 'slate' }).hideRoofs().doc, [-1]: roomsAt([9, 3, 12, 6]) });
    const { says } = setDown(clip, { x: 4, y: 0 }, floors);
    expect(says).toEqual(['On Upper floor and Cellar it took the place of other rooms.', 'Roofs is hidden on Upper floor.']);
    for (const f of floors) checkRooms(f.doc!);
  });

  test('boards are open where they had gaps, and rock on a floor that is not', () => {
    const top = map(24).room(2, 2, 4, 6).paint(5, 2, 7, 7, 'wood-planks').doc;
    // Half a square of it is open.
    const h = pick(building({ 0: roomsAt([2, 2, 7, 6]), 1: top }), 0)!, g = baseGround(top).weights;
    for (let my = 2 * 16; my < 3 * 16; my++) for (let mx = 6 * 16; mx < 6 * 16 + 6; mx++) { const i = (my * top.width * 16 + mx) * 4; g[0].fill(0, i, i + 4); g[1].fill(0, i, i + 4); g[0][i] = 255; }
    const { clip } = copyHouse(h), weightsAt = (doc: MapDoc) => {
      const b = baseGround(doc), i = (2 * 16 * doc.width * 16 + 6 * 16) * 4;
      return b.slots.flatMap((s, k) => (b.weights[k >> 2][i + (k & 3)] ? [`${k} ${s}`] : []));
    };
    expect(clip.others![0].clip.boards!.floor.textures).toContain('gap');
    const open = map(24).doc;
    setDown(clip, { x: 0, y: 0 }, building({ 0: map(24).doc, 1: open }));
    expect(weightsAt(open)).toEqual(['0 starter:solid-rock']);
    expect([...floorSquares(open)].filter((v) => v)).toHaveLength(h.others[0].squares.length);
    // Set down in the cellar, that floor is the ground floor, which is grass.
    const grass = new MapBuilder('G', 24, 16, 'grass').doc;
    setDown(clip, { x: 0, y: 0 }, building({ [-1]: map(24).doc, 0: grass }), -1);
    expect(weightsAt(grass)).toEqual([expect.stringMatching(/^[1-7] starter:solid-rock$/)]);
  });

  test('the boards of the floor in the hand land with its rooms, and rooms beneath them give way', () => {
    const upper = map(24).room(3, 3, 5, 5).paint(6, 3, 9, 6, 'wood-planks').obj('bed', 7.5, 4.5).doc, { clip } = copyHouse(pick(building({ 0: roomsAt([2, 2, 9, 6]), 1: upper }), 1)!);
    const grass = new MapBuilder('G', 24, 16, 'grass').room(14, 3, 17, 5).doc, before = snapshot(grass), { undo } = setDown(clip, { x: 6, y: 1 }, plain(grass));
    expect(box(12, 4, 14, 6).map((s) => [floorAt(grass, s), grass.rooms!.ids[s.y * 24 + s.x]])).toEqual(Array(9).fill(['starter:wood-planks', 0]));
    expect(floorAt(grass, { x: 15, y: 4 })).not.toBe('starter:wood-planks');
    expect(grass.objects.map((o) => o.pos)).toEqual([{ x: 13.5, y: 5.5 }]);
    checkRooms(grass);
    undo();
    expect({ ...(snapshot(grass) as MapDoc), floor: undefined }).toEqual({ ...(before as MapDoc), floor: undefined });
  });

  test('a floor of solid rock is not taken for an open one on a floor that is added', () => {
    const upper = map(24).room(2, 2, 6, 6, { floor: 'flagstone' }).doc;
    baseGround(upper).slots[baseGround(upper).slots.indexOf('starter:flagstone')] = 'starter:solid-rock';
    const { clip } = copyHouse(pick(building({ 0: roomsAt([2, 2, 6, 6]), 1: upper }), 0)!), { floors } = setDown(clip, { x: 0, y: 0 }, plain(map(24).doc)), there = docOn(floors, 1);
    expect(dominantSlot(there, { x: 3, y: 3 })).toBeGreaterThan(0);
    expect(floorAt(there, { x: 3, y: 3 })).toBe('starter:solid-rock');
  });

  test('scatter areas and boards of all floors turn and land with it', () => {
    const top = map(24).paint(3, 3, 7, 5, 'wood-planks').doc;
    top.scatter = [grove(top, 'ivy', 3, 3, 5, 4)];
    top.walls.push(wall('rail', [3, 3], [7, 3]));
    const { clip } = copyHouse(pick(building({ 0: roomsAt([2, 2, 7, 5]), 1: top }), 0)!);
    const { floors } = setDown(turnClip(clip, 'right'), { x: 0, y: 0 }, plain(map(24).doc)), there = docOn(floors, 1), open = pick(floors, 0)!.open.squares, c = cornerOf(open);
    // The house is 6 × 4 squares: a square's place from the left is then its place from the bottom before.
    expect([...floorSquares(there)].filter((v) => v)).toHaveLength(8);
    expect(cornerOf(pick(floors, 0)!.others[0].squares)).toEqual({ x: c.x + 1, y: c.y + 1 });
    expect(there.walls[0].points).toEqual([{ x: c.x + 3, y: c.y + 1 }, { x: c.x + 3, y: c.y + 5 }]);
    expect(there.scatter![0].mask).toEqual(grove(there, '', c.x + 2, c.y + 1, c.x + 3, c.y + 3).mask);
  });
});

describe('on a floor with several layers', () => {
  const at = (doc: MapDoc, id: string) => layerById(doc, id) as PaintLayer;
  /** Paints squares x0..x1, y0..y1 of a layer; '' opens them. */
  const paint = (doc: MapDoc, id: string, [x0, y0, x1, y1]: Box, asset: string, by = [255]) => {
    const g = ensureGround(doc, at(doc, id)), slot = asset ? Math.max(1, g.slots.includes(asset) ? g.slots.indexOf(asset) : g.slots.indexOf(null, 1)) : 0;
    if (asset) g.slots[slot] = asset;
    for (let my = y0 * 16; my < (y1 + 1) * 16; my++) for (let mx = x0 * 16; mx < (x1 + 1) * 16; mx++) {
      const w = by[mx % by.length], all = new Array<number>(8).fill(0);
      if (asset) all[slot] = w;
      // On the base ground what is left is open.
      if (id === 'base') all[0] += 255 - all[slot] + (asset ? 0 : 255 - all[0]);
      setWeights(doc, mx, my, all, g);
    }
  };
  /** An upper floor whose base is wooden all over, with a layer of cobbles over that, one of props, and one of lace on top. */
  const layered = (): MapDoc => {
    const doc = map(24).doc;
    doc.floor = { building: 'b', level: 1, open: true };
    doc.layers.splice(1, 0, { id: 'cobbles', kind: 'paint', name: 'Cobbles' });
    doc.layers.splice(3, 0, { id: 'props', kind: 'objects', name: 'Props' });
    paint(doc, 'base', [0, 0, 23, 15], 'starter:dark-planks');
    paint(doc, 'cobbles', [0, 0, 23, 15], 'starter:cobblestone');
    return doc;
  };
  /** A house whose upper floor has a room, boards beside it, and a gap in both, soft at its edge. */
  const house = (gaps = true): Clip => {
    const top = map(24).room(2, 2, 4, 5).paint(5, 2, 8, 6, 'wood-planks').obj('bed', 3.5, 4.5).doc, floors = building({ 0: roomsAt([2, 2, 7, 5]), 1: top });
    if (gaps) {
      const g = baseGround(top), k = g.slots.indexOf('starter:wood-planks');
      for (const [x, w] of [[3, [0]], [6, [0, 254, 155, 255]]] as const) for (let my = 48; my < 64; my++) for (let mx = x * 16; mx < x * 16 + 16; mx++) {
        const all = new Array<number>(8).fill(0);
        const on = w[mx % w.length], room = x === 3 ? g.slots.findIndex((_s, i) => i && getWeight(top, i, 2 * 16, 48) > 0) : k;
        all[room] = on;
        all[0] = 255 - on;
        setWeights(top, mx, my, all);
      }
    }
    return copyHouse(pick(floors, 0)!).clip;
  };
  /** How the ground of the house's upper floor looks where it lies `x` further right: each texture with its weights. */
  const LOOK = box(2, 2, 7, 5);
  const look = (doc: MapDoc, x: number) => { const f = copyFloor(doc, LOOK.map((s) => ({ x: s.x + x, y: s.y })), { x: 2 + x, y: 2 }, { w: 6, h: 4 }); return Object.fromEntries(f.textures.map((t, i) => [t, [...f.weights[i]].join()]).sort()); };
  /** The same of the clip, set down on an empty floor. */
  const plainly = (clip: Clip) => { const doc = map(24).doc; setDown(clip, { x: 0, y: 0 }, building({ 0: map(24).doc, 1: doc })); return look(doc, 0); };
  const floorsWith = (upper: MapDoc) => building({ 0: map(24).doc, 1: upper });
  const step = { x: 10, y: 0 }, TOOK = 'On Upper floor it took the place of other rooms.';

  test.each([['without gaps', false], ['with gaps', true]])('painted over: the house looks as it was copied, %s, and the ground beside it stays', (_name, gaps) => {
    const upper = layered(), clip = house(gaps), was = plainly(clip), beside = look(upper, 4), start = snapshot(upper);
    expect('gap' in was).toBe(gaps);
    const { undo, says } = setDown(clip, step, floorsWith(upper));
    expect(look(upper, 10)).toEqual(was);
    expect(look(upper, 4)).toEqual(beside);
    expect(says).toEqual([TOOK]);
    expect(upper.objects.map((o) => o.layer)).toEqual(['props']);
    undo();
    expect(snapshot(upper)).toEqual(start);
  });

  test('a gap goes down through the layers between, and what lies under a floor stays', () => {
    const upper = layered(), clip = house();
    upper.layers.splice(2, 0, { id: 'top', kind: 'paint', name: 'Top' });
    setDown(clip, step, floorsWith(upper));
    expect(look(upper, 10)).toEqual(plainly(clip));
    const cobbles = at(upper, 'cobbles').ground!, k = cobbles.slots.indexOf('starter:cobblestone');
    expect([getWeight(upper, k, 12 * 16, 2 * 16, cobbles), getWeight(upper, k, 13 * 16, 3 * 16, cobbles)]).toEqual([255, 0]);
  });

  test.each(['locked', 'hidden'] as const)('a layer that is %s is not in the way of one that is open', (shut) => {
    for (const [objects, painted] of [['props', 'cobbles'], ['objects', 'base']]) {
      const upper = layered(), clip = house(false);
      at(upper, objects)[shut] = true;
      // Nothing is painted where it lands, so what is shut doesn't show there either.
      if (painted === 'cobbles') at(upper, 'cobbles').ground = undefined;
      at(upper, painted)[shut] = true;
      const { says } = setDown(clip, step, floorsWith(upper));
      expect(upper.objects.map((o) => o.layer)).toEqual([objects === 'props' ? 'objects' : 'props']);
      expect(look(upper, 10)).toEqual(plainly(clip));
      expect(says).toEqual([TOOK]);
    }
  });

  test('with none open it is refused, by the name of the bottom one', () => {
    const refused = (kind: Layer['kind']) => { const upper = layered(); layer(upper, kind, { locked: true }); return why(pasteOthers(house(false), step, floorsWith(upper), 'f0', newId)); };
    expect([refused('objects'), refused('paint')]).toEqual([{ notice: 'Objects is locked on Upper floor' }, { notice: 'Base ground is locked on Upper floor' }]);
  });

  test('a gap that a locked or hidden layer would close is refused by its name, unless it is open there', () => {
    const said = (id: string, shut: 'locked' | 'hidden', clip = house(), open = false) => {
      const upper = layered();
      upper.layers.splice(2, 0, { id: 'top', kind: 'paint', name: 'Top' });
      if (open) paint(upper, id, [12, 2, 17, 5], '');
      at(upper, id)[shut] = true;
      return why(pasteOthers(clip, step, floorsWith(upper), 'f0', newId));
    };
    expect(said('base', 'locked')).toEqual({ notice: 'Base ground is locked on Upper floor' });
    expect(said('base', 'hidden')).toEqual({ notice: 'Base ground is hidden on Upper floor' });
    expect(said('cobbles', 'locked')).toEqual({ notice: 'Cobbles is locked on Upper floor' });
    // A hidden layer in between shows nothing.
    expect(said('cobbles', 'hidden')).toBeNull();
    expect(said('base', 'locked', house(), true)).toBeNull();
    expect(said('base', 'locked', house(false))).toBeNull();
  });

  test('on a floor that is not open a gap is rock, on the layer the floor goes on', () => {
    const cellar = layered(), clip = house(), up: Clip = { ...clip, others: [{ ...clip.others![0], by: -1 }] };
    cellar.floor = { building: 'b', level: -1 };
    setDown(up, step, building({ 0: map(24).doc, [-1]: cellar }));
    delete cellar.floor!.open;
    const was = plainly(clip), now = look(cellar, 10);
    expect(now['starter:solid-rock']).toEqual(was.gap);
    expect(now['starter:wood-planks']).toEqual(was['starter:wood-planks']);
    expect(getWeight(cellar, 0, 13 * 16, 3 * 16)).toBe(0);
  });

  test('paint over the layer of the furniture goes; locked, it stays and is said', () => {
    const mist = () => {
      const upper = layered();
      upper.layers.splice(4, 0, { id: 'mist', kind: 'paint', name: 'Mist' });
      paint(upper, 'mist', [0, 0, 12, 15], 'starter:snow', [100]);
      return upper;
    };
    const upper = mist(), clip = house();
    expect(setDown(clip, step, floorsWith(upper)).says).toEqual([TOOK]);
    expect(look(upper, 10)).toEqual(plainly(clip));
    const locked = mist();
    at(locked, 'mist').locked = true;
    expect(setDown(clip, step, floorsWith(locked)).says).toEqual([TOOK, 'Mist is locked on Upper floor, so its paint still lies over the house.']);
    expect(at(locked, 'mist').ground).toEqual(at(mist(), 'mist').ground);
    // One that is hidden as well doesn't show there.
    at(locked, 'mist').hidden = true;
    expect(ok(pasteOthers(clip, step, floorsWith(locked), 'f0', newId)).says).toEqual([TOOK]);
    // Beside the house it is no matter.
    const aside = mist();
    at(aside, 'mist').locked = true;
    expect(ok(pasteOthers(clip, { x: 11, y: 0 }, floorsWith(aside), 'f0', newId)).says).toEqual([TOOK]);
  });

  /** What of paint that shows lies over the things and walls on these squares, by the names of the layers. */
  const covered = (doc: MapDoc, squares: Square[]): string[] => {
    const on = new Set(squares.map((s) => `${s.x},${s.y}`)), used = doc.objects.filter((o) => on.has(`${Math.floor(o.pos.x)},${Math.floor(o.pos.y)}`)).map((o) => o.layer);
    const lowest = Math.min(...doc.layers.flatMap((l, i) => (!l.hidden && (l.kind === 'walls' || used.includes(l.id)) ? [i] : [])));
    return doc.layers.slice(lowest).filter((l): l is PaintLayer => l.kind === 'paint' && !l.hidden && !!l.ground)
      .filter((l) => squares.some((s) => [0, 5, 10, 15].some((m) => l.ground!.slots.some((_x, k) => getWeight(doc, k, s.x * 16 + m, s.y * 16 + m, l.ground) > 0)))).map((l) => l.name);
  };
  const LANDED = LOOK.map((s) => ({ x: s.x + 10, y: s.y }));
  /** An upper floor that holds the house itself, its things on the lower of two layers with paint between them, and optionally the bed on one for the GM. */
  const stacked = (gm = false) => {
    const upper = map(24).room(2, 2, 7, 5).obj('bed', 3.5, 4.5).doc, floors = building({ 0: roomsAt([2, 2, 7, 5]), 1: upper });
    const [base, objects, ...rest] = upper.layers;
    upper.layers = [base, ...(gm ? [{ id: 'mine', kind: 'objects' as const, name: 'Traps', gm: true as const }] : []), objects, { id: 'two', kind: 'paint', name: 'Paint layer 2' }, { id: 'more', kind: 'objects', name: 'Object layer 2' }, ...rest];
    if (gm) upper.objects.push(crate('trap', 5.5, 3.5, { layer: 'mine', asset: 'starter:spiked-pit' }));
    for (const o of upper.objects) o.layer ??= 'objects';
    paint(upper, 'two', [12, 2, 17, 5], 'starter:cobblestone');
    return { upper, floors };
  };

  test('things that go back to their own layer have the floor beneath them, also cut and set down where they were', () => {
    for (const cut of [false, true]) {
      const { upper, floors } = stacked(), h = pick(floors, 0)!, was = look(upper, 0), { clip } = copyHouse(h);
      if (cut) for (const s of ok(deleteOthers(h, newId)).steps) s.command.do(upper);
      const x = cut ? 0 : 10, { says } = setDown(cut ? { ...clip, cut: true } : clip, { x, y: 0 }, floors);
      expect(upper.objects.map((o) => o.layer)).toEqual(cut ? ['objects'] : ['objects', 'objects']);
      expect(covered(upper, cut ? LOOK : LANDED)).toEqual([]);
      expect(look(upper, x)).toEqual(was);
      expect(says).toEqual(cut ? [] : [TOOK]);
    }
  });

  test('what only the GM sees has the floor beneath it, on its own layer, the topmost or a new one', () => {
    const { upper, floors } = stacked(true), { clip } = copyHouse(pick(floors, 0)!);
    setDown(clip, step, floors);
    expect(upper.objects.map((o) => o.layer)).toEqual(['objects', 'mine', 'objects', 'mine']);
    expect(covered(upper, LANDED)).toEqual([]);
    for (const own of [true, false]) {
      const other = layered();
      // Under the paint, as the layer for objects that is added goes above it.
      other.layers = [other.layers[0], ...(own ? [{ id: 'g', kind: 'objects' as const, name: 'Traps', gm: true as const }] : [{ ...at(other, 'objects') as unknown as ObjectsLayer }]), at(other, 'cobbles'), ...other.layers.slice(own ? 2 : 4)];
      if (!own) other.layers = other.layers.filter((l) => l.id !== 'props');
      const { says } = setDown(clip, step, floorsWith(other));
      expect(says).toEqual([TOOK]);
      expect(covered(other, LANDED)).toEqual([]);
    }
  });

  test('a new layer for the GM, and roofs that lie low, have the floor beneath them too', () => {
    const { upper, floors } = stacked(true);
    upper.objects = upper.objects.filter((o) => o.layer === 'mine');
    const { clip } = copyHouse(pick(floors, 0)!), low = () => { const doc = layered(), [base, cobbles, objects, , ...rest] = doc.layers; doc.layers = [base, objects, cobbles, ...rest]; return doc; };
    const there = low();
    setDown(clip, step, floorsWith(there));
    expect(there.layers.map((l) => l.kind).slice(0, 4)).toEqual(['paint', 'objects', 'objects', 'paint']);
    expect([layerById(there, there.objects[0].layer!)!.name, covered(there, LANDED)]).toEqual(['GM only', []]);

    const roofed = map(24).room(2, 2, 7, 5, { roof: 'slate' }).doc, under = low(), roofs = under.layers.pop()!;
    under.layers.splice(1, 0, roofs);
    setDown(copyHouse(pick(building({ 0: roomsAt([2, 2, 7, 5]), 1: roofed }), 0)!).clip, step, floorsWith(under));
    expect([at(under, 'cobbles').ground!.slots.includes('starter:flagstone'), getWeight(under, 1, 13 * 16, 3 * 16, at(under, 'cobbles').ground)]).toEqual([false, 0]);
  });

  test('with every open paint layer over the things, the floor goes on the lowest and it is said', () => {
    const { upper, floors } = stacked();
    upper.layers.splice(4, 0, { id: 'three', kind: 'paint', name: 'Paint layer 3' });
    const { clip } = copyHouse(pick(floors, 0)!), base = structuredClone(at(upper, 'base').ground);
    at(upper, 'base').locked = true;
    const p = pasteOthers(clip, step, floors, 'f0', newId);
    expect(ok(p).says).toEqual([TOOK, 'Every open paint layer on Upper floor lies over the things, so its floor covers them.']);
    setDown(clip, step, floors);
    expect(at(upper, 'two').ground!.slots).toContain('starter:flagstone');
    expect([at(upper, 'three').ground, at(upper, 'base').ground]).toEqual([undefined, base]);
  });

  test('whatever the layers, the house looks as it was copied with its things on its floor, or something is said', { timeout: 60_000 }, () => {
    let seed = 7, looked = 0, said = 0, refused = 0;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646, maybe = (p: number) => random() < p, any = <T,>(list: T[]): T => list[Math.floor(random() * list.length)];
    /** An upper floor with the house, and layers of any order, paint and state. */
    const stack = (): MapDoc => {
      const doc = map(19, 8).room(2, 2, 4, 5).paint(5, 2, 8, 6, 'wood-planks').obj('bed', 3.5, 4.5).obj('chest', 6.5, 3.5).obj('crate', 2.5, 2.5).doc, [base, ...rest] = doc.layers;
      doc.floor = { building: 'b', level: 1, open: true };
      for (let i = 1 + Math.floor(random() * 3); i; i--) rest.push({ id: `p${i}`, kind: 'paint', name: `Paint ${i}` });
      for (let i = Math.floor(random() * 3); i; i--) rest.push({ id: `o${i}`, kind: 'objects', name: `Things ${i}`, ...(maybe(0.4) && { gm: true as const }) });
      doc.layers = [base, ...rest.map((l) => ({ l, by: random() })).sort((a, b) => a.by - b.by).map((x) => x.l)];
      for (const o of doc.objects) o.layer = any(objectLayers(doc)).id;
      if (maybe(0.4)) paint(doc, 'base', [6, 4, 6, 4], '');
      for (const l of paintLayers(doc)) {
        if (l.id !== 'base' && maybe(0.3)) paint(doc, l.id, [2, 2, 1 + Math.ceil(random() * 6), 5], 'starter:sand', any([[255], [100], [0, 200]]));
        if (maybe(0.5)) paint(doc, l.id, [12, 2, 17, 5], any(['starter:cobblestone', 'starter:snow']), any([[255], [90, 255]]));
      }
      for (const l of doc.layers) if (maybe(0.15)) l[any(['locked', 'hidden'] as const)] = true;
      return doc;
    };
    for (let i = 0; i < 200; i++) {
      const from = stack(), house = pick(building({ 0: roomsAt([2, 2, 7, 5]), 1: from }), 0);
      if (house?.others.length !== 1) continue;
      const { clip } = copyHouse(house), { squares } = house.others[0], to = maybe(0.6) ? from : stack(), floors = floorsWith(to);
      const lookAt = (doc: MapDoc, x: number) => { const f = copyFloor(doc, squares.map((s) => ({ x: s.x + x, y: s.y })), { x: 2 + x, y: 2 }, { w: 6, h: 4 }); return Object.fromEntries(f.textures.map((t, k) => [t, [...f.weights[k]].join()]).sort()); };
      const was = lookAt(from, 0), layers = JSON.stringify(to.layers.map(({ ground: _g, ...l }: Layer & { ground?: unknown }) => [l.name, l.locked, l.hidden])), p = pasteOthers(clip, step, floors, 'f0', newId);
      if ('notice' in p) { refused++; continue; }
      const before = new Set(to.objects), { says } = setDown(clip, step, floors);
      if (says.some((s) => /still lies over|covers them/.test(s))) { said++; continue; }
      looked++;
      expect(lookAt(to, 10), layers).toEqual(was);
      expect(covered({ ...to, objects: to.objects.filter((o) => !before.has(o)) }, squares.map((s) => ({ x: s.x + 10, y: s.y }))), layers).toEqual([]);
    }
    // None of the three is there for show.
    expect([looked > 50, said > 10, refused > 10], `${looked} ${said} ${refused}`).toEqual([true, true, true]);
  });

  test('a paste on the open floor alone goes on its layer, and touches no other', () => {
    const doc = layered(), clip = house(false).others![0].clip, cobbles = structuredClone(at(doc, 'cobbles').ground);
    const { boards: _boards, ...room } = clip;
    (ok(pasteBy(doc, room, step, { objects: 'objects', paint: 'base' }, newId)) as { command: Command }).command.do(doc);
    expect(at(doc, 'cobbles').ground).toEqual(cobbles);
    expect(floorAt(doc, { x: 13, y: 3 })).toBe('starter:flagstone');
  });
});

describe('all floors or none', () => {
  const clipOf = () => copyHouse(pick(building({ 0: roomsAt([2, 2, 6, 6]), 1: map(24).room(2, 2, 6, 6, { roof: 'thatch' }).obj('bed', 3.5, 3.5).doc, [-1]: roomsAt([2, 2, 6, 6]) }), 0)!).clip;
  const refused = (floors: Floor[], clip = clipOf(), d = { x: 8, y: 0 }) => {
    const start = floors.map((f) => f.doc && snapshot(f.doc)), said = why(pasteOthers(clip, d, floors, 'f0', newId));
    expect(floors.map((f) => f.doc && snapshot(f.doc))).toEqual(start);
    return said;
  };
  const two = () => building({ 0: map(24).doc, 1: map(24).room(10, 2, 12, 6, { roof: 'slate' }).doc });

  test.each([
    ['walls', { locked: true }, 'Walls is locked on Upper floor'], ['objects', { hidden: true }, 'Objects is hidden on Upper floor'],
    ['roofs', { locked: true }, 'Roofs is locked on Upper floor'], ['paint', { locked: true }, 'Base ground is locked on Upper floor'],
  ] as const)('%s %o on another floor', (kind, patch, notice) => {
    const floors = two();
    layer(docOn(floors, 1), kind, patch);
    expect(refused(floors)).toEqual({ notice });
  });

  test('a floor that is needed and cannot be opened; one that is not needed is no matter', () => {
    expect(refused(building({ 0: map(24).doc, 1: null }))).toEqual({ notice: "Upper floor can't be opened" });
    expect(refused(building({ 0: map(24).doc, 1: map(24).doc, 2: null }))).toBeNull();
  });

  test('a floor that is too small', () => {
    const small = () => building({ 0: map(24).doc, [-1]: new MapBuilder('C', 12, 16, 'solid-rock').doc });
    expect(refused(small())).toEqual({ notice: 'There is no room for this on Cellar' });
    expect(refused(small(), clipOf(), { x: 5, y: 0 })).toBeNull();
  });

  test('a floor that would be added but has no room for it is named, too', () => {
    const clip = copyHouse(pick(building({ 0: roomsAt([2, 2, 4, 4]), 1: roomsAt([2, 2, 20, 4]), [-1]: roomsAt([2, 2, 4, 4]) }), 1)!).clip, narrow: Clip = { ...clip, others: [{ ...clip.others![0], by: 1 }] };
    expect(refused(building({ 0: map(24).doc }), { ...narrow, others: [{ by: 1, shift: { x: 0, y: 0 }, clip }] }, { x: 5, y: 0 })).toEqual({ notice: 'There is no room for this on Upper floor' });
  });

  test('a map without a layer for objects that players see gets one, in the same step', () => {
    const floors = two(), upper = docOn(floors, 1), start = snapshot(upper);
    upper.layers = upper.layers.filter((l) => l.kind !== 'objects');
    const bare = snapshot(upper), { undo } = setDown(clipOf(), { x: 0, y: 0 }, floors);
    expect(objectLayers(upper).map((l) => l.name)).toEqual(['Objects']);
    expect(layerById(upper, upper.objects[0].layer!)).toBe(objectLayers(upper)[0]);
    undo();
    expect(snapshot(upper)).toEqual(bare);
    expect(bare).not.toEqual(start);
  });
});

test('where the open map ends, the whole house stays on it, as its floors will be as large', () => {
  const { clip } = copyHouse(pick(building({ 0: roomsAt([4, 4, 6, 6]), 1: roomsAt([3, 4, 6, 7]) }), 0)!), doc = map(24).doc;
  // Upstairs it is a square wider at the left and at the bottom.
  expect(landing(doc, clip, { x: 0, y: 0 })).toEqual({ x: -3, y: -4 });
  expect(landing(doc, clip, { x: 24, y: 16 })).toEqual({ x: 17, y: 8 });
  expect(landing(doc, { ...clip, others: undefined }, { x: 24, y: 16 })).toEqual({ x: 17, y: 9 });
  // The pointer has the middle of the open floor's rooms, also after a turn.
  expect(landing(doc, clip, { x: 12.5, y: 8.5 })).toEqual({ x: 7, y: 3 });
  // Where only the open floor fits, it lands as that does: the floor without room is named then.
  expect(landing(new MapBuilder('S', 3, 3, 'grass').doc, clip, { x: 0, y: 0 })).toEqual({ x: -4, y: -4 });
});

describe('cut, and the notes', () => {
  const noted = () => {
    const upper = roomsAt([2, 2, 6, 6]);
    upper.notes = { items: [note('a', 3, 3, { number: 4, title: 'four' }), note('b', 5, 5, { number: 7, title: 'seven' })] };
    return building({ 0: roomsAt([2, 2, 6, 6]), 1: upper });
  };
  const numbers = (doc: MapDoc) => (doc.notes?.items ?? []).map((x) => x.number);

  test('a copy gets the next numbers on its floor', () => {
    const floors = noted(), { clip } = copyHouse(pick(floors, 0)!);
    setDown(clip, { x: 8, y: 0 }, floors);
    expect(numbers(docOn(floors, 1))).toEqual([4, 7, 8, 9]);
  });

  test('cut out and set down is a move: numbers stay', () => {
    const floors = noted(), h = pick(floors, 0)!, was = wholeHouse(h), { clip } = copyHouse(h);
    for (const s of ok(deleteOthers(h, newId)).steps) s.command.do(docOn(floors, 1));
    setDown({ ...clip, cut: true }, { x: 8, y: 3 }, floors);
    expect(numbers(docOn(floors, 1))).toEqual([4, 7]);
    expect(seen(docOn(floors, 1), box(10, 5, 14, 9), { x: 10, y: 5 }).texts).toEqual(was[1].texts);
  });
});

describe('secrets', () => {
  const secret = () => {
    const b = map(24).room(2, 2, 6, 6).room(7, 2, 9, 6).opening('secret', 7, 4.5).opening('door', 2, 4.5).obj('bed', 8.5, 3.5);
    b.gmOnly((x) => x.obj('spiked-pit', 4.5, 5.5).scatter([['bush', false]], (px, y) => px > 3 && px < 5 && y > 3 && y < 5).path('dirt-road', [[3, 3], [6, 3]]));
    b.doc.notes = { items: [note('trap', 5, 5)] };
    return copyHouse(pick(building({ 0: roomsAt([2, 2, 9, 6]), 1: b.doc }), 0)!).clip;
  };
  const hiddenIn = (doc: MapDoc) => {
    const gm = objectLayers(doc).filter((l) => l.gm);
    expect(gm).toHaveLength(1);
    expect([doc.objects.find((o) => o.asset === 'starter:spiked-pit')!, doc.scatter![0], doc.paths![0]].map((x) => x.layer)).toEqual(gm.flatMap((l) => [l.id, l.id, l.id]));
    const players = playersMap(doc);
    expect(players.walls.flatMap((w) => w.kinds).filter((k) => k !== 'wall')).toEqual(['door']);
    expect([players.objects.map((o) => o.asset), players.scatter, players.paths, players.notes]).toEqual([['starter:bed'], [], [], undefined]);
    // The GM has them all the same.
    expect([doc.walls.flatMap((w) => w.kinds).includes('secret'), doc.notes!.items.length]).toEqual([true, 1]);
  };

  test.each([null, 'right', 'mirror'] as const)('stay secret on a floor that is added (turned: %s)', (way) => {
    const clip = secret(), { floors } = setDown(way ? turnClip(clip, way) : clip, { x: 4, y: 4 }, plain(map(24).doc));
    hiddenIn(docOn(floors, 1));
  });

  test('stay secret on a floor that is there, on its own layer for the GM or a new one', () => {
    const has = map(24).doc;
    has.layers.splice(2, 0, { id: 'mine', kind: 'objects', name: 'Traps', gm: true });
    for (const upper of [has, map(24).doc]) {
      setDown(secret(), { x: 4, y: 4 }, building({ 0: map(24).doc, 1: upper }));
      hiddenIn(upper);
    }
    expect(objectLayers(has).filter((l) => l.gm).map((l) => l.id)).toEqual(['mine']);
  });

  test('go back to their own layer for the GM, also when the one for the players has to be made', () => {
    const floors = building({ 0: roomsAt([2, 2, 6, 6]), 1: map(24).room(2, 2, 6, 6).doc }), upper = docOn(floors, 1);
    upper.layers.splice(2, 0, { id: 'low', kind: 'objects', name: 'Traps', gm: true }, { id: 'high', kind: 'objects', name: 'Loot', gm: true });
    upper.objects.push(crate('trap', 3.5, 3.5, { layer: 'low' }), crate('bed', 4.5, 4.5, { layer: objectLayers(upper).find((l) => !l.gm)!.id }));
    const { clip } = copyHouse(pick(floors, 0)!);
    upper.layers = upper.layers.filter((l) => l.kind !== 'objects' || l.gm);
    upper.objects = [];
    setDown(clip, { x: 8, y: 0 }, floors);
    expect(upper.objects.map((o) => [o.pos.x, layerById(upper, o.layer!)!.name])).toEqual([[11.5, 'Traps'], [12.5, 'Objects']]);
  });

  test('are refused where the layer for the GM is locked, rather than shown', () => {
    const upper = map(24).doc;
    upper.layers.splice(2, 0, { id: 'mine', kind: 'objects', name: 'Traps', gm: true, locked: true });
    expect(why(pasteOthers(secret(), { x: 4, y: 4 }, building({ 0: map(24).doc, 1: upper }), 'f0', newId))).toEqual({ notice: 'Traps is locked on Upper floor' });
  });
});

test('pictures that are gone are taken out of every floor and its boards', () => {
  const top = map(24).room(2, 2, 3, 6, { floor: 'flagstone' }).paint(4, 2, 7, 7, 'wood-planks').obj('bed', 2.5, 3.5).doc;
  const { clip } = copyHouse(pick(building({ 0: roomsAt([2, 2, 7, 6]), 1: top }), 0)!), left = withoutArt(clip, new Set(['starter:bed', 'starter:wood-planks']))!.others![0].clip;
  expect([left.objects, left.boards!.floor.textures]).toEqual([[], ['starter:flagstone']]);
  expect(clip.others![0].clip.boards!.floor.textures).toEqual(['starter:wood-planks']);
});

test('a clip of one floor has nothing for the others', () => {
  const doc = roomsAt([2, 2, 6, 6]), { clip } = copyItems(doc, all(doc));
  expect('others' in clip! || 'boards' in clip!).toBe(false);
  expect(pasteOthers(clip!, { x: 1, y: 0 }, plain(doc), 'f0', newId)).toEqual({ steps: [], added: [], says: [] });
  expect(ok(pasteAt(doc, clip!, { x: 12, y: 8 }, targetsOf(doc), newId))).toHaveProperty('command');
});
