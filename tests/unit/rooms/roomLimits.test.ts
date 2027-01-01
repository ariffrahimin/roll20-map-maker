import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, test, vi } from 'vitest';
import type { AssetMeta, StoredAsset } from '../../../src/assets/types';
import { clipOfMap } from '../../../src/model/clipboard';
import type { MapDoc } from '../../../src/model/types';
import { readRoom, writeRoom } from '../../../src/rooms/roomFile';
import { mapOfClip } from '../../../src/rooms/roomMap';
import { SavedRooms } from '../../../src/rooms/savedRooms';
import { checkRoomFile } from '../../../src/rooms/sentRoom';
import { MapBuilder } from '../../../src/templates/builder';
import { piece } from '../assets/packPiece';
import { crate, name, note, path, snapshot } from '../model/items';
import { grove } from '../model/woods';
import { inn } from './inn';

const BAD = 'is damaged.', LARGE = 'is too large.', label = { name: 'Inn', w: 9, h: 5, saved: 1 };
const light = (id: string, x: number, y: number) => ({ id, pos: { x, y }, radius: 4, color: '#ffffff', intensity: 0.5 });
/** The inn with one thing of every kind on each floor. */
const docs = (): MapDoc[] => inn().map((d, i) => ({
  ...d, objects: [crate(`o${i}`, 3, 3)], lights: [light(`l${i}`, 3, 3)], paths: [path(`p${i}`, [1, 1], [4, 4])], scatter: [{ ...grove(d, `a${i}`, 1, 1, 3, 3), at: { x: 1, y: 0.5 } }],
  names: { items: [name(`n${i}`, 3, 3)] }, notes: { items: [note(`t${i}`, 3, 3)] },
}));
const own = (meta: Partial<AssetMeta> = {}): StoredAsset => ({ meta: { id: 'user:ab', name: 'mine.png', category: 'object', group: 'x', width: 8, height: 8, pxPerSquare: 8, ...meta }, bytes: new Uint8Array([9, 9]) });
/** The room's file after `change` was made in the map of its ground floor or its upper floor, as it is written down. */
function file(floor: 'ground' | 'up', change: (map: any) => void, art: StoredAsset[] = [], all = docs()): Uint8Array {
  const files = unzipSync(writeRoom(all, new Map(art.map((a) => [a.meta.id, a])), label, null)), at = floor === 'ground' ? 'map.json' : 'floors/1/map.json', map = JSON.parse(strFromU8(files[at]));
  change(map);
  return zipSync({ ...files, [at]: strToU8(JSON.stringify(map)) });
}
const read = (...a: Parameters<typeof file>) => () => checkRoomFile(file(...a));

describe.each(['ground', 'up'] as const)('on the floor %s', (floor) => {
  const places: [string, (map: any, far: number) => void][] = [
    ['a wall', (m, far) => { m.walls.find((w: any) => w.room).points[1].y = far; }],
    ['a wall drawn by hand', (m, far) => { m.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: far, y: 2 }], kinds: ['wall'] }); }],
    ['an object', (m, far) => { m.objects[0].pos.x = far; }],
    ['a light', (m, far) => { m.lights[0].pos.y = far; }],
    ['a name', (m, far) => { m.names.items[0].pos.x = far; }],
    ['a note', (m, far) => { m.notes.items[0].pos.y = far; }],
    ['the first corner', (m, far) => { m.origin = { x: far, y: 0 }; }],
  ];
  test.each(places)('%s may lie 5,000 squares away and no further', (_what, put) => {
    for (const far of [5001, -5001]) expect(read(floor, (m) => put(m, far))).toThrow(BAD);
    for (const far of [5000, -5000]) expect(read(floor, (m) => put(m, far))).not.toThrow();
  });
  // No number that large is ever a place.
  test.each(places.slice(0, 6))('%s is nowhere near the end of all numbers', (_what, put) => {
    expect(read(floor, (m) => put(m, 1e308))).toThrow(BAD);
  });
  test('a road that is too far away is refused, and where trees are counted from is left out', () => {
    expect(read(floor, (m) => { m.paths[0].points[1].x = 1e308; })).toThrow(BAD);
    const maps = read(floor, (m) => { m.scatter[0].at.x = 1e308; })().docs;
    expect(maps.map((d) => d.scatter![0].at).filter((at) => !at)).toHaveLength(1);
  });

  test.each<[string, (map: any, v: number) => void, number[], number[]]>([
    ['the size of an object', (m, v) => { m.objects[0].scale = v; }, [0.05, 20, 100], [0, -1, 101, 1e308]],
    ['the turn of an object', (m, v) => { m.objects[0].rotation = v; }, [-360, 1e6], [1.7e308, -1.7e308]],
    ['the height of an object', (m, v) => { m.objects[0].z = v; }, [-40_000, 1e6], [1.7e308, -1.7e308]],
    ['how far a light reaches', (m, v) => { m.lights[0].radius = v; }, [0, 100, 1000], [-1, 1001, 1e308]],
    ['how strong a light is', (m, v) => { m.lights[0].intensity = v; }, [0, 1], [-1, 1e308]],
    ['the turn of a name', (m, v) => { m.names.items[0].rotation = v; }, [-360, 1e6], [1.7e308]],
  ])('%s has a limit', (_what, put, good, bad) => {
    for (const v of bad) expect(read(floor, (m) => put(m, v)), `${v}`).toThrow(BAD);
    for (const v of good) expect(read(floor, (m) => put(m, v)), `${v}`).not.toThrow();
  });

  test.each([7, 9, 0])('a ground with %i textures is refused', (n) => {
    expect(read(floor, (m) => { m.layers[0].ground.slots.length = 0; for (let i = 0; i < n; i++) m.layers[0].ground.slots.push('starter:grass'); })).toThrow(BAD);
  });

  test('walls and roads have a limit to how long they are together', () => {
    // Each of these is within the limits by itself.
    const walls = (n: number) => (m: any) => { for (let i = 0; i < n; i++) m.walls.push({ id: `w${i}`, room: true, points: [{ x: 0, y: i }, { x: 5000, y: i }], kinds: ['wall'] }); };
    expect(read(floor, walls(201))).toThrow(LARGE);
    const roads = (n: number) => (m: any) => { for (let i = 0; i < n; i++) m.paths.push({ ...m.paths[0], id: `r${i}`, points: Array.from({ length: 101 }, (_, k) => ({ x: k % 2 ? 1000 : 0, y: 0 })) }); };
    expect(read(floor, roads(3))).toThrow(LARGE);
    expect(read(floor, roads(1))).not.toThrow();
  });
});

test('a picture is no larger than the app can make one, and its outline lies near it', () => {
  const use = (m: any, id: string) => { m.objects[0].asset = id; };
  const using = (a: StoredAsset) => { const all = docs(); use(all[1], a.meta.id); return read('ground', () => {}, [a], all); };
  for (const meta of [{ width: 1e308 }, { height: 1e308 }, { pxPerSquare: 1e-300 }, { pxPerSquare: 1e308 }]) expect(using(own(meta))).toThrow(BAD);
  for (const meta of [{ width: 8192, height: 8192 }, { pxPerSquare: 2048 }]) expect(using(own(meta))).not.toThrow();
  const tree = (far: number): StoredAsset => ({ meta: { ...piece('tree'), outline: [[{ x: 0, y: 0 }, { x: far, y: 0 }, { x: 0, y: 1 }]] }, bytes: new Uint8Array([1]) });
  expect(using(tree(1e308))).toThrow(BAD);
  expect(using(tree(2))).not.toThrow();
});

test('woods of pictures as large as a map are refused when there are many', () => {
  const big = own({ width: 8192, height: 8192 });
  const woods = (n: number) => { const all = docs(); all[1].scatter = Array.from({ length: n }, (_, i) => ({ ...grove(all[1], `b${i}`, 1, 1, 3, 3), picks: [{ asset: big.meta.id, more: false }] })); return read('ground', () => {}, [big], all); };
  expect(woods(11)).toThrow(LARGE);
  expect(woods(10)).not.toThrow();
});

test('the largest room there can be is sent, with things far outside it', () => {
  const b = new MapBuilder('Large', 100, 100, 'grass');
  for (let y = 0; y < 100; y += 20) for (let x = 0; x < 100; x += 20) b.room(x, y, x + 19, y + 19);
  const { doc } = b;
  // A map's size was changed many times, and what lies off it went along; a road ends as far out as one may.
  doc.objects.push(crate('far', -900, 1400, { scale: 20, rotation: -345 }), crate('near', 4, 4));
  doc.lights.push({ ...light('sun', 50, 50), radius: 100 });
  doc.paths = [path('road', [-1000, -1000], [50, 50], [1100, 1100])];
  for (const map of [doc, mapOfClip(clipOfMap(doc)!, 'Large', () => undefined)]) {
    expect(checkRoomFile(writeRoom([map], new Map(), label, null)).docs.map(snapshot)).toEqual([map].map(snapshot));
  }
});

test.each(['ground', 'up'] as const)('a file with a wall without end on the floor %s leaves the Library as it was', async (floor) => {
  const store = new Map<string, Uint8Array>(), appDataWrite = vi.fn(async (k: string, d: Uint8Array) => void store.set(k, d));
  const saved = new SavedRooms({ appDataList: async () => [...store.keys()], appDataRead: async (k) => store.get(k) ?? null, appDataWrite, appDataDelete: async (k) => void store.delete(k) });
  await saved.load();
  await saved.addFile(writeRoom(docs(), new Map(), label, null));
  const before = [saved.list(), new Map(store)];
  appDataWrite.mockClear();
  await expect(saved.addFile(file(floor, (m) => { m.walls.find((w: any) => w.room).points[1].y = 2e9; }))).rejects.toThrow(BAD);
  expect([saved.list(), store]).toEqual(before);
  expect(appDataWrite).not.toHaveBeenCalled();
});

test('a room that is in the Library already is read as before, whatever lies in it', () => {
  const far = file('up', (m) => { m.objects[0].pos.x = 6000; m.objects[0].scale = 200; });
  expect(() => checkRoomFile(far)).toThrow(BAD);
  expect(readRoom(far).docs.some((d) => d.objects.some((o) => o.pos.x === 6000 && o.scale === 200))).toBe(true);
});
