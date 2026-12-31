// The art packs there are, by id. Private ones come from the private repository, where it is checked out.
import { HAUNTED_VALLEY } from '../art/packs/hauntedValley';
import { HAUNTED_VALLEY_INFO } from '../art/packs/hauntedValleyInfo';
import { castleNightfall } from '../art/packs/maps/castleNightfall';
import { hollowChapel } from '../art/packs/maps/hollowChapel';
import { HAUNTED_VALLEY_ROOMS } from '../art/packs/rooms/hauntedValley';
import type { Piece } from '../art/pieces';
import type { PackSource } from './buildPack';
import { SMALL_PACK } from './smallPack';

/** By the pack's id, which is the name of its folder. */
const byId = <T>(found: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(found).map(([path, v]) => [path.split('/')[2], v]));

/** What each private pack there is asks the painter for. */
export const PRIVATE_PIECES = byId(import.meta.glob<Piece[]>('/private-packs/*/pieces.ts', { eager: true, import: 'default' }));
export const PRIVATE_SOURCES = byId(import.meta.glob<PackSource>('/private-packs/*/pack.ts', { eager: true, import: 'default' }));

const OPEN: Record<string, PackSource> = {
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

for (const id of Object.keys(PRIVATE_SOURCES)) if (OPEN[id]) throw new Error(`There are two packs called ${id}`);
export const SOURCES: Record<string, PackSource> = { ...OPEN, ...PRIVATE_SOURCES };
