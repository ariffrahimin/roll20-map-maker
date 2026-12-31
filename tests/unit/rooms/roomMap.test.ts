import { describe, expect, test } from 'vitest';
import { areaBox, liftArea } from '../../../src/model/areas';
import { clipOfMap, copyItems, turnClip, type Clip } from '../../../src/model/clipboard';
import { GAP } from '../../../src/model/floorClip';
import { fillSquares } from '../../../src/model/squares';
import { baseGround, ensureGround, objectLayers } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import type { TurnWay } from '../../../src/model/placement';
import { pickRooms } from '../../../src/model/roomPick';
import { emptyMask } from '../../../src/model/scatterMask';
import type { MapDoc } from '../../../src/model/types';
import { loadProject, mapEntries, readMapEntries, saveProject } from '../../../src/project/projectFile';
import { clipOfMaps, clipSize, mapOfClip, mapsOfClip, roomOf, type SizeOf } from '../../../src/rooms/roomMap';
import { MapBuilder } from '../../../src/templates/builder';
import { TEMPLATES } from '../../../src/templates/templates';
import { building, expectStairs, inn, manor, map as empty, pick, roomsAt, temple } from '../model/building';
import { crate, house, light, name, note, path, wall } from '../model/items';
import { pasteAt } from '../../../src/model/clipboard';
import { batch } from '../../../src/model/commands';
import { floorShift } from '../../../src/model/floors';
import type { Floor } from '../../../src/model/house';
import { copyHouse, pasteOthers } from '../../../src/model/houseClip';
import { playersMap } from '../../../src/model/secrets';
import { grove, props, starterLibrary, wood } from '../model/woods';
import { sameClip } from './sameClip';

const one: SizeOf = () => ({ w: 1, h: 1 });
const everything = (d: MapDoc) => [...d.objects, ...d.walls, ...d.lights, ...(d.paths ?? [])].map((x) => x.id);
const clipOf = (d: MapDoc, ids = everything(d)): Clip => copyItems(d, ids).clip!;
/** Saved, closed and opened again. */
const kept = (clip: Clip): Clip => clipOfMap(loadProject(saveProject(mapOfClip(clip, 'Kept', one), new Map())).doc)!;

describe('a room that was kept is still what it was', () => {
  test('every room of the finished maps, also turned and mirrored', () => {
    let tried = 0;
    for (const t of TEMPLATES) {
      const doc = t.build();
      for (const id of new Set(doc.rooms?.ids ?? [])) {
        if (!id) continue;
        const clip = clipOf(doc, pickRooms(doc, [id])), back = kept(clip);
        sameClip(back, clip, `${t.id} ${id}`);
        for (const way of ['right', 'left', 'mirror'] as TurnWay[]) sameClip(turnClip(back, way), turnClip(clip, way), `${t.id} ${id} ${way}`);
        sameClip(turnClip(turnClip(back, 'right'), 'right'), turnClip(turnClip(clip, 'right'), 'right'));
        tried++;
      }
    }
    expect(tried).toBeGreaterThanOrEqual(28);
  });

  test('a floor of eight textures', () => {
    const b = new MapBuilder('M', 20, 10, 'grass').room(2, 2, 9, 4, { floor: 'wood-planks' });
    // One more texture than fits beside the grass, on a layer of its own.
    const doc = b.doc, floor = ['dirt', 'mud', 'sand', 'flagstone', 'cobblestone', 'snow', 'gravel', 'wood-planks'].map((t) => `starter:${t}`);
    const w = doc.width * 16, n = w * doc.height * 16, weights: [Uint8ClampedArray, Uint8ClampedArray] = [new Uint8ClampedArray(n * 4), new Uint8ClampedArray(n * 4)];
    for (let y = 32; y < 80; y++) for (let x = 32; x < 160; x++) { const k = Math.floor((x - 32) / 16); weights[k >> 2][(y * w + x) * 4 + (k & 3)] = 255; }
    doc.layers.splice(1, 0, { id: 'top', kind: 'paint', name: 'Top', ground: { slots: floor, weights } });
    const clip = clipOf(doc);
    expect(clip.rooms!.floor.textures).toHaveLength(8);
    sameClip(kept(clip), clip);
  });

  test('a room with one wall left keeps its floor', () => {
    const doc = new MapBuilder('M', 20, 12, 'grass').room(3, 3, 7, 6, { floor: 'wood-planks', roof: 'thatch' }).doc, clip = clipOf(doc);
    // Two walls standing is the least that can be picked as a room; kept, they may be joined into one.
    clip.rooms!.walls = clip.rooms!.walls.filter((e) => e.dir === 'h' && e.y === 3);
    const back = kept(clip);
    expect(back.rooms!.walls).toHaveLength(5);
    sameClip(back, clip);
  });

  test('two rooms with a wall between them, a door and a roof', () => {
    const clip = clipOf(house());
    expect(new Set(clip.rooms!.ids)).toEqual(new Set([1, 2]));
    sameClip(kept(clip), clip);
  });

  test('a group without rooms', () => {
    const doc = createMap({ width: 30, height: 30 });
    doc.objects.push(crate('a', 20.25, 11.5, { rotation: 33, scale: 1.4, flipX: true, variant: 1 }), crate('b', 22, 13));
    doc.walls.push(wall('w', [21, 10], [24, 10], [24, 12]));
    doc.lights.push(light('l', 20.5, 12.5));
    const back = kept(clipOf(doc));
    expect(back.rooms).toBeUndefined();
    sameClip(back, clipOf(doc));
  });

  test("a road that runs off the map, with a house on it", () => {
    const doc = house();
    doc.paths = [path('road', [-30, 9], [5, 9.5], [90, 8])];
    const map = mapOfClip(clipOf(doc), 'x', one);
    expect(map.width).toBeLessThanOrEqual(doc.width + 2);
    sameClip(kept(clipOf(doc)), clipOf(doc));
  });

  test('a whole map of 100 × 100 squares', () => {
    const doc = createMap({ width: 100, height: 100 });
    doc.objects.push(crate('a', 0, 0), crate('b', 100, 100));
    doc.walls.push(wall('w', [0, 0], [100, 0]));
    sameClip(kept(clipOf(doc)), clipOf(doc));
    const room = new MapBuilder('M', 100, 100, 'grass').room(0, 0, 99, 99).doc, map = mapOfClip(clipOf(room), 'x', one);
    expect([map.width, map.height]).toEqual([100, 100]);
    sameClip(clipOfMap(map)!, clipOf(room));
  });

  test('things of several layers keep the order they are seen in', () => {
    const doc = createMap({ width: 20, height: 20 }), under = objectLayers(doc)[0].id;
    doc.layers.splice(2, 0, { id: 'over', kind: 'objects', name: 'Over' });
    doc.objects.push(crate('over', 5, 5, { layer: 'over', z: 0, asset: 'starter:barrel' }), crate('under', 5, 5, { layer: under, z: 5 }));
    expect(mapOfClip(clipOf(doc), 'x', one).objects.sort((a, b) => a.z - b.z).map((o) => o.asset)).toEqual(['starter:crate', 'starter:barrel']);
    // The road over the river was drawn first.
    doc.paths = [{ ...path('road', [2, 2], [8, 8]), layer: 'over', width: 1 }, { ...path('river', [2, 8], [8, 2]), layer: under, width: 3 }];
    expect(mapOfClip(clipOf(doc), 'x', one).paths!.map((p) => p.width)).toEqual([3, 1]);
  });
});

describe('scatter areas in a kept room', () => {
  test('a house with rubble in it, and a wood beside it that is on its way out of the map', () => {
    const doc = house();
    doc.scatter = [wood(doc, 'rubble', 8, 4, 1.5, { preset: 'rubble', at: { x: 0.5, y: -3 } }), wood(doc, 'wood', 21, 10, 5)];
    const clip = clipOf(doc, [...everything(doc), 'rubble', 'wood']), back = kept(clip);
    expect(back.areas).toHaveLength(2);
    sameClip(back, clip);
    for (const way of ['right', 'left', 'mirror'] as TurnWay[]) sameClip(turnClip(back, way), turnClip(clip, way), way);
  });

  test('set down twice, it is the same wood both times, drawing for drawing', async () => {
    const lib = await starterLibrary(), doc = createMap({ width: 30, height: 30 }), to = createMap({ width: 30, height: 30 });
    doc.scatter = [wood(doc, 'wood', 14, 15, 3)];
    const back = kept(clipOf(doc, ['wood'])), corner = areaBox(clipOf(doc, ['wood']).areas[0]), was = props(doc, doc.scatter[0], lib, corner);
    expect(was.length).toBeGreaterThan(10);
    let n = 0;
    for (const at of [{ x: 8, y: 8 }, { x: 20, y: 19 }]) {
      const p = pasteAt(to, back, at, { objects: 'objects', paint: 'base' }, () => `p${n++}`);
      if ('notice' in p) throw new Error(p.notice);
      p.command.do(to);
      expect(props(to, to.scatter!.at(-1)!, lib, areaBox(liftArea(to, to.scatter!.at(-1)!)))).toEqual(was);
    }
    expect(to.scatter!.map((a) => a.look)).toEqual(['wood', 'wood']);
  });

  test('a wood alone, and one as large as the largest map', () => {
    const doc = createMap({ width: 30, height: 30 });
    doc.scatter = [wood(doc, 'wood', 14, 15, 2)];
    const clip = clipOf(doc, ['wood']), size = mapOfClip(clip, 'Wood', one);
    sameClip(kept(clip), clip);
    expect(clipSize(clip, one)).toEqual({ w: 5, h: 5 });
    expect([size.width, size.height]).toEqual([7, 7]);
    const big = createMap({ width: 100, height: 100 });
    big.scatter = [wood(big, 'all', 50, 50, 1, { mask: emptyMask(big).fill(1) })];
    sameClip(kept(clipOf(big, ['all'])), clipOf(big, ['all']));
  });
});

test('its map has a margin of one square, and its things stay where they are in their square', () => {
  const doc = createMap({ width: 30, height: 30 });
  doc.objects.push(crate('a', 10.25, 11.75));
  const big: SizeOf = () => ({ w: 3, h: 1 }), map = mapOfClip(clipOf(doc), 'Table', big);
  expect(map.name).toBe('Table');
  // It covers 8.75 to 11.75 across and 11.25 to 12.25 down: squares 8 to 11, and 11 to 12.
  expect([map.width, map.height]).toEqual([6, 4]);
  expect(map.objects[0].pos).toEqual({ x: 3.25, y: 1.75 });
});

test('nothing is on an empty map', () => {
  expect(clipOfMap(createMap({ width: 5, height: 5 }))).toBeNull();
});

test('how large a saved room is', () => {
  const table: SizeOf = (a) => (a === 'starter:table' ? { w: 2, h: 1 } : undefined), doc = house();
  doc.objects.push(crate('t', 11, 7, { asset: 'starter:table' }));
  expect(clipSize(clipOf(doc), table)).toEqual({ w: 9, h: 5 });
  const size = (over: object) => { const d = createMap({ width: 9, height: 9 }); d.objects.push(crate('t', 4.3, 4.3, { asset: 'starter:table', ...over })); return clipSize(clipOf(d), table); };
  expect(size({})).toEqual({ w: 2, h: 1 });
  expect(size({ rotation: 90 })).toEqual({ w: 1, h: 2 });
  expect(size({ scale: 2 })).toEqual({ w: 4, h: 2 });
  expect(size({ asset: 'user:gone' })).toEqual({ w: 1, h: 1 });
  const lamp = createMap({ width: 9, height: 9 });
  lamp.lights.push(light('l', 4, 4));
  expect(clipSize(clipOf(lamp), table)).toEqual({ w: 1, h: 1 });
});

test('what only the GM sees in a kept room is still secret, and the rest is not', () => {
  const doc = house();
  doc.layers.push({ id: 'gm', kind: 'objects', name: 'GM only', gm: true });
  doc.objects.push(crate('crate', 4, 4, { layer: 'objects' }), crate('trap', 5, 5, { layer: 'gm', asset: 'starter:trapdoor' }));
  const back = kept(clipOf(doc)), secret = back.objects.filter((o) => back.secret?.has(o.id)).map((o) => o.asset);
  expect(secret).toEqual(['starter:trapdoor']);
  expect(back.objects).toHaveLength(2);
});

test('names and notes are kept with a room, and its notes are numbered on in the map it is set down on', () => {
  const doc = house();
  doc.names = { items: [name('inn', 6, 4, { rotation: 15, letters: 'by-hand' })] };
  doc.notes = { items: [note('b', 8, 3, { number: 9, title: 'Kitchen', text: 'Smells of onions.\nA rat.' }), note('a', 3, 3, { number: 4, title: 'Hall' })] };
  const clip = clipOf(doc, pickRooms(doc, [1, 2])), back = kept(clip);
  expect([back.names.length, back.notes.length]).toEqual([1, 2]);
  sameClip(back, clip);
  const other = createMap({ width: 30, height: 30 });
  other.notes = { items: [1, 2, 3, 4].map((n) => note(`o${n}`, n, 1, { number: n })) };
  let n = 0;
  const p = pasteAt(other, back, { x: 15, y: 15 }, { objects: 'objects', paint: 'base' }, () => `p${n++}`);
  if ('notice' in p) throw new Error(p.notice);
  p.command.do(other);
  expect(other.notes!.items.slice(4).map((x) => [x.number, x.title]).sort()).toEqual([[5, 'Hall'], [6, 'Kitchen']]);
  expect(other.names!.items[0]).toMatchObject({ text: 'Inn', rotation: 15, letters: 'by-hand' });
  // By themselves they make a room of one square.
  const alone = clipOf(doc, ['a']);
  expect(clipSize(alone, one)).toEqual({ w: 1, h: 1 });
  expect(mapOfClip(alone, 'x', one).notes!.items).toEqual([{ ...doc.notes!.items[1], id: expect.any(String), number: 1, pos: { x: expect.any(Number), y: expect.any(Number) } }]);
});

test('a room with a gap in an open floor is kept with rock there', () => {
  const doc = new MapBuilder('M', 12, 10, 'solid-rock').room(2, 2, 7, 5, { floor: 'wood-planks' }).doc;
  doc.floor = { building: 'b', level: 1, open: true };
  fillSquares(doc, [{ x: 4, y: 4 }], 0);
  const map = mapOfClip(clipOf(doc), 'Kept', one), used = map.layers.flatMap((l) => (l.kind === 'paint' ? l.ground?.slots ?? [] : []));
  expect(used).not.toContain(GAP);
  expect(used.filter(Boolean).sort()).toEqual(['starter:grass', 'starter:solid-rock', 'starter:wood-planks']);
});

describe('a house that was kept with all its floors', () => {
  /** Five floors, each a room smaller or larger than the last, with something on every one. */
  const tower = (): Floor[] => building(Object.fromEntries([-2, -1, 0, 1, 2].map((level) => {
    const b = empty(30, 26).room(10, 10, 14 + (level === 0 ? 1 : 0), 14, { floor: level % 2 ? 'flagstone' : 'wood-planks' }).obj('spiral-stairs', 12.5, 12.5, level * 45);
    if (level === 2) b.paint(9, 9, 10, 15, 'cobblestone');
    b.doc.scatter = [grove(b.doc, `straw ${level}`, 11, 11, 12, 13)];
    return [level, b.doc];
  })));
  /** A temple with a terrace on it where things lie, half open at one side. */
  const small = (): Floor[] => {
    const floors = temple(), top = floors.find((f) => f.level === 1)!.doc!;
    top.objects.push(crate('chair', 6.5, 5.5));
    top.walls.push(wall('rail', [5, 4], [10, 4]));
    top.names = { items: [name('roof', 8, 7)] };
    return floors;
  };
  /** Saved, closed and opened again. */
  const keep = (docs: MapDoc[]) => docs.map((d) => readMapEntries(mapEntries(d)));
  const clipFrom = (floors: Floor[], level: number) => copyHouse(pick(floors, level)!).clip;

  test.each([['the inn', inn, [1, 0, -1]], ['the manor', manor, [1, 0, -1]], ['a temple with a terrace', small, [0, -1]], ['a tower of five floors', tower, [2, 1, 0, -1, -2]]] as const)('%s, from whichever floor, also turned', (_name, make, levels) => {
    const whole = clipFrom(make(), 0);
    for (const level of levels) {
      const docs = mapsOfClip(clipFrom(make(), level), level, 'House', one), back = clipOfMaps(keep(docs))!;
      expect(docs.map((d) => d.floor!.level).slice(0, 1)).toEqual([0]);
      expect(docs).toHaveLength(whole.others!.length + 1);
      sameClip(back, whole, `from ${level}`);
      for (const way of ['right', 'left', 'mirror'] as TurnWay[]) sameClip(turnClip(back, way), turnClip(whole, way), `from ${level}, ${way}`);
      // Kept a second time it is no different.
      sameClip(clipOfMaps(keep(mapsOfClip(back, 0, 'House', one)))!, whole);
    }
  });

  test('its floors are those of one building, upper ones open, each right over the first', () => {
    const docs = mapsOfClip(clipFrom(manor(), 1), 1, 'House', one), [first, ...others] = docs;
    expect(docs.map((d) => d.floor!.level)).toEqual([0, 1, -1, 2]);
    expect(docs.map((d) => !!d.floor!.open)).toEqual([false, true, false, true]);
    expect(new Set(docs.map((d) => d.floor!.building)).size).toBe(1);
    expect(docs.map((d) => d.name)).toEqual(['House', 'House', 'House', 'House']);
    expect(first.origin).toBeUndefined();
    // The same staircase on the ground and on the floor above it.
    const at = (d: MapDoc, asset: string) => d.objects.find((o) => o.asset === asset)!.pos, up = at(first, 'starter:stairs-up'), shift = floorShift(first, others[0]);
    expect(at(others[0], 'starter:stairs-down')).toEqual({ x: up.x + shift.x, y: up.y + shift.y });
    expect(expectStairs(docs.map((doc) => ({ id: `${doc.floor!.level}`, level: doc.floor!.level, name: '', doc })))).toBe(6);
  });

  test('each map has room for all that is on it, boards and areas too, with a square around', () => {
    const top = empty(30, 26).paint(6, 6, 12, 9, 'wood-planks').doc;
    top.scatter = [grove(top, 'ivy', 6, 7, 8, 9)];
    const [ground, upper] = mapsOfClip(clipFrom(building({ 0: empty(30, 26).room(6, 6, 13, 12).doc, 1: top }), 0), 0, 'House', one);
    expect([ground.width, ground.height, upper.width, upper.height]).toEqual([10, 9, 8, 5]);
    expect(upper.origin).toBeUndefined();
    const aside = empty(30, 26).paint(8, 7, 12, 9, 'wood-planks').doc, docs = mapsOfClip(clipFrom(building({ 0: empty(30, 26).room(6, 6, 13, 12).doc, 1: aside }), 0), 0, 'House', one);
    expect(docs[1].origin).toEqual({ x: -2, y: -1 });
  });

  test('floors whose maps had other first corners', () => {
    const upper = new MapBuilder('H', 18, 12, 'solid-rock').room(5, 0, 8, 3).doc, lower = roomsAt([2, 2, 5, 5]);
    upper.origin = { x: 3, y: -2 };
    lower.objects.push(crate('box', 3.5, 2.5));
    upper.objects.push(crate('box', 6.5, 0.5));
    const floors = building({ 0: lower, 1: upper });
    for (const level of [0, 1]) sameClip(clipOfMaps(keep(mapsOfClip(clipFrom(floors, level), level, 'x', one)))!, clipFrom(floors, 0));
  });

  test('without a ground floor the one nearest to it comes first', () => {
    const cellars = building({ 0: empty(24).doc, [-1]: roomsAt([2, 2, 6, 6]), [-2]: roomsAt([2, 2, 6, 6]), [-3]: roomsAt([2, 2, 6, 6]) });
    const docs = mapsOfClip(clipFrom(cellars, -3), -3, 'x', one);
    expect(docs.map((d) => d.floor!.level)).toEqual([-1, -2, -3]);
    expect(clipOfMaps(keep(docs))!.others!.map((o) => o.by)).toEqual([-1, -2]);
  });

  test('gaps in rooms and boards of an upper floor stay gaps, and a floor of eight textures has room beside them', () => {
    const top = empty(24).room(2, 2, 9, 4, { floor: 'wood-planks' }).paint(2, 5, 9, 6, 'wood-planks').doc, w = top.width * 16, n = w * top.height * 16;
    const weights: [Uint8ClampedArray, Uint8ClampedArray] = [new Uint8ClampedArray(n * 4), new Uint8ClampedArray(n * 4)];
    for (let y = 32; y < 80; y++) for (let x = 32; x < 160; x++) { const k = Math.floor((x - 32) / 16); weights[k >> 2][(y * w + x) * 4 + (k & 3)] = 255; }
    top.layers.splice(1, 0, { id: 'top', kind: 'paint', name: 'Top', ground: { slots: ['dirt', 'mud', 'sand', 'flagstone', 'cobblestone', 'snow', 'gravel', 'moss'].map((t) => `starter:${t}`), weights } });
    const floors = building({ 0: roomsAt([2, 2, 9, 6]), 1: top }), g = weights[0];
    // A soft hole through both layers in a room, and one in the boards.
    const base = top.layers[0].kind === 'paint' ? top.layers[0].ground!.weights : null!;
    for (const [x, y] of [[40, 40], [41, 40], [40, 90]]) {
      const i = (y * w + x) * 4;
      for (const m of [...base, ...weights]) m.fill(0, i, i + 4);
      base[0][i] = 255;
      if (x === 41) g[i + 1] = 100;
    }
    const clip = clipFrom(floors, 0), up = clip.others![0].clip;
    expect(up.rooms!.floor.textures).toHaveLength(9);
    expect(up.boards!.floor.textures).toEqual([GAP, 'starter:wood-planks']);
    sameClip(clipOfMaps(keep(mapsOfClip(clip, 0, 'x', one)))!, clip);
  });

  test('boards of a floor that was made open though it lies in the ground', () => {
    const cellar = empty(24).room(2, 2, 6, 4).paint(2, 5, 6, 6, 'wood-planks').doc, floors = building({ 0: roomsAt([2, 2, 6, 6]), [-1]: cellar });
    cellar.floor!.open = true;
    const clip = clipFrom(floors, 0);
    expect(clip.others![0].clip.boards).toBeDefined();
    sameClip(clipOfMaps(keep(mapsOfClip(clip, 0, 'x', one)))!, clip);
  });

  test('a gap in a room of the ground floor, made open over its cellar', () => {
    const ground = empty(24).room(2, 2, 6, 6, { floor: 'wood-planks' }).doc, floors = building({ 0: ground, [-1]: roomsAt([2, 2, 6, 6]) });
    ground.floor!.open = true;
    fillSquares(ground, [{ x: 4, y: 4 }], 0);
    const clip = clipFrom(floors, 0);
    expect([clip.boards, clip.rooms!.floor.textures]).toEqual([undefined, [GAP, 'starter:wood-planks']]);
    sameClip(clipOfMaps(keep(mapsOfClip(clip, 0, 'x', one)))!, clip);
  });

  test('set down again it has its floors, with stairs that match, and its secrets', () => {
    const floors = manor(), upper = floors.find((f) => f.level === 1)!.doc!;
    upper.layers.push({ id: 'gm', kind: 'objects', name: 'GM only', gm: true });
    upper.objects.push(crate('trap', 12.5, 11.5, { layer: 'gm', asset: 'starter:spiked-pit' }));
    const back = clipOfMaps(keep(mapsOfClip(clipFrom(floors, 1), 1, 'x', one)))!, doc = empty(30, 30).doc;
    let n = 0;
    const id = () => `p${n++}`, d = { x: 4, y: 4 }, p = pasteOthers(back, d, [{ id: 'm', level: 0, name: 'M', doc }], 'm', id);
    if ('notice' in p) throw new Error(p.notice);
    expect(p.added.map((a) => a.way)).toEqual(['above', 'above', 'below']);
    for (const a of p.added) batch('x', [a.command]).do(a.doc);
    const [first] = p.added;
    expect(first.doc.objects.map((o) => o.asset)).toContain('starter:spiked-pit');
    expect(playersMap(first.doc).objects.map((o) => o.asset)).not.toContain('starter:spiked-pit');
  });

  test('a floor with too many kinds of ground is named', () => {
    const kinds = ['dirt', 'mud', 'sand', 'flagstone', 'cobblestone', 'snow', 'gravel', 'moss', 'grass'];
    /** A room with so many of them, on two layers. */
    const patchy = (n: number, d = empty(24).room(2, 2, 11, 6, { floor: 'wood-planks' }).doc) => {
      const top = { id: 'top', kind: 'paint' as const, name: 'Top' };
      d.layers.splice(1, 0, top);
      kinds.slice(0, n - 1).forEach((t, i) => fillSquares(d, [{ x: 2 + i, y: 3 }], i < 4 ? putSlot(d, i, t) : putSlot(d, i - 4, t, ensureGround(d, top)), i < 4 ? undefined : ensureGround(d, top)));
      return d;
    };
    const putSlot = (d: MapDoc, i: number, t: string, g = baseGround(d)) => { const k = g === baseGround(d) ? g.slots.indexOf(null) : i; g.slots[k] = `starter:${t}`; return k; };
    const floors = (level: number, n: number) => building({ 0: level ? roomsAt([2, 2, 11, 6]) : patchy(n), [-1]: roomsAt([2, 2, 11, 6]), 1: level === 1 ? patchy(n) : roomsAt([2, 2, 11, 6]) });
    const saved = (level: number, n: number) => () => roomOf(clipFrom(floors(level, n), 0), 0, 'x', one);
    for (const level of [0, 1]) expect(saved(level, 8)().docs).toHaveLength(3);
    expect(saved(1, 9)).toThrow('The rooms on Upper floor have 9 kinds of ground, but in the Library they can have only 8.');
    expect(saved(0, 10)).toThrow('The rooms on Ground floor have 10 kinds of ground, but in the Library they can have only 8.');
    expect(() => roomOf(clipOf(patchy(9)), 0, 'x', one)).toThrow('This room has 9 kinds of ground, but in the Library it can have only 8.');
    // Boards lie on a layer of their own, so they are counted apart from the rooms.
    const { rooms, ...rest } = clipOf(patchy(9)), { floor, x, y, w, h, ids } = rooms!, boards = { floor, x, y, w, h, on: Uint8Array.from(ids) };
    const terrace = (clip: Clip): Clip => ({ ...clip, others: [{ by: 1, shift: { x: 0, y: 0 }, clip: { ...rest, boards } }] });
    expect(() => roomOf(terrace(clipOf(patchy(8))), 0, 'x', one)).toThrow('The painted floor without a room on Upper floor has 9 kinds of ground, but in the Library it can have only 8.');
  });

  test('one floor alone has rock where it was open, and both count as one kind of ground', () => {
    const { rooms, ...rest } = clipOf(roomsAt([2, 2, 11, 6])), { floor } = rooms!, n = floor.w * floor.h * 256;
    const patchy = (textures: string[]): Clip => ({
      ...rest,
      rooms: { ...rooms!, floor: { ...floor, textures, weights: textures.map((_t, k) => new Uint8ClampedArray(n).map((_w, i) => (Math.floor((i % (floor.w * 16)) / 16) % textures.length === k ? 255 : 0))) } },
    });
    const seven = ['dirt', 'mud', 'sand', 'flagstone', 'cobblestone', 'snow', 'gravel'].map((t) => `starter:${t}`), rock = 'starter:solid-rock';
    const back = clipOfMaps(roomOf(patchy([GAP, rock, ...seven]), 1, 'x', one).docs)!;
    expect([...back.rooms!.floor.textures].sort()).toEqual([rock, ...seven].sort());
    expect(() => roomOf(patchy([GAP, ...seven, 'starter:moss']), 1, 'x', one)).toThrow('This room has 9 kinds of ground');
  });

  test('what is kept of it: all floors, as large as the ground floor, or one floor alone', () => {
    const clip = clipFrom(manor(), -1);
    expect(roomOf(clip, -1, 'x', one)).toEqual({ docs: mapsOfClip(clip, -1, 'x', one), w: 9, h: 5 });
    const { others: _others, ...cellar } = clip;
    expect(roomOf(cellar, -1, 'x', one)).toEqual({ docs: [mapOfClip(cellar, 'x', one)], w: 5, h: 3 });
    // The plain copy of a room beside a terrace has nothing of what stands on that; the house has.
    const upper = empty(24).room(2, 2, 6, 6).obj('chest', 4.5, 4.5).paint(7, 2, 10, 7, 'wood-planks').obj('crate', 8.5, 4.5).light(9, 3, 4).doc;
    const house = pick(building({ 0: roomsAt([2, 2, 9, 6]), 1: upper }), 1)!, of = ({ docs: [d] }: { docs: MapDoc[] }) => [d.width, d.objects.length, d.lights.length];
    expect(of(roomOf(copyItems(upper, pickRooms(upper, [1])).clip!, 1, 'x', one))).toEqual([7, 1, 0]);
    expect(of({ docs: roomOf(copyHouse(house).clip, 1, 'x', one).docs.filter((d) => d.floor!.level === 1) })).toEqual([10, 2, 1]);
  });

  test('one floor is the map of today, and no floor of anything', () => {
    const doc = house(), clip = clipOf(doc), [only, ...none] = mapsOfClip(clip, 1, 'x', one);
    expect(none).toEqual([]);
    expect(only).toEqual(mapOfClip(clip, 'x', one));
    expect('floor' in only || 'origin' in only).toBe(false);
    expect(mapsOfClip({ ...clip, others: [] }, 1, 'x', one)).toEqual([only]);
    sameClip(clipOfMaps([only])!, clip);
    expect(clipOfMaps([createMap({ width: 5, height: 5 })])).toBeNull();
  });
});
