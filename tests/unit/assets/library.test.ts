import { expect, test, vi } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import { STARTER_PROPS, STARTER_TEXTURES } from '../../../src/assets/starterArt';
import type { FolderRef, Platform } from '../../../src/platform/types';

function fakePlatform(files: Record<string, { group: string; bytes: Uint8Array }>): Platform {
  const store = new Map<string, Uint8Array>();
  return {
    isMac: false,
    remembersPaths: false,
    writeFile: async () => {},
    fileExists: async () => false,
    openPath: async () => { throw new Error('unused'); },
    pickFolder: async () => null,
    listImages: async () => Object.entries(files).map(([path, f]) => ({ path, group: f.group, name: path.split('/').pop()! })),
    readFile: async (p) => files[p].bytes,
    saveFile: async () => null,
    openFile: async () => null,
    appDataWrite: async (k, d) => void store.set(k, d),
    appDataRead: async (k) => store.get(k) ?? null,
    appDataList: async (prefix) => [...store.keys()].filter((k) => k.startsWith(prefix)),
    appDataDelete: async (k) => void store.delete(k),
    guardClose: () => {},
    checkForUpdate: async () => null,
    relaunch: async () => {},
  };
}
const b = (...n: number[]) => new Uint8Array(n);
const sizes: Record<number, { width: number; height: number } | null> = { 1: { width: 256, height: 256 }, 2: { width: 512, height: 256 }, 3: null, 4: { width: 9000, height: 10 }, 5: null };
const decode = async (bytes: Uint8Array) => sizes[bytes[0]] ?? null;
const folder: FolderRef = { id: '/art', label: 'art' };

test('importFolder skips bad and oversized images and groups by subfolder', async () => {
  const lib = new AssetLibrary(fakePlatform({
    '/art/ok.png': { group: '', bytes: b(1) },
    '/art/sub/ok2.png': { group: 'sub', bytes: b(2) },
    '/art/notes.txt': { group: '', bytes: b(3) },
    '/art/huge.png': { group: '', bytes: b(4) },
    '/art/broken.png': { group: '', bytes: b(5) },
  }), decode);
  expect(await lib.importFolder(folder, 'object')).toEqual({ added: 2, skipped: 3 });
  expect(lib.groups('object')).toEqual(['', 'sub']);
  const ok2 = lib.list('object').find((m) => m.name === 'ok2.png')!;
  expect(ok2).toMatchObject({ category: 'object', group: 'sub', pxPerSquare: 256, width: 512, height: 256 });
  expect(ok2.id).toMatch(/^user:[0-9a-f]{64}$/);
  expect(lib.bytes(ok2.id)).toEqual(b(2));
  expect(lib.list('ground')).toEqual([]);
});

test('identical bytes dedupe to one asset id', async () => {
  const lib = new AssetLibrary(fakePlatform({ '/art/a.png': { group: '', bytes: b(1) }, '/art/b.png': { group: '', bytes: b(1) } }), decode);
  expect((await lib.importFolder(folder, 'object')).added).toBe(1);
  expect(lib.list('object')).toHaveLength(1);
});

test('importFolder records pxPerSquare and remembers the folder', async () => {
  const lib = new AssetLibrary(fakePlatform({ '/art/a.png': { group: '', bytes: b(1) } }), decode);
  await lib.importFolder(folder, 'ground', 128);
  expect(lib.list('ground')[0].pxPerSquare).toBe(128);
  expect(await lib.rememberedFolders()).toEqual([{ folder, category: 'ground', pxPerSquare: 128 }]);
});

test('loadStarter registers 12 ground textures and 89 props', async () => {
  const lib = new AssetLibrary(fakePlatform({}), decode);
  await lib.loadStarter();
  expect(lib.list('ground')).toHaveLength(12);
  expect(lib.list('object')).toHaveLength(89);
  expect(lib.list('roof')).toHaveLength(4);
  expect(lib.get('starter:cottage')).toMatchObject({ category: 'object', group: 'Buildings' });
  expect(lib.get('starter:pillar')).toMatchObject({ category: 'object', group: 'Dungeon', name: 'Pillar' });
  expect(lib.get('starter:grass')).toMatchObject({ category: 'ground', group: 'Starter' });
  expect(lib.get('starter:crypt-floor')).toMatchObject({ category: 'ground', group: 'Starter' });
  expect(lib.get('starter:table')).toMatchObject({ width: 512, height: 256, pxPerSquare: 256 });
  expect(lib.get('starter:tree')).toMatchObject({ width: 512, height: 512 });
});

test('starter metas keep footprints', async () => {
  const lib = new AssetLibrary(fakePlatform({}), decode);
  await lib.loadStarter();
  for (const [kind, p] of Object.entries(STARTER_PROPS)) {
    const m = lib.get(`starter:${kind}`)!;
    expect([m.width / m.pxPerSquare, m.height / m.pxPerSquare], kind).toEqual([p.w, p.h]);
  }
  for (const kind of STARTER_TEXTURES) {
    const m = lib.get(`starter:${kind}`)!;
    expect(m, kind).toMatchObject({ pxPerSquare: 256, width: 1536, height: 1536 });
    expect([m.width / m.pxPerSquare, m.height / m.pxPerSquare], kind).toEqual([6, 6]);
  }
});

test('addEmbedded makes a project asset available', () => {
  const lib = new AssetLibrary(fakePlatform({}), decode);
  const meta = { id: 'user:abc', name: 'x.png', category: 'object' as const, group: '', pxPerSquare: 256, width: 256, height: 256 };
  lib.addEmbedded('user:abc', meta, b(9));
  expect(lib.get('user:abc')).toEqual(meta);
  expect(lib.bytes('user:abc')).toEqual(b(9));
  expect(lib.userAssets().get('user:abc')).toEqual({ meta, bytes: b(9) });
});

test('addEmbeddedIfReadable rejects an embedded image that cannot be decoded', async () => {
  const lib = new AssetLibrary(fakePlatform({}), decode);
  const meta = (id: string) => ({ id, name: id, category: 'object' as const, group: '', pxPerSquare: 256, width: 256, height: 256 });
  expect(await lib.addEmbeddedIfReadable('user:bad', meta('user:bad'), b(3))).toBe(false);
  expect(lib.get('user:bad')).toBeUndefined();
  expect(await lib.addEmbeddedIfReadable('user:ok', meta('user:ok'), b(1))).toBe(true);
  expect(lib.bytes('user:ok')).toEqual(b(1));
});

test('art folders added in an earlier session are loaded again at startup', async () => {
  const platform = fakePlatform({ '/art/a.png': { group: '', bytes: b(1) }, '/art/b.png': { group: 'x', bytes: b(2) } });
  await new AssetLibrary(platform, decode).importFolder(folder, 'ground', 128);
  const next = new AssetLibrary(platform, decode); // a fresh app start, same app data
  expect(await next.reloadRemembered()).toEqual({ added: 2, failed: [] });
  expect(next.list('ground').map((m) => m.pxPerSquare)).toEqual([128, 128]);
});

test('a remembered folder that can no longer be read is reported, the others still load', async () => {
  const platform = fakePlatform({ '/art/a.png': { group: '', bytes: b(1) } });
  const lib = new AssetLibrary(platform, decode);
  await lib.importFolder({ id: '/gone', label: 'Old pack' }, 'object');
  await lib.importFolder(folder, 'object');
  const listImages = platform.listImages.bind(platform);
  platform.listImages = async (f) => {
    if (f.id === '/gone') throw new Error('forbidden path');
    return listImages(f);
  };
  const next = new AssetLibrary(platform, decode);
  expect(await next.reloadRemembered()).toEqual({ added: 1, failed: ['Old pack'] });
});

test('the library tells listeners when art is added', async () => {
  const lib = new AssetLibrary(fakePlatform({ '/art/a.png': { group: '', bytes: b(1) } }), decode);
  let n = 0;
  lib.onChange(() => n++);
  await lib.importFolder(folder, 'object');
  expect(n).toBe(1);
});

test('pictures that come with a room are there at once, and the panels hear of them once', async () => {
  const lib = new AssetLibrary(fakePlatform({}), decode), heard = vi.fn(), meta = (id: string) => ({ id, name: 'a.png', category: 'object' as const, group: '', width: 1, height: 1, pxPerSquare: 1 });
  lib.onChange(heard);
  lib.addArt([]);
  expect(heard).not.toHaveBeenCalled();
  lib.addArt([['user:a', { meta: meta('user:a'), bytes: b(1) }], ['user:b', { meta: meta('user:b'), bytes: b(2) }]]);
  expect(lib.list('object').map((m) => m.id)).toEqual(['user:a', 'user:b']);
  expect(heard).toHaveBeenCalledTimes(1);
  expect([await lib.readable(b(1)), await lib.readable(b(3))]).toEqual([true, false]);
});
