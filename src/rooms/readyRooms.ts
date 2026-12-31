import { STARTER_PROPS } from '../assets/starterArt';
import { clipOfMap, type Clip } from '../model/clipboard';
import { houseOf, type Floor } from '../model/house';
import { copyHouse } from '../model/houseClip';
import { pickRooms } from '../model/roomPick';
import { roomsOf } from '../model/rooms';
import type { MapDoc } from '../model/types';
import { MapBuilder } from '../templates/builder';
import { crossingInn } from '../templates/maps/crossingInn';
import type { MapTemplate } from '../templates/templates';
import { mapOfClip, mapsOfClip, type SizeOf } from './roomMap';

/** A room that comes with the app. */
export interface ReadyRoom {
  id: string;
  name: string;
  /** Its size in squares. */
  w: number;
  h: number;
  /** What else it is found by. */
  words: readonly string[];
  /** The room as a small map of its own, the same every time; of a house its ground floor. */
  build(): MapDoc;
  /** A house's other floors, as `mapsOfClip` gives them. */
  others?(): MapDoc[];
  /** How many floors a house has. */
  floors?: number;
}

const sizeOf: SizeOf = (id) => STARTER_PROPS[id.replace(/^starter:/, '')];
const WARM = '#ffb070', FIRE = '#ff9a50';
/** Versions of the sarcophagus. */
const CLOSED = 0, OPEN = 1;

/** Laid out by hand on squares 1..w and 1..h, so that a room's outer walls run along 1 and w + 1. */
function room(id: string, name: string, w: number, h: number, words: string[], lay: (b: MapBuilder) => MapBuilder): ReadyRoom {
  return {
    id, name, w, h, words,
    build: () => mapOfClip(clipOfMap(lay(new MapBuilder(name, w + 2, h + 2, 'grass')).doc)!, name, sizeOf),
  };
}

/** The rooms of a clip without roofs, so that they are set down as their picture shows them, and with wall in their openings: what those led to is not in it. */
const closed = (clip: Clip): Clip =>
  (clip.rooms ? { ...clip, rooms: { ...clip.rooms, roofs: new Uint8Array(clip.rooms.roofs.length), walls: clip.rooms.walls.map((e) => (e.kind === 'opening' ? { ...e, kind: 'wall' } : e)) } } : clip);

/** The house of a finished map, whose rooms on the ground floor are all its own, with all its floors. */
function house(t: MapTemplate, name: string): MapDoc[] {
  const { above, below } = t.others!();
  const floor = (doc: MapDoc, level: number): Floor => {
    doc.floor = { building: t.id, level, ...(level > 0 && { open: true }) };
    return { id: `${level}`, level, name: doc.name, doc };
  };
  const ground = t.build(), floors = [floor(ground, 0), ...above.map((d, i) => floor(d, i + 1)), ...below.map((d, i) => floor(d, -i - 1))];
  const rooms = [...new Set(roomsOf(ground).ids)].filter((id) => id);
  const { clip } = copyHouse(houseOf(floors, '0', pickRooms(ground, rooms))!);
  return mapsOfClip({ ...closed(clip), others: clip.others!.map((o) => ({ ...o, clip: closed(o.clip) })) }, 0, name, sizeOf);
}

const INN = 'Crossing Inn';

export const READY_ROOMS: readonly ReadyRoom[] = [
  {
    id: 'crossing-inn', name: INN, w: 12, h: 6, floors: 3, words: ['tavern', 'house', 'taproom', 'bedrooms', 'cellar'],
    build: () => house(crossingInn, INN)[0],
    others: () => house(crossingInn, INN).slice(1),
  },

  room('tavern-bar', 'Tavern bar', 8, 6, ['inn', 'pub', 'taproom', 'drink'], (b) => b
    .room(1, 1, 8, 6, { floor: 'wood-planks' })
    .opening('door', 5.5, 7).opening('window', 2.5, 7).opening('window', 7.5, 7).opening('window', 7.5, 1)
    // Behind the bar.
    .obj('keg-rack', 2.3, 1.65).obj('keg-rack', 4.3, 1.65).obj('barrel', 5.75, 1.65, 0, 0.8, 0)
    .obj('bar-counter', 3.6, 3.2).obj('stool', 2.6, 4, 0, 0.65).obj('stool', 3.6, 4, 0, 0.65).obj('stool', 4.6, 4, 0, 0.65)
    // The guests' side, by the fire.
    .obj('hearth', 8.35, 3, 90).obj('table', 2.4, 5.7).obj('stool', 1.95, 6.45, 0, 0.6).obj('stool', 2.9, 6.45, 0, 0.6).obj('stool', 2.4, 4.95, 0, 0.6)
    .obj('round-table', 7.6, 5.5, 0, 0.7).obj('stool', 7.6, 4.5, 0, 0.6).obj('stool', 8.5, 5.9, 0, 0.6).obj('stool', 6.6, 5.9, 0, 0.6)
    .light(8, 3, 4, WARM).light(3.6, 3, 4)),

  room('bedroom', 'Bedroom', 6, 5, ['inn', 'chamber', 'sleep'], (b) => b
    .room(1, 1, 6, 5, { floor: 'wood-planks' })
    .opening('door', 2.5, 6).opening('window', 1, 4.5).opening('window', 7, 4.5)
    .obj('large-rug', 4, 3.6)
    .obj('double-bed', 4, 2.2).obj('chest', 4.4, 5.4, 0, 0.8).obj('wardrobe', 1.65, 2.4, 270)
    .obj('desk', 6.35, 4.5, 90).obj('chair', 5.55, 4.5, 270, 0.75).obj('hearth', 6.35, 2.3, 90)
    .light(6, 2.3, 4, WARM).light(4, 3.6, 3)),

  room('kitchen', 'Kitchen', 6, 5, ['cook', 'pantry', 'food'], (b) => b
    .room(1, 1, 6, 5, { floor: 'flagstone' })
    .opening('door', 2.5, 6).opening('window', 5.5, 1).opening('window', 7, 3.5)
    .obj('stove', 1.7, 1.7).obj('cauldron', 2.95, 1.75, 0, 0.9).obj('kitchen-counter', 5.6, 1.65)
    .obj('kitchen-counter', 4.4, 3.5).obj('stool', 4.4, 4.3, 0, 0.65).obj('larder-shelf', 1.55, 3.6, 270)
    .obj('barrel', 6.4, 5.4, 0, 0.9, 1).obj('barrel', 5.5, 5.45, 0, 0.8, 0).obj('crate', 6.4, 4.5, 0, 0.8, 1)
    .light(2, 2, 4, WARM).light(4.4, 3.5, 4)),

  room('study', 'Study', 5, 5, ['library', 'office', 'wizard', 'books'], (b) => b
    .room(1, 1, 5, 5, { floor: 'wood-planks' })
    .opening('door', 3.5, 6).opening('window', 1, 4.5)
    .obj('round-rug', 3.5, 3.5, 0, 1.2)
    .obj('bookshelf', 2.2, 1.5).obj('bookshelf', 4.8, 1.5).obj('bookshelf', 5.5, 3.1, 90)
    .obj('armchair', 3.5, 2.5, 0, 0.8).obj('desk', 3.5, 3.4)
    .obj('bookshelf', 1.5, 3, 270).obj('armchair', 1.8, 4.65, 270, 0.8).obj('chest', 5.35, 5.4, 0, 0.8)
    .light(3.5, 3.2, 4).light(1.8, 4.2, 3)),

  room('guard-post', 'Guard post', 6, 5, ['barracks', 'armory', 'armoury', 'soldiers'], (b) => b
    .room(1, 1, 6, 5, { floor: 'flagstone', style: 'rough' })
    .opening('door', 2.5, 6).opening('window', 1, 3.5)
    .obj('weapon-rack', 2.2, 1.65).obj('weapon-rack', 4.2, 1.65)
    .obj('bed', 6.3, 2.2).obj('bed', 6.3, 4.4)
    .obj('table', 3.2, 3.5).obj('stool', 2.7, 2.75, 0, 0.6).obj('stool', 3.8, 4.25, 0, 0.6).obj('stool', 1.8, 3.5, 0, 0.6)
    .obj('chest', 5.2, 5.4, 0, 0.8).obj('barrel', 4.15, 5.4, 0, 0.8, 0).obj('torch-stand', 1.6, 5.4, 0, 0.7)
    .light(1.6, 5.4, 4, WARM).light(3.2, 3.4, 4)),

  room('chapel', 'Chapel', 7, 10, ['church', 'temple', 'shrine'], (b) => {
    b.room(1, 1, 7, 10, { floor: 'flagstone' })
      .opening('door', 4.5, 11)
      .opening('window', 1, 5.5).opening('window', 1, 8.5).opening('window', 8, 5.5).opening('window', 8, 8.5)
      .obj('carpet-runner', 4.5, 4.7).obj('carpet-runner', 4.5, 7.7)
      .obj('altar', 4.5, 2.6).obj('banner', 3.1, 1.7).obj('banner', 5.9, 1.7).obj('statue', 4.5, 1.65, 0, 0.9)
      .obj('brazier', 2.7, 2.9, 0, 0.75).obj('brazier', 6.3, 2.9, 0, 0.75);
    for (const y of [5.4, 6.5, 7.6, 8.7]) b.obj('bench', 3.05, y, 0, 0.85).obj('bench', 5.95, y, 0, 0.85);
    return b.obj('pillar', 1.75, 4.1, 0, 0.9, 0).obj('pillar', 7.25, 4.1, 0, 0.9, 1).obj('pillar', 1.75, 10.1, 0, 0.9, 1).obj('pillar', 7.25, 10.1, 0, 0.9, 0)
      .light(2.7, 2.9, 4, WARM).light(6.3, 2.9, 4, WARM).light(4.5, 7.5, 5);
  }),

  room('cells', 'Cells', 9, 6, ['jail', 'prison', 'dungeon'], (b) => b
    .room(1, 1, 3, 3, { floor: 'crypt-floor', style: 'rough' }).room(4, 1, 6, 3, { floor: 'crypt-floor', style: 'rough' }).room(7, 1, 9, 3, { floor: 'crypt-floor', style: 'rough' })
    .room(1, 4, 9, 6, { floor: 'flagstone', style: 'rough' })
    .opening('door', 2.5, 4).opening('door', 5.5, 4).opening('door', 8.5, 4).opening('door', 5.5, 7)
    .obj('bedroll', 1.7, 2.2, 0, 0.9).obj('bones', 3.25, 1.8, 30, 0.7, 1)
    .obj('bedroll', 6.3, 2.2, 0, 0.9).obj('floor-grate', 4.7, 1.8, 0, 0.8)
    .obj('bedroll', 8.4, 1.7, 90, 0.9).obj('bones', 9.3, 2.8, 200, 0.7, 2)
    .obj('table', 8.4, 6).obj('stool', 8, 5.25, 0, 0.6).obj('stool', 7.1, 6.1, 0, 0.6)
    .obj('weapon-rack', 2.3, 6.35).obj('chest', 3.9, 6.4, 0, 0.75).obj('torch-stand', 1.6, 4.65, 0, 0.7).obj('torch-stand', 9.45, 4.65, 0, 0.7)
    .light(1.6, 4.65, 4, WARM).light(9.45, 4.65, 4, WARM)),

  room('crypt', 'Crypt', 7, 7, ['tomb', 'grave', 'undead'], (b) => b
    .room(1, 1, 7, 7, { floor: 'crypt-floor' })
    .opening('door', 4.5, 8)
    .obj('sarcophagus', 4.5, 2.7, 0, 1.2, CLOSED).obj('sarcophagus', 1.9, 4, 0, 0.9, OPEN).obj('sarcophagus', 7.1, 4, 0, 0.9, CLOSED)
    .obj('pillar', 3, 5.2, 0, 0.9, 0).obj('pillar', 6, 5.2, 0, 0.9, 1)
    .obj('brazier', 3.1, 1.9, 0, 0.75).obj('brazier', 5.9, 1.9, 0, 0.75)
    .obj('cobweb', 1.6, 1.6, 0, 0.9).obj('cobweb', 7.4, 1.6, 90, 0.9).obj('cobweb', 7.4, 7.4, 180, 0.9)
    .obj('bones', 2.5, 6.9, 40, 0.8, 1).obj('rubble', 1.7, 6.2, 0, 0.7, 1)
    .light(3.1, 1.9, 4, WARM).light(5.9, 1.9, 4, WARM)),

  room('stable', 'Stable', 8, 6, ['horses', 'barn', 'farm'], (b) => b
    .room(1, 1, 8, 6, { floor: 'dirt', style: 'wood' })
    .opening('door', 5.5, 7).opening('door', 6.5, 7).opening('window', 2, 1).opening('window', 6, 1)
    // Three stalls along the back, the first one open.
    .obj('fence', 3, 2.1, 90).obj('fence', 5, 2.1, 90).obj('fence', 7, 2.1, 90).obj('gate', 4, 3.1).obj('gate', 6, 3.1)
    .obj('hay-bale', 1.7, 1.7, 0, 0.8).obj('hay-bale', 3.7, 1.7, 40, 0.8).obj('hay-bale', 5.7, 1.7, 80, 0.8)
    .obj('hay-bale', 8.35, 1.7).obj('hay-bale', 7.7, 2.5, 60, 0.9).obj('hay-bale', 8.4, 2.9, 20)
    .obj('cart', 2.9, 5.4, 90, 0.95).obj('barrel', 8.4, 6.4, 0, 0.9, 1).obj('crate', 8.4, 5.4, 0, 0.9, 0)
    .light(5, 4.4, 5).light(2, 4.2, 3)),

  room('campsite', 'Campsite', 8, 7, ['camp', 'tent', 'fire', 'bandits'], (b) => b
    .obj('large-tent', 3, 2.5).obj('tent', 7.9, 2.4, 20)
    .obj('campfire', 5.3, 5.2).obj('fallen-log', 5.3, 6.8, 4).obj('stump', 6.9, 5.3, 0, 0.8).obj('fallen-log', 5.6, 3.9, 176, 0.6)
    .obj('bedroll', 2.2, 5.3, 75).obj('bedroll', 2.8, 6.6, 60).obj('woodpile', 8, 6.4, 100, 0.8).obj('crate', 7.9, 4.2, 12, 0.8, 1)
    .light(5.3, 5.2, 6, FIRE)),
];
