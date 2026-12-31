import { expect, test, vi } from 'vitest';
import { AssetLibrary } from '../../../src/assets/library';
import { clipIds, copyItems } from '../../../src/model/clipboard';
import type { MapDoc } from '../../../src/model/types';
import type { Platform } from '../../../src/platform/types';
import { loadProject } from '../../../src/project/projectFile';
import { writeRoom } from '../../../src/rooms/roomFile';
import { mapOfClip } from '../../../src/rooms/roomMap';
import { readyRoom } from '../../../src/rooms/takeRoom';
import { TEMPLATES } from '../../../src/templates/templates';
import { piece } from '../assets/packPiece';
import { crate, house } from '../model/items';
import { wood } from '../model/woods';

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
  return loadProject(writeRoom(small, stored, { format: 1, name: 'x', w: 1, h: 1, saved: 0 }, new Uint8Array([1])));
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
  const room = (await readyRoom('r', loadProject(writeRoom(small, art, { format: 1, name: 'x', w: 1, h: 1, saved: 0 }, new Uint8Array([1]))), null, lib))!;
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
    const doc = t.build(), room = (await readyRoom(t.id, { doc, userAssets: new Map() }, null, lib))!;
    expect(room.lost, t.id).toBe(0);
    expect(clipIds(room.clip).length).toBeGreaterThan(10);
  }
});

test('a pack piece comes along with its versions, unless the library has it', async () => {
  const lib = await library(), doc = house(), tree = { meta: piece('room-tree'), bytes: new Uint8Array([1, 1]), more: [new Uint8Array([1, 2])] };
  doc.objects.push(crate('t', 4, 4, { asset: 'pack:test:room-tree', variant: 1 }));
  const small = mapOfClip(copyItems(doc, everything(doc)).clip!, 'x', () => undefined);
  const file = loadProject(writeRoom(small, new Map([[tree.meta.id, tree]]), { format: 1, name: 'x', w: 1, h: 1, saved: 0 }, new Uint8Array([1])));
  const room = (await readyRoom('r', file, null, lib))!;
  expect([room.lost, room.art]).toEqual([0, [['pack:test:room-tree', tree]]]);
  expect(room.clip.objects.find((o) => o.asset === 'pack:test:room-tree')!.variant).toBe(1);
  lib.addArt(room.art);
  expect(lib.bytes('pack:test:room-tree', 1)).toEqual(new Uint8Array([1, 2]));
  expect((await readyRoom('r', file, null, lib))!.art).toEqual([]);
});
