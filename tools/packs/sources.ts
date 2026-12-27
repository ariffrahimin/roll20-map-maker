// The art packs there are, by id.
import { HAUNTED_VALLEY } from '../art/packs/hauntedValley';
import { HAUNTED_VALLEY_INFO } from '../art/packs/hauntedValleyInfo';
import { castleNightfall } from '../art/packs/maps/castleNightfall';
import { hollowChapel } from '../art/packs/maps/hollowChapel';
import { HAUNTED_VALLEY_ROOMS } from '../art/packs/rooms/hauntedValley';
import type { PackSource } from './buildPack';
import { SMALL_PACK } from './smallPack';

export const SOURCES: Record<string, PackSource> = {
  'haunted-valley': {
    name: 'Haunted Valley', version: 1, needs: '0.10.0',
    blurb: 'Graveyards, a dark castle, crypts and a dead forest.',
    pieces: HAUNTED_VALLEY, info: HAUNTED_VALLEY_INFO, rooms: HAUNTED_VALLEY_ROOMS,
    maps: [
      { id: 'hollow-chapel', blurb: 'A ruined chapel, its graveyard, and a circle drawn where nobody prays any more.', build: hollowChapel },
      { id: 'castle-nightfall', blurb: "The lord's hall, his private rooms, and the crypt under the towers.", build: castleNightfall },
    ],
  },
  'small-pack': SMALL_PACK,
};
