import type { MapDoc } from '../../../../src/model/types';
import { MapBuilder } from '../../../../src/templates/builder';

/** A ready-made room of a pack, laid out on squares 1..w and 1..h like the app's own ready-made rooms. */
export interface PackRoom {
  id: string;
  name: string;
  w: number;
  h: number;
  words: readonly string[];
  build(): MapDoc;
}

const hv = (name: string) => `pack:haunted-valley:${name}`;
const CANDLE = '#ffb060', COLD = '#a8c8ff';

function room(id: string, name: string, w: number, h: number, words: string[], lay: (b: MapBuilder) => MapBuilder): PackRoom {
  return { id, name, w, h, words, build: () => lay(new MapBuilder(name, w + 2, h + 2, hv('graveyard-ground'))).doc };
}

export const HAUNTED_VALLEY_ROOMS: readonly PackRoom[] = [
  room('lords-hall', "The lord's hall", 10, 9, ['throne', 'castle', 'feast', 'court'], (b) => b
    .room(1, 1, 10, 9, { floor: hv('dark-marble'), thickness: 'thick' }).paint(5, 3, 7, 10, hv('wine-carpet'))
    .opening('door', 5.5, 10).opening('door', 6.5, 10).opening('window', 1, 5.5).opening('window', 11, 5.5)
    .obj(hv('lords-throne'), 6, 2.6).obj(hv('candelabra'), 4.2, 2.5).obj(hv('candelabra'), 7.8, 2.5)
    .obj(hv('armour-suit'), 1.9, 2).obj(hv('armour-suit'), 10.1, 2)
    .obj(hv('feast-table'), 3, 6.4, 90).obj(hv('feast-table'), 9, 6.4, 90)
    .obj(hv('high-chair'), 4.35, 5.4, 90, 0.7).obj(hv('high-chair'), 4.35, 6.4, 90, 0.7).obj(hv('high-chair'), 4.35, 7.4, 90, 0.7)
    .obj(hv('high-chair'), 7.65, 5.4, 270, 0.7).obj(hv('high-chair'), 7.65, 6.4, 270, 0.7).obj(hv('high-chair'), 7.65, 7.4, 270, 0.7)
    .obj(hv('candle-cluster'), 1.8, 9.2, 0, 0.7, 0).obj(hv('candle-cluster'), 10.2, 9.2, 0, 0.7, 1)
    .light(4.2, 2.5, 5, CANDLE).light(7.8, 2.5, 5, CANDLE).light(6, 6.4, 5, CANDLE)),

  room('family-crypt', 'Family crypt', 9, 7, ['tomb', 'coffin', 'undead', 'burial'], (b) => b
    .room(1, 1, 9, 7, { floor: 'crypt-floor', thickness: 'thick' })
    .opening('door', 5.5, 8)
    .obj(hv('burial-niches'), 2.9, 1.85).obj(hv('burial-niches'), 8.1, 1.85).obj(hv('candle-cluster'), 5.5, 1.8, 0, 0.7, 1)
    .obj(hv('lords-tomb'), 5.5, 4.2).obj(hv('velvet-coffin'), 3.3, 4.2).obj(hv('coffin'), 7.7, 4.2, 0, 1, 0).obj(hv('coffin'), 9.25, 3.9, 4, 1, 1)
    .obj(hv('bone-heap'), 2, 7.05, 0, 0.6).obj(hv('giant-web'), 1.9, 3, 15, 0.4).obj(hv('rats'), 7.7, 7, 0, 0.9)
    .light(5.5, 1.9, 5, CANDLE)),

  room('mad-laboratory', 'Mad laboratory', 8, 7, ['alchemist', 'experiment', 'monster', 'surgeon'], (b) => b
    .room(1, 1, 8, 7, { floor: hv('cellar-brick'), thickness: 'thick' })
    .opening('door', 1, 4.5).opening('window', 5.5, 1)
    .obj(hv('strange-machine'), 5.4, 4.6, 0, 1.15).obj(hv('surgeon-table'), 7.6, 4.6)
    .obj(hv('alchemist-table'), 2.8, 1.9).obj(hv('jar-shelf'), 7.9, 1.9)
    .obj(hv('iron-cage'), 8.3, 7.2).obj(hv('iron-cage'), 7.15, 7.2).obj(hv('shackles'), 5.5, 7.2, 180, 0.8).obj(hv('web-cocoon'), 1.9, 7.1, 20, 0.9).obj(hv('bone-heap'), 3.3, 7.1, 0, 0.55)
    .light(5.4, 4.6, 5, COLD).light(2.8, 1.9, 4, CANDLE)),

  room('seers-parlour', "Seer's parlour", 7, 6, ['fortune', 'cards', 'medium', 'seance', 'study'], (b) => b
    .room(1, 1, 7, 6, { floor: hv('dark-parquet') })
    .opening('door', 4.5, 7).opening('window', 1, 3.5).opening('window', 8, 3.5)
    .obj(hv('crest-rug'), 4.5, 3.9, 0, 1.25).obj(hv('crystal-ball-table'), 4.5, 3.9, 0, 1.4).obj(hv('high-chair'), 3.2, 3.9, 270, 0.8).obj(hv('high-chair'), 5.8, 3.9, 90, 0.8)
    .obj(hv('card-table'), 6.9, 1.9).obj(hv('lectern'), 2, 1.9).obj(hv('drapes'), 4.5, 1.45, 0, 1.2).obj(hv('tall-clock'), 1.75, 6.2, 0, 0.9)
    .obj(hv('velvet-settee'), 6.7, 6.3, 180, 0.9).obj(hv('candle-cluster'), 3, 6.3, 0, 0.65, 0)
    .light(4.5, 3.9, 4, COLD).light(3, 6.3, 4, CANDLE)),

  room('ritual-chamber', 'Ritual chamber', 7, 8, ['cult', 'summoning', 'altar', 'circle'], (b) => b
    .room(1, 1, 7, 8, { floor: hv('chapel-tiles'), thickness: 'thick' })
    .opening('door', 4.5, 9)
    .obj(hv('dark-altar'), 4.5, 1.95, 0, 1.2).obj(hv('candelabra'), 2.3, 2).obj(hv('candelabra'), 6.7, 2)
    .obj(hv('summoning-circle'), 4.5, 5, 0, 1.15).obj(hv('lectern'), 2, 7.9).obj(hv('witch-cauldron'), 7, 7.9).obj(hv('candle-cluster'), 1.8, 5, 0, 0.6, 1).obj(hv('candle-cluster'), 7.2, 5, 0, 0.6, 1)
    .light(2.3, 2, 5, CANDLE).light(6.7, 2, 5, CANDLE).light(4.5, 5, 4, '#ff7050')),
];
