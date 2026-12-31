import { describe, expect, test, vi } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import { clipIds, copyItems, type Clip } from '../../../src/model/clipboard';
import { GAP } from '../../../src/model/floorClip';
import type { Floor } from '../../../src/model/house';
import { copyHouse } from '../../../src/model/houseClip';
import { baseGround } from '../../../src/model/layers';
import { setWeights } from '../../../src/model/mapDoc';
import type { MapDoc } from '../../../src/model/types';
import type { Platform } from '../../../src/platform/types';
import { readRoom, writeRoom } from '../../../src/rooms/roomFile';
import { mapOfClip, mapsOfClip } from '../../../src/rooms/roomMap';
import { readyRoom } from '../../../src/rooms/takeRoom';
import { TEMPLATES } from '../../../src/templates/templates';
import { piece } from '../assets/packPiece';
import { building, inn, manor, map, pick, roomsAt } from '../model/building';
import { crate, house } from '../model/items';
import { wood } from '../model/woods';
import { sameClip } from './sameClip';

const meta = (id: string) => ({ id, name: `${id}.png`, category: 'object' as const, group: '', width: 8, height: 8, pxPerSquare: 8 });
/** A library that can read pictures whose first byte is 1. */
async function library() {
  const lib = new AssetLibrary({} as Platform, async (b) => (b[0] === 1 ? { width: 8, height: 8 } : null));
  await lib.loadStarter();
  return lib;
}
const everything = (d: MapDoc) => [...d.objects, ...d.walls, ...d.lights, ...(d.paths ?? [])].map((x) => x.id);
/** What is on the map, saved with these pictures and opened again. */
function saved(doc: MapDoc, art: Record<string, number>) {
  const small = mapOfClip(copyItems(doc, everything(doc)).clip!, 'x', () => undefined);
  const stored = new Map(Object.entries(art).map(([id, b]) => [id, { meta: meta(id), bytes: new Uint8Array([b, 7]) }]));
  return readRoom(writeRoom([small], stored, { name: 'x', w: 1, h: 1, saved: 0 }, new Uint8Array([1])));
}

test('its own pictures come with it, but not those the library has', async () => {
  const lib = await library(), doc = house();
  lib.addEmbedded('user:here', meta('user:here'), new Uint8Array([1]));
  doc.objects.push(crate('a', 4, 4, { asset: 'user:here' }), crate('b', 5, 4, { asset: 'user:new' }), crate('c', 6, 4, { asset: 'user:new' }));
  const heard = vi.fn();
  lib.onChange(heard);
  const room = (await readyRoom('r1', saved(doc, { 'user:here': 1, 'user:new': 1 }), 'blob:x', lib))!;
  expect(room).toMatchObject({ id: 'r1', lost: 0, picture: { url: 'blob:x', w: 11, h: 7 } });
  expect(room.art.map(([id, a]) => [id, a.meta.name])).toEqual([['user:new', 'user:new.png']]);
  expect(room.clip.objects.filter((o) => o.asset.startsWith('user:'))).toHaveLength(3);
  // Only a room that is set down brings its pictures along.
  expect(lib.get('user:new')).toBeUndefined();
  expect(heard).not.toHaveBeenCalled();
});

test("pictures that are missing or can't be read are left out and counted, each once", async () => {
  const lib = await library(), doc = house();
  doc.objects.push(crate('a', 4, 4, { asset: 'user:bad' }), crate('b', 5, 4, { asset: 'user:bad' }), crate('c', 6, 4, { asset: 'user:missing' }), crate('d', 6, 5, { asset: 'starter:from-a-later-version' }), crate('e', 7, 5));
  const room = (await readyRoom('r', saved(doc, { 'user:bad': 0 }), null, lib))!;
  expect([room.lost, room.art, room.picture]).toEqual([3, [], null]);
  expect(room.clip.objects.map((o) => o.asset)).toEqual(['starter:crate']);
  expect(room.clip.rooms).toBeDefined();
});

test('the pictures of its scatter areas are among those it brings', async () => {
  const lib = await library(), doc = house();
  const picks = ['starter:rock', 'user:new', 'user:missing'].map((asset) => ({ asset, more: false }));
  doc.scatter = [wood(doc, 'mixed', 5, 4, 1, { picks }), wood(doc, 'lost', 8, 4, 1, { picks: picks.slice(2) })];
  const small = mapOfClip(copyItems(doc, [...everything(doc), 'mixed', 'lost']).clip!, 'x', () => undefined), art = new Map([['user:new', { meta: meta('user:new'), bytes: new Uint8Array([1]) }]]);
  const room = (await readyRoom('r', readRoom(writeRoom([small], art, { name: 'x', w: 1, h: 1, saved: 0 }, new Uint8Array([1]))), null, lib))!;
  expect([room.art.map(([id]) => id), room.lost]).toEqual([['user:new'], 1]);
  expect(room.clip.areas.map((a) => a.picks.map((p) => p.asset))).toEqual([['starter:rock', 'user:new']]);
});

test('a room with nothing left is none', async () => {
  const lib = await library(), doc = house();
  doc.walls = [];
  delete doc.rooms;
  doc.objects = [crate('a', 4, 4, { asset: 'user:missing' })];
  doc.lights = [];
  doc.paths = [];
  expect(await readyRoom('r', saved(doc, {}), null, lib)).toBeNull();
});

test('nothing of the art in the app counts as missing', async () => {
  const lib = await library();
  for (const t of TEMPLATES) {
    const doc = t.build(), room = (await readyRoom(t.id, { docs: [doc], userAssets: new Map() }, null, lib))!;
    expect(room.lost, t.id).toBe(0);
    expect(clipIds(room.clip).length).toBeGreaterThan(10);
  }
});

test('a pack piece comes along with its versions, unless the library has it', async () => {
  const lib = await library(), doc = house(), tree = { meta: piece('room-tree'), bytes: new Uint8Array([1, 1]), more: [new Uint8Array([1, 2])] };
  doc.objects.push(crate('t', 4, 4, { asset: 'pack:test:room-tree', variant: 1 }));
  const small = mapOfClip(copyItems(doc, everything(doc)).clip!, 'x', () => undefined);
  const file = readRoom(writeRoom([small], new Map([[tree.meta.id, tree]]), { name: 'x', w: 1, h: 1, saved: 0 }, new Uint8Array([1])));
  const room = (await readyRoom('r', file, null, lib))!;
  expect([room.lost, room.art]).toEqual([0, [['pack:test:room-tree', tree]]]);
  expect(room.clip.objects.find((o) => o.asset === 'pack:test:room-tree')!.variant).toBe(1);
  lib.addArt(room.art);
  expect(lib.bytes('pack:test:room-tree', 1)).toEqual(new Uint8Array([1, 2]));
  expect((await readyRoom('r', file, null, lib))!.art).toEqual([]);
});

describe('a house with floors', () => {
  /** The house as it was picked on the floor `level`, saved with these pictures and opened again. */
  const savedHouse = (floors: Floor[], level: number, art: Record<string, number> = {}) => {
    const docs = mapsOfClip(copyHouse(pick(floors, level)!).clip, level, 'x', () => undefined);
    const stored = new Map(Object.entries(art).map(([id, b]) => [id, { meta: meta(id), bytes: new Uint8Array([b, 7]) }]));
    return readRoom(writeRoom(docs, stored, { name: 'x', w: 1, h: 1, saved: 0 }, new Uint8Array([1])));
  };
  const on = (floors: Floor[], level: number) => floors.find((f) => f.level === level)!.doc!;

  test.each([['the inn', inn], ['a house with a terrace', manor]])('%s is in the hand with all its floors, from whichever it was saved', async (_name, make) => {
    const lib = await library(), whole = copyHouse(pick(make(), 0)!).clip;
    for (const level of [0, 1, -1]) {
      const file = savedHouse(make(), level), room = (await readyRoom('r', file, 'blob:x', lib))!;
      sameClip(room.clip, whole, `from ${level}`);
      // The gaps between the boards are no picture that is missing.
      expect([room.lost, room.art]).toEqual([0, []]);
      expect(room.picture).toEqual({ url: 'blob:x', w: file.docs[0].width, h: file.docs[0].height });
    }
  });

  test('of cellars only the highest is in the hand', async () => {
    const cellars = building({ 0: map(24).doc, [-1]: roomsAt([2, 2, 6, 6]), [-2]: roomsAt([2, 2, 6, 6]) });
    on(cellars, -1).objects.push(crate('a', 4, 4));
    const room = (await readyRoom('r', savedHouse(cellars, -2), null, await library()))!;
    expect(room.clip.objects).toHaveLength(1);
    expect(room.clip.others!.map((o) => o.by)).toEqual([-1]);
  });

  test('pictures that only another floor uses come along, and those lost there are left out and counted, each once', async () => {
    const lib = await library(), floors = manor(), upper = on(floors, 1), cellar = on(floors, -1);
    upper.objects.push(crate('a', 11.5, 13.5, { asset: 'user:new' }), crate('b', 12.5, 13.5, { asset: 'user:bad' }));
    upper.paths!.push({ ...upper.paths![0], id: 'worn', texture: 'user:worn' });
    cellar.objects.push(crate('c', 15.5, 12.5, { asset: 'user:bad' }), crate('d', 16.5, 12.5, { asset: 'user:missing' }));
    cellar.scatter![1].picks = [{ asset: 'user:pebble', more: false }];
    const room = (await readyRoom('r', savedHouse(floors, 0, { 'user:new': 1, 'user:worn': 1, 'user:pebble': 1, 'user:bad': 0 }), null, lib))!;
    expect(room.art.map(([id]) => id).sort()).toEqual(['user:new', 'user:pebble', 'user:worn']);
    expect(room.lost).toBe(2);
    const own = [room.clip, ...room.clip.others!.map((o) => o.clip)].flatMap((c) => c.objects.map((o) => o.asset)).filter((a) => a.startsWith('user:'));
    expect(own).toEqual(['user:new']);
  });

  test('textures of rooms and boards on other floors too; a lost one is flagstone there, and a gap stays a gap', async () => {
    const lib = await library(), floors = manor();
    for (const [level, was, now] of [[2, 'starter:wood-planks', 'user:deck'], [-1, 'starter:flagstone', 'user:gone']] as const) {
      const { slots } = baseGround(on(floors, level));
      slots[slots.indexOf(was)] = now;
    }
    // A hole in the boards, a sixteenth of a square wide.
    setWeights(on(floors, 2), 13 * 16, 12 * 16, [1]);
    const at = (clip: Clip, by: number) => clip.others!.find((o) => o.by === by)!.clip;
    const room = (await readyRoom('r', savedHouse(floors, 0, { 'user:deck': 1 }), null, lib))!;
    expect([room.art.map(([id]) => id), room.lost]).toEqual([['user:deck'], 1]);
    expect(at(room.clip, 2).boards!.floor.textures).toEqual([GAP, 'user:deck']);
    expect(at(room.clip, -1).rooms!.floor.textures).toEqual(['starter:flagstone']);
    const lost = (await readyRoom('r', savedHouse(floors, 0), null, lib))!;
    expect([lost.art, lost.lost]).toEqual([[], 2]);
    expect(at(lost.clip, 2).boards!.floor.textures).toEqual([GAP, 'starter:flagstone']);
  });
});
