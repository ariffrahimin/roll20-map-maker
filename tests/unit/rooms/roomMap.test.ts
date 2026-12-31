import { describe, expect, test } from 'vitest';
import { areaBox, liftArea } from '../../../src/model/areas';
import { clipOfMap, copyItems, turnClip, type Clip } from '../../../src/model/clipboard';
import { GAP } from '../../../src/model/floorClip';
import { fillSquares } from '../../../src/model/squares';
import { objectLayers } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import type { TurnWay } from '../../../src/model/placement';
import { pickRooms } from '../../../src/model/roomPick';
import { emptyMask } from '../../../src/model/scatterMask';
import type { MapDoc } from '../../../src/model/types';
import { loadProject, saveProject } from '../../../src/project/projectFile';
import { clipSize, mapOfClip, type SizeOf } from '../../../src/rooms/roomMap';
import { MapBuilder } from '../../../src/templates/builder';
import { TEMPLATES } from '../../../src/templates/templates';
import { crate, house, light, name, note, path, wall } from '../model/items';
import { pasteAt } from '../../../src/model/clipboard';
import { props, starterLibrary, wood } from '../model/woods';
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
