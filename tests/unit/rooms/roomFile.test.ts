import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import { clipOfMap } from '../../../src/model/clipboard';
import { loadProject } from '../../../src/project/projectFile';
import { readRoomInfo, renameRoom, roomName, writeRoom, type RoomInfo } from '../../../src/rooms/roomFile';
import { crate, house } from '../model/items';
import { sameClip } from './sameClip';

const info: RoomInfo = { format: 1, name: 'Tavern bar', w: 9, h: 5, saved: 1234 }, picture = new Uint8Array([1, 2, 3, 4]);
const art = new Map([['user:ab', { meta: { id: 'user:ab', name: 'mine.png', category: 'object', group: 'x', width: 8, height: 8, pxPerSquare: 8 }, bytes: new Uint8Array([9, 9]) }]]) as never;

test('a room written down reads back with its label, its picture and its map', () => {
  const doc = house();
  doc.objects.push(crate('mine', 4, 4, { asset: 'user:ab' }));
  const file = writeRoom(doc, art, info, picture);
  expect(readRoomInfo(file)).toEqual({ info, picture });
  // As a map: 0.8.1 opens it too.
  const back = loadProject(file);
  sameClip(clipOfMap(back.doc)!, clipOfMap(doc)!);
  expect(back.userAssets.get('user:ab')?.bytes).toEqual(new Uint8Array([9, 9]));
  expect(back.missing).toEqual([]);
});

test('a new name changes nothing else in the file', () => {
  const file = writeRoom(house(), new Map(), info, picture), now = renameRoom(file, 'The <b>Boar</b> / 🍺');
  const [a, b] = [unzipSync(file), unzipSync(now)];
  expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort());
  for (const k of Object.keys(a)) if (k !== 'room.json') expect(Buffer.from(b[k]).equals(Buffer.from(a[k])), k).toBe(true);
  expect(readRoomInfo(now)!.info).toEqual({ ...info, name: 'The <b>Boar</b> / 🍺' });
});

test('a label that is not one gives none', () => {
  const file = writeRoom(house(), new Map(), info, picture), entries = unzipSync(file);
  const relabelled = (json: string) => readRoomInfo(zipSync({ ...entries, 'room.json': strToU8(json) }));
  for (const bad of ['', 'null', '{}', '[1]', JSON.stringify({ ...info, name: 5 }), JSON.stringify({ ...info, w: 'x' }), JSON.stringify({ ...info, h: 0 })]) expect(relabelled(bad), bad).toBeNull();
  expect(readRoomInfo(new Uint8Array())).toBeNull();
  expect(readRoomInfo(file.slice(0, file.length / 2))).toBeNull();
  expect(relabelled(JSON.stringify({ ...info, format: 2, extra: 1 }))!.info.format).toBe(2);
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
