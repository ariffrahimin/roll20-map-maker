import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { beforeEach, expect, test, vi } from 'vitest';
import type { StoredAsset } from '../../../src/assets/types';
import { createMap } from '../../../src/model/mapDoc';
import { ensureGround } from '../../../src/model/layers';
import type { MapDoc, PaintLayer } from '../../../src/model/types';
import { saveProjectArchive } from '../../../src/project/projectArchive';
import { saveProject } from '../../../src/project/projectFile';
import { writeRoom } from '../../../src/rooms/roomFile';
import { SavedRooms } from '../../../src/rooms/savedRooms';
import { aboutRoomFile, addRoomFiles, checkRoomFile, isRoomFile, roomFileName, SentRoomError } from '../../../src/rooms/sentRoom';
import { piece } from '../assets/packPiece';
import { crate, house, note, snapshot } from '../model/items';
import { wood } from '../model/woods';
import { MapBuilder } from '../../../src/templates/builder';
import { inn } from './inn';

/** The start of a PNG picture of 2 × 2. */
const picture = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 2]), label = { name: 'Crossing Inn', w: 9, h: 5, saved: 1234 };
const own: StoredAsset = { meta: { id: 'user:ab', name: 'mine.png', category: 'object', group: 'x', width: 8, height: 8, pxPerSquare: 8 }, bytes: new Uint8Array([9, 9]) };
const tree: StoredAsset = { meta: piece('tree'), bytes: new Uint8Array([1, 1]), more: [new Uint8Array([1, 2])] };
const art = new Map([own, tree].map((a) => [a.meta.id, a]));
/** The inn, with a picture of the GM's own upstairs and a pack's in the cellar. */
const docs = () => {
  const all = inn();
  all[1].objects.push(crate('mine', 4, 4, { asset: 'user:ab' }));
  all[2].objects.push(crate('tree', 2, 2, { asset: 'pack:test:tree', variant: 1 }));
  return all;
};
const sent = (name = label.name) => writeRoom(docs(), art, { ...label, name }, picture);
const text = (o: unknown) => strToU8(JSON.stringify(o));
/** `file` with some of the files in it changed; undefined takes one out. */
const changed = (file: Uint8Array, by: Record<string, Uint8Array | undefined>) =>
  zipSync(Object.fromEntries(Object.entries({ ...unzipSync(file), ...by }).filter((e): e is [string, Uint8Array] => !!e[1])));
const relabelled = (by: object) => changed(sent(), { 'room.json': text({ ...label, format: 2, floors: 3, ...by }) });

let store: Map<string, Uint8Array>;
const library = async () => {
  const disk = {
    appDataList: vi.fn(async (prefix: string) => [...store.keys()].filter((k) => k.startsWith(prefix))),
    appDataRead: vi.fn(async (k: string) => store.get(k) ?? null),
    appDataWrite: vi.fn(async (k: string, d: Uint8Array) => void store.set(k, d)),
    appDataDelete: vi.fn(async (k: string) => void store.delete(k)),
  };
  const saved = new SavedRooms(disk);
  await saved.load();
  return { saved, disk, names: () => saved.list().map((r) => r.name) };
};
beforeEach(() => { store = new Map(); });

test('a room saved as a file and added elsewhere is the same room, with its pictures', async () => {
  const here = await library(), { key } = await here.saved.add(docs(), art, label, picture), file = await here.saved.bytes(key);
  expect(file).toBe(store.get(key));
  store = new Map();
  const there = await library(), room = await there.saved.addFile(file);
  expect(room).toMatchObject({ name: 'Crossing Inn', w: 9, h: 5, floors: 3, state: 'ok', picture: expect.stringMatching(/^blob:/) });
  const back = await there.saved.open(room.key);
  expect(back.docs.map(snapshot)).toEqual(docs().map(snapshot));
  expect(new Map(back.userAssets)).toEqual(art);
  await there.saved.addFile(file);
  expect(there.names()).toEqual(['Crossing Inn 2', 'Crossing Inn']);
  // Also after the app was closed.
  expect((await library()).names()).toEqual(['Crossing Inn 2', 'Crossing Inn']);
});

test('one added lists first, whenever it was saved', async () => {
  const { saved, names } = await library();
  await saved.add([house()], new Map(), { name: 'New', w: 9, h: 5 }, picture);
  await saved.addFile(sent());
  expect(names()).toEqual(['Crossing Inn', 'New']);
  await saved.addFile(relabelled({ name: 'Later', saved: 9e15 }));
  await saved.add([house()], new Map(), { name: 'Newest', w: 9, h: 5 }, picture);
  expect(names()[0]).toBe('Newest');
});

test('what the file of a room is called', () => {
  expect(roomFileName('Crossing Inn')).toBe('Crossing Inn.maproom');
  expect(roomFileName('a/b\\c: "d" <e>|?*\u0007')).toBe('a b c d e.maproom');
  expect(roomFileName('Die Brücke 🍺')).toBe('Die Brücke 🍺.maproom');
  expect(roomFileName('.Inn v1.2. .')).toBe('Inn v1.2.maproom');
  for (const none of ['', '...', ' . ', '???', 'CON', 'con', 'nul.old', 'LPT1', 'com9.x']) expect(roomFileName(none), none).toBe('Room.maproom');
  expect(roomFileName('Console')).toBe('Console.maproom');
  // No file name can be longer than 255 bytes.
  expect(new TextEncoder().encode(roomFileName('👩‍👩‍👧'.repeat(60))).length).toBeLessThan(240);
  expect(roomFileName('👩‍👩‍👧'.repeat(60))).toMatch(/^(👩‍👩‍👧)+\.maproom$/u);
});

const NOT = "isn't a saved room.", BAD = 'is damaged.', NEWER = 'was made by a newer version of Map Maker. Update the app, then add it again.';
const up = (o: object) => { const f = unzipSync(sent()); return text({ ...JSON.parse(strFromU8(f['floors/1/map.json'])), ...o }); };
const ground = (o: object) => text({ ...JSON.parse(strFromU8(unzipSync(sent())['map.json'])), ...o });
test.each<[string, string, () => Uint8Array]>([
  ['some text', NOT, () => strToU8('Bring dice on Friday.')],
  ['nothing', NOT, () => new Uint8Array()],
  ['a picture', NOT, () => picture],
  ['a map', NOT, () => saveProject(house(), new Map())],
  ['a project', NOT, () => saveProjectArchive({ name: 'P', maps: [{ id: 'abcdefgh', name: 'H', doc: house() }] }, new Map())],
  ['half a file', BAD, () => sent().slice(0, sent().length / 2)],
  ['no map', BAD, () => changed(sent(), { 'map.json': undefined })],
  ['a map cut off', BAD, () => changed(sent(), { 'map.json': strToU8('{"version":2') })],
  ['a map that is no map', BAD, () => changed(sent(), { 'map.json': strToU8('null') })],
  ['a label cut off', BAD, () => changed(sent(), { 'room.json': strToU8('{"format":2') })],
  ['a label that is none', BAD, () => changed(sent(), { 'room.json': strToU8('null') })],
  ['a wrong number of floors', BAD, () => relabelled({ floors: 2 })],
  ['three floors where there is one', BAD, () => changed(writeRoom([house()], new Map(), label, picture), { 'room.json': text({ ...label, format: 2, floors: 3 }) })],
  ['a level twice', BAD, () => changed(sent(), { 'floors/1/map.json': up({ floor: { building: 'b', level: -1 } }) })],
  ['a width in words', BAD, () => relabelled({ w: 'wide' })],
  ['a width without end', BAD, () => changed(sent(), { 'room.json': strToU8('{"format":2,"floors":3,"name":"x","w":1e999,"h":2}') })],
  ['a format in words', BAD, () => relabelled({ format: '2' })],
  ['half a format', NEWER, () => relabelled({ format: 1.5 })],
  ['a name that is none', BAD, () => relabelled({ name: { toString: 'x' } })],
  ['a map of less than nothing', BAD, () => changed(sent(), { 'map.json': ground({ width: -24, height: -20 }) })],
  ['pictures that are no list', BAD, () => changed(sent(), { 'assets/index.json': text({ a: 1 }) })],
  ['a picture without a size', BAD, () => changed(sent(), { 'assets/index.json': text([{ ...own.meta, pxPerSquare: 0 }]) })],
  ['a picture with a list for a name', BAD, () => changed(sent(), { 'assets/index.json': text([{ ...own.meta, name: ['x'] }]) })],
  ['a later format', NEWER, () => relabelled({ format: 3, floors: 'all' })],
  ['a map of a later format', NEWER, () => changed(sent(), { 'floors/1/map.json': up({ version: 3 }) })],
])('refused: %s', async (_what, why, file) => {
  const { saved, disk } = await library(), refused = saved.addFile(file());
  await expect(refused).rejects.toBeInstanceOf(SentRoomError);
  await expect(refused).rejects.toThrow(why);
  expect([saved.list(), disk.appDataWrite.mock.calls.length]).toEqual([[], 0]);
});

test('a small file that would fill the memory is refused before it is unpacked', async () => {
  const noise = new Uint8Array(600_000);
  for (let i = 0, n = 1; i < noise.length; i++) noise[i] = (n = (n * 48271) % 2147483647) >> 8;
  // It says that it holds 600 MB, in both places where a zip file says so.
  const file = changed(sent(), { 'big.bin': noise }), view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const name = strToU8('big.bin'), at = (i: number) => name.every((c, n) => file[i + n] === c);
  for (let i = 0; i < file.length - name.length; i++) if (at(i)) view.setUint32(view.getUint32(i - 30, true) === 0x04034b50 ? i - 8 : i - 22, 600_000_000, true);
  const { saved } = await library();
  await expect(saved.addFile(file)).rejects.toThrow('is too large.');
});

/** The map in `file`, as if it were `side` squares large with this many scatter areas and painted layers, none of which are in the file. */
const claims = (file: string, side: number, areas: number, painted = 1) => {
  const map = JSON.parse(strFromU8(unzipSync(sent())[file])), layers = Array.from({ length: painted }, (_, i) => ({ id: `p${i}`, kind: 'paint', name: 'P', ground: { slots: [] } }));
  return text({ ...map, width: side, height: side, layers: [...layers, ...map.layers.filter((l: { kind: string }) => l.kind !== 'paint')], scatter: Array.from({ length: areas }, (_, i) => ({ id: `a${i}` })) });
};
test.each<[string, string, Record<string, Uint8Array | undefined>]>([
  // An area takes 640 kB on the largest map: 200 MB is the most.
  ['thousands of scatter areas', 'is too large.', { 'map.json': claims('map.json', 100, 5000) }],
  ['many scatter areas on two floors', 'is too large.', { 'map.json': claims('map.json', 100, 160), 'floors/1/map.json': claims('floors/1/map.json', 100, 160) }],
  ['one scatter area too many', 'is too large.', { 'map.json': claims('map.json', 100, 313) }],
  ['as many as there may be', BAD, { 'map.json': claims('map.json', 100, 312) }],
  ['as many on small maps', BAD, { 'map.json': claims('map.json', 10, 160), 'floors/1/map.json': claims('floors/1/map.json', 10, 160) }],
  // A painted layer isn't built without its files, and those count as what is unpacked.
  ['many painted layers', BAD, { 'map.json': claims('map.json', 100, 0, 8), 'floors/1/map.json': claims('floors/1/map.json', 100, 0, 8) }],
  ['the ground of a map of the first version', BAD, { 'map.json': text({ version: 1, name: 'x', width: 100, height: 100, ground: { slots: [] }, walls: [], objects: [], lights: [] }), 'ground/weights-0.bin': undefined }],
  ['a side of a million squares', BAD, { 'map.json': claims('map.json', 1e6, 1) }],
])('nothing is built for what the file does not hold: %s', async (_what, why, by) => {
  // Built first, each of these would be called damaged: what it lists isn't there.
  const { saved } = await library();
  await expect(saved.addFile(changed(sent(), by))).rejects.toThrow(why);
});

test('lists that would take minutes to read are too large, on one floor or on several', () => {
  const lights = (file: string, n: number) => { const map = JSON.parse(strFromU8(unzipSync(sent())[file])); return text({ ...map, lights: Array.from({ length: n }, (_, i) => ({ id: `l${i}`, pos: { x: 1, y: 1 } })) }); };
  // About 40 bytes each, and 5 MB are the most.
  const read = (by: Record<string, Uint8Array>) => () => checkRoomFile(changed(sent(), by));
  expect(read({ 'map.json': lights('map.json', 200_000) })).toThrow('is too large.');
  expect(read({ 'map.json': lights('map.json', 80_000), 'floors/1/map.json': lights('floors/1/map.json', 80_000) })).toThrow('is too large.');
  expect(read({ 'assets/index.json': text(Array.from({ length: 60_000 }, () => own.meta)) })).toThrow('is too large.');
  expect(read({ 'map.json': lights('map.json', 20_000) })).not.toThrow();
});

test.each<[string, Uint8Array]>([
  ['a map 150 squares wide', claims('map.json', 150, 0)],
  ['a map without sides', text({ version: 2, name: 'x', size: [9, 5] })],
  ['a map that is no JSON', strToU8('later')],
  ['5,000 scatter areas', claims('map.json', 100, 5000)],
  ['long lists', text({ version: 2, more: 'x'.repeat(6_000_000) })],
])('a room from a newer version is called that, whatever is in it: %s', (_what, map) => {
  expect(() => checkRoomFile(changed(relabelled({ format: 3 }), { 'map.json': map }))).toThrow(NEWER);
});

test('a house of five floors on the largest maps, with boards and woods on each, can be sent and added', async () => {
  const floors = [0, 1, -1, 2, 3].map((level): MapDoc => {
    const map = new MapBuilder('H', 100, 100, 'grass').room(2, 2, 90, 90, { floor: 'wood-planks' }).doc;
    // A saved room has its floor on a layer of its own.
    const boards: PaintLayer = { id: 'floor', kind: 'paint', name: 'Floor' };
    ensureGround(map, boards);
    map.layers.splice(1, 0, boards);
    map.scatter = [0, 1, 2, 3].map((i) => wood(map, `w${i}`, 20 + 15 * i, 30, 5));
    return { ...map, floor: { building: 'b', level } };
  });
  const file = writeRoom(floors, new Map(), label, picture), { saved } = await library();
  expect(aboutRoomFile(file)).toEqual({ says: [] });
  expect(await saved.addFile(file)).toMatchObject({ floors: 5, state: 'ok' });
}, 120_000);

test('a name is one line of at most 60 letters, and is kept as text', async () => {
  const named = (name: string) => checkRoomFile(relabelled({ name })).info.name;
  expect(named('x'.repeat(5000))).toBe('x'.repeat(60));
  expect(named('👩‍👩‍👧'.repeat(5000))).toBe('👩‍👩‍👧'.repeat(60));
  expect(named('<b>x</b>')).toBe('<b>x</b>');
  expect(named('The\n\tBoar\u0000 \u202Emoorpam')).toBe('The Boar moorpam');
  // What can't be seen is dropped, but for what joins an emoji and gives it its colour.
  expect(named('I\u200Bn\u00ADn\u3164\uFEFF ❤️👩🏽‍🚒')).toBe('Inn ❤️👩🏽‍🚒');
  expect(named('a\u200Db')).toBe('ab');
  // Persian parts a word with it.
  expect(named('خانه\u200Cها')).toBe('خانه\u200Cها');
  expect(named('\u200CInn \u200C2\u200C')).toBe('Inn 2');
  expect(named('Phở Cà')).toBe('Phở Cà');
  expect(named(`I${'\u0301'.repeat(400)}nn`)).toBe(`I${'\u0301'.repeat(4)}nn`);
  for (const none of ['', ' \n ', '\u0000', '\u3164', '\u200B\u200D\u2060', '\uFE0F', '\u0301\u0301', '\u2800']) expect(named(none), JSON.stringify(none)).toBe('Room');
  const { saved, names } = await library();
  await saved.addFile(relabelled({ name: 'x'.repeat(5000) }));
  expect(names()).toEqual(['x'.repeat(60)]);
});

test('its size is that of its map, whatever the label says', () => {
  const size = (file: Uint8Array) => { const { w, h } = checkRoomFile(file).info; return [w, h]; };
  for (const lie of [{ w: 40, h: 1 }, { w: 1e300 }, { w: 2.5, h: 0.1 }]) expect(size(relabelled(lie))).toEqual([9, 5]);
  // Without a room its map says at most how large it can be: it has a margin of one square.
  const map = createMap({ name: 'x', width: 6, height: 5 });
  map.objects.push(crate('a', 3, 2.5));
  const group = (w: number, h: number) => size(writeRoom([map], new Map(), { ...label, w, h }, picture));
  expect(group(4, 3)).toEqual([4, 3]);
  expect(group(1, 2)).toEqual([1, 2]);
  expect(group(400, 1.5)).toEqual([4, 3]);
});

test('one added while the Library is still being read gets a name that is free', async () => {
  const before = await library();
  await before.saved.addFile(sent());
  const disk = before.disk, read = disk.appDataRead.getMockImplementation()!;
  let go = () => {};
  disk.appDataRead.mockImplementation(async (k) => { await new Promise<void>((done) => (go = done)); return read(k); });
  const saved = new SavedRooms(disk), loading = saved.load(), adding = saved.addFile(sent());
  await vi.waitFor(() => expect(disk.appDataRead).toHaveBeenCalledTimes(1));
  go();
  await Promise.all([loading, adding]);
  expect(saved.list().map((r) => r.name)).toEqual(['Crossing Inn 2', 'Crossing Inn']);
});

test('its picture is dropped when it is larger than the app makes them', () => {
  const be = (n: number) => [n >>> 24, n >> 16, n >> 8, n].map((b) => b & 255), le = (n: number) => [n & 255, n >> 8 & 255, n >> 16 & 255];
  const riff = (kind: string, ...rest: number[]) => new Uint8Array([...strToU8('RIFF'), 9, 9, 9, 9, ...strToU8(`WEBP${kind}`), 9, 9, 9, 9, ...rest]);
  const kinds: Record<string, (w: number, h: number) => Uint8Array> = {
    png: (w, h) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, ...strToU8('IHDR'), ...be(w), ...be(h), 8, 6, 0, 0, 0]),
    lossy: (w, h) => riff('VP8 ', 0, 0, 0, 0x9d, 1, 0x2a, ...le(w).slice(0, 2), ...le(h).slice(0, 2)),
    lossless: (w, h) => riff('VP8L', 0x2f, ...[0, 8, 16, 24].map((by) => ((w - 1) | ((h - 1) << 14)) >>> by & 255)),
    extended: (w, h) => riff('VP8X', 16, 0, 0, 0, ...le(w - 1), ...le(h - 1)),
  };
  for (const [kind, make] of Object.entries(kinds)) {
    const kept = (w: number, h: number) => checkRoomFile(changed(sent(), { 'room.webp': make(w, h) })).picture !== null;
    expect([kept(640, 448), kept(1, 1), kept(641, 10), kept(10, 16000)], kind).toEqual([true, true, false, false]);
  }
  const app = readFileSync('src/assets/rooms/crypt.webp');
  expect(checkRoomFile(changed(sent(), { 'room.webp': new Uint8Array(app) })).picture).toEqual(new Uint8Array(app));
  expect(checkRoomFile(changed(sent(), { 'room.webp': kinds.png(9, 9).slice(0, 20) })).picture).toBeNull();
});

test('what is good to know of a room that is sent', () => {
  const says = (change: (doc: MapDoc) => void, pictures = art) => { const all = docs(); change(all[1]); return aboutRoomFile(writeRoom(all, pictures, label, picture)); };
  const layer = (d: MapDoc, more: object) => { const l = d.layers.find((x) => x.kind === 'objects')!; Object.assign(l, more); d.objects.forEach((o) => (o.layer = l.id)); };
  expect(says(() => {})).toEqual({ says: [] });
  expect(says((d) => { d.notes = { items: [note('n', 3, 3)] }; })).toEqual({ says: ['It holds your notes too.'] });
  // Hidden or not, it is in the file.
  expect(says((d) => { d.notes = { items: [note('n', 3, 3)], hidden: true }; })).toEqual({ says: ['It holds your notes too.'] });
  expect(says((d) => { d.walls[0].kinds[0] = 'secret'; })).toEqual({ says: ['It holds your secrets too.'] });
  for (const more of [{ gm: true }, { gm: true, hidden: true }]) expect(says((d) => layer(d, more))).toEqual({ says: ['It holds your secrets too.'] });
  expect(says((d) => { d.objects = []; layer(d, { gm: true }); })).toEqual({ says: [] });
  expect(says((d) => { d.notes = { items: [note('n', 3, 3)] }; layer(d, { gm: true }); })).toEqual({ says: ['It holds your notes and secrets too.'] });
  // Its map was saved while a picture was missing.
  expect(says(() => {}, new Map([[own.meta.id, own]]))).toEqual({ says: ['1 picture is missing in it.'] });
  expect(says((d) => { d.notes = { items: [note('n', 3, 3)] }; }, new Map())).toEqual({ says: ['It holds your notes too.', '2 pictures are missing in it.'] });
});

test('a map has at most 1,000 layers, on each floor', () => {
  // Each thing looks for its own among them.
  const layered = (file: string, n: number) => { const map = JSON.parse(strFromU8(unzipSync(sent())[file])); return text({ ...map, layers: [...map.layers, ...Array.from({ length: n - map.layers.length }, (_, i) => ({ id: `more${i}`, kind: 'objects', name: 'L' }))] }); };
  const read = (by: Record<string, Uint8Array>) => () => checkRoomFile(changed(sent(), by));
  for (const file of ['map.json', 'floors/1/map.json']) expect(read({ [file]: layered(file, 1001) })).toThrow('is too large.');
  expect(read({ 'map.json': layered('map.json', 1000), 'floors/1/map.json': layered('floors/1/map.json', 1000) })().docs.map((d) => d.layers.length)).toEqual([1000, 1000, 5]);
});

test('a room that could not be added is not sent', () => {
  expect(aboutRoomFile(changed(sent(), { 'map.json': claims('map.json', 100, 5000) }))).toEqual({ refused: 'This room is too large to send.' });
  expect(aboutRoomFile(changed(sent(), { 'assets/index.json': text([{ ...own.meta, pxPerSquare: 0 }]) }))).toEqual({ refused: 'This room is damaged.' });
});

test('what is not of a room is not kept, and a picture of it that is none is left out', async () => {
  const { saved } = await library(), plain = await saved.addFile(changed(sent(), { 'evil.html': strToU8('<script>'), 'room.webp': strToU8('<svg onload="x"/>') }));
  const kept = unzipSync(store.get(plain.key)!);
  expect([plain.picture, 'evil.html' in kept, 'room.webp' in kept]).toEqual([null, false, false]);
  expect((await library()).saved.list()).toMatchObject([{ state: 'ok', picture: null }]);
});

test('of several files the good ones are added, and it is said what is wrong with the others', async () => {
  const { saved, names, disk } = await library();
  const files = [{ name: 'a.maproom', data: sent('One') }, { name: '<b>.maproom', data: sent().slice(0, 300) }, { name: 'c.maproom', data: sent('Three') }, { name: 'held.maproom', data: null }];
  const done = await addRoomFiles(saved, files);
  expect(names()).toEqual(['Three', 'One']);
  expect(done.added.map((r) => r.name)).toEqual(['One', 'Three']);
  expect(done.refused).toEqual(['<b>.maproom is damaged.', "held.maproom can't be opened."]);
  disk.appDataWrite.mockRejectedValue(new Error('The disk is full.'));
  expect(await addRoomFiles(saved, files.slice(0, 1))).toEqual({ added: [], refused: ["a.maproom can't be kept. The disk is full."] });
  expect(names()).toHaveLength(2);
});

test('a saved room is known by what is in it, a cut-off one by its name', () => {
  expect(isRoomFile('x.maproom', sent())).toBe(true);
  expect(isRoomFile('x.battlemap', sent())).toBe(true);
  expect(isRoomFile('X.MAPROOM', sent().slice(0, 300))).toBe(true);
  expect(isRoomFile('x.battlemap', sent().slice(0, 300))).toBe(false);
  expect(isRoomFile('x.maproom', saveProject(house(), new Map()))).toBe(false);
});
