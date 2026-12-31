import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import { clipOfMap } from '../../../src/model/clipboard';
import { loadProject, NewerFormatError, ProjectFormatError } from '../../../src/project/projectFile';
import { readRoom, readRoomInfo, renameRoom, ROOM_FORMAT, roomName, writeRoom, type RoomInfo } from '../../../src/rooms/roomFile';
import { crate, house, light, name, note, path, snapshot } from '../model/items';
import { inn } from './inn';
import { sameClip } from './sameClip';

const label = { name: 'Tavern bar', w: 9, h: 5, saved: 1234 }, info: RoomInfo = { format: 1, ...label }, picture = new Uint8Array([1, 2, 3, 4]);
const art = new Map([['user:ab', { meta: { id: 'user:ab', name: 'mine.png', category: 'object', group: 'x', width: 8, height: 8, pxPerSquare: 8 }, bytes: new Uint8Array([9, 9]) }]]) as never;

test('a room written down reads back with its label, its picture and its map', () => {
  const doc = house();
  doc.objects.push(crate('mine', 4, 4, { asset: 'user:ab' }));
  const file = writeRoom([doc], art, label, picture);
  expect(readRoomInfo(file)).toEqual({ info, picture });
  // As a map: 0.8.1 opens it too.
  const back = loadProject(file);
  sameClip(clipOfMap(back.doc)!, clipOfMap(doc)!);
  expect(back.userAssets.get('user:ab')?.bytes).toEqual(new Uint8Array([9, 9]));
  expect(back.missing).toEqual([]);
  // A map that was a floor is none on its own.
  const alone = readRoom(writeRoom([{ ...doc, floor: { building: 'b', level: 1 } }], art, label, picture));
  expect(alone.docs.map(snapshot)).toEqual([snapshot(back.doc)]);
  expect(alone.userAssets).toEqual(back.userAssets);
});

test('the file of a room with one floor is the one 0.14.0 writes', () => {
  const doc = house();
  doc.objects.push(crate('mine', 4, 4, { asset: 'user:ab' }), crate('box', 9, 4));
  doc.lights.push(light('l', 5, 5));
  doc.paths = [path('p', [3, 3], [6, 6])];
  doc.names = { items: [name('n', 5, 4)] };
  doc.notes = { items: [note('m', 6, 4, { text: 'Trap' })] };
  // A zip file holds the time it was made.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 1) });
  try {
    const file = writeRoom([doc], art, label, picture);
    expect(createHash('sha256').update(file).digest('hex')).toBe('8a503d10b53babad3b789e5f4bebd8b6bb94b35be04b2d4dfef4ced7688717d9');
  } finally { vi.useRealTimers(); }
});

test('a house has all its floors in one file, and the pictures of each once', () => {
  const docs = inn();
  docs[1].objects.push(crate('mine', 4, 4, { asset: 'user:ab' }));
  docs[2].objects.push(crate('too', 4, 4, { asset: 'user:ab' }));
  const file = writeRoom(docs, art, label, picture), back = readRoom(file);
  // 0.14.0 calls a format above 1 newer, and leaves it alone.
  expect(readRoomInfo(file)).toEqual({ info: { ...label, format: 2, floors: 3 }, picture });
  expect(back.docs.map((d) => d.floor!.level)).toEqual([0, 1, -1]);
  expect(back.docs.map(snapshot)).toEqual(docs.map(snapshot));
  expect([...back.userAssets].map(([id, a]) => [id, a.bytes])).toEqual([['user:ab', new Uint8Array([9, 9])]]);
  expect(Object.keys(unzipSync(file)).filter((f) => f.startsWith('assets/') || f.includes('/assets/')).sort()).toEqual(['assets/ab.bin', 'assets/index.json']);
});

test('the ground floor comes first, else the one nearest to it', () => {
  const at = (...levels: number[]) => inn().map((d, i) => ({ ...d, floor: { building: 'b', level: levels[i] } }));
  const order = (docs: ReturnType<typeof at>) => readRoom(writeRoom(docs, art, label, picture)).docs.map((d) => d.floor!.level);
  expect(order(at(-1, 1, 0))).toEqual([0, 1, -1]);
  expect(order(at(3, 2, 1))).toEqual([1, 2, 3]);
  expect(order(at(-3, -1, -2))).toEqual([-1, -2, -3]);
  // What could not be read again isn't written.
  const floors = (...all: unknown[]) => inn().map((d, i) => ({ ...d, floor: all[i] }) as never), of = (building: string) => [0, 1, -1].map((level) => ({ building, level }));
  expect(() => writeRoom(floors(...of('x'.repeat(64))), art, label, picture)).not.toThrow();
  for (const bad of [floors(...of('')), floors(...of('x'.repeat(65))), floors(...of('b').slice(0, 2), { building: 'c', level: -1 }), at(98, 99, 100), at(-98, -100, -99), at(0, 1, 1), at(0, 1, 3), inn().map(({ floor: _floor, ...d }) => d as never)]) expect(() => writeRoom(bad, art, label, picture)).toThrow();
});

test('a house whose file is damaged, or says what is not so, is refused', () => {
  const entries = unzipSync(writeRoom(inn(), art, label, picture)), up = 'floors/1/', text = (o: unknown) => strToU8(JSON.stringify(o));
  const map = (file: string, floor: unknown) => text({ ...JSON.parse(strFromU8(entries[file])), floor });
  const only = (keep: (f: string) => boolean) => Object.fromEntries(Object.entries(entries).filter(([f]) => keep(f)));
  const moved = (to: string) => Object.fromEntries(Object.entries(entries).map(([f, b]) => [f.replace(up, to), b]));
  const read = (files: Record<string, Uint8Array>) => () => readRoom(zipSync(files));
  expect(read(entries)().docs).toHaveLength(3);
  // Some programs list the folders of a zip file too.
  expect(read({ ...entries, 'floors/': new Uint8Array(), [up]: new Uint8Array() })().docs).toHaveLength(3);
  const bad: Record<string, Record<string, Uint8Array>> = {
    'no map on a floor': only((f) => f !== `${up}map.json`),
    'a floor less than it says': only((f) => !f.startsWith(up)),
    'a floor more than it says': { ...entries, 'room.json': text({ ...label, format: 2, floors: 2 }) },
    'no number of floors': { ...entries, 'room.json': text({ ...label, format: 2 }) },
    'floors in a room of one': { ...entries, 'room.json': text(info) },
    'one floor called a house': { ...only((f) => !f.startsWith('floors/')), 'room.json': text({ ...label, format: 2, floors: 1 }) },
    'a level twice': { ...entries, [`${up}map.json`]: map(`${up}map.json`, { building: 'b', level: -1 }) },
    'a ground floor twice': { ...moved('floors/0/'), 'floors/0/map.json': map(`${up}map.json`, { building: 'b', level: 0 }) },
    'a floor in the folder of another': { ...moved('floors/2/') },
    'a gap between floors': { ...moved('floors/2/'), 'floors/2/map.json': map(`${up}map.json`, { building: 'b', level: 2 }) },
    'a folder that is no level': moved('floors/01/'),
    'a floor that says no level': { ...entries, [`${up}map.json`]: map(`${up}map.json`, undefined) },
    'another than the ground floor in the hand': { ...moved('floors/0/'), 'map.json': map('map.json', { building: 'b', level: 1 }), 'floors/0/map.json': map(`${up}map.json`, { building: 'b', level: 0 }) },
    'floors of two houses': { ...entries, [`${up}map.json`]: map(`${up}map.json`, { building: 'c', level: 1 }) },
    'pictures that are no list': { ...entries, 'assets/index.json': text({ a: 1 }) },
    'no label': only((f) => f !== 'room.json'),
    'a label cut off': { ...entries, 'room.json': strToU8('{"format":2,') },
  };
  for (const [what, files] of Object.entries(bad)) {
    expect(read(files), what).toThrow(ProjectFormatError);
    expect(read(files), what).not.toThrow(NewerFormatError);
  }
  expect(() => readRoom(new Uint8Array([1, 2]))).toThrow(ProjectFormatError);
  expect(read({ ...entries, 'room.json': text({ ...label, format: ROOM_FORMAT + 1, floors: 'all' }) })).toThrow(NewerFormatError);
  expect(read({ ...entries, [`${up}map.json`]: text({ version: 3 }) })).toThrow(NewerFormatError);
  // A later label may say its size in another way.
  expect(read({ ...entries, 'room.json': text({ format: 3, name: 'x', size: [9, 5] }) })).toThrow(NewerFormatError);
  // Half a number is none that this version writes, so a later one did.
  expect(read({ ...entries, 'room.json': text({ ...label, format: 1.5 }) })).toThrow(NewerFormatError);
});

test('one from a newer version is called that also when the rest of it can’t be read here', () => {
  const entries = unzipSync(writeRoom([house()], art, label, picture)), newer = strToU8(JSON.stringify({ ...label, format: 3 }));
  // The way a file in a zip file is packed is a number in its list; this one there is not yet.
  const file = zipSync({ ...entries, 'room.json': newer, 'later.bin': new Uint8Array(100) }), name = strToU8('later.bin'), view = new DataView(file.buffer, file.byteOffset);
  for (let i = 0; i < file.length - name.length; i++) if (name.every((c, n) => file[i + n] === c)) {
    const listed = view.getUint32(i - 30, true) !== 0x04034b50;
    view.setUint16(listed ? i - 36 : i - 22, 77, true);
  }
  expect(() => unzipSync(file)).toThrow();
  expect(() => readRoom(file)).toThrow(NewerFormatError);
  expect(() => readRoom(zipSync({ ...entries, 'room.json': strToU8('{"form'), 'map.json': strToU8('{"version":3}') }))).toThrow(NewerFormatError);
});

test('files a room has no use for are not read, however many there are', () => {
  const docs = inn(), entries = unzipSync(writeRoom(docs, art, label, picture)), none = new Uint8Array();
  const many = Object.fromEntries(['floors/1/', 'floors/1/x/', 'floors/x', '', 'assets/x/', 'scatter/'].flatMap((dir) => Array.from({ length: 4000 }, (_, i) => [`${dir}${i}`, none])));
  const odd = Object.fromEntries(['__proto__', 'constructor', 'toString'].flatMap((n) => [`floors/1/${n}`, `floors/${n}/map.json`]).map((n) => [n, new Uint8Array([1])]));
  const back = readRoom(zipSync({ ...entries, ...many, ...odd }));
  expect(back.docs.map(snapshot)).toEqual(docs.map(snapshot));
  // Copied once for each of them it would take minutes.
}, 60_000);

test('a new name changes nothing else in the file', () => {
  const file = writeRoom([house()], new Map(), label, picture), now = renameRoom(file, 'The <b>Boar</b> / 🍺');
  const [a, b] = [unzipSync(file), unzipSync(now)];
  expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort());
  for (const k of Object.keys(a)) if (k !== 'room.json') expect(Buffer.from(b[k]).equals(Buffer.from(a[k])), k).toBe(true);
  expect(readRoomInfo(now)!.info).toEqual({ ...info, name: 'The <b>Boar</b> / 🍺' });
});

test('a label that is not one gives none', () => {
  const file = writeRoom([house()], new Map(), label, picture), entries = unzipSync(file);
  const relabelled = (json: string) => readRoomInfo(zipSync({ ...entries, 'room.json': strToU8(json) }));
  for (const bad of ['', 'null', '{}', '[1]', JSON.stringify({ ...info, name: 5 }), JSON.stringify({ ...info, w: 'x' }), JSON.stringify({ ...info, h: 0 })]) expect(relabelled(bad), bad).toBeNull();
  expect(readRoomInfo(new Uint8Array())).toBeNull();
  expect(readRoomInfo(file.slice(0, file.length / 2))).toBeNull();
  expect(relabelled(JSON.stringify({ ...info, format: 3, extra: 1 }))!.info.format).toBe(3);
  const { 'room.webp': _picture, ...rest } = entries;
  expect(readRoomInfo(zipSync(rest))).toEqual({ info, picture: null });
  expect(strFromU8(entries['room.json'])).toContain('Tavern bar');
});

test('what a room can be called', () => {
  expect(roomName('  Tavern   bar ')).toBe('Tavern bar');
  expect(roomName(' \n\t ')).toBe('');
  expect(roomName('a'.repeat(200))).toBe('a'.repeat(60));
  expect(roomName('👩‍👩‍👧'.repeat(70))).toBe('👩‍👩‍👧'.repeat(60));
  expect(roomName('<b>x</b> ../a')).toBe('<b>x</b> ../a');
});
