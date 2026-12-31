import { strFromU8, unzipSync } from 'fflate';
import { MAX_ASSET_SIDE } from '../assets/library';
import type { StoredAsset } from '../assets/types';
import type { AssetId, MapDoc } from '../model/types';
import { carriedArt, cleanRules, readMapEntries } from '../project/projectFile';
import type { MapTemplate } from '../templates/templates';

/*
 * An art pack is one zip file: `pack.json`, a picture for each version of each piece as `art/<piece>.webp`,
 * `art/<piece>-2.webp`…, its finished maps and its rooms as map entries under `maps/<id>/` and `rooms/<id>/` with a
 * picture beside each folder, and `cover.webp`. The label says how many floors a map has above and below it; they are
 * map entries under `floors/<map>/1/`, `2/`… and `-1/`, `-2/`…. tools/packs builds it.
 */
export const PACK_FORMAT = 1;

export interface PackInfo {
  id: string;
  name: string;
  version: number;
  /** The oldest app that can use it, like '0.10.0'. */
  needs: string;
  blurb: string;
}

/** A finished map or a room of a pack. */
export interface PackPart {
  id: string;
  name: string;
  /** In squares, for reading: a room is smaller than its map. */
  w: number;
  h: number;
  picture: Uint8Array | null;
  /** Its map, a new one each time. */
  build(): MapDoc;
}

export interface Pack {
  info: PackInfo;
  cover: Uint8Array | null;
  art: [AssetId, StoredAsset][];
  maps: (PackPart & { blurb: string; /** How many floors its building has. */ floors: number; others?: MapTemplate['others'] })[];
  rooms: (PackPart & { words: string[] })[];
}

/** One entry of the website's packs.json, `{ format: 1, packs: PackListing[] }`. */
export interface PackListing extends PackInfo {
  pieces: number;
  maps: number;
  rooms: number;
  /** Of the file, in bytes. */
  size: number;
  /** The names of the file and of the cover picture, beside packs.json. */
  file: string;
  picture: string;
  sha256: string;
}

export class PackError extends Error {
  /** `newer`: a later app can read it, `needs` when it says which. */
  constructor(readonly kind: 'damaged' | 'newer', readonly needs?: string) {
    super(kind === 'newer' ? 'This art pack needs a later version of Map Maker.' : 'This art pack is damaged.');
    this.name = 'PackError';
  }
}

export const isPackId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v);
export const isAppVersion = (v: unknown): v is string => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v);

/** Whether an app of this version is as new as `needs` or newer, number by number: 0.10.0 comes after 0.9.0. */
export function atLeast(version: string, needs: string): boolean {
  const a = version.split('.').map(Number), b = needs.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

const damaged = () => new PackError('damaged');

/** Reads a whole pack and every map in it. Throws PackError. */
export function readPack(zip: Uint8Array, appVersion: string): Pack {
  try {
    return read(zip, appVersion);
  } catch (e) {
    throw e instanceof PackError ? e : damaged();
  }
}

function read(zip: Uint8Array, appVersion: string): Pack {
  const files = unzipSync(zip), raw = JSON.parse(strFromU8(files['pack.json']));
  // Before anything else: what a later version changed may not be readable here.
  const needs = isAppVersion(raw?.needs) ? raw.needs : undefined;
  if (raw?.format > PACK_FORMAT || (needs && !atLeast(appVersion, needs))) throw new PackError('newer', needs);
  const { id, name, version, blurb } = raw;
  if (raw.format !== PACK_FORMAT || !needs || !isPackId(id) || !isText(name) || !Number.isInteger(version) || version < 1) throw damaged();

  const art = unique(raw.pieces).map((p): [AssetId, StoredAsset] => {
    const asset = `pack:${id}:${p.id}`;
    return [asset, readPiece(p, asset, name, files)];
  });
  const known = new Set(art.map(([asset]) => asset));
  /** The map in a folder of the pack, a new one each time. Which building it belongs to is for the project to say. */
  const mapIn = (dir: string): (() => MapDoc) => {
    const prefix = `${dir}/`, entries = Object.fromEntries(Object.entries(files).filter(([f]) => f.startsWith(prefix)).map(([f, bytes]) => [f.slice(prefix.length), bytes]));
    const build = () => { const doc = readMapEntries(entries); delete doc.floor; return doc; };
    if (carriedArt(build()).some((a) => !known.has(a))) throw damaged();
    return build;
  };
  const part = (dir: string) => (p: any): PackPart & { raw: any } => {
    if (!isText(p.name) || !isSide(p.w) || !isSide(p.h)) throw damaged();
    return { id: p.id, name: p.name, w: p.w, h: p.h, picture: files[`${dir}/${p.id}.webp`] ?? null, build: mapIn(`${dir}/${p.id}`), raw: p };
  };
  const floorsOf = ({ id: map, floors }: any): { floors: number; others?: MapTemplate['others'] } => {
    if (floors === undefined) return { floors: 1 };
    const count = (n: unknown) => { if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > 9) throw damaged(); return n as number; };
    const [up, down] = [count(floors.above), count(floors.below)];
    if (!up && !down) throw damaged();
    const reach = (n: number, sign: 1 | -1) => Array.from({ length: n }, (_, i) => mapIn(`floors/${map}/${sign * (i + 1)}`));
    const above = reach(up, 1), below = reach(down, -1);
    return { floors: 1 + up + down, others: () => ({ above: above.map((f) => f()), below: below.map((f) => f()) }) };
  };
  return {
    info: { id, name, version, needs, blurb: textOf(blurb) },
    cover: files['cover.webp'] ?? null,
    art,
    maps: unique(raw.maps).map(part('maps')).map(({ raw: m, ...p }) => ({ ...p, blurb: textOf(m.blurb), ...floorsOf(m) })),
    rooms: unique(raw.rooms).map(part('rooms')).map(({ raw: r, ...p }) => ({ ...p, words: cleanRules({ words: r.words }).words ?? [] })),
  };
}

const isText = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const textOf = (v: unknown): string => (typeof v === 'string' ? v : '');
const isSide = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isPixels = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= MAX_ASSET_SIDE;

/** A list of the label, whose ids name files: each safe, and there once. */
function unique(list: unknown): any[] {
  if (!Array.isArray(list) || !list.every((x) => isPackId(x?.id)) || new Set(list.map((x) => x.id)).size !== list.length) throw damaged();
  return list;
}

function readPiece(p: any, id: AssetId, group: string, files: Record<string, Uint8Array>): StoredAsset {
  const { name, category, w, h, width, height, versions } = p;
  if (!isText(name) || (category !== 'object' && category !== 'ground') || !isSide(w) || !isSide(h) || !isPixels(width) || !isPixels(height)) throw damaged();
  if (!Number.isInteger(versions) || versions < 1 || versions > 100) throw damaged();
  const pictures = Array.from({ length: versions }, (_, i) => files[`art/${p.id}${i ? `-${i + 1}` : ''}.webp`]);
  if (pictures.some((b) => !b?.length)) throw damaged();
  const [bytes, ...more] = pictures;
  return { meta: { id, name, category, group, pxPerSquare: width / w, width, height, ...cleanRules(p) }, bytes, ...(more.length ? { more } : {}) };
}
