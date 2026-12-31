import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { STARTER_PROPS, STARTER_RUGS, STARTER_TEXTURES } from '../../../src/assets/starterArt';
import { clipOfMap, copyItems, landing, pasteAt, pasteBy, turnClip, type Clip } from '../../../src/model/clipboard';
import { segmentsOf } from '../../../src/model/geometry';
import { copyHouse, pasteOthers } from '../../../src/model/houseClip';
import { createMap } from '../../../src/model/mapDoc';
import { roofGroups } from '../../../src/model/roofs';
import { targetsOf } from '../../../src/model/targets';
import type { MapDoc, PlacedObject } from '../../../src/model/types';
import { clipOfMaps, clipSize, mapOfClip, type SizeOf } from '../../../src/rooms/roomMap';
import { readyPicture } from '../../../src/rooms/readyPictures';
import { READY_ROOMS } from '../../../src/rooms/readyRooms';
import { matchesRoom } from '../../../src/ui/libraryFilter';
import { expectStairs, inn, pick } from '../model/building';
import { sameClip } from './sameClip';

/** What the design promises: name, squares, search words, and what is in it. */
const TABLE: Record<string, [name: string, w: number, h: number, words: string, holds: Record<string, number>]> = {
  'crossing-inn': ['Crossing Inn', 12, 6, 'tavern, house, taproom, bedrooms, cellar', { table: 3, 'stairs-up': 1, trapdoor: 1 }],
  'tavern-bar': ['Tavern bar', 8, 6, 'inn, pub, taproom, drink', { 'bar-counter': 1, 'keg-rack': 1, stool: 3, hearth: 1 }],
  bedroom: ['Bedroom', 6, 5, 'inn, chamber, sleep', { 'double-bed': 1, wardrobe: 1, desk: 1, 'large-rug': 1 }],
  kitchen: ['Kitchen', 6, 5, 'cook, pantry, food', { stove: 1, 'kitchen-counter': 2, cauldron: 1, 'larder-shelf': 1 }],
  study: ['Study', 5, 5, 'library, office, wizard, books', { desk: 1, armchair: 1, bookshelf: 2, 'round-rug': 1 }],
  'guard-post': ['Guard post', 6, 5, 'barracks, armory, armoury, soldiers', { 'weapon-rack': 2, bed: 2, table: 1, chest: 1 }],
  chapel: ['Chapel', 7, 10, 'church, temple, shrine', { altar: 1, bench: 4, 'carpet-runner': 1, pillar: 2, banner: 2 }],
  cells: ['Cells', 9, 6, 'jail, prison, dungeon', { bedroll: 3, bones: 1, table: 1, stool: 1 }],
  crypt: ['Crypt', 7, 7, 'tomb, grave, undead', { sarcophagus: 2, pillar: 2, brazier: 2, cobweb: 2 }],
  stable: ['Stable', 8, 6, 'horses, barn, farm', { fence: 2, 'hay-bale': 2, cart: 1 }],
  campsite: ['Campsite', 8, 7, 'camp, tent, fire, bandits', { tent: 1, bedroll: 2, campfire: 1, 'fallen-log': 1 }],
};
const kind = (id: string) => id.replace(/^starter:/, '');
const sizeOf: SizeOf = (id) => STARTER_PROPS[kind(id)];
const clipOf = (d: MapDoc): Clip => clipOfMap(d)!;
/** Whether the picture's box covers a point. */
function covers(o: PlacedObject, x: number, y: number): boolean {
  const { w, h } = sizeOf(o.asset)!, a = (-o.rotation * Math.PI) / 180, dx = x - o.pos.x, dy = y - o.pos.y;
  return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) < (w * o.scale) / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) < (h * o.scale) / 2;
}
const doors = (d: MapDoc) => d.walls.flatMap(segmentsOf).filter((s) => s.kind === 'door');

test('the inn, then the ten of the first design, in its order', () => {
  expect(READY_ROOMS.map((r) => r.id)).toEqual(Object.keys(TABLE));
});

describe.each(READY_ROOMS.map((r) => [r.id, r] as const))('%s', (id, room) => {
  const [name, w, h, words, holds] = TABLE[id], doc = room.build(), clip = clipOf(doc);

  test('its name, words, size and what is in it', () => {
    expect([room.name, room.words.join(', ')]).toEqual([name, words]);
    expect({ w: room.w, h: room.h }).toEqual(clipSize(clip, sizeOf));
    expect(Math.abs(room.w - w) + Math.abs(room.h - h)).toBeLessThanOrEqual(id === 'campsite' ? 2 : 0);
    for (const [what, n] of Object.entries(holds)) expect(doc.objects.filter((o) => kind(o.asset) === what).length, what).toBeGreaterThanOrEqual(n);
  });

  test('only art that comes with the app, and nothing that would be left out', () => {
    for (const o of doc.objects) expect(STARTER_PROPS[kind(o.asset)], o.asset).toBeDefined();
    for (const t of clip.rooms?.floor.textures ?? []) expect(STARTER_TEXTURES).toContain(kind(t));
    const all = copyItems(doc, [...doc.objects, ...doc.walls, ...doc.lights].map((x) => x.id));
    expect(all.leftOut).toBe(false);
    expect([doc.scatter ?? [], doc.paths ?? [], doc.cave]).toEqual([[], [], undefined]);
  });

  test('a light, and with walls a door to the outside with free floor on both sides', () => {
    expect(doc.lights.length).toBeGreaterThan(0);
    if (id === 'campsite') return expect([doc.walls, clip.rooms]).toEqual([[], undefined]);
    const inside = (x: number, y: number) => !!doc.rooms?.ids[Math.floor(y) * doc.width + Math.floor(x)];
    const sides = doors(doc).map(({ a, b }) => { const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2; return a.x === b.x ? [[x - 0.5, y], [x + 0.5, y]] : [[x, y - 0.5], [x, y + 0.5]]; });
    expect(sides.length).toBeGreaterThanOrEqual(id === 'cells' ? 4 : 1);
    expect(sides.some((s) => s.some(([x, y]) => !inside(x, y)))).toBe(true);
    for (const [x, y] of sides.flat()) for (const o of doc.objects) if (!STARTER_RUGS.has(o.asset)) expect(covers(o, x, y), `${o.asset} at a door`).toBe(false);
  });

  test('nothing stands outside or in a wall', () => {
    const r = clip.rooms;
    for (const { asset, pos } of r ? doc.objects : []) {
      expect(pos.x > r!.x && pos.x < r!.x + r!.w && pos.y > r!.y && pos.y < r!.y + r!.h, asset).toBe(true);
      expect(Math.min(...doc.walls.flatMap(segmentsOf).map(({ a, b }) => (a.x === b.x ? (pos.y > Math.min(a.y, b.y) && pos.y < Math.max(a.y, b.y) ? Math.abs(pos.x - a.x) : 9) : pos.x > Math.min(a.x, b.x) && pos.x < Math.max(a.x, b.x) ? Math.abs(pos.y - a.y) : 9))), asset).toBeGreaterThan(0.3);
    }
  });

  test('the same every time, and the same when kept and taken out again', () => {
    expect(room.build()).toEqual(doc);
    sameClip(clipOf(mapOfClip(clip, name, sizeOf)), clip);
  });

  test('it can be set down, turned every way and mirrored', () => {
    let c = clip;
    for (const way of ['right', 'right', 'right', 'right', 'mirror'] as const) {
      const map = createMap({ name: 'M', width: 30, height: 20 }), objects = map.layers.find((l) => l.kind === 'objects')!.id;
      let n = 0;
      const p = pasteAt(map, c, { x: 15, y: 10 }, { objects, paint: 'base' }, () => `n${n++}`);
      if ('notice' in p) throw new Error(p.notice);
      p.command.do(map);
      expect([map.objects.length, map.lights.length]).toEqual([doc.objects.length, doc.lights.length]);
      c = turnClip(c, way);
    }
  });

  test('a small picture of its own', () => {
    expect(readyPicture(id)).toBeTruthy();
    expect(readFileSync(`src/assets/rooms/${id}.webp`).length).toBeLessThanOrEqual(60 * 1024);
  });
});

describe('the inn', () => {
  const room = READY_ROOMS[0], docs = () => [room.build(), ...room.others!()];
  const things = (d: MapDoc) => d.objects.map((o) => kind(o.asset));

  test('it is the only one with floors, and says how many', () => {
    expect(READY_ROOMS.filter((r) => r.others || r.floors)).toEqual([room]);
    expect(docs().map((d) => d.floor!.level)).toEqual([0, 1, -1]);
    expect(room.floors).toBe(3);
  });

  test('it is the house of The Crossing Inn, the same every time, without what is around it', () => {
    const whole = copyHouse(pick(inn(), 0)!).clip, below = whole.others!.find((o) => o.by === -1)!.clip.rooms!;
    // But for two things: it has no roof, and the cellar is closed where its cave was.
    expect(whole.rooms!.roofs.some((r) => r)).toBe(true);
    whole.rooms!.roofs.fill(0);
    expect(below.walls.filter((e) => e.kind === 'opening')).toHaveLength(1);
    below.walls = below.walls.map((e) => ({ ...e, kind: 'wall' }));
    sameClip(clipOfMaps(docs())!, whole);
    expect(docs()).toEqual(docs());
    const [ground, upper, cellar] = docs();
    for (const d of [ground, upper, cellar]) {
      expect([d.scatter ?? [], d.paths ?? [], d.cave]).toEqual([[], [], undefined]);
      for (const o of d.objects) expect(STARTER_PROPS[kind(o.asset)], o.asset).toBeDefined();
      for (const l of d.layers) if (l.kind === 'paint') for (const t of l.ground?.slots ?? []) if (t) expect(STARTER_TEXTURES).toContain(kind(t));
    }
    for (const what of ['well', 'campfire', 'statue', 'tree', 'rock', 'mushrooms', 'crystals']) expect(docs().flatMap(things)).not.toContain(what);
  });

  test('set down it shows what its tile does: no roof on any floor, and no opening into rock', () => {
    for (const d of docs()) {
      expect(roofGroups(d)).toEqual([]);
      expect(d.walls.flatMap((w) => w.kinds)).not.toContain('opening');
    }
    expect(docs().map((d) => doors(d).length)).toEqual([2, 3, 0]);
  });

  test('it is found by other words too', () => {
    for (const query of ['inn', 'tavern', 'house', 'crossing inn']) expect(matchesRoom(room, query), query).toBe(true);
    expect(matchesRoom(room, 'jail')).toBe(false);
  });

  test('set down on a new map: the bar below, bedrooms above, a cellar, and stairs that match', () => {
    const doc = createMap({ name: 'Village', width: 24, height: 18 }), clip = clipOfMaps(docs())!, start = structuredClone(doc);
    let n = 0;
    const newId = () => `n${n++}`, d = landing(doc, clip, { x: 12, y: 9 });
    if ('notice' in d) throw new Error(d.notice);
    const here = pasteBy(doc, clip, d, targetsOf(doc), newId), rest = pasteOthers(clip, d, [{ id: 'v', level: 0, name: 'Village', doc }], 'v', newId);
    if ('notice' in here) throw new Error(here.notice);
    if ('notice' in rest) throw new Error(rest.notice);
    expect([rest.steps, rest.says, rest.added.map((a) => a.way)]).toEqual([[], [], ['above', 'below']]);
    here.command.do(doc);
    for (const a of rest.added) a.command.do(a.doc);
    const [upper, cellar] = rest.added.map((a) => a.doc);
    expect(expectStairs([doc, upper, cellar].map((d, i) => ({ id: `${i}`, level: [0, 1, -1][i], name: '', doc: d })))).toBe(4);
    const count = (d: MapDoc, what: string) => things(d).filter((t) => t === what).length;
    expect([count(doc, 'table'), count(upper, 'bed'), count(cellar, 'keg-rack')]).toEqual([3, 3, 1]);
    here.command.undo(doc);
    expect(doc).toEqual(start);
  });
});

test('no picture for a room there is not', () => {
  expect(readyPicture('nope')).toBeUndefined();
});
