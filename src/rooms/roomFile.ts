import { strFromU8, strToU8, unzipSync } from 'fflate';
import type { StoredAsset } from '../assets/types';
import type { AssetId, MapDoc } from '../model/types';
import { assetEntries, carriedArt, mapEntries, NewerFormatError, ProjectFormatError, readAssetEntries, readMapEntries, zipEntries } from '../project/projectFile';

/** The label of a saved room. */
export interface RoomInfo {
  /** 1, a house with several floors 2, or higher from a later version of the app. */
  format: number;
  name: string;
  /** In squares, for reading: the room may be smaller than its map. */
  w: number;
  h: number;
  /** How many floors it has, when there are several. */
  floors?: number;
  /** When it was saved, in milliseconds as `Date.now()` gives them. */
  saved: number;
}

/** What a room is made of: its floors, the ground floor (else the one nearest to it) first, and the pictures they use. */
export interface RoomMaps {
  docs: MapDoc[];
  userAssets: Map<AssetId, StoredAsset>;
}

/** The newest format this version reads. */
export const ROOM_FORMAT = 2;

const LABEL = 'room.json', PICTURE = 'room.webp', MAX_LETTERS = 60;
/** The other floors of a house are in a folder each, named by its level. */
const FLOORS = 'floors/', FLOOR = /^floors\/(0|-?[1-9]\d?)\/(.+)$/;

const levelOf = (doc: MapDoc) => doc.floor?.level ?? NaN;

/** The floors with the ground floor (else the one nearest to it) first; null unless each has its level and they follow each other. */
function floorsInOrder(docs: MapDoc[]): MapDoc[] | null {
  const levels = docs.map(levelOf).sort((a, b) => a - b);
  if (!levels.every((l, i) => l === levels[0] + i)) return null;
  return [...docs].sort((a, b) => Math.abs(levelOf(a)) - Math.abs(levelOf(b)) || levelOf(b) - levelOf(a));
}

/**
 * A saved room's file: a .battlemap with a label and a picture in it, which the app's own map reader passes over. A house
 * with several floors has the others beside its first. Throws when their levels don't follow each other.
 */
export function writeRoom(docs: MapDoc[], art: Map<AssetId, StoredAsset>, { name, w, h, saved }: Omit<RoomInfo, 'format' | 'floors'>, picture: Uint8Array): Uint8Array {
  const house = docs.length > 1, [first, ...others] = house ? floorsInOrder(docs) ?? [] : docs;
  if (!first) throw new Error('The floors of this house do not follow each other.');
  const files = mapEntries(first);
  for (const doc of others) for (const [path, bytes] of Object.entries(mapEntries(doc))) files[`${FLOORS}${levelOf(doc)}/${path}`] = bytes;
  const label: RoomInfo = { format: house ? 2 : 1, name, w, h, saved, ...(house && { floors: docs.length }) };
  return zipEntries({ ...files, ...assetEntries(new Set([first, ...others].flatMap(carriedArt)), art), [LABEL]: strToU8(JSON.stringify(label)), [PICTURE]: picture });
}

const damaged = () => new ProjectFormatError('This saved room is damaged.');

/** The entries of the floors beside the first, by level. */
function otherFloors(files: Record<string, Uint8Array>): Map<number, Record<string, Uint8Array>> {
  const out = new Map<number, Record<string, Uint8Array>>();
  for (const [path, bytes] of Object.entries(files)) {
    // Some programs list the folders themselves too.
    if (!path.startsWith(FLOORS) || path.endsWith('/')) continue;
    const [, level, file] = FLOOR.exec(path) ?? [];
    if (!file) throw damaged();
    out.set(Number(level), { ...out.get(Number(level)), [file]: bytes });
  }
  return out;
}

/** The maps and pictures of a saved room. Throws ProjectFormatError when it is damaged or its label says what is not so, NewerFormatError when a later version made it. */
export function readRoom(file: Uint8Array): RoomMaps {
  let files: Record<string, Uint8Array>, info: RoomInfo | null;
  try {
    files = unzipSync(file);
    info = readLabel(files[LABEL]);
  } catch {
    throw damaged();
  }
  if (info && info.format > ROOM_FORMAT) throw new NewerFormatError(`This room was made by a newer version of the app (format ${info.format}).`);
  const first = readMapEntries(files), others = otherFloors(files), house = others.size > 0;
  if (!info || (info.floors ?? 1) !== others.size + 1 || house !== (info.format === 2)) throw damaged();
  const { userAssets } = readAssetEntries(files);
  // On its own a map is no floor, also if it was one.
  if (!house) {
    delete first.floor;
    return { docs: [first], userAssets };
  }
  const docs = floorsInOrder([first, ...[...others].map(([level, entries]) => {
    const doc = readMapEntries(entries);
    if (levelOf(doc) !== level) throw damaged();
    return doc;
  })]);
  if (docs?.[0] !== first) throw damaged();
  return { docs, userAssets };
}

function readLabel(bytes: Uint8Array | undefined): RoomInfo | null {
  if (!bytes) return null;
  const raw = JSON.parse(strFromU8(bytes));
  const side = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  if (typeof raw?.name !== 'string' || typeof raw.format !== 'number' || !side(raw.w) || !side(raw.h)) return null;
  return { format: raw.format, name: raw.name, w: raw.w, h: raw.h, saved: typeof raw.saved === 'number' ? raw.saved : 0, ...(Number.isInteger(raw.floors) && { floors: raw.floors }) };
}

/** The room's label and picture only: its map isn't read. Null when there is no label that can be read. */
export function readRoomInfo(file: Uint8Array): { info: RoomInfo; picture: Uint8Array | null } | null {
  try {
    const files = unzipSync(file, { filter: (f) => f.name === LABEL || f.name === PICTURE }), info = readLabel(files[LABEL]);
    return info && { info, picture: files[PICTURE] ?? null };
  } catch {
    return null;
  }
}

/** The same room under another name. */
export function renameRoom(file: Uint8Array, name: string): Uint8Array {
  const files = unzipSync(file);
  return zipEntries({ ...files, [LABEL]: strToU8(JSON.stringify({ ...JSON.parse(strFromU8(files[LABEL])), name })) });
}

/** What was typed as a name is kept: on one line, at most 60 letters; '' when nothing is left. */
export function roomName(typed: string): string {
  // By letters as they are seen: an emoji may be many characters long.
  const letters = [...new Intl.Segmenter().segment(typed.replace(/\s+/g, ' ').trim())].map((s) => s.segment);
  return letters.slice(0, MAX_LETTERS).join('').trim();
}
