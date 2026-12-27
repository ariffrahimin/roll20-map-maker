import { strToU8, unzipSync, zipSync } from 'fflate';
import { beforeEach, expect, test, vi } from 'vitest';
import { clipOfMap } from '../../../src/model/clipboard';
import { writeRoom } from '../../../src/rooms/roomFile';
import { SavedRooms } from '../../../src/rooms/savedRooms';
import { house } from '../model/items';
import { sameClip } from './sameClip';

const picture = new Uint8Array([1, 2, 3]), doc = house();
let store: Map<string, Uint8Array>;
const disk = () => ({
  appDataList: vi.fn(async (prefix: string) => [...store.keys()].filter((k) => k.startsWith(prefix))),
  appDataRead: vi.fn(async (k: string) => store.get(k) ?? null),
  appDataWrite: vi.fn(async (k: string, d: Uint8Array) => void store.set(k, d)),
  appDataDelete: vi.fn(async (k: string) => void store.delete(k)),
});
const add = (r: SavedRooms, name: string) => r.add(doc, new Map(), { name, w: 9, h: 5 }, picture);
const names = (r: SavedRooms) => r.list().map((x) => x.name);
const file = (name: string, saved = 1) => writeRoom(doc, new Map(), { format: 1, name, w: 9, h: 5, saved }, picture);
/** `file` with one of the files in it changed. */
const changed = (f: Uint8Array, entry: string, text: string) => zipSync({ ...unzipSync(f), [entry]: strToU8(text) });
beforeEach(() => { store = new Map([['settings.json', new Uint8Array([1])]]); });

test('a room is there after the app was closed, the newest first', async () => {
  const p = disk(), before = new SavedRooms(p);
  await before.load();
  await add(before, 'One'); await add(before, 'Two'); await add(before, 'Three');
  expect(names(before)).toEqual(['Three', 'Two', 'One']);
  const after = new SavedRooms(p);
  expect(after.loaded).toBe(false);
  await after.load();
  expect(after.loaded).toBe(true);
  expect(names(after)).toEqual(['Three', 'Two', 'One']);
  expect(after.list()[0]).toMatchObject({ w: 9, h: 5, state: 'ok', picture: expect.stringMatching(/^blob:/) });
  sameClip(clipOfMap((await after.open(after.list()[0].key)).doc)!, clipOfMap(doc)!);
});

test('what could not be done on the disk is not shown as done', async () => {
  const p = disk(), r = new SavedRooms(p);
  await r.load();
  const one = await add(r, 'One'), full = () => Promise.reject(new Error('The disk is full.'));
  p.appDataWrite.mockImplementation(full);
  p.appDataDelete.mockImplementation(full);
  await expect(add(r, 'Two')).rejects.toThrow('The disk is full.');
  await expect(r.rename(one.key, 'New')).rejects.toThrow('The disk is full.');
  await expect(r.remove(one.key)).rejects.toThrow('The disk is full.');
  expect(names(r)).toEqual(['One']);
});

test('rename and remove', async () => {
  const p = disk(), r = new SavedRooms(p), told = vi.fn();
  await r.load();
  const one = await add(r, 'One'), two = await add(r, 'Two');
  r.onChange(told);
  await r.rename(one.key, 'Uno');
  expect(names(r)).toEqual(['Two', 'Uno']);
  await r.remove(two.key);
  expect(told).toHaveBeenCalledTimes(2);
  const again = new SavedRooms(p);
  await again.load();
  expect(names(again)).toEqual(['Uno']);
  expect(store.has('settings.json')).toBe(true);
});

test("a damaged file doesn't hide the others", async () => {
  store.set('room-1.battlemap', file('Whole', 9));
  store.set('room-2.battlemap', file('Cut').slice(0, 300));
  store.set('room-3.battlemap', new Uint8Array());
  store.set('room-4.battlemap', changed(file('Broken map', 5), 'map.json', '{"version":2'));
  store.set('room-5.battlemap', zipSync(Object.fromEntries(Object.entries(unzipSync(file('No picture', 7))).filter(([k]) => k !== 'room.webp'))));
  const p = disk(), r = new SavedRooms(p);
  const read = p.appDataRead.getMockImplementation()!;
  store.set('room-6.battlemap', file('Held'));
  p.appDataRead.mockImplementation((k) => (k === 'room-6.battlemap' ? Promise.reject(new Error('held')) : read(k)));
  await r.load();
  const by = Object.fromEntries(r.list().map((x) => [x.key.slice(5, 6), x]));
  expect(Object.keys(by)).toHaveLength(6);
  expect(by[1]).toMatchObject({ name: 'Whole', state: 'ok' });
  expect(by[5]).toMatchObject({ name: 'No picture', state: 'ok', picture: null });
  expect(by[4]).toMatchObject({ name: 'Broken map', state: 'damaged' });
  for (const k of [2, 3, 6]) expect(by[k]).toMatchObject({ name: '', state: 'damaged' });
  // A room that is whole comes before those that aren't.
  expect(names(r).slice(0, 3)).toEqual(['Whole', 'No picture', 'Broken map']);
  await r.remove('room-4.battlemap');
  expect(store.has('room-4.battlemap')).toBe(false);
  await expect(r.rename('room-2.battlemap', 'x')).rejects.toThrow();
});

test('one from a newer version is left alone', async () => {
  store.set('room-1.battlemap', changed(file('Later'), 'map.json', '{"version":3}'));
  store.set('room-2.battlemap', changed(file('x'), 'room.json', JSON.stringify({ format: 2, name: 'Label', w: 3, h: 3, saved: 1 })));
  const was = new Map(store), r = new SavedRooms(disk());
  await r.load();
  expect(r.list().map((x) => [x.name, x.state]).sort()).toEqual([['Label', 'newer'], ['Later', 'newer']]);
  for (const { key } of [...r.list()]) {
    await expect(r.rename(key, 'x')).rejects.toThrow();
    await expect(r.remove(key)).rejects.toThrow();
  }
  expect(store).toEqual(was);
});

test('what is done while the rooms are still being read holds', async () => {
  store.set('room-1.battlemap', file('Old'));
  const p = disk(), r = new SavedRooms(p), read = p.appDataRead.getMockImplementation()!;
  let go = () => {};
  p.appDataRead.mockImplementation(async (k) => { await new Promise<void>((done) => (go = done)); return read(k); });
  const loading = r.load();
  await vi.waitFor(() => expect(p.appDataRead).toHaveBeenCalled());
  await add(r, 'New');
  go();
  await loading;
  expect(names(r)).toEqual(['New', 'Old']);
});

test('no folder yet, or one that cannot be read, is an empty list', async () => {
  const p = disk(), r = new SavedRooms(p);
  p.appDataList.mockRejectedValue(new Error('no'));
  await r.load();
  expect([r.loaded, r.list()]).toEqual([true, []]);
});

test('names: two rooms may have the same one, and the suggestion is one that is free', async () => {
  const r = new SavedRooms(disk());
  await r.load();
  expect(r.freeName('Room')).toBe('Room');
  await add(r, 'Room'); await add(r, 'room 2'); await add(r, 'Room');
  expect(names(r)).toEqual(['Room', 'room 2', 'Room']);
  expect(r.freeName('Room')).toBe('Room 3');
  expect(r.freeName('Group')).toBe('Group');
});
