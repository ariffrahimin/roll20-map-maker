import { strFromU8, unzipSync } from 'fflate';
import type { AssetMeta } from '../assets/types';
import { clipOfMap } from '../model/clipboard';
import { CELLS_PER_SQUARE } from '../model/scatterMask';
import { gmKnows } from '../model/secrets';
import { MAX_MAP_SIDE, MIN_MAP_SIDE, type MapDoc } from '../model/types';
import { carriedArt, NewerFormatError } from '../project/projectFile';
import { mapFits, pictureFits, takesTooLong } from './roomLimits';
import { isNewerRoom, readRoom, readRoomInfo, roomName, ROOM_LABEL, type RoomInfo, type RoomMaps } from './roomFile';
import { MAX_PX } from './roomPicture';
import type { SavedRoom } from './savedRooms';

/** A saved room as a file to send. */
export const ROOM_FILTER = { name: 'Saved room', extensions: ['maproom'] };

/** Why a file can't be added, in words that follow its name: "is damaged." */
export class SentRoomError extends Error {}
const TOO_LARGE = 'is too large.', NEWER = 'was made by a newer version of Map Maker. Update the app, then add it again.';

/** How much a room's file may hold once it is unpacked, in bytes, pictures and painted layers together: more than rooms need, and what a computer can still hold. */
const MAX_UNPACKED = 500_000_000;
/** The same for its lists alone, which take many times that when they are read. */
const MAX_LISTS = 5_000_000;
/** How much the scatter areas of its maps may take when they are read, in bytes: each has a mask of the whole map. */
const MAX_MASKS = 200_000_000;
/** How many layers a map may have: every thing on it looks for its own among them. */
const MAX_LAYERS = 1000;
/** How much of a name is looked at, in characters: more than 60 letters need. */
const MAX_NAME = 1000;
/** Characters that break a line or stand for nothing. */
const BREAKS = /[\p{Cc}\p{Cs}\s]+/gu;
/** Characters that aren't seen, or turn the words around them the other way. What joins two emoji or gives one its colour stays, and what parts two letters, as Persian does. */
const UNSEEN = /(?!(?<=[\p{Extended_Pictographic}\p{EMod}\ufe0f])\u200d(?=\p{Extended_Pictographic})|(?<=\p{Emoji})\ufe0f|(?<=\p{L}\p{M}*)\u200c(?=\p{L}))[\p{Cf}\p{DI}]/gu;
/** Marks on a letter beyond those that a language needs. */
const MANY_MARKS = /(\p{M}{4})\p{M}+/gu;

/** A text from somebody else on one line, without what isn't seen; '' when nothing can be seen. */
function plainText(text: string): string {
  const plain = text.replace(BREAKS, ' ').replace(UNSEEN, '').replace(MANY_MARKS, '$1');
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(plain.replace(/\u2800/g, '')) ? plain : '';
}

/** The names of the files in a zip file, and how large they are together. Nothing is unpacked. */
function listed(data: Uint8Array): { names: Set<string>; size: number; lists: number; label: number } {
  const names = new Set<string>();
  let size = 0, lists = 0, label = 0;
  unzipSync(data, { filter: (f) => {
    names.add(f.name);
    size += f.originalSize;
    if (f.name.endsWith('.json')) lists += f.originalSize;
    if (f.name === ROOM_LABEL) label += f.originalSize;
    return false;
  } });
  return { names, size, lists, label };
}

/** How much the masks of the scatter areas on all its maps take once they are read, in bytes, as the maps themselves say. Only their lists are read; one with too many layers is refused. */
function masksOf(data: Uint8Array): number {
  const files = unzipSync(data, { filter: (f) => /^(floors\/-?\d+\/)?map\.json$/.test(f.name) });
  let bytes = 0;
  for (const file of Object.values(files)) {
    const map = JSON.parse(strFromU8(file));
    // One of a later version is refused before anything is built.
    if (map?.version > 2) continue;
    if (!isSide(map?.width, MAX_MAP_SIDE) || !isSide(map.height, MAX_MAP_SIDE)) throw new SentRoomError('is damaged.');
    if (Array.isArray(map.layers) && map.layers.length > MAX_LAYERS) throw new SentRoomError(TOO_LARGE);
    if (Array.isArray(map.scatter)) bytes += map.scatter.length * map.width * map.height * CELLS_PER_SQUARE ** 2;
  }
  return bytes;
}

const isZip = (data: Uint8Array) => data[0] === 0x50 && data[1] === 0x4b;

/** How large a WebP or PNG picture is, from its first bytes: these are the two kinds the app makes. Null for anything else. */
function pictureSize(b: Uint8Array): { w: number; h: number } | null {
  if (b.length < 24) return null;
  const word = (at: number) => strFromU8(b.subarray(at, at + 4), true), le = (at: number, n: number) => b.subarray(at, at + n).reduceRight((v, c) => v * 256 + c, 0);
  const be = (at: number) => b.subarray(at, at + 4).reduce((v, c) => v * 256 + c, 0);
  if (word(0) === '\x89PNG' && word(12) === 'IHDR') return { w: be(16), h: be(20) };
  if (word(0) !== 'RIFF' || word(8) !== 'WEBP') return null;
  switch (word(12)) {
    case 'VP8 ': return { w: le(26, 2) & 0x3fff, h: le(28, 2) & 0x3fff };
    case 'VP8L': return { w: (le(21, 2) & 0x3fff) + 1, h: ((le(22, 3) >> 6) & 0x3fff) + 1 };
    case 'VP8X': return { w: le(24, 3) + 1, h: le(27, 3) + 1 };
    default: return null;
  }
}

/** Whether it is a picture as large as the app makes them for rooms, or smaller. */
function isRoomPicture(picture: Uint8Array): boolean {
  const size = pictureSize(picture);
  return !!size && isSide(size.w, MAX_PX) && isSide(size.h, MAX_PX);
}

const isSide = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= MIN_MAP_SIDE && v <= max;

function isMeta(meta: AssetMeta): boolean {
  const { name, group, category, pxPerSquare, width, height } = meta;
  return typeof name === 'string' && typeof group === 'string' && ['ground', 'object', 'roof'].includes(category) &&
    [pxPerSquare, width, height].every(Number.isFinite) && pictureFits(meta);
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
    const { names, size, lists, label } = listed(data);
    if (!names.has(ROOM_LABEL)) throw new SentRoomError("isn't a saved room.");
    // Before anything else: what a later version changed may not be readable here.
    if (label <= MAX_LISTS && isNewerRoom(data)) throw new SentRoomError(NEWER);
    if (size > MAX_UNPACKED || lists > MAX_LISTS || masksOf(data) > MAX_MASKS) throw new SentRoomError(TOO_LARGE);
    const maps = readRoom(data), { info, picture } = readRoomInfo(data)!;
    // Before anything is worked out from where things are.
    if (![...maps.userAssets.values()].every((a) => isMeta(a.meta)) || !maps.docs.every(mapFits)) throw new SentRoomError('is damaged.');
    if (takesTooLong(maps)) throw new SentRoomError(TOO_LARGE);
    const name = roomName(plainText(info.name.slice(0, MAX_NAME))) || 'Room';
    return { ...maps, info: { ...info, ...sizeOf(maps.docs[0], info), name }, picture: picture && isRoomPicture(picture) ? picture : null };
  } catch (e) {
    if (e instanceof SentRoomError) throw e;
    throw new SentRoomError(e instanceof NewerFormatError ? NEWER : 'is damaged.');
  }
}

/** What is good to know of a room's file before it goes to somebody else, in sentences; or why nobody could add it. */
export function aboutRoomFile(data: Uint8Array): { says: string[] } | { refused: string } {
  let maps: RoomMaps;
  try {
    maps = checkRoomFile(data);
  } catch (e) {
    const why = (e as Error).message;
    return { refused: why === TOO_LARGE ? 'This room is too large to send.' : `This room ${why}` };
  }
  const { docs, userAssets } = maps, known = docs.map(gmKnows);
  const holds = [known.some((k) => k.notes) && 'notes', known.some((k) => k.secrets) && 'secrets'].filter(Boolean).join(' and ');
  const missing = [...new Set(docs.flatMap(carriedArt))].filter((id) => !userAssets.has(id)).length;
  return { says: [
    ...(holds ? [`It holds your ${holds} too.`] : []),
    ...(missing ? [`${missing} picture${missing > 1 ? 's are' : ' is'} missing in it.`] : []),
  ] };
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
  const letters = [...new Intl.Segmenter().segment(plainText(name).replace(/[\\/:*?"<>| ]+/g, ' '))].map((s) => s.segment);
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
