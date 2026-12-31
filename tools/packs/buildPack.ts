// Puts an art pack together: its pictures, finished maps and rooms in one zip that src/packs/packFile.ts reads.
import { createHash } from 'node:crypto';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { STARTER_PROPS } from '../../src/assets/starterArt';
import { clipOfMap } from '../../src/model/clipboard';
import type { MapDoc } from '../../src/model/types';
import { PACK_FORMAT, type PackListing } from '../../src/packs/packFile';
import { mapEntries } from '../../src/project/projectFile';
import { mapOfClip, type SizeOf } from '../../src/rooms/roomMap';
import type { MapTemplate } from '../../src/templates/templates';
import type { Piece } from '../art/pieces';
import type { PackRoom } from '../art/packs/rooms/hauntedValley';
import { SOURCES } from './sources';

/** What the app knows about a piece beside its picture. */
export interface PieceInfo {
  /** Its name in the app, when it isn't the piece's own with a capital. */
  label?: string;
  words?: string[];
  flat?: true;
  under?: true;
  /** Where it blocks sight: loops in pixels of the picture. */
  sight?: [number, number][][];
}

export interface PackSource {
  name: string;
  version: number;
  needs: string;
  blurb: string;
  pieces: Pick<Piece, 'name' | 'kind' | 'footprint' | 'versions' | 'pxPerSquare'>[];
  info: Readonly<Record<string, PieceInfo>>;
  maps: ({ id: string; blurb: string } & Pick<MapTemplate, 'build' | 'others'>)[];
  rooms: readonly PackRoom[];
}

const round = (v: number) => Math.round(v * 10_000) / 10_000;
/** The same for every build, so that the same art always makes the same file. */
const DATE = new Date(2026, 0, 1);

/** `read` gives a file of the pack's folder, null when it isn't there. */
export function buildPack(id: string, read: (file: string) => Uint8Array | null): { zip: Uint8Array; listing: PackListing } {
  const source = SOURCES[id];
  if (!source) throw new Error(`There is no pack ${id}; there are: ${Object.keys(SOURCES).join(', ')}`);
  const files: Record<string, Uint8Array> = {};
  const add = (path: string, bytes: Uint8Array) => {
    if (files[path]) throw new Error(`Two files would be ${path}`);
    files[path] = bytes;
  };
  const addPicture = (path: string) => {
    const bytes = read(path);
    if (bytes) add(path, bytes);
    else console.warn(`pack ${id}: no picture ${path}`);
  };

  const pieces = source.pieces.map((p) => {
    const { label, words, flat, under, sight } = source.info[p.name] ?? {}, { w, h } = p.footprint, px = p.pxPerSquare ?? 256;
    for (let v = 1; v <= p.versions; v++) {
      const file = `${p.name}${p.versions > 1 ? `-${v}` : ''}.webp`, bytes = read(file);
      if (!bytes) throw new Error(`Pack ${id} has no picture ${file}`);
      add(`art/${p.name}${v > 1 ? `-${v}` : ''}.webp`, bytes);
    }
    return {
      id: p.name, name: label ?? (p.name[0].toUpperCase() + p.name.slice(1)).replaceAll('-', ' '), category: p.kind === 'texture' ? 'ground' : 'object',
      w, h, width: w * px, height: h * px, versions: p.versions, flat, under, words,
      outline: sight?.map((loop) => loop.map(([x, y]) => ({ x: round(x / px - w / 2), y: round(y / px - h / 2) }))),
    };
  });

  const sizes = new Map(source.pieces.map((p) => [`pack:${id}:${p.name}`, p.footprint]));
  const sizeOf: SizeOf = (a) => sizes.get(a) ?? STARTER_PROPS[a.replace(/^starter:/, '')];
  const addMap = (dir: string, doc: MapDoc) => {
    for (const [file, bytes] of Object.entries(mapEntries(doc))) add(`${dir}/${file}`, bytes);
    return doc;
  };
  const maps = source.maps.map(({ id: map, blurb, build, others }) => {
    const { name, width: w, height: h } = addMap(`maps/${map}`, build()), { above, below } = others?.() ?? { above: [], below: [] };
    addPicture(`maps/${map}.webp`);
    above.forEach((d, i) => addMap(`floors/${map}/${i + 1}`, d));
    below.forEach((d, i) => addMap(`floors/${map}/${-i - 1}`, d));
    return { id: map, name, w, h, blurb, ...(above.length + below.length && { floors: { above: above.length, below: below.length } }) };
  });
  const rooms = source.rooms.map(({ id: room, name, w, h, words, build }) => {
    addMap(`rooms/${room}`, mapOfClip(clipOfMap(build())!, name, sizeOf));
    addPicture(`rooms/${room}.webp`);
    return { id: room, name, w, h, words };
  });
  addPicture('cover.webp');

  const { name, version, needs, blurb } = source, info = { id, name, version, needs, blurb };
  const entries: Zippable = { 'pack.json': strToU8(JSON.stringify({ format: PACK_FORMAT, ...info, pieces, maps, rooms }, null, 1)) };
  for (const [path, bytes] of Object.entries(files)) entries[path] = path.endsWith('.webp') ? [bytes, { level: 0 }] : bytes;
  const zip = zipSync(entries, { level: 9, mtime: DATE }), stem = `${id}-${version}`;
  return {
    zip,
    listing: {
      ...info, pieces: pieces.length, maps: maps.length, rooms: rooms.length, size: zip.length,
      file: `${stem}.zip`, picture: `${stem}.webp`, sha256: createHash('sha256').update(zip).digest('hex'),
    },
  };
}
