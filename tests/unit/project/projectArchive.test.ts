import { strToU8, unzipSync, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import type { AssetMeta } from '../../../src/assets/types';
import { createMap, setWeights } from '../../../src/model/mapDoc';
import type { MapDoc, PlacedObject } from '../../../src/model/types';
import { ProjectFormatError, saveProject } from '../../../src/project/projectFile';
import {
  OPEN_FILTER,
  PROJECT_FILTER,
  PROJECT_FORMAT,
  archiveFromBattlemap,
  isProjectArchive,
  loadProjectArchive,
  newMapId,
  saveProjectArchive,
  type ArchiveMap,
} from '../../../src/project/projectArchive';

const obj = (id: string, asset: string): PlacedObject => ({ id, asset, pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 });
const ua = (hash: string) => ({
  meta: { id: `user:${hash}`, name: `${hash}.png`, category: 'object', group: '', pxPerSquare: 256, width: 256, height: 256 } as AssetMeta,
  bytes: new Uint8Array([137, 80, 78, 71, hash.charCodeAt(0)]),
});
const map = (name: string, assets: string[] = []): MapDoc => {
  const d = createMap({ width: 3, height: 2, name });
  setWeights(d, 1, 1, [0, 0, 0, 0, 0, 0, 0, 255]);
  assets.forEach((a, i) => d.objects.push(obj(`o${i}`, `user:${a}`)));
  return d;
};
const am = (id: string, doc: MapDoc): ArchiveMap => ({ id, name: doc.name, doc });
const assets = (...hs: string[]) => new Map(hs.map((h) => [`user:${h}`, ua(h)] as const));
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const imageKeys = (bytes: Uint8Array) => Object.keys(unzipSync(bytes)).filter((k) => k.startsWith('assets/') && k !== 'assets/index.json');

test('constants and ids', () => {
  expect(PROJECT_FORMAT).toBe(1);
  expect(PROJECT_FILTER).toEqual({ name: 'Map project', extensions: ['mapproject'] });
  expect(OPEN_FILTER).toEqual({ name: 'Map project or map', extensions: ['mapproject', 'battlemap'] });
  const ids = new Set(Array.from({ length: 50 }, newMapId));
  expect(ids.size).toBe(50);
  for (const id of ids) expect(id).toMatch(/^[a-z0-9]{8}$/);
});

test('round-trips two maps, their order, names and the project name', () => {
  const a = map('Alpha', ['aaa']), b = map('Beta');
  const out = loadProjectArchive(saveProjectArchive({ name: 'Campaign', maps: [am('aaaaaaaa', a), am('bbbbbbbb', b)] }, assets('aaa')));
  expect(out.name).toBe('Campaign');
  expect(out.maps.map((m) => [m.id, m.name])).toEqual([['aaaaaaaa', 'Alpha'], ['bbbbbbbb', 'Beta']]);
  expect(out.maps[0].doc).toEqual(a);
  expect(out.maps[1].doc).toEqual(b);
  expect([...out.userAssets.keys()]).toEqual(['user:aaa']);
  expect(out.missing).toEqual([]);
  expect([...out.fileAssets]).toEqual(['user:aaa']);
  expect(out.names.get('user:aaa')).toBe('aaa.png');
});

test('an image used by two maps is stored once', () => {
  const bytes = saveProjectArchive({ name: 'P', maps: [am('aaaaaaaa', map('A', ['aaa'])), am('bbbbbbbb', map('B', ['aaa']))] }, assets('aaa'));
  expect(imageKeys(bytes)).toHaveLength(1);
});

test('only images some map uses are written', () => {
  const bytes = saveProjectArchive({ name: 'P', maps: [am('aaaaaaaa', map('A', ['aaa']))] }, assets('aaa', 'bbb', 'ccc'));
  expect(imageKeys(bytes)).toEqual(['assets/aaa.png']);
});

const withBadMap = () => {
  const bytes = saveProjectArchive(
    { name: 'P', maps: [am('aaaaaaaa', map('Good', ['aaa'])), am('bbbbbbbb', map('Bad', ['bbb']))] },
    assets('aaa', 'bbb'),
  );
  const files = unzipSync(bytes);
  files['maps/bbbbbbbb/ground/weights-0.bin'] = new Uint8Array(3);
  return { original: zipSync(files), files };
};

test('an unreadable map is kept, reported, and the rest opens', () => {
  const out = loadProjectArchive(withBadMap().original);
  expect(out.maps[0].doc?.name).toBe('Good');
  const bad = out.maps[1];
  expect(bad.doc).toBeNull();
  expect(bad.name).toBe('Bad');
  expect(bad.problem).toBe('The ground painting in this file is damaged.');
  expect(Object.keys(bad.raw!).sort()).toEqual(['ground/weights-0.bin', 'ground/weights-1.bin', 'map.json']);
});

test('an unreadable map and the original images survive a save', () => {
  const { original } = withBadMap();
  const loaded = loadProjectArchive(original);
  const resaved = saveProjectArchive(loaded, loaded.userAssets, loaded.fileAssets);
  const a = unzipSync(original), b = unzipSync(resaved);
  const keys = Object.keys(a).filter((k) => k.startsWith('maps/bbbbbbbb/') || k.startsWith('assets/'));
  expect(keys).toContain('assets/bbb.png');
  for (const k of keys) expect(b[k], k).toEqual(a[k]);
  // without keepAssets the unreadable map's image is dropped
  expect(imageKeys(saveProjectArchive(loaded, loaded.userAssets))).toEqual(['assets/aaa.png']);
});

test('missing images are reported', () => {
  const files = unzipSync(saveProjectArchive({ name: 'P', maps: [am('aaaaaaaa', map('A', ['aaa']))] }, assets('aaa')));
  delete files['assets/aaa.png'];
  const out = loadProjectArchive(zipSync(files));
  expect(out.missing).toEqual(['user:aaa']);
  expect(out.fileAssets.has('user:aaa')).toBe(true);
});

test('rejects whole-file problems with the exact messages', () => {
  const good = unzipSync(saveProjectArchive({ name: 'P', maps: [am('aaaaaaaa', map('A')), am('bbbbbbbb', map('B'))] }, new Map()));
  const withProject = (edit: (p: any) => void) => {
    const p = JSON.parse(dec(good['project.json']));
    edit(p);
    return zipSync({ ...good, 'project.json': strToU8(JSON.stringify(p)) });
  };
  const fails = (zip: Uint8Array, msg: string) => {
    expect(() => loadProjectArchive(zip)).toThrow(ProjectFormatError);
    expect(() => loadProjectArchive(zip)).toThrow(msg);
  };
  fails(new Uint8Array([1, 2, 3, 4]), 'This file is not a map project.');
  fails(zipSync({ 'x.txt': strToU8('hi') }), 'This file is not a map project.');
  fails(withProject((p) => (p.format = 2)), 'This project was made by a newer version of the app (format 2).');
  fails(zipSync({ ...good, 'project.json': strToU8('{nope') }), 'The project data in this file is damaged.');
  fails(withProject((p) => (p.maps[0].id = 'BAD')), 'The project data in this file is damaged.');
  fails(withProject((p) => (p.maps[1].id = p.maps[0].id)), 'The project data in this file is damaged.');
  fails(withProject((p) => (p.maps = [])), 'The project data in this file is damaged.');
});

test('isProjectArchive tells a .mapproject from a .battlemap', () => {
  const d = map('A');
  expect(isProjectArchive(saveProjectArchive({ name: 'P', maps: [am('aaaaaaaa', d)] }, new Map()))).toBe(true);
  expect(isProjectArchive(saveProject(d, new Map()))).toBe(false);
  expect(isProjectArchive(new Uint8Array([1, 2, 3]))).toBe(false);
});

test('archiveFromBattlemap makes a one-map project named after the map', () => {
  const d = map('Dungeon', ['aaa']);
  const out = archiveFromBattlemap(saveProject(d, assets('aaa')));
  expect(out.name).toBe('Dungeon');
  expect(out.maps).toHaveLength(1);
  expect(out.maps[0].id).toMatch(/^[a-z0-9]{8}$/);
  expect(out.maps[0].name).toBe('Dungeon');
  expect(out.maps[0].doc).toEqual(d);
  expect([...out.userAssets.keys()]).toEqual(['user:aaa']);
  expect([...out.fileAssets]).toEqual(['user:aaa']);
  expect(() => archiveFromBattlemap(new Uint8Array([1, 2]))).toThrow('This file is not a map project.');
});

test('images are stored uncompressed, other entries are compressed', () => {
  const big = { meta: ua('aaa').meta, bytes: new Uint8Array(5000).fill(7) };
  big.bytes.set([137, 80, 78, 71]);
  const bytes = saveProjectArchive({ name: 'P', maps: [am('aaaaaaaa', map('A', ['aaa']))] }, new Map([['user:aaa', big]]));
  const method = (name: string) => {
    const at = Buffer.from(bytes).indexOf(Buffer.from(name));
    return new DataView(bytes.buffer, bytes.byteOffset).getUint16(at - 30 + 8, true);
  };
  expect(method('assets/aaa.png')).toBe(0);
  expect(method('project.json')).not.toBe(0);
});
