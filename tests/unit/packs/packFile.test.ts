import { strToU8, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import { MAX_ASSET_SIDE } from '../../../src/assets/library';
import { mapEntries } from '../../../src/project/projectFile';
import { PackError, atLeast, readPack } from '../../../src/packs/packFile';
import { FLOORS, picture, tinyMap, tinyZip, under, withFloors } from './makePack';

const APP = '0.10.0';
function problem(zip: Uint8Array): { kind: string; needs?: string } | null {
  try {
    readPack(zip, APP);
    return null;
  } catch (e) {
    if (!(e instanceof PackError)) throw e;
    return { kind: e.kind, ...(e.needs ? { needs: e.needs } : {}) };
  }
}

test('a pack gives its art, its maps and its rooms', () => {
  const pack = readPack(tinyZip(), APP);
  expect(pack.info).toEqual({ id: 'tiny', name: 'Tiny pack', version: 1, needs: '0.10.0', blurb: 'A few things.' });
  expect(pack.cover).toEqual(picture(5));
  expect(pack.art).toEqual([
    ['pack:tiny:tree', { meta: { id: 'pack:tiny:tree', name: 'Tree', category: 'object', group: 'Tiny pack', pxPerSquare: 256, width: 512, height: 768, words: ['oak'] }, bytes: picture(1), more: [picture(2)] }],
    ['pack:tiny:lawn', { meta: { id: 'pack:tiny:lawn', name: 'Lawn', category: 'ground', group: 'Tiny pack', pxPerSquare: 256, width: 1536, height: 1536, flat: true }, bytes: picture(3) }],
  ]);
  const [map] = pack.maps, [room] = pack.rooms;
  expect([map.id, map.name, map.w, map.h, map.blurb, map.picture]).toEqual(['glade', 'Glade', 6, 5, 'A tree.', picture(4)]);
  expect([room.id, room.name, room.w, room.h, room.words, room.picture]).toEqual(['hut', 'Hut', 4, 3, ['cabin'], null]);
  expect(map.build()).toEqual(tinyMap());
});

test('a map is a new one each time', () => {
  const { maps: [map] } = readPack(tinyZip(), APP), a = map.build(), b = map.build();
  a.objects[0].pos.x = 5;
  const first = a.layers[0];
  if (first.kind === 'paint' && first.ground) { first.ground.weights[0].fill(7); first.ground.slots[0] = 'x'; }
  expect(b).toEqual(tinyMap());
  expect(map.build()).toEqual(tinyMap());
});

test('a map can have floors above and below it, each from the ground outwards', () => {
  const { maps: [map] } = readPack(tinyZip(withFloors), APP), { above, below } = map.others!();
  expect([map.floors, above.map((d) => d.name), below.map((d) => d.name)]).toEqual([4, ['Glade, treetop'], ['Glade, roots', 'Glade, deep roots']]);
  expect(above[0]).toEqual(tinyMap('Glade, treetop'));
  above[0].objects.length = 0;
  expect(map.others!().above[0]).toEqual(tinyMap('Glade, treetop'));
  const [plain] = readPack(tinyZip(), APP).maps;
  expect([plain.floors, plain.others]).toEqual([1, undefined]);
});

test('no map out of a pack says that it is a floor of a building', () => {
  const floor = { building: 'elsewhere', level: 1, open: true as const };
  const pack = readPack(tinyZip((p) => {
    withFloors(p);
    for (const dir of ['maps/glade', 'floors/glade/1', 'rooms/hut']) Object.assign(p.files, under(dir, mapEntries({ ...tinyMap(), floor })));
  }), APP);
  expect([pack.maps[0].build(), pack.maps[0].others!().above[0], pack.rooms[0].build()].map((d) => 'floor' in d)).toEqual([false, false, false]);
});

test('what is no pack, or not whole, is damaged', () => {
  const cases: Record<string, Uint8Array> = {
    'not a zip': new Uint8Array([1, 2, 3]),
    'cut in half': tinyZip().slice(0, 400),
    'no label': zipSync({ 'x.txt': strToU8('x') }),
    'a label that is no JSON': zipSync({ 'pack.json': strToU8('{') }),
    'a label that is a list': zipSync({ 'pack.json': strToU8('[]') }),
    'a piece without its picture': tinyZip(({ files }) => void delete files['art/tree-2.webp']),
    'an empty picture': tinyZip(({ files }) => void (files['art/tree.webp'] = new Uint8Array())),
    'a pack id with a slash': tinyZip(({ label }) => void (label.id = 'a/b')),
    'a piece id with dots': tinyZip(({ label }) => void (label.pieces[0].id = '..')),
    'the same piece twice': tinyZip(({ label }) => void label.pieces.push(label.pieces[0])),
    'a picture too large': tinyZip(({ label }) => void (label.pieces[0].width = MAX_ASSET_SIDE + 1)),
    'a piece without a size': tinyZip(({ label }) => void (label.pieces[0].w = 0)),
    'a kind nobody knows': tinyZip(({ label }) => void (label.pieces[0].category = 'roof')),
    'no name': tinyZip(({ label }) => void delete label.name),
    'a version that is none': tinyZip(({ label }) => void (label.version = 1.5)),
    'a map with a piece the pack lacks': tinyZip(({ files }) => void Object.assign(files, under('maps/glade', mapEntries(tinyMap('Glade', 'pack:tiny:gone'))))),
    "a map with somebody's own picture": tinyZip(({ files }) => void Object.assign(files, under('maps/glade', mapEntries(tinyMap('Glade', 'user:abc'))))),
    "a map that can't be read": tinyZip(({ files }) => void (files['maps/glade/map.json'] = strToU8('{'))),
    'a map that is not there': tinyZip(({ files }) => void delete files['maps/glade/map.json']),
    'a floor that is not there': tinyZip((p) => { withFloors(p); delete p.files['floors/glade/-2/map.json']; }),
    "a floor that can't be read": tinyZip((p) => { withFloors(p); p.files['floors/glade/1/map.json'] = strToU8('{'); }),
    'a floor with a piece the pack lacks': tinyZip((p) => { withFloors(p); Object.assign(p.files, under('floors/glade/-1', mapEntries(tinyMap('Glade', 'pack:tiny:gone')))); }),
    ...Object.fromEntries([{ above: 0, below: 0 }, { above: 1.5, below: 0 }, { above: 10, below: 0 }, { above: 1 }, { above: 1, below: -1 }, 'two', null].map((floors) =>
      [`floors that say ${JSON.stringify(floors)}`, tinyZip((p) => { withFloors(p); p.label.maps[0].floors = floors; })])),
    'the same room twice': tinyZip(({ label }) => void label.rooms.push(label.rooms[0])),
  };
  for (const [what, zip] of Object.entries(cases)) expect(problem(zip), what).toEqual({ kind: 'damaged' });
  expect([problem(tinyZip()), problem(tinyZip(withFloors)), FLOORS]).toEqual([null, null, { above: 1, below: 2 }]);
});

test('a pack for a later app says which, even when nothing else of it can be understood', () => {
  expect(problem(tinyZip(({ label }) => void (label.needs = '0.11.0')))).toEqual({ kind: 'newer', needs: '0.11.0' });
  expect(problem(tinyZip(({ label }) => void Object.assign(label, { needs: '0.11.0', pieces: 'elsewhere' })))).toEqual({ kind: 'newer', needs: '0.11.0' });
  expect(problem(tinyZip(({ label }) => void Object.assign(label, { format: 2, needs: '0.12.0', maps: 7 })))).toEqual({ kind: 'newer', needs: '0.12.0' });
  expect(problem(tinyZip(({ label }) => void Object.assign(label, { format: 2, needs: undefined })))).toEqual({ kind: 'newer' });
});

test('versions are compared number by number', () => {
  expect([atLeast('0.10.0', '0.9.1'), atLeast('1.0.0', '0.10.0'), atLeast('0.10.0', '0.10.0')]).toEqual([true, true, true]);
  expect([atLeast('0.9.9', '0.10.0'), atLeast('0.10.0', '0.10.1')]).toEqual([false, false]);
});
