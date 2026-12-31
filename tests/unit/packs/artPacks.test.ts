import { beforeEach, expect, test, vi } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import type { AssetId } from '../../../src/model/types';
import { ArtPacks } from '../../../src/packs/artPacks';
import type { PackListing } from '../../../src/packs/packFile';
import { NET_WORDS, NetError } from '../../../src/packs/packNet';
import { PackStore } from '../../../src/packs/packStore';
import type { Platform } from '../../../src/platform/types';
import { tinyFiles, tinyZip, withFloors } from './makePack';

const TREE = 'pack:tiny:tree', LAWN = 'pack:tiny:lawn';
let disk: Map<string, Uint8Array>, used: Set<AssetId>, letGo: AssetId[][];
beforeEach(() => { disk = new Map(); used = new Set(); letGo = []; });

const listing = (more: Partial<PackListing> = {}): PackListing => ({
  id: 'tiny', name: 'Tiny pack', version: 1, needs: '0.10.0', blurb: 'A few things.', pieces: 2, maps: 1, rooms: 1, size: 1000,
  file: 'tiny-1.zip', picture: 'tiny.webp', sha256: '0'.repeat(64), ...more,
});
const version = (v: number) => tinyZip(({ label }) => void (label.version = v));

function setup({ list = [listing()] as PackListing[] | NetError, zip = tinyZip() as Uint8Array | NetError } = {}) {
  const platform = {
    appDataList: async (prefix: string) => [...disk.keys()].filter((k) => k.startsWith(prefix)),
    appDataRead: async (k: string) => disk.get(k) ?? null,
    appDataWrite: vi.fn(async (k: string, d: Uint8Array) => void disk.set(k, d)),
    appDataDelete: vi.fn(async (k: string) => void disk.delete(k)),
  };
  const answer = async <T>(v: T | NetError): Promise<T> => { if (v instanceof NetError) throw v; return v; };
  const net = { fetchList: vi.fn(() => answer(list)), fetchPack: vi.fn((_l: PackListing, _progress: (f: number) => void, _signal: AbortSignal) => answer(zip)) };
  const library = new AssetLibrary(platform as unknown as Platform, async () => ({ width: 1, height: 1 }));
  const packs = new ArtPacks(library, new PackStore(platform, '0.10.0', async () => {}), '0.10.0', { usedArt: () => used, letGoOf: (ids) => void letGo.push(ids) }, net);
  return { platform, net, library, packs, names: () => library.list('object').map((m) => m.id) };
}
type Setup = ReturnType<typeof setup>;
const only = ({ packs }: Setup) => { const rows = packs.rows(); expect(rows).toHaveLength(1); return rows[0]; };
async function started(o: Parameters<typeof setup>[0] = {}, kept?: Uint8Array) {
  if (kept) disk.set('pack-tiny.zip', kept);
  const t = setup(o);
  await t.packs.load();
  return t;
}

test('kept packs bring their art, maps and rooms without a request', async () => {
  const t = await started({}, tinyZip());
  await t.packs.ready;
  expect(t.net.fetchList).not.toHaveBeenCalled();
  expect(t.names()).toEqual([TREE]);
  expect(t.library.list('ground').map((m) => m.id)).toEqual([LAWN]);
  const [map] = t.packs.maps();
  expect(map).toMatchObject({ id: 'pack:tiny:glade', name: 'Glade', blurb: 'A tree.', width: 6, height: 5, pack: 'Tiny pack', picture: expect.stringMatching(/^blob:/) });
  expect(map.build().objects[0].asset).toBe(TREE);
  const [{ pack, name, rooms }] = t.packs.rooms();
  expect([pack, name]).toEqual(['tiny', 'Tiny pack']);
  expect(rooms).toMatchObject([{ id: 'pack:tiny:hut', name: 'Hut', w: 4, h: 3, words: ['cabin'], picture: null }]);
  // The same tiles as long as the pack is the same.
  expect(t.packs.rooms()[0].rooms).toBe(rooms);
  expect(only(t)).toMatchObject({ state: 'installed', kept: true, pieces: 2, maps: 1, rooms: 1, size: disk.get('pack-tiny.zip')!.length, picture: expect.stringMatching(/^blob:/), problem: null });
});

test.each([
  ['available', {}, undefined, false],
  ['needsNewer', { needs: '0.11.0' }, undefined, false],
  ['installed', {}, version(1), true],
  ['installed', {}, version(2), true],
  ['outdated', { version: 2 }, version(1), true],
  ['installed', { version: 2, needs: '0.11.0' }, version(1), true],
  ['damaged', {}, tinyZip().slice(0, 300), true],
  // Downloading it again would bring one that this app can't read.
  ['needsNewer', { version: 2, needs: '0.11.0' }, tinyZip().slice(0, 300), true],
  ['needsNewer', {}, tinyZip(({ label }) => void (label.needs = '0.12.0')), true],
] as const)('a pack is %s: %o', async (state, more, kept, isKept) => {
  const t = await started({ list: [listing(more)] }, kept as Uint8Array | undefined);
  await t.packs.look();
  expect(only(t)).toMatchObject({ id: 'tiny', name: 'Tiny pack', state, kept: isKept, problem: null });
  expect(t.packs.listProblem).toBeNull();
  expect(only(t).needs).toBe('needs' in more ? '0.11.0' : state === 'needsNewer' ? '0.12.0' : undefined);
  // An older version that is kept goes on working.
  if (state === 'installed' && 'needs' in more) expect(t.names()).toEqual([TREE]);
});

test("a kept file that can't be opened is held", async () => {
  disk.set('pack-tiny.zip', tinyZip());
  const t = setup();
  t.platform.appDataRead = () => Promise.reject(new Error('in use'));
  await t.packs.load();
  expect(only(t)).toMatchObject({ state: 'held', name: 'Tiny' });
});

test('packs the website lists come first, in its order; then those it no longer lists', async () => {
  const t = await started({ list: [listing({ id: 'zoo', name: 'Zoo' }), listing({ id: 'art', name: 'Art' })] }, tinyZip());
  await t.packs.look();
  expect(t.packs.rows().map((r) => [r.id, r.state])).toEqual([['zoo', 'available'], ['art', 'available'], ['tiny', 'installed']]);
});

test('without the website the kept packs are still listed, and why the others are not', async () => {
  const t = await started({ list: new NetError('offline') }, tinyZip());
  await t.packs.look();
  expect(t.packs.listProblem).toBe(NET_WORDS.offline);
  expect(only(t).state).toBe('installed');
  t.net.fetchList.mockResolvedValue([listing({ version: 2 })]);
  await t.packs.look();
  expect(t.packs.listProblem).toBeNull();
  expect(only(t).state).toBe('outdated');
});

test('a download shows how far it is, and ends in the Library', async () => {
  const t = await started(), seen: [string, number][] = [];
  await t.packs.look();
  t.packs.onChange(() => { const r = only(t); seen.push([r.state, r.progress]); });
  t.net.fetchPack.mockImplementation(async (_l, progress) => { progress(0.5); return tinyZip(); });
  expect(await t.packs.download('tiny')).toBe('done');
  expect(seen).toEqual([['downloading', 0], ['downloading', 0.5], ['installed', 0]]);
  expect(t.names()).toEqual([TREE]);
  expect(disk.has('pack-tiny.zip')).toBe(true);
});

test('two downloads of a pack at once are one', async () => {
  const t = await started();
  await t.packs.look();
  expect(await Promise.all([t.packs.download('tiny'), t.packs.download('tiny')])).toEqual(['done', 'done']);
  expect(t.net.fetchPack).toHaveBeenCalledTimes(1);
});

test.each([
  ['a download that breaks off', new NetError('broken'), NET_WORDS.broken],
  ['a file that is no pack', new Uint8Array(20), NET_WORDS.damaged],
  ['a pack for a later app', tinyZip(({ label }) => void (label.needs = '0.11.0')), NET_WORDS.newer],
])('%s leaves all as it was, and says why', async (_what, zip, words) => {
  const t = await started({ list: [listing({ version: 2 })], zip }, version(1)), before = disk.get('pack-tiny.zip');
  await t.packs.look();
  expect(await t.packs.download('tiny')).toBe('failed');
  expect(only(t)).toMatchObject({ state: 'outdated', problem: words });
  expect(disk.get('pack-tiny.zip')).toBe(before);
  // The next try starts without the words.
  t.net.fetchPack.mockResolvedValue(version(2));
  expect(await t.packs.download('tiny')).toBe('done');
  expect(only(t)).toMatchObject({ state: 'installed', problem: null });
});

test("a pack that can't be written is not in the Library", async () => {
  const t = await started();
  await t.packs.look();
  t.platform.appDataWrite.mockRejectedValue(new Error('The disk is full.'));
  expect(await t.packs.download('tiny')).toBe('failed');
  expect(only(t)).toMatchObject({ state: 'available', problem: "The pack couldn't be saved on this computer: The disk is full." });
  expect(t.names()).toEqual([]);
});

test('a cancelled download says nothing', async () => {
  const t = await started();
  await t.packs.look();
  t.net.fetchPack.mockImplementation((_l, _p, signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(new NetError('cancelled')))));
  const over = t.packs.download('tiny');
  await vi.waitFor(() => expect(t.net.fetchPack).toHaveBeenCalled());
  t.packs.cancel('tiny');
  expect(await over).toBe('cancelled');
  expect(only(t)).toMatchObject({ state: 'available', problem: null });
});

test('removing a pack takes it off the lists, but for what the project uses, and out of the hand', async () => {
  const t = await started({}, tinyZip());
  await t.packs.look();
  used = new Set([TREE]);
  await t.packs.remove('tiny');
  expect(disk.size).toBe(0);
  expect(t.names()).toEqual([TREE]);
  expect(t.library.list('ground')).toEqual([]);
  expect(letGo).toEqual([[LAWN]]);
  expect([t.packs.maps(), t.packs.rooms(), only(t).state]).toEqual([[], [], 'available']);
});

test("a pack that can't be deleted stays", async () => {
  const t = await started({}, tinyZip());
  t.platform.appDataDelete.mockRejectedValue(new Error('in use'));
  await expect(t.packs.remove('tiny')).rejects.toThrow('in use');
  expect([t.names(), only(t).state]).toEqual([[TREE], 'installed']);
});

test('a piece that a new version no longer has goes out of the hand too', async () => {
  const label = (p: ReturnType<typeof tinyFiles>) => { Object.assign(p.label, { version: 2, maps: [], rooms: [] }); p.label.pieces.shift(); };
  const t = await started({ list: [listing({ version: 2 })], zip: tinyZip(label) }, version(1));
  await t.packs.look();
  await t.packs.download('tiny');
  expect(letGo).toEqual([[TREE]]);
  expect(t.names()).toEqual([]);
});

test("a map's floors come with it, and none of a pack whose floors aren't whole", async () => {
  const t = await started({}, tinyZip(withFloors)), [map] = t.packs.maps();
  expect([map.floors, map.others!().below.map((d) => d.name)]).toEqual([4, ['Glade, roots', 'Glade, deep roots']]);
  const bad = await started({}, tinyZip((p) => { withFloors(p); delete p.files['floors/glade/1/map.json']; }));
  expect([only(bad).state, bad.packs.maps(), bad.packs.rooms(), bad.names()]).toEqual(['damaged', [], [], []]);
});
