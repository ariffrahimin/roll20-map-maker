import { strFromU8, unzipSync, zipSync } from 'fflate';
import { expect, it, vi } from 'vitest';
import { bringPictures, ThinProjects, type PictureSources } from '../../../src/account/thin';
import type { AssetMeta, StoredAsset } from '../../../src/assets/types';
import { createMap } from '../../../src/model/mapDoc';
import type { AssetId, MapDoc } from '../../../src/model/types';
import { loadProjectArchive, saveProjectArchive, type LoadedArchive } from '../../../src/project/projectArchive';
import { ProjectSession } from '../../../src/project/session';
import { FakeHost, obj } from '../project/fakeHost';

const H = (c: string) => c.repeat(64), own = (c: string) => `user:${H(c)}`, AXE = 'pack:frost:axe', IDOL = 'pack:jungle:idol';
const asset = (id: AssetId): StoredAsset => ({
  meta: { id, name: `${id.slice(-5)}.png`, category: 'object', group: '', pxPerSquare: 256, width: 256, height: 256 } as AssetMeta,
  bytes: new Uint8Array([137, 80, 78, 71, ...new TextEncoder().encode(id.slice(-5))]),
  ...(id === AXE ? { more: [new Uint8Array([137, 80, 78, 71, 2])] } : {}),
});
const art = (...ids: AssetId[]) => new Map(ids.map((id) => [id, asset(id)] as const));
const map = (name: string, ...ids: AssetId[]): MapDoc => {
  const d = createMap({ width: 3, height: 2, name });
  ids.forEach((a, i) => d.objects.push({ ...obj(`o${i}`), asset: a }));
  return d;
};
const ALL = [own('a'), own('b'), AXE, IDOL];
const project = () => ({ name: 'P', maps: [{ id: 'aaaaaaaa', name: 'One', doc: map('One', own('a'), AXE, own('a')) }, { id: 'bbbbbbbb', name: 'Two', doc: map('Two', own('b'), IDOL, 'starter:crate') }] });
const full = () => saveProjectArchive(project(), art(...ALL));
const open = (a: LoadedArchive) => ProjectSession.fromArchive(new FakeHost(), a, null);
/** A project's two files, when the account has the pictures `online`. */
const thinProject = async (s: ProjectSession, from: Map<AssetId, StoredAsset>, online: string[] = []) => {
  const { files, uses } = new ThinProjects().take(s, from, new Set(online));
  return { ...(await files), uses };
};
const pictures = (zip: Uint8Array) => Object.keys(unzipSync(zip)).filter((k) => k.startsWith('assets/') && k !== 'assets/index.json').sort();
const index = (zip: Uint8Array) => JSON.parse(strFromU8(unzipSync(zip)['assets/index.json'])) as AssetMeta[];
const docs = (a: LoadedArchive) => a.maps.map((m) => m.doc);

function sources(has: AssetId[] = [], over: Partial<PictureSources> = {}) {
  const library = new Map(has.map((id) => [id, asset(id).meta]));
  const packs = {
    ready: Promise.resolve(),
    listed: false,
    look: vi.fn(async () => { packs.listed = true; }),
    rows: () => ['frost', 'jungle', 'other'].map((id) => ({ id, name: `The ${id}`, state: 'available' })),
    download: vi.fn(async (id: string) => { for (const a of [AXE, IDOL]) if (a.startsWith(`pack:${id}:`)) library.set(a, asset(a).meta); return 'done' as const; }),
  };
  const said: string[] = [], picture = vi.fn(async (hash: string) => asset(`user:${hash}`).bytes);
  return { said, picture, packs, from: { packs, library: { get: (id: AssetId) => library.get(id) }, picture, say: (w: string) => said.push(w), ...over } as unknown as PictureSources };
}

it('writes files as before when nothing is said about pictures', async () => {
  const zip = saveProjectArchive(project(), art(own('a')));
  expect([pictures(zip), index(zip).map((m) => m.id)]).toEqual([[`assets/${H('a')}.png`], [own('a')]]);
});

it('leaves every picture out and keeps its entry', async () => {
  const s = open(loadProjectArchive(full())), { zip, uses } = await thinProject(s, art(...ALL));
  expect(pictures(zip)).toEqual([]);
  expect(index(zip)).toEqual(index(full()));
  expect(uses).toEqual([H('a'), H('b')]);
  expect(Object.keys(unzipSync(zip)).sort()).toEqual(Object.keys(unzipSync(full())).filter((k) => !k.startsWith('assets/') || k.endsWith('index.json')).sort());
});

it('keeps the entry of a picture that is missing here', async () => {
  const first = await thinProject(open(loadProjectArchive(full())), art(...ALL)), again = await thinProject(open(loadProjectArchive(first.zip)), new Map());
  expect([index(again.zip), again.uses]).toEqual([index(full()), first.uses]);
});

it("puts only the GM's own pictures in the copy", async () => {
  const { copy } = await thinProject(open(loadProjectArchive(full())), art(...ALL));
  expect([pictures(copy), index(copy)]).toEqual([[`assets/${H('a')}.png`, `assets/${H('b')}.png`], index(full())]);
});

it('puts only those in the copy that the account lacks', async () => {
  expect(pictures((await thinProject(open(loadProjectArchive(full())), art(...ALL), [H('a')])).copy)).toEqual([`assets/${H('b')}.png`]);
});

it('keeps the pictures of a map that can\'t be read', async () => {
  const files = unzipSync(full());
  files['maps/bbbbbbbb/map.json'] = new Uint8Array(3);
  const { zip, uses } = await thinProject(open(loadProjectArchive(zipSync(files))), art(...ALL));
  expect([index(zip).map((m) => m.id).sort(), uses.sort()]).toEqual([[...ALL].sort(), [H('a'), H('b')]]);
});

it('opens like the full file once the pictures are back', async () => {
  const thin = loadProjectArchive((await thinProject(open(loadProjectArchive(full())), art(...ALL))).zip), whole = loadProjectArchive(full());
  expect(thin.missing.sort()).toEqual([...ALL].sort());
  const { from } = sources();
  expect(await bringPictures(thin, from)).toBeNull();
  expect([thin.missing, docs(thin)]).toEqual([[], docs(whole)]);
  for (const id of [own('a'), own('b')]) expect(thin.userAssets.get(id)).toEqual(whole.userAssets.get(id));
});

it('downloads each pack a project needs once, and none it has', async () => {
  const thin = loadProjectArchive((await thinProject(open(loadProjectArchive(full())), art(...ALL))).zip), s = sources([IDOL]);
  await bringPictures(thin, s.from);
  expect([s.packs.look.mock.calls.length, s.packs.download.mock.calls, s.said]).toEqual([1, [['frost']], ['Downloading The frost…', 'Loading 2 pictures…']]);
  const none = sources(ALL), again = loadProjectArchive((await thinProject(open(loadProjectArchive(full())), art(...ALL))).zip);
  await bringPictures(again, none.from);
  expect([none.packs.look.mock.calls.length, none.picture.mock.calls.length, none.said, again.missing]).toEqual([0, 0, [], []]);
});

it("goes on when a pack or a picture can't be had", async () => {
  const thin = loadProjectArchive((await thinProject(open(loadProjectArchive(full())), art(...ALL))).zip), off = new Error('offline');
  const s = sources([], { picture: async (hash) => { if (hash === H('a')) throw off; return asset(own('b')).bytes; } });
  s.packs.download.mockImplementation(async (id: string) => { if (id === 'jungle') throw new Error('x'); return 'failed' as never; });
  expect(await bringPictures(thin, s.from)).toBe(off);
  expect([thin.missing.sort(), [...thin.userAssets.keys()]]).toEqual([[AXE, IDOL, own('a')].sort(), [own('b')]]);
});

it('asks for at most four pictures at a time', async () => {
  const ids = [...'0123456789abcdef'].map(own), loaded = loadProjectArchive(saveProjectArchive({ name: 'P', maps: [{ id: 'aaaaaaaa', name: 'x', doc: map('x', ...ids) }] }, art(...ids)));
  const thin = loadProjectArchive((await thinProject(open(loaded), art(...ids))).zip);
  let now = 0, most = 0;
  await bringPictures(thin, sources([], { picture: async (hash) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 1)); now--; return asset(`user:${hash}`).bytes; } }).from);
  expect([most, thin.missing, thin.userAssets.size]).toEqual([4, [], 16]);
});
