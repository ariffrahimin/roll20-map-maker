import { beforeEach, expect, test, vi } from 'vitest';
import { PackStore } from '../../../src/packs/packStore';
import { tinyZip } from './makePack';

let store: Map<string, Uint8Array>;
beforeEach(() => { store = new Map([['settings.json', new Uint8Array([1])]]); });
const disk = () => ({
  appDataList: vi.fn(async (prefix: string) => [...store.keys()].filter((k) => k.startsWith(prefix))),
  appDataRead: vi.fn(async (k: string) => store.get(k) ?? null),
  appDataWrite: vi.fn(async (k: string, d: Uint8Array) => void store.set(k, d)),
  appDataDelete: vi.fn(async (k: string) => void store.delete(k)),
});
const waits: number[] = [];
const make = (p = disk()) => new PackStore(p, '0.10.0', async (ms) => void waits.push(ms));
const states = (s: PackStore) => s.list().map((k) => [k.id, k.state, k.needs, k.pack?.info.version]);
const FILE = 'pack-tiny.zip';
/** Another pack, without maps: those of the tiny one use its own pieces. */
const other = () => tinyZip(({ label }) => void Object.assign(label, { id: 'later', maps: [], rooms: [] }));
const second = tinyZip(({ label }) => void (label.version = 2));

test('a pack is there after the app was closed', async () => {
  const before = make(), zip = tinyZip();
  await before.load();
  expect((await before.keep(zip)).info.name).toBe('Tiny pack');
  expect(store.get(FILE)).toEqual(zip);
  const after = make();
  await after.load();
  expect(states(after)).toEqual([['tiny', 'ok', undefined, 1]]);
  expect([after.list()[0].size, after.list()[0].pack!.art.length]).toEqual([zip.length, 2]);
});

test('a second version takes the place of the first', async () => {
  const s = make();
  await s.load();
  await s.keep(tinyZip());
  await s.keep(second);
  expect(states(s)).toEqual([['tiny', 'ok', undefined, 2]]);
  expect(store.get(FILE)).toEqual(second);
});

test("what can't be read isn't kept, and what can't be written or deleted leaves all as it was", async () => {
  const p = disk(), s = make(p);
  await s.load();
  await expect(s.keep(tinyZip().slice(0, 300))).rejects.toMatchObject({ kind: 'damaged' });
  expect(p.appDataWrite).not.toHaveBeenCalled();
  await s.keep(tinyZip());
  const full = () => Promise.reject(new Error('The disk is full.'));
  p.appDataWrite.mockImplementation(full);
  p.appDataDelete.mockImplementation(full);
  await expect(s.keep(second)).rejects.toThrow('The disk is full.');
  await expect(s.remove('tiny')).rejects.toThrow('The disk is full.');
  expect(states(s)).toEqual([['tiny', 'ok', undefined, 1]]);
});

test('a kept file that is damaged, or for a later app, says so and can be removed', async () => {
  store.set(FILE, tinyZip().slice(0, 300));
  store.set('pack-later.zip', tinyZip(({ label }) => void Object.assign(label, { id: 'later', needs: '0.11.0' })));
  store.set('pack-other.zip', tinyZip()); // Not the pack its name says.
  store.set('pack-Bad Name.zip', tinyZip());
  const s = make();
  await s.load();
  expect(states(s)).toEqual([['tiny', 'damaged', undefined, undefined], ['later', 'newer', '0.11.0', undefined], ['other', 'damaged', undefined, undefined]]);
  for (const id of ['tiny', 'later', 'other']) await s.remove(id);
  expect(s.list()).toEqual([]);
  expect([...store.keys()]).toEqual(['settings.json', 'pack-Bad Name.zip']);
});

test('a file that something else has open is tried again, then it is held', async () => {
  store.set(FILE, tinyZip());
  store.set('pack-later.zip', other());
  const p = disk(), s = make(p);
  let tries = 0;
  p.appDataRead.mockImplementation(async (k) => {
    if (k === FILE || ++tries < 3) throw new Error('in use');
    return store.get(k) ?? null;
  });
  waits.length = 0;
  await s.load();
  expect(waits).toEqual([100, 400, 1500]);
  expect(states(s)).toEqual([['later', 'ok', undefined, 1], ['tiny', 'held', undefined, undefined]]);
});

test("packs that can't be listed are tried again, and loading never rejects", async () => {
  store.set(FILE, tinyZip());
  const p = disk();
  p.appDataList.mockRejectedValueOnce(new Error('busy'));
  const s = make(p);
  await s.load();
  expect(states(s)).toEqual([['tiny', 'ok', undefined, 1]]);
  p.appDataList.mockRejectedValue(new Error('gone'));
  const none = make(p);
  await none.load();
  expect(none.list()).toEqual([]);
});

test('what was kept or removed while the files were read stays so', async () => {
  store.set(FILE, tinyZip());
  store.set('pack-later.zip', other());
  const p = disk(), s = make(p);
  let go = () => {};
  const held = new Promise<void>((r) => (go = r));
  p.appDataRead.mockImplementation(async (k) => { const was = store.get(k) ?? null; await held; return was; });
  const loading = s.load();
  await vi.waitFor(() => expect(p.appDataRead).toHaveBeenCalled());
  await s.keep(second);
  await s.remove('later');
  go();
  await loading;
  expect(states(s)).toEqual([['tiny', 'ok', undefined, 2]]);
});
