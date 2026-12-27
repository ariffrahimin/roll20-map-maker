import { strFromU8, strToU8, unzipSync } from 'fflate';
import type { StoredAsset } from '../assets/types';
import type { AssetId, MapDoc } from '../model/types';
import { assetEntries, mapEntries, referencedUserAssets, zipEntries } from '../project/projectFile';

/** The label of a saved room. */
export interface RoomInfo {
  /** 1, or higher from a later version of the app. */
  format: number;
  name: string;
  /** In squares, for reading: the room may be smaller than its map. */
  w: number;
  h: number;
  /** When it was saved, in milliseconds as `Date.now()` gives them. */
  saved: number;
}

const LABEL = 'room.json', PICTURE = 'room.webp', MAX_LETTERS = 60;

/** A saved room's file: a .battlemap with a label and a picture in it, which the app's own map reader passes over. */
export function writeRoom(doc: MapDoc, art: Map<AssetId, StoredAsset>, info: RoomInfo, picture: Uint8Array): Uint8Array {
  return zipEntries({ ...mapEntries(doc), ...assetEntries(referencedUserAssets(doc), art), [LABEL]: strToU8(JSON.stringify(info)), [PICTURE]: picture });
}

function readLabel(bytes: Uint8Array | undefined): RoomInfo | null {
  if (!bytes) return null;
  const raw = JSON.parse(strFromU8(bytes));
  const side = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  if (typeof raw?.name !== 'string' || typeof raw.format !== 'number' || !side(raw.w) || !side(raw.h)) return null;
  return { format: raw.format, name: raw.name, w: raw.w, h: raw.h, saved: typeof raw.saved === 'number' ? raw.saved : 0 };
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
