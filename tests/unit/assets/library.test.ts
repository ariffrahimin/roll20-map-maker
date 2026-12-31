import { describe, expect, test, vi } from 'vitest';
import { artVersions } from '../../../src/assets/artRules';
import { AssetLibrary } from '../../../src/assets/library';
import type { StoredAsset } from '../../../src/assets/types';
import { piece } from './packPiece';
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
    pickFolder: async () => null, pickOutputFolder: async () => null,
    listImages: async () => Object.entries(files).map(([path, f]) => ({ path, group: f.group, name: path.split('/').pop()! })),
    readFile: async (p) => files[p].bytes,
    saveFile: async () => null,
    openFile: async () => null, openFiles: async () => [],
    appDataWrite: async (k, d) => void store.set(k, d),
    appDataRead: async (k) => store.get(k) ?? null,
    appDataList: async (prefix) => [...store.keys()].filter((k) => k.startsWith(prefix)),
    appDataDelete: async (k) => void store.delete(k),
    guardClose: () => {},
    checkForUpdate: async () => null,
    relaunch: async () => {},
    openWeb: async () => {},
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
  expect(await lib.importFolder(folder, 'object')).toEqual({ added: 2, skipped: 3, resized: 0, moved: 0 });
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

/** A library with one picture in a folder, and what it told since it was made. */
function oneInFolder(platform = fakePlatform({ '/art/a.png': { group: '', bytes: b(1) } })) {
  const lib = new AssetLibrary(platform, decode), swapped: string[][] = [], changed = vi.fn();
  lib.onSwap((ids) => swapped.push(ids));
  lib.onChange(changed);
  const only = () => [...lib.list('object'), ...lib.list('ground')];
  return { lib, swapped, changed, only, platform };
}

test('a folder added again with another number of pixels per square: its pictures have that size at once, and still after a restart', async () => {
  const { lib, swapped, changed, only, platform } = oneInFolder();
  await lib.importFolder(folder, 'object', 256);
  const [{ id }] = only();
  swapped.length = 0;
  changed.mockClear();
  expect(await lib.importFolder(folder, 'object', 512)).toEqual({ added: 0, skipped: 0, resized: 1, moved: 0 });
  expect(lib.get(id)).toMatchObject({ pxPerSquare: 512, name: 'a.png', width: 256 });
  expect(swapped).toEqual([[id]]);
  expect(changed).toHaveBeenCalled();
  expect(lib.userAssets().get(id)!.meta.pxPerSquare).toBe(512);
  const later = oneInFolder(platform);
  await later.lib.reloadRemembered();
  expect(later.lib.get(id)!.pxPerSquare).toBe(512);
});

test('a folder added again as it was changes nothing; as another kind of art, its pictures change lists', async () => {
  const { lib, swapped } = oneInFolder();
  await lib.importFolder(folder, 'object', 256);
  swapped.length = 0;
  expect(await lib.importFolder(folder, 'object', 256)).toEqual({ added: 0, skipped: 0, resized: 0, moved: 0 });
  expect(swapped).toEqual([]);
  expect(await lib.importFolder(folder, 'ground', 256)).toEqual({ added: 0, skipped: 0, resized: 0, moved: 1 });
  expect([lib.list('object').length, lib.list('ground').length]).toEqual([0, 1]);
});

test("the folder's number of pixels per square wins over what a project carries, whichever comes first", async () => {
  const first = oneInFolder();
  await first.lib.importFolder(folder, 'object', 512);
  const [meta] = first.only(), carried = { ...meta, pxPerSquare: 256 };
  first.lib.addEmbedded(meta.id, carried, b(1));
  expect(await first.lib.addEmbeddedIfReadable(meta.id, carried, b(1))).toBe(true);
  expect(first.lib.get(meta.id)!.pxPerSquare).toBe(512);

  const second = oneInFolder();
  second.lib.addEmbedded(meta.id, carried, b(1));
  expect(second.lib.get(meta.id)!.pxPerSquare).toBe(256); // Without the folder the project's stands.
  second.swapped.length = 0;
  expect(await second.lib.importFolder(folder, 'object', 512)).toMatchObject({ added: 0, resized: 1, moved: 0 });
  expect(second.lib.get(meta.id)!.pxPerSquare).toBe(512);
  expect(second.swapped).toEqual([[meta.id]]);
});

/** Folders by their paths, each with its pictures; `gone` can't be read. */
function folders(of: Record<string, number[]>) {
  const files = Object.fromEntries(Object.entries(of).flatMap(([path, ns]) => ns.map((n) => [`${path}/${n}.png`, { group: '', bytes: b(n) }])));
  const platform = fakePlatform(files), all = platform.listImages, gone = new Set<string>();
  platform.listImages = async (f) => {
    if (gone.has(f.id)) throw new Error('not there');
    return (await all(f)).filter((e) => e.path.startsWith(`${f.id}/`));
  };
  return { platform, gone, start: () => new AssetLibrary(platform, decode) };
}
const at = (id: string): FolderRef => ({ id, label: id });
const px = (lib: AssetLibrary) => lib.list('object').map((m) => m.pxPerSquare);

test('a size corrected while the folders are still read at start holds, now and after a restart', async () => {
  const { platform, start } = folders({ '/a': [1], '/b': [2] });
  const before = start();
  await before.importFolder(at('/a'), 'object', 256);
  await before.importFolder(at('/b'), 'object', 256);
  let go = () => {};
  const read = platform.readFile, held = new Promise<void>((r) => (go = r));
  platform.readFile = async (p) => { if (p.startsWith('/a')) await held; return read(p); };
  const lib = start(), loading = lib.reloadRemembered();
  const adding = lib.importFolder(at('/b'), 'object', 512);
  go();
  await Promise.all([loading, adding]);
  const b2 = (l: AssetLibrary) => l.list('object').find((m) => m.name === '2.png')!.pxPerSquare;
  expect(b2(lib)).toBe(512);
  const later = start();
  await later.reloadRemembered();
  expect(b2(later)).toBe(512);
});

test('a picture in two folders goes by the folder added last, also after a start without its drive', async () => {
  const { gone, start } = folders({ '/a': [1], '/b': [1] });
  const lib = start();
  await lib.importFolder(at('/a'), 'object', 256);
  await lib.importFolder(at('/b'), 'object', 512);
  gone.add('/b');
  expect((await start().reloadRemembered()).failed).toEqual(['/b']);
  gone.clear();
  const later = start();
  await later.reloadRemembered();
  expect(px(later)).toEqual([512]);
});

test('when the folder can not be remembered, the map still hears of the pictures that changed', async () => {
  const { lib, swapped, changed, only, platform } = oneInFolder();
  await lib.importFolder(folder, 'object', 256);
  swapped.length = 0;
  changed.mockClear();
  platform.appDataWrite = async () => { throw new Error('The disk is full.'); };
  await expect(lib.importFolder(folder, 'object', 512)).rejects.toThrow('The disk is full.');
  expect(swapped).toEqual([[only()[0].id]]);
  expect(changed).toHaveBeenCalled();
  // And the next one is not held up by it.
  platform.appDataWrite = async () => {};
  expect(await lib.importFolder(folder, 'object', 300)).toMatchObject({ resized: 1 });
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

test('art that comes in is told once, all together, to whoever drew a map without it', async () => {
  const lib = new AssetLibrary(fakePlatform({ '/art/a.png': { group: '', bytes: b(1) }, '/art/b.png': { group: '', bytes: b(2) } }), decode), swapped = vi.fn(), meta = (id: string) => ({ id, name: 'a.png', category: 'object' as const, group: '', width: 1, height: 1, pxPerSquare: 1 });
  lib.onSwap(swapped);
  await lib.importFolder(folder, 'ground');
  expect(swapped.mock.calls).toEqual([[lib.list('ground').map((m) => m.id)]]);
  await lib.importFolder(folder, 'ground');
  const room: [string, StoredAsset][] = [['user:a', { meta: meta('user:a'), bytes: b(1) }], ['user:b', { meta: meta('user:b'), bytes: b(2) }]];
  lib.addArt(room);
  lib.addArt(room);
  expect(swapped.mock.calls.slice(1)).toEqual([[['user:a', 'user:b']]]);
});

describe('art from a pack', () => {
  const art = (name: string, ...pictures: number[]): [string, StoredAsset] =>
    [`pack:test:${name}`, { meta: piece(name), bytes: b(pictures[0]), ...(pictures.length > 1 ? { more: pictures.slice(1).map((p) => b(p)) } : {}) }];
  const names = (lib: AssetLibrary) => lib.list('object').map((m) => m.name);
  function withPack() {
    const lib = new AssetLibrary(fakePlatform({}), decode), heard = vi.fn(), swapped = vi.fn();
    lib.setPack('test', [art('tree', 1, 2, 7), art('stone', 1)]);
    lib.onChange(heard);
    lib.onSwap(swapped);
    return { lib, heard, swapped };
  }

  test('is listed with all its versions, and saved with them', () => {
    const { lib } = withPack();
    expect(names(lib)).toEqual(['tree', 'stone']);
    expect([0, 1, 2, 3].map((v) => lib.bytes('pack:test:tree', v))).toEqual([b(1), b(2), b(7), undefined]);
    expect([artVersions('pack:test:tree'), artVersions('pack:test:stone')]).toEqual([3, 1]);
    expect(lib.userAssets().get('pack:test:tree')).toEqual(art('tree', 1, 2, 7)[1]);
  });

  test("wins over a project's picture of the same piece", async () => {
    const { lib, swapped } = withPack();
    lib.addEmbedded('pack:test:tree', piece('tree', { name: 'Old tree' }), b(5));
    expect(await lib.addEmbeddedIfReadable('pack:test:tree', piece('tree'), b(3))).toBe(true);
    expect([names(lib), lib.bytes('pack:test:tree'), artVersions('pack:test:tree')]).toEqual([['tree', 'stone'], b(1), 3]);
    expect(swapped).not.toHaveBeenCalled();
  });

  test('tells which pictures have to be drawn anew: other ones, new ones and those with other rules; what a new version lacks is off the list, but still there', () => {
    const { lib, heard, swapped } = withPack();
    lib.setPack('test', [art('tree', 1, 2, 8), art('new', 1)]);
    // A map may have been waiting for the new one.
    expect(swapped.mock.calls).toEqual([[['pack:test:tree', 'pack:test:new']]]);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(names(lib)).toEqual(['tree', 'new']);
    expect(lib.get('pack:test:stone')).toBeDefined();
    lib.setPack('test', [art('tree', 1, 2, 8), art('new', 1)]);
    expect(swapped).toHaveBeenCalledTimes(1);
    const [id, a] = art('new', 1);
    lib.setPack('test', [art('tree', 1, 2, 8), [id, { ...a, meta: { ...a.meta, flat: true } }]]);
    expect(swapped.mock.calls.slice(1)).toEqual([[['pack:test:new']]]);
  });

  test("a project's picture gives way when the pack arrives, and one project's to another's", () => {
    const lib = new AssetLibrary(fakePlatform({}), decode), swapped = vi.fn();
    lib.onSwap(swapped);
    lib.addEmbedded('pack:test:tree', piece('tree'), b(5), [b(6)]);
    lib.addEmbedded('pack:test:tree', piece('tree'), b(5), [b(6)]);
    expect(swapped).toHaveBeenCalledTimes(1);
    lib.addEmbedded('pack:test:tree', piece('tree'), b(5));
    lib.setPack('test', [art('tree', 1)]);
    expect(swapped.mock.calls).toEqual([[['pack:test:tree']], [['pack:test:tree']], [['pack:test:tree']]]);
    expect(lib.bytes('pack:test:tree')).toEqual(b(1));
  });

  test('taken away it is off the lists but for what is kept, and every picture stays for the maps that use it', () => {
    const { lib, heard } = withPack();
    expect(lib.dropPack('test', new Set(['pack:test:tree']))).toEqual(['pack:test:stone']);
    expect(heard).toHaveBeenCalledTimes(1);
    expect([names(lib), lib.groups('object')]).toEqual([['tree'], ['Test']]);
    expect([...lib.userAssets().keys()]).toEqual(['pack:test:tree', 'pack:test:stone']);
    // A project that carries the piece brings it back.
    lib.addEmbedded('pack:test:stone', piece('stone'), b(5));
    expect([names(lib), lib.bytes('pack:test:stone')]).toEqual([['tree', 'stone'], b(5)]);
  });
});
