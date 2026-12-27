import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { STARTER_PROPS, STARTER_RUGS, STARTER_TEXTURES } from '../../../src/assets/starterArt';
import { clipOfMap, copyItems, pasteAt, turnClip, type Clip } from '../../../src/model/clipboard';
import { segmentsOf } from '../../../src/model/geometry';
import { createMap } from '../../../src/model/mapDoc';
import type { MapDoc, PlacedObject } from '../../../src/model/types';
import { clipSize, mapOfClip, type SizeOf } from '../../../src/rooms/roomMap';
import { readyPicture } from '../../../src/rooms/readyPictures';
import { READY_ROOMS } from '../../../src/rooms/readyRooms';
import { sameClip } from './sameClip';

/** What the design promises: name, squares, search words, and what is in it. */
const TABLE: Record<string, [name: string, w: number, h: number, words: string, holds: Record<string, number>]> = {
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

test('the ten of the design, in its order', () => {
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

test('no picture for a room there is not', () => {
  expect(readyPicture('nope')).toBeUndefined();
});
