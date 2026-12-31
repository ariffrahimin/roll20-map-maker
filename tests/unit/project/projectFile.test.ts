import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { PRESET_LABELS } from '../../../src/model/scatterPresets';
import { describe, expect, test } from 'vitest';
import type { AssetMeta } from '../../../src/assets/types';
import { piece } from '../assets/packPiece';
import { createMap, setWeights } from '../../../src/model/mapDoc';
import { putOrigin } from '../../../src/model/origin';
import { planRoomChange } from '../../../src/model/rooms';
import { emptyMask, writeCells } from '../../../src/model/scatterMask';
import { packCells, stampCave } from '../../../src/model/caves';
import type { MapPath, PaintLayer, PlacedObject, ScatterArea } from '../../../src/model/types';
import { ProjectFormatError, carriedArt, cleanRules, loadProject, mapEntries, readMapEntries, saveProject } from '../../../src/project/projectFile';
import { archiveFromBattlemap, loadProjectArchive, saveProjectArchive } from '../../../src/project/projectArchive';
import { baseGround, ensureGround, itemLayer } from '../../../src/model/layers';
import { templateById } from '../../../src/templates/templates';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const obj = (id: string, asset: string): PlacedObject => ({ id, asset, pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 });
const ua = (hash: string) => ({
  meta: { id: `user:${hash}`, name: `${hash}.png`, category: 'object', group: '', pxPerSquare: 256, width: 256, height: 256 } as AssetMeta,
  bytes: new Uint8Array([137, 80, 78, 71, hash.charCodeAt(0)]),
});

test('round-trips doc, weights and referenced user assets only', () => {
  const d = createMap({ width: 3, height: 2 });
  setWeights(d, 1, 1, [0, 0, 0, 0, 0, 0, 0, 255]);
  d.objects.push(obj('o1', 'user:aaa'), obj('o2', 'starter:crate'));
  d.walls.push({ id: 'w', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], kinds: ['door'] });
  d.lights.push({ id: 'l', pos: { x: 1, y: 1 }, radius: 4, color: '#ffffff', intensity: 1 });
  const assets = new Map([['user:aaa', ua('aaa')], ['user:bbb', ua('bbb')]]);
  const out = loadProject(saveProject(d, assets));
  expect(out.doc).toEqual(d);
  expect([...out.userAssets.keys()]).toEqual(['user:aaa']);
  expect(out.userAssets.get('user:aaa')).toEqual(assets.get('user:aaa'));
  expect(out.missing).toEqual([]);
});

test('user ground textures in slots are embedded', () => {
  const d = createMap({ width: 1, height: 1 });
  baseGround(d).slots[3] = 'user:ccc';
  const out = loadProject(saveProject(d, new Map([['user:ccc', ua('ccc')]])));
  expect([...out.userAssets.keys()]).toEqual(['user:ccc']);
});

test('missing embedded asset is reported, not thrown', () => {
  const d = createMap({ width: 1, height: 1 });
  d.objects.push(obj('o1', 'user:aaa'));
  const files = unzipSync(saveProject(d, new Map([['user:aaa', ua('aaa')]])));
  delete files['assets/aaa.png'];
  const out = loadProject(zipSync(files));
  expect(out.missing).toEqual(['user:aaa']);
  expect(out.doc.objects).toHaveLength(1);
});

test('asset referenced by the map but absent at save time is reported on load', () => {
  const d = createMap({ width: 1, height: 1 });
  d.objects.push(obj('o1', 'user:zzz'));
  expect(loadProject(saveProject(d, new Map())).missing).toEqual(['user:zzz']);
});

test('rejects non-project zip', () => {
  expect(() => loadProject(zipSync({ 'x.txt': strToU8('hi') }))).toThrow(ProjectFormatError);
});

test('rejects bytes that are not a zip', () => {
  expect(() => loadProject(new Uint8Array([1, 2, 3, 4]))).toThrow(ProjectFormatError);
});

test('rejects unknown version', () => {
  const files = unzipSync(saveProject(createMap({ width: 1, height: 1 }), new Map()));
  const map = JSON.parse(new TextDecoder().decode(files['map.json']));
  map.version = 3;
  files['map.json'] = strToU8(JSON.stringify(map));
  expect(() => loadProject(zipSync(files))).toThrow(ProjectFormatError);
});

test('names of embedded assets are returned, even when their image is missing', () => {
  const d = createMap({ width: 1, height: 1 });
  d.objects.push(obj('o1', 'user:aaa'));
  const files = unzipSync(saveProject(d, new Map([['user:aaa', ua('aaa')]])));
  delete files['assets/aaa.png'];
  const out = loadProject(zipSync(files));
  expect(out.names.get('user:aaa')).toBe(ua('aaa').meta.name);
});

const withMapJson = (zip: Uint8Array, edit: (map: any) => void) => {
  const files = unzipSync(zip);
  const map = JSON.parse(new TextDecoder().decode(files['map.json']));
  edit(map);
  files['map.json'] = strToU8(JSON.stringify(map));
  return zipSync(files);
};

test('borders off survives save and load', () => {
  const d = createMap({ width: 2, height: 2 });
  baseGround(d).borders = false;
  expect(baseGround(loadProject(saveProject(d, new Map())).doc).borders).toBe(false);
});

test('a map saved without borders opens with borders on', async () => {
  const { bordersOn } = await import('../../../src/model/mapDoc');
  const d = createMap({ width: 2, height: 2 });
  baseGround(d).borders = false;
  const out = loadProject(withMapJson(saveProject(d, new Map()), (m) => delete baseGround(m).borders)).doc;
  expect(bordersOn(out)).toBe(true);
});

test('a non-boolean borders value is ignored', async () => {
  const { bordersOn } = await import('../../../src/model/mapDoc');
  const out = loadProject(withMapJson(saveProject(createMap({ width: 2, height: 2 }), new Map()), (m) => ((baseGround(m) as { borders?: unknown }).borders = 'no'))).doc;
  expect(bordersOn(out)).toBe(true);
  expect('borders' in baseGround(out)).toBe(false);
});

test('rooms survive save and load', () => {
  const d = createMap({ width: 6, height: 5 });
  const plan = planRoomChange(d, [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 2 }], 'add');
  d.rooms = plan.next;
  d.walls.push({ id: 'rw', points: [{ x: 1, y: 1 }, { x: 3, y: 1 }], kinds: ['wall'], room: true });
  const files = unzipSync(saveProject(d, new Map()));
  expect(JSON.parse(strFromU8(files['map.json'])).rooms).toBeUndefined();
  const out = loadProject(saveProject(d, new Map()));
  expect(out.doc.rooms).toBeDefined();
  expect(out.doc.rooms!.ids).toEqual(d.rooms.ids);
  expect(out.doc.rooms!.h).toEqual(d.rooms.h);
  expect(out.doc.rooms!.v).toEqual(d.rooms.v);
  expect(out.doc.rooms!.ids.some((n) => n > 0)).toBe(true);
  expect(out.doc.walls[0].room).toBe(true);
});

test('a map without rooms loads with no rooms', () => {
  const out = loadProject(saveProject(createMap({ width: 3, height: 3 }), new Map()));
  expect(out.doc.rooms).toBeUndefined();
});

test('roofs survive save and open', () => {
  const d = createMap({ width: 6, height: 5 });
  d.rooms = planRoomChange(d, [{ x: 1, y: 1 }, { x: 2, y: 1 }], 'add', 'slate').next;
  const files = unzipSync(saveProject(d, new Map()));
  expect(files['rooms/roofs.bin']).toBeDefined();
  const out = loadProject(saveProject(d, new Map()));
  expect(out.doc.rooms!.roofs).toEqual(d.rooms.roofs);
});

test('a map without a roofs file opens with no roofs', () => {
  const d = createMap({ width: 6, height: 5 });
  d.rooms = planRoomChange(d, [{ x: 1, y: 1 }], 'add').next;
  expect(unzipSync(saveProject(d, new Map()))['rooms/roofs.bin']).toBeUndefined();
  expect(loadProject(saveProject(d, new Map())).doc.rooms!.roofs).toBeUndefined();
});

test('a roofs file of the wrong length or with a value above 4, or a roof outside any room, is damaged', () => {
  const d = createMap({ width: 4, height: 4 });
  d.rooms = planRoomChange(d, [{ x: 1, y: 1 }], 'add', 'thatch').next;
  const damaged = (change: (roofs: Uint8Array) => Uint8Array<ArrayBufferLike>) => {
    const files = unzipSync(saveProject(d, new Map()));
    files['rooms/roofs.bin'] = new Uint8Array(change(files['rooms/roofs.bin'].slice()));
    expect(() => loadProject(zipSync(files))).toThrow('The rooms in this file are damaged.');
  };
  damaged((r) => r.slice(0, 15));
  damaged((r) => { r[5] = 5; return r; });
  damaged((r) => { r[0] = 1; return r; });
});

test('damaged room data is reported', () => {
  const d = createMap({ width: 4, height: 4 });
  d.rooms = planRoomChange(d, [{ x: 1, y: 1 }], 'add').next;
  const files = unzipSync(saveProject(d, new Map()));
  delete files['rooms/h.bin'];
  expect(() => loadProject(zipSync(files))).toThrow('The rooms in this file are damaged.');
  const f2 = unzipSync(saveProject(d, new Map()));
  f2['rooms/v.bin'] = new Uint8Array(3);
  expect(() => loadProject(zipSync(f2))).toThrow(ProjectFormatError);
});

const area = (doc: ReturnType<typeof createMap>, id: string, rect: { x: number; y: number; w: number; h: number }, extra: Partial<ScatterArea> = {}): ScatterArea => {
  const mask = emptyMask(doc);
  writeCells(doc, mask, rect, new Uint8Array(rect.w * rect.h).fill(1));
  return { id, preset: 'forest', picks: [{ asset: 'starter:tree', more: true }, { asset: 'starter:rock', more: false }], density: 0.4, sizeMin: 0.7, sizeMax: 1.3, seed: 4000000000, mask, ...extra };
};

test('scatter areas survive save and load', () => {
  const d = createMap({ width: 6, height: 5 });
  d.scatter = [area(d, 'a1', { x: 3, y: 4, w: 10, h: 7 }), area(d, 'a2', { x: 0, y: 0, w: 48, h: 40 }, { preset: 'custom', seed: 7 })];
  const files = unzipSync(saveProject(d, new Map()));
  const json = JSON.parse(strFromU8(files['map.json']));
  expect(json.scatter[0].mask).toBeUndefined();
  expect(json.scatter[0].maskBox).toEqual({ x: 3, y: 4, w: 10, h: 7 });
  expect(files['scatter/area-0.bin'].length).toBe(70);
  const out = loadProject(saveProject(d, new Map()));
  expect(out.doc.scatter).toEqual(d.scatter);
  expect(out.doc).toEqual(d);
});

test('every Scatter preset is kept by save and load', () => {
  const presets = Object.keys(PRESET_LABELS) as ScatterArea['preset'][];
  expect(presets).toEqual(expect.arrayContaining(['pines', 'deadwood', 'rubble', 'cave']));
  const d = createMap({ width: 4, height: 4 });
  d.scatter = presets.map((preset) => area(d, preset, { x: 0, y: 0, w: 8, h: 8 }, { preset }));
  expect(loadProject(saveProject(d, new Map())).doc.scatter!.map((a) => a.preset)).toEqual(presets);
});

test('a map without areas loads with none', () => {
  const d = createMap({ width: 3, height: 3 });
  expect('scatter' in loadProject(saveProject(d, new Map())).doc).toBe(false);
  d.scatter = [];
  expect('scatter' in loadProject(saveProject(d, new Map())).doc).toBe(false);
});

test('damaged scatter data is reported', () => {
  const d = createMap({ width: 4, height: 4 });
  d.scatter = [area(d, 'a1', { x: 2, y: 2, w: 5, h: 5 })];
  const msg = 'The scatter areas in this file are damaged.';
  const f1 = unzipSync(saveProject(d, new Map()));
  delete f1['scatter/area-0.bin'];
  expect(() => loadProject(zipSync(f1))).toThrow(msg);
  const f2 = unzipSync(saveProject(d, new Map()));
  f2['scatter/area-0.bin'] = new Uint8Array(3);
  expect(() => loadProject(zipSync(f2))).toThrow(ProjectFormatError);
  expect(() => loadProject(withMapJson(saveProject(d, new Map()), (m) => (m.scatter[0].maskBox = { x: 30, y: 2, w: 5, h: 5 })))).toThrow(msg);
  expect(() => loadProject(withMapJson(saveProject(d, new Map()), (m) => delete m.scatter[0].id))).toThrow(msg);
});

test('scatter settings are sanitised on load', () => {
  const d = createMap({ width: 4, height: 4 });
  d.scatter = [area(d, 'a1', { x: 0, y: 0, w: 2, h: 2 })];
  const out = loadProject(withMapJson(saveProject(d, new Map()), (m) => {
    Object.assign(m.scatter[0], { preset: 'bogus', density: 9, sizeMin: 0, sizeMax: 'x', seed: null, picks: [{ asset: 'starter:bush', more: 1, extra: 1 }, { asset: 5, more: true }, 'x'] });
  })).doc.scatter![0];
  expect(out.preset).toBe('custom');
  expect(out.density).toBe(1);
  expect(out.sizeMin).toBe(0.5);
  expect(out.seed).toBe(0);
  expect(out.sizeMax).toBeGreaterThanOrEqual(out.sizeMin);
  expect(out.picks).toEqual([{ asset: 'starter:bush', more: true }]);
});

test('where the spots of an area are counted from is kept when it is a real place, and else left out', () => {
  const d = createMap({ width: 6, height: 5 }), box = { x: 3, y: 4, w: 10, h: 7 };
  const back = (at: unknown) => {
    d.scatter = [area(d, 'a1', box, at === undefined ? {} : { at: at as ScatterArea['at'] })];
    return readMapEntries(mapEntries(d)).scatter![0];
  };
  for (const at of [{ x: 3, y: -2.5 }, { x: 0, y: 0.5 }, { x: -400, y: 0 }]) expect(back(at).at).toEqual(at);
  for (const at of [undefined, { x: 0.3, y: 0 }, { x: 0, y: 1e9 }, { x: '1', y: 0 }, { x: 1 }, '1', 1e9, null, [1, 2], { x: 0, y: 0 }]) expect('at' in back(at), JSON.stringify(at)).toBe(false);
});

test('the id that a copied area goes by for its drawings is kept when it is a short text, and else left out', () => {
  const d = createMap({ width: 6, height: 5 });
  const back = (look: unknown) => {
    d.scatter = [area(d, 'a1', { x: 3, y: 4, w: 10, h: 7 }, look === undefined ? {} : { look: look as string })];
    return readMapEntries(mapEntries(d)).scatter![0];
  };
  for (const look of ['a', 'x'.repeat(100)]) expect(back(look).look).toBe(look);
  for (const look of [undefined, '', 'x'.repeat(101), 7, null, ['a'], { a: 1 }]) expect('look' in back(look), JSON.stringify(look)).toBe(false);
});

test('an area that was never moved or copied is written as before', () => {
  const d = createMap({ width: 6, height: 5 });
  d.scatter = [area(d, 'a1', { x: 3, y: 4, w: 10, h: 7 })];
  const { scatter } = JSON.parse(strFromU8(mapEntries(readMapEntries(mapEntries(d)))['map.json']));
  expect(JSON.stringify(scatter)).toBe('[{"id":"a1","preset":"forest","picks":[{"asset":"starter:tree","more":true},{"asset":"starter:rock","more":false}],"density":0.4,"sizeMin":0.7,"sizeMax":1.3,"seed":4000000000,"maskBox":{"x":3,"y":4,"w":10,"h":7}}]');
});

test('an empty-mask area is not saved', () => {
  const d = createMap({ width: 2, height: 2 });
  d.scatter = [{ ...area(d, 'a1', { x: 0, y: 0, w: 1, h: 1 }), mask: emptyMask(d) }];
  const files = unzipSync(saveProject(d, new Map()));
  expect(Object.keys(files).some((f) => f.startsWith('scatter/'))).toBe(false);
  expect('scatter' in loadProject(saveProject(d, new Map())).doc).toBe(false);
});

test('a full-map area saves compactly', () => {
  const d = createMap({ width: 100, height: 100 });
  const base = saveProject(d, new Map()).length;
  d.scatter = [area(d, 'a1', { x: 0, y: 0, w: 800, h: 800 })];
  expect(saveProject(d, new Map()).length - base).toBeLessThan(64 * 1024);
});

test('user art used only by a scatter area is embedded', () => {
  const d = createMap({ width: 4, height: 4 });
  d.scatter = [area(d, 'a1', { x: 0, y: 0, w: 8, h: 8 }, { picks: [{ asset: 'user:aaa', more: false }, { asset: 'starter:rock', more: true }] })];
  const assets = new Map([['user:aaa', ua('aaa')], ['user:bbb', ua('bbb')]]);
  const out = loadProject(saveProject(d, assets));
  expect([...out.userAssets.keys()]).toEqual(['user:aaa']);
  expect(out.userAssets.get('user:aaa')).toEqual(assets.get('user:aaa'));
  expect(out.missing).toEqual([]);
  expect(out.doc.scatter).toEqual(d.scatter);
});

test('scatter-only user art missing at save or load is reported like objects', () => {
  const d = createMap({ width: 4, height: 4 });
  d.scatter = [area(d, 'a1', { x: 0, y: 0, w: 8, h: 8 }, { picks: [{ asset: 'user:zzz', more: false }] })];
  expect(loadProject(saveProject(d, new Map())).missing).toEqual(['user:zzz']);
  d.scatter[0].picks = [{ asset: 'user:aaa', more: false }];
  const files = unzipSync(saveProject(d, new Map([['user:aaa', ua('aaa')]])));
  delete files['assets/aaa.png'];
  expect(loadProject(zipSync(files)).missing).toEqual(['user:aaa']);
});

const mkPath = (id: string, extra: Partial<MapPath> = {}): MapPath => ({
  id, points: [{ x: 1, y: 1 }, { x: 3.5, y: 2 }, { x: 2, y: 3 }], style: 'dirt-road', texture: 'starter:dirt', width: 2, edges: 0.5, bank: false, ...extra,
});
const PATHS_DAMAGED = 'The paths in this file are damaged.';

test('paths save and load unchanged', () => {
  const d = createMap({ width: 6, height: 6 });
  d.paths = [mkPath('p1'), mkPath('p2', { style: 'river', texture: 'starter:water', width: 3, edges: 0.5, bank: true })];
  expect(unzipSync(saveProject(d, new Map()))['map.json']).toBeDefined();
  expect(loadProject(saveProject(d, new Map())).doc.paths).toEqual(d.paths);
});

test('a map without paths saves no paths key and loads without one', () => {
  const d = createMap({ width: 3, height: 3 });
  expect('paths' in JSON.parse(strFromU8(unzipSync(saveProject(d, new Map()))['map.json']))).toBe(false);
  expect('paths' in loadProject(saveProject(d, new Map())).doc).toBe(false);
  d.paths = [];
  expect('paths' in JSON.parse(strFromU8(unzipSync(saveProject(d, new Map()))['map.json']))).toBe(false);
  expect('paths' in loadProject(saveProject(d, new Map())).doc).toBe(false);
});

test("a path's imported texture is embedded", () => {
  const d = createMap({ width: 4, height: 4 });
  d.paths = [mkPath('p1', { style: 'custom', texture: 'user:aaa' })];
  const assets = new Map([['user:aaa', ua('aaa')], ['user:bbb', ua('bbb')]]);
  const out = loadProject(saveProject(d, assets));
  expect([...out.userAssets.keys()]).toEqual(['user:aaa']);
  expect(out.userAssets.get('user:aaa')).toEqual(assets.get('user:aaa'));
  expect(out.missing).toEqual([]);
  expect(out.doc.paths).toEqual(d.paths);
});

test("a path's missing texture is reported", () => {
  const d = createMap({ width: 4, height: 4 });
  d.paths = [mkPath('p1', { style: 'custom', texture: 'user:zzz' })];
  const out = loadProject(saveProject(d, new Map()));
  expect(out.missing).toEqual(['user:zzz']);
  expect(out.doc.paths![0].texture).toBe('user:zzz');
  d.paths[0].texture = 'user:aaa';
  const files = unzipSync(saveProject(d, new Map([['user:aaa', ua('aaa')]])));
  delete files['assets/aaa.png'];
  expect(loadProject(zipSync(files)).missing).toEqual(['user:aaa']);
});

test('damaged paths are rejected', () => {
  const d = createMap({ width: 4, height: 4 });
  d.paths = [mkPath('p1'), mkPath('p2')];
  const bad = (edit: (paths: any) => void) => {
    const zip = withMapJson(saveProject(d, new Map()), edit);
    expect(() => loadProject(zip)).toThrow(ProjectFormatError);
    expect(() => loadProject(zip)).toThrow(PATHS_DAMAGED);
  };
  bad((m) => (m.paths = {}));
  bad((m) => (m.paths = 'x'));
  bad((m) => (m.paths[1] = 7));
  bad((m) => (m.paths[1] = null));
  bad((m) => (m.paths[1].id = 'p1'));
  bad((m) => (m.paths[0].id = ''));
  bad((m) => (m.paths[0].id = 3));
  bad((m) => (m.paths[0].points = { length: 3 }));
  bad((m) => (m.paths[0].points = [{ x: 1, y: 1 }]));
  bad((m) => (m.paths[0].points = Array.from({ length: 501 }, (_, i) => ({ x: i / 100, y: 1 }))));
  bad((m) => (m.paths[0].points[1] = null));
  bad((m) => (m.paths[0].points[1] = { x: 'a', y: 1 }));
  bad((m) => (m.paths[0].points[1] = { x: null, y: 1 })); // NaN is saved as null
  bad((m) => (m.paths[0].points[1].y = 1004 + 1));
  bad((m) => (m.paths[0].points[1].x = -1001));
});

test('path point limits are inclusive', () => {
  const d = createMap({ width: 4, height: 4 });
  d.paths = [mkPath('p1', { points: Array.from({ length: 500 }, (_, i) => ({ x: i / 100, y: 1 })) }), mkPath('p2', { points: [{ x: -1000, y: 1004 }, { x: 1004, y: -1000 }] })];
  expect(loadProject(saveProject(d, new Map())).doc.paths).toEqual(d.paths);
});

test('path settings are clamped and an unknown style becomes custom', () => {
  const d = createMap({ width: 4, height: 4 });
  d.paths = [mkPath('p1'), mkPath('p2'), mkPath('p3', { width: 1.1, edges: 0.33 })];
  const out = loadProject(withMapJson(saveProject(d, new Map()), (m) => {
    Object.assign(m.paths[0], { width: 20, edges: -1, style: 'lava', texture: 5 });
    Object.assign(m.paths[1], { width: 0, edges: 7, bank: 'yes' });
  })).doc.paths!;
  expect(out[0]).toMatchObject({ width: 8, edges: 0, style: 'custom', texture: 'starter:dirt' });
  expect(out[1]).toMatchObject({ width: 0.25, edges: 1 });
  expect(typeof out[1].bank).toBe('boolean');
  expect(out[2]).toMatchObject({ width: 1.1, edges: 0.33 });
});

test('points off the map are kept', () => {
  const d = createMap({ width: 4, height: 4 });
  d.paths = [mkPath('p1', { points: [{ x: -50, y: 2 }, { x: 2, y: 2 }] })];
  expect(loadProject(saveProject(d, new Map())).doc.paths).toEqual(d.paths);
});

test('variant round-trips', () => {
  const d = createMap({ width: 3, height: 2 });
  d.objects.push({ ...obj('o1', 'starter:tree'), variant: 2 });
  expect(loadProject(saveProject(d, new Map())).doc.objects[0].variant).toBe(2);
});

test('an invalid variant is dropped on load', () => {
  for (const bad of ['2', -1, 1.5, 99, null]) {
    const d = createMap({ width: 3, height: 2 });
    d.objects.push({ ...obj('o1', 'starter:tree'), variant: bad as unknown as number });
    const out = loadProject(saveProject(d, new Map())).doc.objects[0];
    expect('variant' in out, String(bad)).toBe(false);
  }
});

// --- Layers (version 2) ---

const withMap = (zip: Uint8Array, edit: (m: any, files: Record<string, Uint8Array>) => void): Uint8Array => {
  const files = unzipSync(zip);
  const m = JSON.parse(strFromU8(files['map.json']));
  edit(m, files);
  files['map.json'] = strToU8(JSON.stringify(m));
  return zipSync(files);
};

test('round-trips layers', () => {
  const d = createMap({ width: 3, height: 2 });
  const paint: PaintLayer = { id: 'p2', kind: 'paint', name: 'House floor' };
  const g = ensureGround(d, paint);
  g.slots[2] = 'starter:wood-planks';
  setWeights(d, 2, 3, [0, 0, 200, 0, 0, 0, 0, 0], g);
  d.layers.splice(1, 0, paint);
  d.layers.splice(3, 0, { id: 'secret', kind: 'objects', name: 'Secret loot', hidden: true, locked: true });
  d.objects.push({ ...obj('o1', 'starter:crate'), layer: 'secret' });
  const out = loadProject(saveProject(d, new Map())).doc;
  expect(out.layers.map((l) => [l.id, l.kind, l.name, !!l.hidden, !!l.locked])).toEqual(d.layers.map((l) => [l.id, l.kind, l.name, !!l.hidden, !!l.locked]));
  const og = (out.layers[1] as PaintLayer).ground!;
  expect(og.slots).toEqual(g.slots);
  expect(Array.from(og.weights[0])).toEqual(Array.from(g.weights[0]));
  expect(out.objects[0].layer).toBe('secret');
  expect(out).toEqual(d);
});

test('a v2 map without a Roofs layer gets one on top', () => {
  const d = createMap({ width: 3, height: 2 });
  const zip = withMap(saveProject(d, new Map()), (m) => { m.layers = m.layers.filter((l: any) => l.kind !== 'roofs'); });
  const out = loadProject(zip).doc;
  expect(out.layers.map((l) => l.id)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
  expect(out).toEqual(d);
});

test('two Roofs layers are damaged', () => {
  const zip = withMap(saveProject(createMap({ width: 3, height: 2 }), new Map()), (m) => { m.layers.push({ id: 'roofs-2', kind: 'roofs', name: 'More roofs' }); });
  expect(() => loadProject(zip)).toThrow('The layers in this file are damaged.');
});

test('an upper paint layer that was never used saves no weights', () => {
  const d = createMap({ width: 2, height: 2 });
  d.layers.splice(1, 0, { id: 'p2', kind: 'paint', name: 'Paint layer 2' });
  const files = unzipSync(saveProject(d, new Map()));
  expect(Object.keys(files).filter((f) => f.startsWith('ground/layer-'))).toEqual([]);
  expect((loadProject(saveProject(d, new Map())).doc.layers[1] as PaintLayer).ground).toBeUndefined();
});

test('converts a version-1 file', () => {
  const bytes = new Uint8Array(readFileSync(join(__dirname, '../../fixtures/v1-map.battlemap')));
  const files = unzipSync(bytes);
  expect(JSON.parse(strFromU8(files['map.json'])).version).toBe(1);
  const { doc } = loadProject(bytes);
  expect(doc.version).toBe(2);
  expect(doc.layers.map((l) => l.id)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
  expect(doc.layers.map((l) => l.name)).toEqual(['Base ground', 'Objects', 'Lights', 'Walls', 'Roofs']);
  expect(Array.from(baseGround(doc).weights[0])).toEqual(Array.from(files['ground/weights-0.bin']));
  expect(Array.from(baseGround(doc).weights[1])).toEqual(Array.from(files['ground/weights-1.bin']));
  expect(doc.objects.length).toBeGreaterThan(0);
  expect([...doc.objects, ...(doc.scatter ?? []), ...(doc.paths ?? [])].every((i) => i.layer === 'objects')).toBe(true);
});

test('saving a converted map writes version 2', () => {
  const { doc } = loadProject(new Uint8Array(readFileSync(join(__dirname, '../../fixtures/v1-map.battlemap'))));
  const m = JSON.parse(strFromU8(unzipSync(saveProject(doc, new Map()))['map.json']));
  expect(m.version).toBe(2);
  expect(m.ground).toBeUndefined();
  expect(m.layers).toHaveLength(5);
});

test('refuses a newer format', () => {
  const zip = withMap(saveProject(createMap({ width: 1, height: 1 }), new Map()), (m) => (m.version = 3));
  expect(() => loadProject(zip)).toThrow(/made by a newer version/);
});

test('rejects damaged layer lists', () => {
  const good = () => saveProject(createMap({ width: 2, height: 2 }), new Map());
  const cases: [string, (m: any, files: Record<string, Uint8Array>) => void][] = [
    ['bottom layer not paint', (m) => m.layers.reverse()],
    ['base without ground', (m) => delete m.layers[0].ground],
    ['two walls layers', (m) => m.layers.push({ id: 'w2', kind: 'walls', name: 'More walls' })],
    ['no lights layer', (m) => (m.layers = m.layers.filter((l: any) => l.kind !== 'lights'))],
    ['nine paint layers', (m) => m.layers.splice(1, 0, ...Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, kind: 'paint', name: `P${i}` })))],
    ['duplicate ids', (m) => (m.layers[1].id = 'base')],
    ['unknown kind', (m) => (m.layers[1].kind = 'tokens')],
    ['not a list', (m) => (m.layers = {})],
    ['blank name', (m) => (m.layers[1].name = 42)],
  ];
  for (const [what, edit] of cases) {
    expect(() => loadProject(withMap(good(), edit)), what).toThrow('The layers in this file are damaged.');
  }
  const d = createMap({ width: 2, height: 2 });
  const p: PaintLayer = { id: 'p2', kind: 'paint', name: 'P' };
  ensureGround(d, p);
  d.layers.splice(1, 0, p);
  const short = withMap(saveProject(d, new Map()), (_m, files) => (files['ground/layer-1-weights-0.bin'] = new Uint8Array(3)));
  expect(() => loadProject(short)).toThrow('The ground painting in this file is damaged.');
});

test('puts items with an unknown layer on the bottom object layer', () => {
  const d = createMap({ width: 2, height: 2 });
  d.layers.splice(2, 0, { id: 'upper', kind: 'objects', name: 'Upper' });
  d.objects.push({ ...obj('o1', 'starter:crate'), layer: 'nope' }, { ...obj('o2', 'starter:crate'), layer: 'upper' });
  d.paths = [{ id: 'p', layer: 'walls', points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], style: 'trail', texture: 'starter:dirt', width: 1, edges: 0.5, bank: false }];
  const out = loadProject(saveProject(d, new Map())).doc;
  expect(out.objects.map((o) => o.layer)).toEqual(['objects', 'upper']);
  expect(out.paths![0].layer).toBe('objects');
});

test('a file with items and no object layer gets an Objects layer above the top paint layer', () => {
  const d = createMap({ width: 2, height: 2 });
  d.layers.splice(1, 0, { id: 'p2', kind: 'paint', name: 'P' });
  d.objects.push(obj('o1', 'starter:crate'));
  const zip = withMap(saveProject(d, new Map()), (m) => (m.layers = m.layers.filter((l: any) => l.kind !== 'objects')));
  const out = loadProject(zip).doc;
  expect(out.layers.map((l) => l.kind)).toEqual(['paint', 'paint', 'objects', 'lights', 'walls', 'roofs']);
  expect(out.layers[2].name).toBe('Objects');
  expect(itemLayer(out, out.objects[0])?.id).toBe(out.layers[2].id);
});

test('collects user assets from every paint layer', () => {
  const d = createMap({ width: 1, height: 1 });
  const p: PaintLayer = { id: 'p2', kind: 'paint', name: 'P' };
  ensureGround(d, p).slots[0] = 'user:ddd';
  d.layers.splice(1, 0, p);
  expect(carriedArt(d)).toEqual(['user:ddd']);
});

function caveMap(fill = false) {
  const d = createMap({ width: 6, height: 5 });
  const mask = emptyMask(d);
  stampCave(d, mask, { x: 1, y: 1 }, { x: 5, y: 4 }, 2, 1);
  d.cave = { mask, ...(fill ? { fill: true as const } : {}) };
  return d;
}

test.each([false, true])('a cave is saved and comes back the same (rock fill: %s)', (fill) => {
  const d = caveMap(fill);
  expect(loadProject(saveProject(d, new Map())).doc).toEqual(d);
});

test('the cave is kept inside map.json, which 0.2.x carries through a save', () => {
  const d = caveMap(true), files = unzipSync(saveProject(d, new Map()));
  expect(Object.keys(files).filter((f) => f.includes('cave'))).toEqual([]);
  expect(JSON.parse(strFromU8(files['map.json'])).cave).toEqual({ cells: packCells(d.cave!.mask), fill: true });
  const none = unzipSync(saveProject(createMap({ width: 6, height: 5 }), new Map()));
  expect('cave' in JSON.parse(strFromU8(none['map.json']))).toBe(false);
});

test.each([[{ cells: 'AAAA' }], [{ cells: 5 }], [{}], ['x'], [null]])('a damaged cave is refused: %j', (cave) => {
  const files = unzipSync(saveProject(caveMap(), new Map()));
  files['map.json'] = strToU8(JSON.stringify({ ...JSON.parse(strFromU8(files['map.json'])), cave }));
  expect(() => loadProject(zipSync(files))).toThrow(new ProjectFormatError('The cave in this file is damaged.'));
});

test('where the first corner lies is kept, and left out while it is at 0, 0', () => {
  const d = createMap({ width: 3, height: 2 });
  const json = () => JSON.parse(strFromU8(unzipSync(saveProject(d, new Map()))['map.json']));
  expect('origin' in json()).toBe(false);
  putOrigin(d, { x: 3, y: -2 });
  expect(json().origin).toEqual({ x: 3, y: -2 });
  expect(loadProject(saveProject(d, new Map())).doc).toEqual(d);
  putOrigin(d, { x: 0, y: 0 });
  expect('origin' in json()).toBe(false);
});

test.each([[{ x: 1.5, y: 0 }], [{ x: 'a' }], [null], [{ x: 1e9, y: 0 }], [{ x: 0, y: 0 }], [{ x: 0, y: -10001 }], ['left'], [[3, 2]]])('a first corner of %j opens as none', (origin) => {
  const files = unzipSync(saveProject(createMap({ width: 1, height: 1 }), new Map()));
  files['map.json'] = strToU8(JSON.stringify({ ...JSON.parse(strFromU8(files['map.json'])), origin }));
  expect('origin' in loadProject(zipSync(files)).doc).toBe(false);
});

// --- Damaged walls, objects, lights and ground ---

describe('what a map can not do without', () => {
  const full = () => {
    const d = createMap({ width: 3, height: 2 });
    d.objects.push(obj('o1', 'starter:crate'));
    d.walls.push({ id: 'w', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], kinds: ['wall'] });
    d.lights.push({ id: 'l', pos: { x: 1, y: 1 }, radius: 4, color: '#ffffff', intensity: 1 });
    return saveProject(d, new Map());
  };
  const line = (n: number) => Array.from({ length: n }, (_, x) => ({ x, y: 1 }));
  const kindsRead = (points: number, kinds: unknown) => loadProject(withMap(full(), (m) => { m.walls = [{ id: 'w', points: line(points), kinds }]; })).doc.walls[0].kinds;

  test.each<[string, number, unknown, string[]]>([
    ['a door in the middle that Undo left behind', 2, ['wall', 'door', 'wall'], ['wall']],
    ['a door at the start', 2, ['door', 'wall'], ['wall']],
    ['a door at the end', 2, ['wall', 'door'], ['wall']],
    ['a door in the first part of a longer wall', 4, ['wall', 'door', 'wall', 'wall', 'wall'], ['wall', 'wall', 'wall']],
    ['a window left behind in what was a door all along', 2, ['door', 'window', 'door'], ['door']],
    ['too few', 4, ['door'], ['door', 'wall', 'wall']],
    ['none', 3, undefined, ['wall', 'wall']],
    ['no list', 3, 'door', ['wall', 'wall']],
    ['unknown ones', 5, ['gate', null, 'opening', 'window'], ['wall', 'wall', 'opening', 'window']],
  ])('kinds that do not fit the points are put right: %s', (_what, points, kinds, read) => {
    expect(kindsRead(points, kinds)).toEqual(read);
  });

  test('a secret door is kept, and a kind this version does not know is wall', () => {
    expect(kindsRead(4, ['wall', 'secret', 'portcullis'])).toEqual(['wall', 'secret', 'wall']);
  });

  test.each<[string, (m: any) => void]>([
    ...(['walls', 'objects', 'lights'] as const).flatMap((k): [string, (m: any) => void][] => [
      [`no ${k}`, (m) => { delete m[k]; }], [`${k} that are no list`, (m) => { m[k] = {}; }], [`null in ${k}`, (m) => { m[k].push(null); }], [`a number in ${k}`, (m) => { m[k].push(5); }],
    ]),
    ['a wall without points', (m) => { delete m.walls[0].points; }],
    ['a wall with one point', (m) => { m.walls[0].points.pop(); }],
    ['a wall with null for a point', (m) => { m.walls[0].points[1] = null; }],
    ['a wall point without y', (m) => { delete m.walls[0].points[1].y; }],
    ['a wall point that is text', (m) => { m.walls[0].points[1].x = '1'; }],
    ['an object without a place', (m) => { delete m.objects[0].pos; }],
    ['an object with half a place', (m) => { m.objects[0].pos.x = null; }],
    ['an object without a picture', (m) => { delete m.objects[0].asset; }],
    ['a light without a place', (m) => { m.lights[0].pos = null; }],
    ['a ground without its list of textures', (m) => { delete m.layers[0].ground.slots; }],
    ['a number for a texture', (m) => { m.layers[0].ground.slots[1] = 5; }],
    ['a ground whose textures are no list', (m) => { m.layers[0].ground.slots = 'starter:grass'; }],
  ])('damaged: %s', (_what, edit) => {
    const read = () => loadProject(withMap(full(), edit));
    expect(read).toThrow(ProjectFormatError);
    expect(read).toThrow('The map data in this file is damaged.');
  });

  test.each<[string, (m: any) => void, object]>([
    ['no radius', (m) => { delete m.lights[0].radius; }, { radius: 6 }],
    ['text for a radius', (m) => { m.lights[0].radius = 'far'; }, { radius: 6 }],
    ['no intensity', (m) => { m.lights[0].intensity = null; }, { intensity: 0.8 }],
    ['no colour', (m) => { delete m.lights[0].color; }, { color: '#ffd9a0' }],
    ['null for a colour', (m) => { m.lights[0].color = null; }, { color: '#ffd9a0' }],
    ['a colour that is none', (m) => { m.lights[0].color = 'zzz'; }, { color: '#ffd9a0' }],
    ['a list for a colour', (m) => { m.lights[0].color = []; }, { color: '#ffd9a0' }],
    ['a number for a colour, as it was drawn', (m) => { m.lights[0].color = 0x3366ff; }, { color: '#3366ff' }],
    ['a colour written another way, which draws', (m) => { m.lights[0].color = '#33669980'; }, { color: '#33669980' }],
  ])('a light gets what a new one has: %s', (_what, edit, put) => {
    expect(loadProject(withMap(full(), edit)).doc.lights).toEqual([{ id: 'l', pos: { x: 1, y: 1 }, radius: 4, color: '#ffffff', intensity: 1, ...put }]);
  });

  test('a number too large to be one is put right too', () => {
    const files = unzipSync(full());
    files['map.json'] = strToU8(strFromU8(files['map.json']).replace('"radius":4', '"radius":1e999'));
    expect(loadProject(zipSync(files)).doc.lights[0].radius).toBe(6);
  });

  test.each<[string, (m: any) => void]>([
    ['no scale', (m) => { delete m.objects[0].scale; }], ['a wild rotation', (m) => { m.objects[0].rotation = 'left'; }], ['no height in the pile', (m) => { m.objects[0].z = null; }],
  ])('an object gets what a new one has: %s', (_what, edit) => {
    expect(loadProject(withMap(full(), edit)).doc.objects).toEqual([{ ...obj('o1', 'starter:crate') }]);
  });

  test('walls, objects and lights without an id get one each, and a map without a name gets one', () => {
    const { doc } = loadProject(withMap(full(), (m) => {
      for (const k of ['walls', 'objects', 'lights']) { m[k].push({ ...m[k][0], id: null }); delete m[k][0].id; }
      m.name = null;
    }));
    const ids = [...doc.walls, ...doc.objects, ...doc.lights].map((x) => x.id);
    expect(ids.every((id) => typeof id === 'string' && id)).toBe(true);
    expect(new Set(ids).size).toBe(6);
    expect(doc.name).toBe('Untitled map');
    const project = saveProjectArchive({ name: 'P', maps: [{ id: 'aaaaaaaa', name: doc.name, doc }] }, new Map());
    expect(loadProjectArchive(project).maps[0].doc).toEqual(doc);
  });

  test('a wall style of a newer version stays in the file', () => {
    const read = loadProject(withMap(full(), (m) => { Object.assign(m.walls[0], { style: 'brick', thickness: 'huge' }); })).doc;
    expect(loadProject(saveProject(read, new Map())).doc.walls[0]).toMatchObject({ style: 'brick', thickness: 'huge' });
  });

  test('version 1 maps are checked too', () => {
    const v1 = new Uint8Array(readFileSync(join(__dirname, '../../fixtures/v1-map.battlemap')));
    for (const k of ['walls', 'objects', 'lights']) expect(() => loadProject(withMap(v1, (m) => { m[k] = null; })), k).toThrow('The map data in this file is damaged.');
    expect(() => loadProject(withMap(v1, (m) => { delete m.ground.slots; }))).toThrow('The map data in this file is damaged.');
  });

  test('in a project, only the damaged map can not be read, and it is kept as it is', () => {
    const bad = unzipSync(withMap(full(), (m) => { m.walls[0].points = []; }));
    delete bad['assets/index.json'];
    const p = loadProjectArchive(saveProjectArchive({ name: 'P', maps: [{ id: 'aaaaaaaa', name: 'Good', doc: createMap({ name: 'Good', width: 2, height: 2 }) }, { id: 'bbbbbbbb', name: 'Bad', doc: null, raw: bad }] }, new Map()));
    expect(p.maps[0].doc?.name).toBe('Good');
    expect(p.maps[1]).toMatchObject({ name: 'Bad', doc: null, problem: 'The map data in this file is damaged.' });
    expect(p.maps[1].raw!['map.json']).toEqual(bad['map.json']);
  });
});

test('a pack piece keeps its version, though the pack may not be known yet; what is no version goes', () => {
  const variantOf = (variant: unknown) => {
    const d = createMap({ width: 1, height: 1 });
    d.objects.push({ ...obj('o1', 'pack:test:unknown'), variant: variant as number });
    return loadProject(saveProject(d, new Map())).doc.objects[0].variant;
  };
  expect([2, 0, -1, 1.5, 'x'].map(variantOf)).toEqual([2, 0, undefined, undefined, undefined]);
});

describe('pictures of art packs', () => {
  const webp = (n: number) => new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80, n]);
  const tree = { meta: piece('tree', { words: ['oak'] }), bytes: webp(1), more: [webp(2), webp(3)] };
  const lawn = { meta: piece('lawn', { category: 'ground' }), bytes: webp(4) };
  const mud = { meta: piece('mud', { category: 'ground' }), bytes: webp(5) };
  const art = new Map([tree, lawn, mud].map((a) => [a.meta.id, a]));
  const used = () => {
    const d = createMap({ width: 4, height: 4 });
    d.objects.push(obj('o1', 'pack:test:tree'));
    baseGround(d).slots[1] = 'pack:test:lawn';
    d.paths = [{ id: 'p', points: [{ x: 0, y: 0 }, { x: 2, y: 2 }], style: 'custom', texture: 'pack:test:mud', width: 1, edges: 0.5, bank: false }];
    return d;
  };

  test('go along with every version', () => {
    const zip = saveProject(used(), art), out = loadProject(zip);
    expect(out.userAssets).toEqual(art);
    expect(out.missing).toEqual([]);
    // As version 0.9.0 looks for them: it takes the first version.
    expect(Object.keys(unzipSync(zip)).filter((f) => f.endsWith('.webp')).sort()).toEqual(['assets/test:lawn.webp', 'assets/test:mud.webp', 'assets/test:tree.2.webp', 'assets/test:tree.3.webp', 'assets/test:tree.webp']);
    const project = loadProjectArchive(saveProjectArchive({ name: 'P', maps: [{ id: 'aaaaaaaa', name: 'A', doc: used() }] }, art));
    expect(project.userAssets).toEqual(art);
  });

  test('that are not there are missing, and versions count up to the first gap', () => {
    expect(loadProject(saveProject(used(), new Map())).missing).toEqual(['pack:test:lawn', 'pack:test:tree', 'pack:test:mud']);
    const files = unzipSync(saveProject(used(), art));
    delete files['assets/test:tree.2.webp'];
    expect(loadProject(zipSync(files)).userAssets.get('pack:test:tree')).toEqual({ meta: tree.meta, bytes: webp(1) });
    delete files['assets/test:tree.webp'];
    const out = loadProject(zipSync(files));
    expect([out.missing, out.names.get('pack:test:tree')]).toEqual([['pack:test:tree'], 'tree']);
  });

  test('rules that make no sense are left out', () => {
    const ok = { flat: true, under: true, words: ['a', 'b'], outline: [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]] };
    expect(cleanRules(ok)).toEqual(ok);
    const bad = [
      { flat: 'yes', under: 1 }, null, 'x', { words: 'a' }, { words: [1, {}, ''] }, { outline: 'x' }, { outline: [] }, { outline: [[{ x: 'a' }]] },
      { outline: [[{ x: 0, y: 0 }, { x: 1, y: 0 }]] }, { outline: [[{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: Infinity, y: 1 }]] }, { outline: Array(9).fill(ok.outline[0]) },
      { outline: [Array(65).fill({ x: 0, y: 0 })] },
    ];
    for (const raw of bad) expect(cleanRules(raw), JSON.stringify(raw)?.slice(0, 80)).toEqual({});
    expect(cleanRules({ words: Array(10_000).fill('w'.repeat(100)) }).words).toEqual(Array(40).fill('w'.repeat(40)));
    const files = unzipSync(saveProject(used(), art));
    files['assets/index.json'] = strToU8(JSON.stringify([{ ...tree.meta, words: ['oak', 7], flat: 'yes', extra: 1 }]));
    expect(loadProject(zipSync(files)).userAssets.get('pack:test:tree')!.meta).toEqual(tree.meta);
  });

  test('a list of pictures that is none is a damaged file', () => {
    const files = unzipSync(saveProject(used(), art));
    for (const bad of ['{"a":1}', '5', 'null', '[null]', '[{"name":"x"}]', '[{"id":7}]']) {
      expect(() => loadProject(zipSync({ ...files, 'assets/index.json': strToU8(bad) })), bad).toThrow(ProjectFormatError);
    }
  });

  test('thousands of pictures, or of versions of one, are read in a moment', () => {
    const files = unzipSync(saveProject(used(), art)), n = 8000, all = Array.from({ length: n }, (_, i) => i);
    const metas = all.map((i) => ({ ...tree.meta, id: `pack:test:p${i}` })), one = new Uint8Array([1]);
    const pictures = all.flatMap((i) => [[`assets/test:p${i}.webp`, one], [`assets/test:tree.${i + 2}.webp`, one]]);
    const file = zipSync({ ...files, ...Object.fromEntries(pictures), 'assets/index.json': strToU8(JSON.stringify([...metas, ...all.map(() => tree.meta)])) });
    const from = performance.now(), { userAssets } = loadProject(file);
    expect(performance.now() - from).toBeLessThan(3000);
    expect([userAssets.size, userAssets.get('pack:test:tree')!.more!.length]).toEqual([n + 1, n]);
  });
});

describe('layers only the GM sees', () => {
  const made = (more: object) => { const d = createMap({ width: 4, height: 4 }); Object.assign(itemLayer(d, {})!, more); return d; };
  const written = (zip: Uint8Array) => JSON.parse(strFromU8(unzipSync(zip)['map.json'])).layers[1];
  test.each([
    [{ gm: true }, { hidden: true, gm: 'shown' }],
    [{ gm: true, hidden: true, locked: true }, { hidden: true, gm: 'hidden', locked: true }],
    [{ hidden: true }, { hidden: true }],
  ])('%o is kept, and hidden for older versions', (more, file) => {
    const d = made(more), zip = saveProject(d, new Map());
    expect(written(zip)).toEqual({ id: 'objects', kind: 'objects', name: 'Objects', ...file });
    expect(loadProject(zip).doc.layers[1]).toEqual({ id: 'objects', kind: 'objects', name: 'Objects', ...more });
    expect(d.layers[1]).toEqual({ id: 'objects', kind: 'objects', name: 'Objects', ...more });
  });
  test('the mark means nothing on another layer or with another value', () => {
    const read = (at: number, gm: unknown) => loadProject(withMap(saveProject(made({}), new Map()), (m) => { m.layers[at].gm = gm; })).doc.layers[at];
    for (const at of [0, 2, 3, 4]) expect(read(at, 'shown'), String(at)).not.toHaveProperty('gm');
    for (const gm of [true, 'yes', 1, null]) expect(read(1, gm)).not.toHaveProperty('gm');
  });
  test('things without a layer are put on the bottom one when that is secret', () => {
    const d = made({ gm: true });
    d.objects.push(obj('trap', 'starter:spiked-pit'));
    expect(loadProject(saveProject(d, new Map())).doc.objects[0].layer).toBe('objects');
  });
});

describe('names and notes', () => {
  test('open in the oldest Mac the app runs on, and with letters that are no word', () => {
    const { hasOwn } = Object, d = createMap({});
    let letters: unknown;
    // Before any `expect`, which needs it itself.
    Object.assign(Object, { hasOwn: undefined });
    try {
      d.names = { items: [{ id: 'a', pos: { x: 1, y: 1 }, text: 'Inn', letters: 'carved', size: 1, color: '#123456', rotation: 0 }, { id: 'b', pos: { x: 1, y: 1 }, text: 'Mill', letters: { toString: 1 } as never, size: 1, color: '#123456', rotation: 0 }] };
      letters = loadProject(saveProject(d, new Map())).doc.names!.items.map((n) => n.letters);
    } finally {
      Object.assign(Object, { hasOwn });
    }
    expect(letters).toEqual(['carved', 'storybook']);
  });

  const inn = { id: 'a', pos: { x: 1, y: 2 }, text: "The Miller's\nRest", letters: 'carved' as const, size: 1.5, color: '#8d2b1f', rotation: 30 };
  const hall = { id: 'n', pos: { x: 2, y: 1 }, number: 4, title: 'Hall', text: 'Two guards.\n\nA chest.' };
  const map = () => createMap({ width: 4, height: 4 });
  /** The map read from a file whose map.json has these beside its own parts. */
  const read = (more: object) => {
    const files = unzipSync(saveProject(map(), new Map()));
    files['map.json'] = strToU8(JSON.stringify({ ...JSON.parse(strFromU8(files['map.json'])), ...more }));
    return loadProject(zipSync(files)).doc;
  };

  test('come back as they were, hidden and locked too', () => {
    const d = map();
    d.names = { items: [inn], hidden: true };
    d.notes = { items: [hall], locked: true };
    expect(loadProject(saveProject(d, new Map())).doc).toEqual(d);
  });

  test('a map without them says nothing of them', () => {
    const json = JSON.parse(strFromU8(unzipSync(saveProject(map(), new Map()))['map.json']));
    expect(json).not.toHaveProperty('names');
    expect(json).not.toHaveProperty('notes');
    expect(read({})).toEqual(map());
  });

  test('damaged ones are left out and never stop the map from opening', () => {
    for (const bad of [null, 5, 'x', [], {}, { items: 3 }, { items: [null, 7, {}, { ...inn, pos: { x: 'a', y: 1 } }, { ...inn, text: '  \n ' }, { ...inn, text: 9 }] }]) {
      expect('names' in read({ names: bad }), JSON.stringify(bad)).toBe(false);
    }
    for (const bad of [null, 5, { items: [null, { number: 3 }, { pos: null }] }]) expect('notes' in read({ notes: bad })).toBe(false);
  });

  test('what a name lacks is put right', () => {
    const [a, b] = read({ names: { items: [{ id: 'a', pos: { x: 1, y: 1 }, text: 'x'.repeat(200), letters: 'runes', size: 90, color: 'nonsense', rotation: null }, { ...inn, size: 0, color: 'red' }] } }).names!.items;
    expect(a).toEqual({ id: 'a', pos: { x: 1, y: 1 }, text: 'x'.repeat(120), letters: 'storybook', size: 6, color: '#f7ecd2', rotation: 0 });
    expect(b).toMatchObject({ size: 0.3, color: '#ff0000' });
    expect(b.id).not.toBe('a');
  });

  test('no number and no id is there twice', () => {
    const items = [{ ...hall, number: 4 }, { ...hall, number: 4, title: 5 }, { ...hall, id: 'walls-1', number: 2.5 }, { ...hall, id: 7, number: undefined, text: 'y'.repeat(5000) }];
    const d = read({ walls: [{ id: 'walls-1', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], kinds: ['wall'] }], notes: { items } }), notes = d.notes!.items;
    expect(notes.map((n) => n.number)).toEqual([4, 5, 6, 7]);
    expect(new Set([...notes.map((n) => n.id), 'walls-1']).size).toBe(5);
    expect(notes[0].id).toBe('n');
    expect(notes[1].title).toBe('');
    expect(notes[3].text).toHaveLength(4000);
  });

  test('one that lies beside the map stays, as a title keeps to one line', () => {
    const d = read({ notes: { items: [{ ...hall, pos: { x: -3, y: 90 }, title: 'One\r\ntwo' }] } });
    expect(d.notes!.items[0]).toMatchObject({ pos: { x: -3, y: 90 }, title: 'One two' });
  });
});

describe('floors', () => {
  test('a floor is kept in the map\'s own part, a damaged one is left out', () => {
    const doc = createMap({});
    doc.floor = { building: 'inn', level: 1, open: true };
    expect(readMapEntries(mapEntries(doc)).floor).toEqual({ building: 'inn', level: 1, open: true });
    for (const bad of [{ building: 'inn', level: 'x' }, null, 4]) {
      const entries = mapEntries(doc), raw = JSON.parse(strFromU8(entries['map.json']));
      entries['map.json'] = strToU8(JSON.stringify({ ...raw, floor: bad }));
      const back = readMapEntries(entries);
      expect('floor' in back).toBe(false);
      expect(back.width).toBe(doc.width);
    }
  });

  test('a map from a .battlemap file is never a floor', () => {
    const doc = createMap({});
    doc.floor = { building: 'inn', level: 1, open: true };
    const file = saveProject(doc, new Map());
    expect('floor' in loadProject(file).doc).toBe(false);
    expect('floor' in archiveFromBattlemap(file).maps[0].doc!).toBe(false);
  });

  test('a map without floors is written as before', () => {
    // Recorded with 0.12.0.
    const h = createHash('sha256');
    for (const [name, bytes] of Object.entries(mapEntries(templateById('millbrook')!.build())).sort(([a], [b]) => (a < b ? -1 : 1))) h.update(name).update(bytes);
    expect(h.digest('hex')).toBe('415e9120183187c6d5ca74885e4cd05f753ace8d42a3e0ab3f965234d4b8e7eb');
  });
});
