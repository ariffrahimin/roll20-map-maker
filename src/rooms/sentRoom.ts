import { unzipSync } from 'fflate';
import type { AssetMeta } from '../assets/types';
import { clipOfMap } from '../model/clipboard';
import { MAX_MAP_SIDE, MIN_MAP_SIDE, type MapDoc } from '../model/types';
import { NewerFormatError } from '../project/projectFile';
import { readRoom, readRoomInfo, roomName, ROOM_LABEL, type RoomInfo, type RoomMaps } from './roomFile';
import type { SavedRoom } from './savedRooms';

/** A saved room as a file to send. */
export const ROOM_FILTER = { name: 'Saved room', extensions: ['maproom'] };

/** Why a file can't be added, in words that follow its name: "is damaged." */
export class SentRoomError extends Error {}

/** How much a room's file may hold once it is unpacked, in bytes: more than rooms need, and what a computer can still hold. */
const MAX_UNPACKED = 500_000_000;
/** How much of a name is looked at, in characters: more than 60 letters need. */
const MAX_NAME = 1000;
/** Characters that are no letters: they break a line, or turn the words around them the other way. */
const NO_LETTERS = /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/gu;

/** The names of the files in a zip file, and how large they are together. Nothing is unpacked. */
function listed(data: Uint8Array): { names: Set<string>; size: number } {
  const names = new Set<string>();
  let size = 0;
  unzipSync(data, { filter: (f) => { names.add(f.name); size += f.originalSize; return false; } });
  return { names, size };
}

const isZip = (data: Uint8Array) => data[0] === 0x50 && data[1] === 0x4b;
/** Whether it starts as a WebP or PNG picture does, which are what the app makes. */
const isPicture = (b: Uint8Array) => [[0x52, 0x49, 0x46, 0x46], [0x89, 0x50, 0x4e, 0x47]].some((start) => start.every((c, i) => b[i] === c));
const isSide = (v: number, max: number) => Number.isInteger(v) && v >= MIN_MAP_SIDE && v <= max;

function isMeta({ name, group, category, pxPerSquare, width, height }: AssetMeta): boolean {
  return typeof name === 'string' && typeof group === 'string' && ['ground', 'object', 'roof'].includes(category) &&
    [pxPerSquare, width, height].every((n) => Number.isFinite(n) && n > 0);
}

/** How large the room is: as its map says, or as the label does where that can be. */
function sizeOf(doc: MapDoc, { w, h }: RoomInfo): { w: number; h: number } {
  const rooms = clipOfMap(doc)?.rooms;
  if (rooms) return { w: rooms.w, h: rooms.h };
  if (isSide(w, doc.width) && isSide(h, doc.height)) return { w, h };
  // A small map has a margin of one square.
  return { w: Math.max(1, doc.width - 2), h: Math.max(1, doc.height - 2) };
}

/**
 * What is in a file that somebody sent. Its label is read strictly, and what it says is held against the maps that are
 * there; its name is one line of at most 60 letters. Throws SentRoomError when it can't be added.
 */
export function checkRoomFile(data: Uint8Array): { info: RoomInfo; picture: Uint8Array | null } & RoomMaps {
  if (!isZip(data)) throw new SentRoomError("isn't a saved room.");
  try {
    const { names, size } = listed(data);
    if (!names.has(ROOM_LABEL)) throw new SentRoomError("isn't a saved room.");
    if (size > MAX_UNPACKED) throw new SentRoomError('is too large.');
    const maps = readRoom(data), { info, picture } = readRoomInfo(data)!;
    if (!maps.docs.every((d) => isSide(d.width, MAX_MAP_SIDE) && isSide(d.height, MAX_MAP_SIDE))) throw new SentRoomError('is damaged.');
    if (![...maps.userAssets.values()].every((a) => isMeta(a.meta))) throw new SentRoomError('is damaged.');
    const name = roomName(info.name.slice(0, MAX_NAME).replace(NO_LETTERS, ' ')) || 'Room';
    return { ...maps, info: { ...info, ...sizeOf(maps.docs[0], info), name }, picture: picture && isPicture(picture) ? picture : null };
  } catch (e) {
    if (e instanceof SentRoomError) throw e;
    throw new SentRoomError(e instanceof NewerFormatError ? 'was made by a newer version of Map Maker. Update the app, then add it again.' : 'is damaged.');
  }
}

/** Whether a file is a saved room. What is in it says so; its name does when it can't be opened. */
export function isRoomFile(name: string, data: Uint8Array): boolean {
  try {
    const { names } = listed(data);
    return names.has(ROOM_LABEL) && !names.has('project.json');
  } catch {
    return /\.maproom$/i.test(name);
  }
}

/** Names that Windows keeps for itself, also with something after a dot. */
const TAKEN = /^(con|prn|aux|nul|com\d|lpt\d) *(\.|$)/i;
/** In bytes; a file's name can have 255. */
const MAX_FILE_NAME = 200;

/** What a room's file is called: its name without what no file name can have. */
export function roomFileName(name: string): string {
  const letters = [...new Intl.Segmenter().segment(name.replace(NO_LETTERS, ' ').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' '))].map((s) => s.segment);
  while (new TextEncoder().encode(letters.join('')).length > MAX_FILE_NAME) letters.pop();
  // Windows drops dots at the end, and a dot at the start hides a file elsewhere.
  const plain = letters.join('').replace(/^[ .]+|[ .]+$/g, '');
  return `${!plain || TAKEN.test(plain) ? 'Room' : plain}.maproom`;
}

/** Adds the files that can be added, one after the other, and says what is wrong with each of the others. */
export async function addRoomFiles(saved: { addFile(data: Uint8Array): Promise<SavedRoom> }, files: { name: string; data: Uint8Array | null }[]): Promise<{ added: SavedRoom[]; refused: string[] }> {
  const added: SavedRoom[] = [], refused: string[] = [];
  for (const { name, data } of files) {
    try {
      if (data) added.push(await saved.addFile(data));
      else refused.push(`${name} can't be opened.`);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      refused.push(e instanceof SentRoomError ? `${name} ${why}` : `${name} can't be kept. ${why}`);
    }
  }
  return { added, refused };
}
