import { describe, expect, test } from 'vitest';
import { describeArt } from '../../../src/assets/artRules';
import { piece } from '../assets/packPiece';
import { liftArea } from '../../../src/model/areas';
import { clipIds, clipOfMap, copyItems, duplicateItems, needsObjectLayer, pasteAt, pasteBy, turnClip, withoutArt, type Clip, type Paste } from '../../../src/model/clipboard';
import { deleteItems } from '../../../src/model/deleteItems';
import { History } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import { putPoint } from '../../../src/model/placement';
import { roofGroups } from '../../../src/model/roofs';
import { CELLS_PER_SQUARE, emptyMask } from '../../../src/model/scatterMask';
import { PRESETS } from '../../../src/model/scatterPresets';
import type { MapDoc, Vec2 } from '../../../src/model/types';
import { versionOf } from '../../../src/model/variants';
import { loadProject, saveProject } from '../../../src/project/projectFile';
import { MapBuilder } from '../../../src/templates/builder';
import { crate, light, name, note, path, wall, snapshot } from './items';
import { props, starterLibrary, wood } from './woods';

let n = 0;
const nextId = () => `new-${n++}`;
const map = (width = 24, height = 24): MapDoc => createMap({ width, height });
const clipOf = (doc: MapDoc, ids: string[]): Clip => copyItems(doc, ids).clip!;
const allIds = (d: MapDoc) => [...d.objects, ...d.walls, ...(d.paths ?? []), ...d.lights].map((x) => x.id);
const layerId = (d: MapDoc) => d.layers.find((l) => l.kind === 'objects')!.id;
/** Runs a paste that must work; returns the new ids. */
function run(doc: MapDoc, p: Paste, h = new History(doc)): string[] {
  if ('notice' in p) throw new Error(p.notice);
  h.apply(p.command);
  return p.ids;
}
const paste = (doc: MapDoc, clip: Clip, at: Vec2, to: { objects?: string; gm?: string } = {}) => pasteAt(doc, clip, at, { objects: layerId(doc), paint: 'base', ...to }, nextId);
const notice = (p: Paste) => ('notice' in p ? p.notice : null);

/** A table, two chairs set close to it, a wall with a door, a path and a light. */
function furnished(): MapDoc {
  const doc = map();
  doc.objects.push(
    crate('table', 4, 4, { asset: 'starter:table', rotation: 90, scale: 1.2, z: 5 }),
    crate('chair-1', 3.3, 4.1, { asset: 'starter:chair', flipX: true, z: 9 }),
    crate('chair-2', 4.7, 3.9, { asset: 'starter:chair', variant: 0, z: 7 }),
  );
  doc.walls.push({ ...wall('w', [2, 6], [4, 6], [5, 6], [7, 6]), kinds: ['wall', 'door', 'window'], room: true, style: 'wood', thickness: 'thick' });
  doc.paths = [{ ...path('p', [2, 7], [7, 7]), width: 1.5 }];
  doc.lights.push(light('l', 5, 5, { radius: 7, color: '#123456', intensity: 0.4 }));
  return doc;
}

describe('copying', () => {
  test('a copy keeps the picture its original shows, chosen by hand or not', () => {
    const doc = map(), look = (o: MapDoc['objects'][number]) => versionOf(o.asset, o.id, o.variant);
    for (let i = 0; i < 12; i++) doc.objects.push(crate(`tree-${i}`, 2 + i, 4, { asset: 'starter:tree', z: i }));
    doc.objects[3].variant = 1;
    const looks = doc.objects.map(look);
    expect(new Set(looks).size).toBeGreaterThan(1);
    const clip = clipOf(doc, allIds(doc));
    run(doc, paste(doc, clip, { x: 12, y: 12 }));
    run(doc, duplicateItems(doc, clip, nextId));
    expect(doc.objects.slice(12, 24).map(look)).toEqual(looks);
    expect(doc.objects.slice(24).map(look)).toEqual(looks);
  });

  test('a copy is independent of the original and of other copies', () => {
    const doc = furnished();
    const before = structuredClone(doc.objects), clip = clipOf(doc, allIds(doc));
    doc.objects[0].pos.x += 3; doc.walls[0].points[0].x += 1; doc.walls[0].kinds[0] = 'opening'; doc.paths![0].points[0].y = 0; doc.lights.length = 0;
    const a = run(doc, paste(doc, clip, { x: 12, y: 12 })), b = run(doc, paste(doc, clip, { x: 12, y: 12 }));
    expect(new Set([...a, ...b, ...allIds(furnished())]).size).toBe(a.length + b.length + 6);
    const pasted = doc.objects.slice(3, 6), d = { x: pasted[0].pos.x - before[0].pos.x, y: pasted[0].pos.y - before[0].pos.y };
    pasted.forEach((o, i) => {
      expect(o.pos.x - before[i].pos.x).toBeCloseTo(d.x);
      expect(o.pos.y - before[i].pos.y).toBeCloseTo(d.y);
    });
    expect(doc.walls[1].kinds).toEqual(['wall', 'door', 'window']);
    expect(doc.lights).toHaveLength(2);
    // Changing one pasted copy leaves the next one alone.
    doc.walls[1].points[0].x = 0; doc.objects[3].pos.x = 0;
    const c = run(doc, paste(doc, clip, { x: 12, y: 12 }));
    expect(doc.objects.find((o) => o.id === c[0])!.pos).toEqual(doc.objects[6].pos);
  });

  test('every setting comes along; a room wall becomes an ordinary one', () => {
    const doc = furnished(), src = furnished();
    run(doc, paste(doc, clipOf(doc, allIds(doc)), { x: 12, y: 12 }));
    const strip = <T extends object>(o: T, ...keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
    doc.objects.slice(3).forEach((o, i) => expect(strip(o, 'id', 'pos', 'z', 'layer')).toEqual(strip(src.objects[i], 'id', 'pos', 'z', 'layer')));
    expect(strip(doc.walls[1], 'id', 'points')).toEqual(strip(src.walls[0], 'id', 'points', 'room'));
    expect(strip(doc.paths![1], 'id', 'points', 'layer')).toEqual(strip(src.paths![0], 'id', 'points', 'layer'));
    expect(strip(doc.lights[1], 'id', 'pos')).toEqual(strip(src.lights[0], 'id', 'pos'));
    expect(doc.walls[0].room).toBe(true);
  });

  test('copies go on top, in the order they had', () => {
    const doc = furnished();
    doc.objects.push(crate('top', 20, 20, { z: 40 }));
    const ids = run(doc, paste(doc, clipOf(doc, ['table', 'chair-1', 'chair-2']), { x: 12, y: 12 }));
    expect(doc.objects.filter((o) => ids.includes(o.id)).map((o) => o.z)).toEqual([41, 43, 42]);
  });

  test('roofs and things on closed layers are left out', () => {
    const doc = new MapBuilder('R', 20, 16, 'grass').room(2, 2, 4, 4, { roof: 'slate' }).obj('table', 3, 3).light(3, 3, 4).doc;
    const mask = emptyMask(doc); mask.fill(1, 0, CELLS_PER_SQUARE);
    doc.scatter = [{ id: 'area', preset: 'forest', picks: PRESETS.forest, density: 1, sizeMin: 1, sizeMax: 1, seed: 1, mask }];
    const o = doc.objects[0].id, l = doc.lights[0].id, roof = roofGroups(doc)[0].id;
    expect(copyItems(doc, [o]).leftOut).toBe(false);
    const mixed = copyItems(doc, [o, 'area', roof, 'gone']);
    expect(mixed.leftOut).toBe(true);
    expect(clipIds(mixed.clip!)).toEqual([o, 'area']);
    expect(copyItems(doc, [roof])).toEqual({ clip: null, leftOut: true });
    expect(copyItems(doc, ['area'])).toMatchObject({ clip: { areas: [{ id: 'area' }] }, leftOut: false });
    expect(copyItems(doc, [])).toEqual({ clip: null, leftOut: false });
    doc.layers.find((x) => x.kind === 'lights')!.locked = true;
    expect(clipIds(copyItems(doc, [o, l]).clip!)).toEqual([o]);
    doc.layers.find((x) => x.kind === 'objects')!.locked = true;
    expect(copyItems(doc, [o, 'area']).clip).toBeNull();
  });
});

describe('where a paste lands', () => {
  test('the middle goes under the pointer, by half squares, or whole ones with walls', () => {
    const doc = furnished();
    // The objects' middle is (4, 4).
    run(doc, paste(doc, clipOf(doc, ['table', 'chair-1', 'chair-2']), { x: 10.7, y: 12.2 }));
    expect(doc.objects[3].pos).toEqual({ x: 10.5, y: 12 });
    expect(doc.objects[4].pos).toEqual({ x: 9.8, y: 12.1 });
    // The wall's middle is (4.5, 6).
    run(doc, paste(doc, clipOf(doc, ['w']), { x: 10.7, y: 12.2 }));
    expect(doc.walls[1].points[0]).toEqual({ x: 8, y: 12 });
  });

  test.each([[0, 0], [24, 0], [0, 24], [24, 24], [0.2, 23.9]])('near a corner (%s, %s) the group is shifted onto the map, whole', (x, y) => {
    const doc = furnished(), src = furnished();
    run(doc, paste(doc, clipOf(doc, ['table', 'chair-1', 'w', 'l']), { x, y }));
    const pts = [...doc.objects.slice(3).map((o) => o.pos), ...doc.walls[1].points, doc.lights[1].pos];
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(24);
      expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(24);
    }
    for (const p of doc.walls[1].points) expect([p.x % 1, p.y % 1]).toEqual([0, 0]);
    const d = doc.walls[1].points[0].x - src.walls[0].points[0].x;
    expect(doc.objects[3].pos.x - src.objects[0].pos.x).toBeCloseTo(d);
    expect(doc.objects[4].pos.x - src.objects[1].pos.x).toBeCloseTo(d);
  });

  test('a group larger than the map is refused', () => {
    const doc = map(30, 30), small = map(10, 10);
    doc.objects.push(crate('a', 1, 1), crate('b', 28, 1));
    expect(notice(paste(small, clipOf(doc, ['a', 'b']), { x: 5, y: 5 }))).toBe('The copy is bigger than this map');
    // One that just fits goes on, even off the grid.
    doc.objects.push(crate('c', 3.3, 1), crate('d', 13.2, 1));
    const ids = run(small, paste(small, clipOf(doc, ['c', 'd']), { x: 9, y: 5 }));
    expect(ids).toHaveLength(2);
    for (const o of small.objects) { expect(o.pos.x).toBeGreaterThanOrEqual(0); expect(o.pos.x).toBeLessThanOrEqual(10); }
  });

  test('a river that runs off the map can be pasted and duplicated', () => {
    const doc = map();
    doc.paths = [path('river', [-1, 5], [12, 7], [25, 5])];
    const clip = clipOf(doc, ['river']);
    run(doc, paste(doc, clip, { x: 12, y: 16 }));
    expect(doc.paths[1].points).toEqual([{ x: -1, y: 15 }, { x: 12, y: 17 }, { x: 25, y: 15 }]);
    run(doc, duplicateItems(doc, clip, nextId));
    expect(doc.paths[2].points[0]).toEqual({ x: 0, y: 6 });
    // With a table beside it, the river doesn't hold the group back.
    doc.objects.push(crate('t', 3, 3));
    run(doc, paste(doc, clipOf(doc, ['river', 't']), { x: 20, y: 3 }));
    expect(doc.objects[1].pos).toEqual({ x: 20, y: 3 });
  });

  test('a path stays within the distance a map file allows', () => {
    const doc = map();
    doc.paths = [path('far', [1023, 5], [1024, 5])];
    run(doc, duplicateItems(doc, clipOf(doc, ['far']), nextId));
    expect(doc.paths[1].points[1].x).toBe(1024);
    expect(() => loadProject(saveProject(doc, new Map()))).not.toThrow();
  });
});

describe('duplicating', () => {
  const at = (doc: MapDoc, id: string) => { run(doc, duplicateItems(doc, clipOf(doc, [id]), nextId)); return doc.objects[doc.objects.length - 1].pos; };
  test('goes one square right and down, or where there is room', () => {
    const doc = map(10, 10);
    doc.objects.push(crate('a', 4, 4), crate('corner', 9.5, 9.5), crate('top-right', 9.5, 0.5));
    expect(at(doc, 'a')).toEqual({ x: 5, y: 5 });
    expect(at(doc, 'corner')).toEqual({ x: 8.5, y: 8.5 });
    expect(at(doc, 'top-right')).toEqual({ x: 8.5, y: 1.5 });
  });
  test('says so when there is no room at all', () => {
    const doc = map(10, 10);
    doc.walls.push(wall('all', [0, 0], [10, 0], [10, 10], [0, 10], [0, 0]), wall('wide', [0, 3], [10, 3]));
    expect(notice(duplicateItems(doc, clipOf(doc, ['all']), nextId))).toBe('There is no room for a copy on this map');
    run(doc, duplicateItems(doc, clipOf(doc, ['wide']), nextId));
    expect(doc.walls[2].points).toEqual([{ x: 0, y: 4 }, { x: 10, y: 4 }]);
  });
  test('something dragged off the map still gives a copy that can be reached', () => {
    const doc = map(10, 10);
    doc.objects.push(crate('off', -4, 5));
    expect(at(doc, 'off')).toEqual({ x: 0, y: 6 });
  });
});

describe('layers', () => {
  /** furnished(), with a second object layer holding chair-1. */
  function twoLayers(): MapDoc {
    const doc = furnished();
    doc.layers.push({ id: 'upper', name: 'Upper', kind: 'objects' } as MapDoc['layers'][number]);
    doc.objects[1].layer = 'upper';
    return doc;
  }
  const layersOf = (doc: MapDoc, ids: string[]) => ids.map((id) => doc.objects.find((o) => o.id === id)?.layer);

  test('on the same map each thing keeps its layer', () => {
    const doc = twoLayers(), clip = clipOf(doc, ['table', 'chair-1']);
    expect(needsObjectLayer(doc, clip)).toBe(false);
    expect(layersOf(doc, run(doc, paste(doc, clip, { x: 9, y: 9 }, { objects: 'nowhere' })))).toEqual([layerId(doc), 'upper']);
  });
  test('on another map, or once its layer is gone, it goes to the given layer', () => {
    const doc = twoLayers(), clip = clipOf(doc, ['table', 'chair-1', 'p']), other = twoLayers();
    expect(needsObjectLayer(other, clip)).toBe(true);
    const ids = run(other, paste(other, clip, { x: 9, y: 9 }, { objects: 'upper' }));
    expect(layersOf(other, ids.slice(0, 2))).toEqual(['upper', 'upper']);
    expect(other.paths![1].layer).toBe('upper');
    doc.layers = doc.layers.filter((l) => l.id !== 'upper');
    expect(needsObjectLayer(doc, clip)).toBe(true);
    expect(layersOf(doc, run(doc, paste(doc, clip, { x: 9, y: 9 })).slice(0, 2))).toEqual([layerId(doc), layerId(doc)]);
  });
  test('what is done to the layers after copying does not change what lies over what', () => {
    // The table is on the lower layer, though it was put down last.
    const make = () => { const doc = twoLayers(); doc.objects.find((o) => o.id === 'table')!.z = 9; return doc; };
    const over = (after: (doc: MapDoc) => void, turned = false) => {
      const doc = make(), copied = clipOf(doc, ['table', 'chair-1']), other = map();
      after(doc);
      const ids = run(other, paste(other, turned ? turnClip(copied, 'right') : copied, { x: 9, y: 9 }));
      return other.objects.filter((o) => ids.includes(o.id)).sort((a, b) => a.z - b.z).map((o) => o.asset);
    };
    const was = over(() => {});
    expect(was).toEqual(['starter:table', 'starter:chair']);
    expect(over((d) => { d.layers.reverse(); })).toEqual(was);
    expect(over((d) => { d.layers = d.layers.filter((l) => l.id !== 'upper'); })).toEqual(was);
    expect(over((d) => { d.layers.reverse(); }, true)).toEqual(was);
  });
  test('walls and lights alone need no object layer', () => {
    const doc = furnished();
    expect(needsObjectLayer(map(), clipOf(doc, ['w', 'l']))).toBe(false);
  });
  test.each([['upper', 'chair-1', 'hidden'], ['walls', 'w', 'locked'], ['lights', 'l', 'hidden']] as const)('a closed %s layer stops the whole paste', (id, item, how) => {
    const doc = twoLayers(), clip = clipOf(doc, ['table', item]);
    const layer = doc.layers.find((l) => l.id === id || l.kind === id)!;
    Object.assign(layer, { [how]: true });
    expect(notice(paste(doc, clip, { x: 9, y: 9 }))).toBe(`${layer.name} is ${how}`);
    expect(notice(duplicateItems(doc, clip, nextId))).toBe(`${layer.name} is ${how}`);
    expect(notice(paste(doc, clipOf(doc, ['table']), { x: 9, y: 9 }))).toBe(null);
  });
});

test('undo puts the map back exactly, and a pasted map saves and reopens the same', () => {
  const src = furnished(), clip = clipOf(src, allIds(src)), doc = map();
  const empty = structuredClone(doc), h = new History(doc);
  run(doc, paste(doc, clip, { x: 9, y: 9 }), h);
  const full = structuredClone(doc);
  expect(loadProject(saveProject(doc, new Map())).doc).toEqual(full);
  h.undo();
  expect(doc).toEqual(empty);
  expect('paths' in doc).toBe(false);
  h.redo();
  expect(doc).toEqual(full);
});

test('a pasted table with its rug: the rug goes under the furniture there, the table on top', () => {
  const doc = map();
  const id = layerId(doc);
  doc.objects.push(
    crate('rug', 5, 5, { asset: 'starter:large-rug', z: 0, layer: id }), crate('runner', 5, 5, { asset: 'starter:carpet-runner', z: 1, layer: id }),
    crate('table', 5, 5, { asset: 'starter:table', z: 2, layer: id }), crate('bed', 15, 15, { asset: 'starter:bed', z: 3, layer: id }),
  );
  const ids = run(doc, paste(doc, clipOf(doc, ['rug', 'runner', 'table']), { x: 15, y: 15 }));
  const z = (x: string) => doc.objects.find((o) => o.id === x)!.z;
  const [rug, runner, table] = ids;
  expect(z(rug)).toBeGreaterThan(z('runner'));
  expect(z(runner)).toBeGreaterThan(z(rug));
  expect(z(runner)).toBeLessThan(z('table'));
  expect(z(table)).toBeGreaterThan(z('bed'));
});

test('a pasted cart stays on the bridge it was copied with, and the bridge goes under what stands there', () => {
  const doc = map();
  const id = layerId(doc);
  doc.objects.push(
    crate('bridge', 5, 5, { asset: 'starter:stone-bridge', z: 0, layer: id }), crate('cart', 5, 5, { asset: 'starter:cart', z: 1, layer: id }),
    crate('barrel', 15, 15, { asset: 'starter:barrel', z: 2, layer: id }),
  );
  const [bridge, cart] = run(doc, paste(doc, clipOf(doc, ['bridge', 'cart']), { x: 15, y: 15 }));
  const z = (x: string) => doc.objects.find((o) => o.id === x)!.z;
  expect(z(bridge)).toBeLessThan(z('barrel'));
  expect(z(cart)).toBeGreaterThan(z('barrel'));
});

test('a turned clip knows how it lies now against how it was copied', () => {
  const doc = furnished(), clip = clipOf(doc, allIds(doc));
  const points = (c: Clip) => [...c.objects.map((o) => o.pos), ...c.walls.flatMap((w) => w.points), ...c.lights.map((l) => l.pos)];
  expect(clip.turned).toBeUndefined();
  for (const ways of [['right'], ['left', 'left'], ['mirror', 'right'], ['right', 'mirror', 'right', 'left', 'mirror', 'right']] as const) {
    const now = ways.reduce<Clip>((c, way) => turnClip(c, way), clip);
    points(clip).forEach((p, i) => {
      const at = putPoint(now.turned!, p);
      expect(at.x).toBeCloseTo(points(now)[i].x, 9);
      expect(at.y).toBeCloseTo(points(now)[i].y, 9);
    });
  }
});

test('a clip can be pasted by an exact step', () => {
  const doc = map(), other = map();
  doc.objects.push(crate('a', 5.25, 5.75));
  const [id] = run(other, pasteBy(other, clipOf(doc, ['a']), { x: -3, y: 2 }, { objects: layerId(other), paint: 'base' }, nextId));
  expect(other.objects.find((o) => o.id === id)!.pos).toEqual({ x: 2.25, y: 7.75 });
});

describe('a clip without art that is gone', () => {
  const gone = new Set(['user:x']);
  test('loses the objects and roads made of it, and only those', () => {
    const doc = furnished();
    doc.objects.push(crate('lost', 6, 6, { asset: 'user:x' }));
    doc.paths!.push({ ...path('road', [1, 1], [9, 1]), texture: 'user:x' });
    const all = clipOf(doc, allIds(doc)), left = withoutArt(all, gone)!;
    expect(clipIds(all).filter((id) => !clipIds(left).includes(id)).sort()).toEqual(['lost', 'road']);
  });
  test('is nothing when nothing is left', () => {
    const doc = map();
    doc.objects.push(crate('lost', 6, 6, { asset: 'user:x' }));
    expect(withoutArt(clipOf(doc, ['lost']), gone)).toBeNull();
  });
  test('has flagstone where the floor was made of it', () => {
    const doc = new MapBuilder('M', 12, 12, 'grass').room(2, 2, 5, 5, { floor: 'wood-planks' }).paint(4, 2, 6, 6, 'flagstone').doc;
    const clip = clipOf(doc, allIds(doc)), f = clip.rooms!.floor;
    f.textures[f.textures.indexOf('starter:wood-planks')] = 'user:x';
    const now = withoutArt(clip, gone)!.rooms!.floor;
    expect(now.textures).toEqual(['starter:flagstone']);
    expect(now.weights[0].every((w) => w === 255)).toBe(true);
    expect(f.textures).toContain('user:x');
  });
});

test('a pack piece pasted keeps the version it shows, and a circle from a pack stays under the furniture', () => {
  describeArt(piece('clip-tree'), 3);
  describeArt(piece('clip-circle', { flat: true, under: true }), 1);
  const doc = map();
  doc.objects.push(crate('circle', 4, 4, { asset: 'pack:test:clip-circle', z: 1 }), crate('tree', 4, 4, { asset: 'pack:test:clip-tree', z: 2 }));
  const shown = versionOf('pack:test:clip-tree', 'tree'), ids = run(doc, paste(doc, clipOf(doc, ['circle', 'tree']), { x: 10, y: 10 }));
  const [circle, tree] = ['clip-circle', 'clip-tree'].map((k) => doc.objects.find((o) => ids.includes(o.id) && o.asset === `pack:test:${k}`)!);
  expect(tree.variant).toBe(shown);
  expect('variant' in circle).toBe(false);
  expect(circle.z).toBeLessThan(2);
  expect(tree.z).toBeGreaterThan(2);
});

describe('what only the GM sees', () => {
  /** A crate on the ordinary layer, a trap and a road on one that only the GM sees. */
  const secretMap = (): MapDoc => {
    const doc = map();
    doc.layers.splice(2, 0, { id: 'gm', kind: 'objects', name: 'GM only', gm: true });
    doc.objects.push(crate('crate', 5, 5, { layer: 'objects', z: 0 }), crate('trap', 6, 5, { layer: 'gm', asset: 'starter:trapdoor', z: 1 }));
    doc.paths = [{ ...path('road', [4, 6], [7, 6]), layer: 'gm' }];
    return doc;
  };
  const gmOf = (doc: MapDoc) => doc.layers.filter((l) => l.kind === 'objects' && l.gm);
  const on = (doc: MapDoc, ids: string[]) => ids.map((id) => [...doc.objects, ...(doc.paths ?? [])].find((x) => x.id === id)!.layer);
  const all = ['crate', 'trap', 'road'];

  test('goes on its own layer on its own map, and on another GM layer once that is gone or shown', () => {
    const doc = secretMap(), clip = clipOf(doc, all);
    expect([...clip.secret!].sort()).toEqual(['road', 'trap']);
    expect(on(doc, run(doc, paste(doc, clip, { x: 9, y: 9 })))).toEqual(['objects', 'gm', 'gm']);
    expect(on(doc, run(doc, duplicateItems(doc, clip, nextId)))).toEqual(['objects', 'gm', 'gm']);
    delete (gmOf(doc)[0] as { gm?: boolean }).gm;
    const ids = run(doc, duplicateItems(doc, clip, nextId)), [made] = gmOf(doc);
    expect(made.id).not.toBe('gm');
    expect(on(doc, ids)).toEqual(['objects', made.id, made.id]);
    doc.layers = doc.layers.filter((l) => l.id !== 'gm');
    expect(on(doc, run(doc, paste(doc, clip, { x: 9, y: 9 })))).toEqual(['objects', made.id, made.id]);
  });

  test('on another map it goes on the GM layer there, made in the same step when there is none', () => {
    const clip = clipOf(secretMap(), all), to = map(), h = new History(to), before = snapshot(to);
    const ids = run(to, paste(to, clip, { x: 9, y: 9 }), h), [made] = gmOf(to);
    expect(to.layers.map((l) => l.name)).toEqual(['Base ground', 'Objects', 'GM only', 'Lights', 'Walls', 'Roofs']);
    expect(on(to, ids)).toEqual(['objects', made.id, made.id]);
    expect(on(to, run(to, paste(to, clip, { x: 5, y: 5 }), h))).toEqual(['objects', made.id, made.id]);
    expect(gmOf(to)).toHaveLength(1);
    h.undo(); h.undo();
    expect(snapshot(to)).toEqual(before);
    // The GM layer that is chosen, not the topmost.
    run(to, paste(to, clip, { x: 9, y: 9 }), h);
    to.layers.push({ id: 'high', kind: 'objects', name: 'High', gm: true });
    const low = gmOf(to)[0].id;
    expect(on(to, run(to, paste(to, clip, { x: 9, y: 9 }, { gm: low }), h))).toEqual(['objects', low, low]);
    // Nothing else goes there with them.
    expect(on(to, run(to, paste(to, clipOf(secretMap(), ['crate']), { x: 9, y: 9 }, { gm: low }), h))).toEqual(['objects']);
  });

  test('a closed GM layer stops the whole paste, by name', () => {
    const clip = clipOf(secretMap(), all), to = map();
    to.layers.splice(2, 0, { id: 'mine', kind: 'objects', name: 'My notes', gm: true, locked: true });
    expect(paste(to, clip, { x: 9, y: 9 })).toEqual({ notice: 'My notes is locked', blocked: 'mine' });
    expect(on(to, run(to, paste(to, clipOf(secretMap(), ['crate']), { x: 9, y: 9 })))).toEqual(['objects']);
  });

  test('stays secret when the copy is turned or loses a picture, and needs no ordinary layer', () => {
    const doc = secretMap(), clip = clipOf(doc, all);
    for (const c of [turnClip(clip, 'right'), withoutArt(clip, new Set(['starter:crate']))!]) expect([...c.secret!].sort()).toEqual(['road', 'trap']);
    expect(clipOf(doc, ['crate']).secret).toBeUndefined();
    expect([needsObjectLayer(map(), clip), needsObjectLayer(map(), clipOf(doc, ['trap', 'road']))]).toEqual([true, false]);
  });
});

describe('names and notes', () => {
  /** Notes with these numbers, side by side, and a name. */
  const numbered = (...numbers: number[]): MapDoc => ({
    ...map(), names: { items: [name('inn', 4, 4, { rotation: 30 })] },
    notes: { items: numbers.map((k, i) => note(`n${k}`, 2 + i, 6, { number: k, title: `Room ${k}`, text: 'The key to room 5' })) },
  });
  const titles = (doc: MapDoc) => doc.notes!.items.map((x) => [x.number, x.title]);

  test('copied notes get the next free numbers in their old order, also on another map', () => {
    const doc = numbered(2, 5, 3, 7), clip = clipOf(doc, ['n2', 'n5', 'n3']);
    const ids = run(doc, paste(doc, clip, { x: 10, y: 10 }));
    expect(titles(doc)).toEqual([[2, 'Room 2'], [5, 'Room 5'], [3, 'Room 3'], [7, 'Room 7'], [8, 'Room 2'], [10, 'Room 5'], [9, 'Room 3']]);
    expect(doc.notes!.items.slice(4).map((x) => x.id)).toEqual(ids);
    expect(doc.notes!.items[5]).toMatchObject({ text: 'The key to room 5', pos: { x: 10, y: 10 } });
    const other = map(), h = new History(other);
    run(other, paste(other, clip, { x: 10, y: 10 }), h);
    expect(titles(other)).toEqual([[1, 'Room 2'], [3, 'Room 5'], [2, 'Room 3']]);
    h.undo();
    expect(other).not.toHaveProperty('notes');
    // What happens to the originals doesn't reach the copy.
    expect(clip.notes.map((x) => x.number)).toEqual([2, 5, 3]);
  });

  test('a note that was cut keeps its number where that is free', () => {
    const doc = numbered(1, 3, 6), clip = { ...clipOf(doc, ['n3']), cut: true as const };
    doc.notes!.items.splice(1, 1);
    run(doc, paste(doc, turnClip(clip, 'right'), { x: 10, y: 10 }));
    expect(titles(doc)).toEqual([[1, 'Room 1'], [6, 'Room 6'], [3, 'Room 3']]);
    run(doc, paste(doc, clip, { x: 12, y: 10 }));
    expect(titles(doc).at(-1)).toEqual([7, 'Room 3']);
    // One finds its number taken; it isn't given one that another keeps.
    const two = numbered(3, 4), cut = { ...clipOf(two, ['n3', 'n4']), cut: true as const };
    two.notes!.items = [note('new', 1, 1, { number: 3 })];
    run(two, paste(two, cut, { x: 10, y: 10 }));
    expect(titles(two)).toEqual([[3, ''], [5, 'Room 3'], [4, 'Room 4']]);
  });

  test('a name or a note alone is copied, pasted and duplicated, and stays on the map', () => {
    const doc = numbered(1);
    for (const id of ['inn', 'n1']) {
      const { clip, leftOut } = copyItems(doc, [id]);
      expect([clipIds(clip!), leftOut]).toEqual([[id], false]);
      const list = () => (id === 'inn' ? doc.names! : doc.notes!).items as { pos: Vec2 }[];
      run(doc, paste(doc, clip!, { x: 40, y: -3 }));
      expect(list().at(-1)!.pos).toEqual({ x: 24, y: 0 });
      const { x, y } = list()[0].pos;
      run(doc, duplicateItems(doc, clip!, nextId));
      expect(list().at(-1)!.pos).toEqual({ x: x + 1, y: y + 1 });
    }
    expect(doc.names!.items.map((x) => [x.text, x.rotation])).toEqual([['Inn', 30], ['Inn', 30], ['Inn', 30]]);
  });

  test('locked or hidden ones stop a paste, all of it', () => {
    const doc = numbered(1), other = map();
    doc.objects.push(crate('c', 5, 5));
    const clip = clipOf(doc, ['c', 'inn']), notes = clipOf(doc, ['c', 'n1']);
    other.names = { locked: true, items: [] };
    other.notes = { hidden: true, items: [] };
    expect(paste(other, clip, { x: 5, y: 5 })).toMatchObject({ notice: 'Names is locked', blocked: 'text:names' });
    expect(paste(other, notes, { x: 5, y: 5 })).toMatchObject({ blocked: 'text:notes' });
    expect(clipIds(clipOf({ ...doc, names: { ...doc.names!, locked: true } }, ['c', 'inn']))).toEqual(['c']);
  });

  test('a turned copy turns their places, never their letters', () => {
    const doc = numbered(1), clip = clipOf(doc, ['inn', 'n1']);
    for (const way of ['right', 'left', 'mirror'] as const) {
      const t = turnClip(clip, way), p = t.turned!;
      expect(t.names[0]).toEqual({ ...clip.names[0], pos: putPoint(p, clip.names[0].pos) });
      expect(t.notes[0]).toEqual({ ...clip.notes[0], pos: putPoint(p, clip.notes[0].pos) });
    }
    const gone = withoutArt({ ...clip, objects: [crate('x', 1, 1, { asset: 'user:lost' })] }, new Set(['user:lost' as const]))!;
    expect(clipIds(gone)).toEqual(['inn', 'n1']);
  });
});

describe('scatter areas', () => {
  /** A wood of 5 squares across around 10, 10, and a crate in it. */
  const wooded = (): MapDoc => {
    const doc = map(30, 30);
    doc.objects.push(crate('crate', 10, 10));
    doc.scatter = [wood(doc, 'wood', 10, 10, 2)];
    return doc;
  };
  const boxOf = (doc: MapDoc, i: number) => liftArea(doc, doc.scatter![i]).box;

  test('one is pasted with its trees, on this map and on another', async () => {
    const lib = await starterLibrary(), doc = wooded(), clip = clipOf(doc, ['crate', 'wood']), to = map(34, 28);
    to.origin = { x: 2, y: 1 };
    to.scatter = [wood(to, 'there', 25, 20)];
    const was = props(doc, doc.scatter![0], lib);
    expect(was.length).toBeGreaterThan(5);
    for (const d of [doc, to]) {
      const before = d.scatter!.length, ids = run(d, pasteBy(d, clip, { x: 4, y: 3.5 }, { objects: layerId(d), paint: 'base' }, nextId));
      expect(d.scatter!.slice(before).map((a) => ids.includes(a.id))).toEqual([true]);
      expect(props(d, d.scatter![before], lib, { x: 4, y: 3.5 })).toEqual(was);
    }
    // What happens to the original doesn't reach the copy.
    doc.scatter![0].mask.fill(0);
    run(to, pasteBy(to, clip, { x: 4, y: 3.5 }, { objects: layerId(to), paint: 'base' }, nextId));
    expect(props(to, to.scatter![2], lib, { x: 4, y: 3.5 })).toEqual(was);
  });

  test('alone it goes under the pointer by half squares, and stays on the map', () => {
    const doc = wooded(), clip = clipOf(doc, ['wood']), { x, y, w, h } = clip.areas[0].box;
    const at = { x: (x + w / 2) / 8 + 5.6, y: (y + h / 2) / 8 - 1.1 };
    run(doc, paste(doc, clip, at));
    expect(boxOf(doc, 1)).toEqual({ x: x + 44, y: y - 8, w, h });
    run(doc, paste(doc, clip, { x: 0, y: 99 }));
    expect(boxOf(doc, 2)).toMatchObject({ w, h });
    expect(boxOf(doc, 2).x).toBeLessThan(4);
    expect(boxOf(doc, 2).y + h).toBeGreaterThan(240 - 4);
    expect(notice(paste(map(3, 3), clip, { x: 1, y: 1 }))).toBe('The copy is bigger than this map');
  });

  test('with other things it is cut at the edge, and gone beyond it', () => {
    const doc = wooded(), clip = clipOf(doc, ['crate', 'wood']);
    run(doc, paste(doc, clip, { x: 0, y: 10 }));
    expect([doc.objects[1].pos, boxOf(doc, 1).x]).toEqual([{ x: 0, y: 10 }, 0]);
    expect(boxOf(doc, 1).w).toBeLessThan(clip.areas[0].box.w);
    const h = new History(doc), ids = run(doc, pasteBy(doc, clip, { x: 15, y: -20 }, { objects: layerId(doc), paint: 'base' }, nextId), h);
    expect([ids.length, doc.scatter!.length]).toEqual([1, 2]);
    h.undo();
    expect(doc.scatter!.map((a) => a.id)[0]).toBe('wood');
  });

  test('one too tight for half squares still has its spots on them', () => {
    const doc = map(20, 20), to = map(5, 5);
    // 4.75 squares across, at 1.375: no step by halves brings all of it onto 5 squares.
    const mask = emptyMask(doc);
    for (let y = 11; y < 49; y++) mask.fill(1, y * 160 + 11, y * 160 + 49);
    doc.scatter = [wood(doc, 'w', 5, 5, 1, { mask })];
    run(to, paste(to, clipOf(doc, ['w']), { x: 2, y: 2 }));
    const { at, mask: now } = to.scatter![0];
    expect([at!.x % 0.5 + 0, at!.y % 0.5 + 0]).toEqual([0, 0]);
    expect(now.reduce((k, v) => k + v, 0)).toBeGreaterThanOrEqual(37 * 37);
  });

  test('it lands on its own layer, and one that only the GM saw on such a layer', () => {
    const doc = wooded(), to = map(30, 30);
    doc.layers.splice(2, 0, { id: 'over', kind: 'objects', name: 'Over' }, { id: 'gm', kind: 'objects', name: 'GM only', gm: true });
    doc.scatter = [wood(doc, 'top', 10, 10, 1, { layer: 'over', seed: 2 }), wood(doc, 'low', 10, 10, 1, { seed: 1 }), wood(doc, 'moss', 10, 10, 1, { layer: 'gm', seed: 3 })];
    const clip = clipOf(doc, ['top', 'low', 'moss']);
    expect([...clip.secret!]).toEqual(['moss']);
    expect(needsObjectLayer(doc, clip)).toBe(false);
    expect(needsObjectLayer(to, clip)).toBe(true);
    expect(needsObjectLayer(to, clipOf(doc, ['moss']))).toBe(false);
    run(doc, paste(doc, clip, { x: 15, y: 15 }));
    expect(doc.scatter.slice(3).map((a) => a.layer)).toEqual(['over', layerId(doc), 'gm']);
    const h = new History(to), before = snapshot(to);
    run(to, paste(to, clip, { x: 15, y: 15 }), h);
    // On one layer they keep the order they were seen in, and the secret one gets a layer of the GM's.
    const gm = to.layers.find((l) => l.kind === 'objects' && l.gm)!.id;
    expect(to.scatter!.map((a) => [a.seed, a.layer])).toEqual([[1, layerId(to)], [2, layerId(to)], [3, gm]]);
    h.undo();
    expect(snapshot(to)).toEqual(before);
    to.layers.find((l) => l.kind === 'objects')!.locked = true;
    expect(notice(paste(to, clip, { x: 15, y: 15 }))).toBe('Objects is locked');
  });

  test('a turned one has the turned shape, and four turns change nothing', async () => {
    const doc = wooded(), clip = clipOf(doc, ['wood']), once = turnClip(clip, 'right'), again = (['right', 'right', 'right'] as const).reduce((c, way) => turnClip(c, way), once);
    expect([once.areas[0].box.w, once.areas[0].box.h]).toEqual([clip.areas[0].box.h, clip.areas[0].box.w]);
    expect(once.areas[0].cells).not.toEqual(clip.areas[0].cells);
    expect(again.areas).toEqual(clip.areas);
    const lib = await starterLibrary(), was = props(doc, doc.scatter![0], lib);
    run(doc, pasteBy(doc, again, { x: 3, y: 2 }, { objects: layerId(doc), paint: 'base' }, nextId));
    expect(props(doc, doc.scatter![1], lib, { x: 3, y: 2 })).toEqual(was);
    // With a house it goes round with it.
    const b = new MapBuilder('H', 24, 20, 'grass').room(3, 3, 9, 6).doc;
    b.scatter = [wood(b, 'rubble', 8, 5)];
    const all = clipOfMap(b)!, right = turnClip(all, 'right'), p = right.turned!;
    const middle = (c: Clip) => ({ x: (c.areas[0].box.x + c.areas[0].box.w / 2) / 8, y: (c.areas[0].box.y + c.areas[0].box.h / 2) / 8 });
    expect(middle(right)).toEqual(putPoint(p, middle(all)));
  });

  test('duplicated it lies one square away, or beside itself another way at the edge', () => {
    const doc = wooded(), { x, y } = boxOf(doc, 0);
    run(doc, duplicateItems(doc, clipOf(doc, ['wood']), nextId));
    expect(boxOf(doc, 1)).toMatchObject({ x: x + 8, y: y + 8 });
    doc.scatter = [wood(doc, 'corner', 27.5, 27.5, 1.5)];
    const was = boxOf(doc, 0);
    run(doc, duplicateItems(doc, clipOf(doc, ['corner']), nextId));
    expect(boxOf(doc, 1)).toMatchObject({ x: was.x - 8, y: was.y - 8, w: was.w });
    doc.scatter = [wood(doc, 'all', 5, 5, 1, { mask: emptyMask(doc).fill(1) })];
    expect(notice(duplicateItems(doc, clipOf(doc, ['all']), nextId))).toBe('There is no room for a copy on this map');
  });

  test('without art that is gone it has its other pictures, and goes with its last', () => {
    const doc = wooded(), picks = [{ asset: 'user:x', more: true }, { asset: 'starter:rock', more: false }];
    doc.scatter = [wood(doc, 'mixed', 10, 10, 1, { picks }), wood(doc, 'lost', 10, 10, 1, { picks: picks.slice(0, 1) })];
    const clip = clipOf(doc, ['mixed', 'lost']), left = withoutArt(clip, new Set(['user:x']))!;
    expect(left.areas.map((a) => [a.id, a.picks])).toEqual([['mixed', picks.slice(1)]]);
    expect(clip.areas.map((a) => a.picks.length)).toEqual([2, 1]);
    expect(withoutArt(clipOf(doc, ['lost']), new Set(['user:x']))).toBeNull();
  });

  test('Cut takes it off the map, and a map with nothing else on it can be copied', () => {
    const doc = wooded(), h = new History(doc), del = deleteItems(doc, clipIds(clipOf(doc, ['wood'])), nextId)!;
    if ('notice' in del) throw new Error(del.notice);
    h.apply(del);
    expect('scatter' in doc).toBe(false);
    h.undo();
    doc.objects = [];
    expect(clipIds(clipOfMap(doc)!)).toEqual(['wood']);
    // Of an empty one there is nothing to copy.
    doc.scatter![0].mask.fill(0);
    expect(clipOfMap(doc)).toBeNull();
  });
});
