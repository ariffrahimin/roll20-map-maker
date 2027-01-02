import { Color } from 'pixi.js';
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { isPackArt } from '../assets/artRules';
import type { AssetMeta, StoredAsset } from '../assets/types';
import { keptAt } from '../model/areas';
import { packCells, tidyCave, unpackCells } from '../model/caves';
import { defaultLayers, layerById } from '../model/layers';
import { maskSize } from '../model/mapDoc';
import { readFloor } from '../model/floors';
import { putOrigin } from '../model/origin';
import { CELLS_PER_SQUARE, emptyMask, maskBounds, readCells, writeCells, type CellRect } from '../model/scatterMask';
import { DEFAULT_LIGHT } from '../model/lights';
import { DEFAULT_SETTINGS, DENSITY_RANGE, PRESET_LABELS, SIZE_RANGE } from '../model/scatterPresets';
import { EDGES_RANGE, MAX_PATH_POINTS, PATH_POINT_MARGIN, WIDTH_RANGE, defaultPathSettings } from '../model/pathStyles';
import { validVariant } from '../model/variants';
import { MAX_PAINT_LAYERS } from '../model/types';
import { loadTexts } from './loadTexts';
import type { AssetId, FloorOf, GroundState, Layer, MapDoc, PaintLayer, MapPath, ObjectsLayer, PathStyle, ScatterArea, ScatterPick, ScatterPreset, Vec2, WallKind } from '../model/types';

export class ProjectFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectFormatError';
  }
}

/** The file is whole, but made by a version after this one. */
export class NewerFormatError extends ProjectFormatError {}

export interface LoadedProject {
  doc: MapDoc;
  userAssets: Map<AssetId, StoredAsset>;
  /** Pictures the map uses that the file does not contain. */
  missing: AssetId[];
  /** Display names of the pictures listed in the file, including ones whose image is missing. */
  names: Map<AssetId, string>;
  /** What the file's list says of each picture, also of those it lacks. */
  metas: Map<AssetId, AssetMeta>;
}

/** The id as it is in a file's name: without `user:` or `pack:`, which are as long. Up to 0.9.0 only the first are known, but both are found. */
const hashOf = (id: AssetId) => id.slice('user:'.length);

function extFor(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
  if (strFromU8(bytes.subarray(0, 4)) === 'RIFF' && strFromU8(bytes.subarray(8, 12)) === 'WEBP') return 'webp';
  return 'bin';
}

/** The pictures a map needs that don't come with the app, the GM's own and those of packs (ground slots, objects, scatter area props, path textures), in first-use order. */
export function carriedArt(doc: MapDoc): AssetId[] {
  const ids = [...doc.layers.flatMap((l) => (l.kind === 'paint' ? l.ground?.slots ?? [] : [])), ...doc.objects.map((o) => o.asset), ...(doc.scatter ?? []).flatMap((a) => a.picks.map((p) => p.asset)), ...(doc.paths ?? []).map((p) => p.texture)];
  return [...new Set(ids.filter((id): id is AssetId => !!id && (id.startsWith('user:') || isPackArt(id))))];
}

/** A map's zip entries (paths as in a .battlemap), without assets. */
export function mapEntries(doc: MapDoc): Record<string, Uint8Array> {
  const { rooms, cave, scatter, paths, layers, ...rest } = doc;
  const weightFiles: Record<string, Uint8Array> = {};
  const bytesOf = (a: Uint8ClampedArray) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  // Layer metadata goes in map.json; each paint layer's weights in its own files (the base layer's where version 1 kept them).
  const savedLayers = layers.map((l, i) => {
    // Versions before 0.11.0 drop `gm` and know `hidden`: they leave what only the GM sees out of the players' map too.
    if (l.kind === 'objects' && l.gm) return { ...l, hidden: true, gm: l.hidden ? 'hidden' : 'shown' };
    if (l.kind !== 'paint' || !l.ground) return l;
    const { weights, ...ground } = l.ground;
    const stem = i === 0 ? 'ground/weights' : `ground/layer-${i}-weights`;
    weightFiles[`${stem}-0.bin`] = bytesOf(weights[0]);
    weightFiles[`${stem}-1.bin`] = bytesOf(weights[1]);
    return { ...l, ground };
  });
  const savedAreas: Omit<ScatterArea, 'mask'>[] = [];
  const maskFiles: Record<string, Uint8Array> = {};
  for (const { mask, ...a } of scatter ?? []) {
    const box = maskBounds(doc, mask);
    if (!box) continue;
    maskFiles[`scatter/area-${savedAreas.length}.bin`] = readCells(doc, mask, box);
    savedAreas.push({ ...a, maskBox: box } as Omit<ScatterArea, 'mask'>);
  }
  // The cave goes inside map.json, not in a file of its own: 0.2.x keeps map.json parts it doesn't know when it
  // saves a map, but drops files it doesn't know.
  const files: Record<string, Uint8Array> = {
    'map.json': strToU8(JSON.stringify({ ...rest, layers: savedLayers, ...(cave ? { cave: { cells: packCells(cave.mask), ...(cave.fill ? { fill: true } : {}) } } : {}), ...(savedAreas.length ? { scatter: savedAreas } : {}), ...(paths?.length ? { paths } : {}) })),
    ...maskFiles,
    ...weightFiles,
  };
  if (rooms) {
    const bytes = (a: Uint16Array | Uint8Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    files['rooms/ids.bin'] = bytes(rooms.ids);
    files['rooms/h.bin'] = bytes(rooms.h);
    files['rooms/v.bin'] = bytes(rooms.v);
    if (rooms.roofs) files['rooms/roofs.bin'] = bytes(rooms.roofs);
  }
  return files;
}

/** For a file that doesn't hold all its pictures. They stay in its list, also those that aren't on this computer, if it is `known` what they are. */
export interface PictureChoice {
  with(id: AssetId): boolean;
  known: ReadonlyMap<AssetId, AssetMeta>;
}

/** The image entries for `ids` (those missing from `userAssets` are skipped, unless `choice` knows them) plus assets/index.json; images are stored uncompressed. */
export function assetEntries(ids: Iterable<AssetId>, userAssets: Map<AssetId, StoredAsset>, choice?: PictureChoice): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const index: AssetMeta[] = [];
  for (const id of ids) {
    const a = userAssets.get(id), meta = a?.meta ?? choice?.known.get(id);
    if (!meta) continue;
    index.push(meta);
    if (!a || (choice && !choice.with(id))) continue;
    files[`assets/${hashOf(id)}.${extFor(a.bytes)}`] = a.bytes;
    a.more?.forEach((bytes, i) => (files[`assets/${hashOf(id)}.${i + 2}.${extFor(bytes)}`] = bytes));
  }
  files['assets/index.json'] = strToU8(JSON.stringify(index));
  return files;
}

/** Zips entries; images under assets/ are stored uncompressed (they are already compressed), the rest at level 6. */
export function zipEntries(files: Record<string, Uint8Array>): Uint8Array {
  const z: Zippable = {};
  for (const [path, bytes] of Object.entries(files)) {
    z[path] = path.startsWith('assets/') && path !== 'assets/index.json' ? [bytes, { level: 0 }] : bytes;
  }
  return zipSync(z, { level: 6 });
}

/** The floor a map that can't be read says it is; undefined when its map.json can't be read either. */
export function floorInEntries(files: Record<string, Uint8Array>): FloorOf | undefined {
  try {
    return readFloor(JSON.parse(strFromU8(files['map.json'])).floor);
  } catch {
    return undefined;
  }
}

/** The entries of a map that can't be read, saying another floor and nothing else new. */
export function withFloor(files: Record<string, Uint8Array>, floor: FloorOf | undefined): Record<string, Uint8Array> {
  const { floor: _was, ...rest } = JSON.parse(strFromU8(files['map.json']));
  return { ...files, 'map.json': strToU8(JSON.stringify({ ...rest, ...(floor && { floor }) })) };
}

export function saveProject(doc: MapDoc, userAssets: Map<AssetId, StoredAsset>): Uint8Array {
  return zipEntries({ ...mapEntries(doc), ...assetEntries(carriedArt(doc), userAssets) });
}

const PRESETS_KNOWN = Object.keys(PRESET_LABELS) as ScatterPreset[];
const clampTo = (v: unknown, [lo, hi]: [number, number], fallback: number) =>
  Math.min(hi, Math.max(lo, typeof v === 'number' && Number.isFinite(v) ? v : fallback));

function loadArea(doc: MapDoc, raw: any, bin: Uint8Array | undefined): ScatterArea {
  const damaged = () => new ProjectFormatError('The scatter areas in this file are damaged.');
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') throw damaged();
  const box = raw.maskBox as CellRect | undefined;
  const cols = doc.width * CELLS_PER_SQUARE, rows = doc.height * CELLS_PER_SQUARE;
  if (
    !box || ![box.x, box.y, box.w, box.h].every(Number.isInteger) ||
    box.x < 0 || box.y < 0 || box.w < 1 || box.h < 1 || box.x + box.w > cols || box.y + box.h > rows ||
    !bin || bin.length !== box.w * box.h
  ) throw damaged();
  const mask = emptyMask(doc);
  writeCells(doc, mask, box, bin);
  const picks: ScatterPick[] = Array.isArray(raw.picks)
    ? raw.picks
        .filter((p: any) => p && typeof p.asset === 'string')
        .map((p: any) => ({ asset: p.asset as AssetId, more: !!p.more }))
    : [];
  const sizeMin = clampTo(raw.sizeMin, SIZE_RANGE, DEFAULT_SETTINGS.sizeMin);
  const sizeMax = Math.max(sizeMin, clampTo(raw.sizeMax, SIZE_RANGE, DEFAULT_SETTINGS.sizeMax));
  return {
    id: raw.id,
    ...(typeof raw.layer === 'string' ? { layer: raw.layer } : {}),
    preset: PRESETS_KNOWN.includes(raw.preset) ? raw.preset : 'custom',
    picks,
    density: clampTo(raw.density, DENSITY_RANGE, DEFAULT_SETTINGS.density),
    sizeMin,
    sizeMax,
    seed: typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? raw.seed >>> 0 : 0,
    ...keptAt(raw.at),
    ...(typeof raw.look === 'string' && raw.look.length >= 1 && raw.look.length <= 100 ? { look: raw.look } : {}),
    mask,
  };
}

/** How far from the map its first corner may lie, in squares: more than any run of size changes needs. */
const MAX_ORIGIN = 10_000;

/** Keeps a saved first corner only when it is a whole number of squares, not too far away; anything else counts as none. */
function loadOrigin(doc: MapDoc, raw: any): void {
  const ok = [raw?.x, raw?.y].every((v) => Number.isInteger(v) && Math.abs(v) <= MAX_ORIGIN);
  putOrigin(doc, ok ? raw : { x: 0, y: 0 });
}

const PATH_STYLES_KNOWN: PathStyle[] = ['dirt-road', 'cobblestone-road', 'trail', 'river', 'stream', 'custom'];

function loadPaths(doc: MapDoc, raw: unknown): MapPath[] {
  const damaged = () => new ProjectFormatError('The paths in this file are damaged.');
  if (!Array.isArray(raw)) throw damaged();
  const ids = new Set<string>();
  const defaults = defaultPathSettings();
  const inRange = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  return raw.map((r: any) => {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || ids.has(r.id)) throw damaged();
    ids.add(r.id);
    if (!Array.isArray(r.points) || r.points.length < 2 || r.points.length > MAX_PATH_POINTS) throw damaged();
    const points = r.points.map((q: any) => {
      if (!q || typeof q !== 'object' || !inRange(q.x, -PATH_POINT_MARGIN, doc.width + PATH_POINT_MARGIN) || !inRange(q.y, -PATH_POINT_MARGIN, doc.height + PATH_POINT_MARGIN)) throw damaged();
      return { x: q.x, y: q.y };
    });
    return {
      id: r.id,
      ...(typeof r.layer === 'string' ? { layer: r.layer } : {}),
      points,
      style: PATH_STYLES_KNOWN.includes(r.style) ? r.style : 'custom',
      texture: typeof r.texture === 'string' && r.texture ? r.texture : defaults.texture,
      width: clampTo(r.width, [WIDTH_RANGE.min, WIDTH_RANGE.max], defaults.width),
      edges: clampTo(r.edges, [EDGES_RANGE.min, EDGES_RANGE.max], defaults.edges),
      bank: typeof r.bank === 'boolean' ? r.bank : defaults.bank,
    };
  });
}

const mapDamaged = () => new ProjectFormatError('The map data in this file is damaged.');
const WALL_KINDS_KNOWN: WallKind[] = ['wall', 'door', 'window', 'opening', 'secret'];

/**
 * A wall's kinds, one for each of its `n` segments: 'wall' where one is missing or unknown. Up to 0.7.0, Undo could
 * leave those of a door that is gone in the list, which pushed the ones after it along. A segment then keeps its kind
 * only where the list says the same counted from its start and from its end; where a door's place is unknown it is wall.
 */
function loadKinds(raw: unknown, n: number): WallKind[] {
  const known = (Array.isArray(raw) ? raw : []).map((k): WallKind => (WALL_KINDS_KNOWN.includes(k) ? k : 'wall'));
  const extra = Math.max(0, known.length - n);
  return Array.from({ length: n }, (_, i) => (known[i] === known[i + extra] ? known[i] ?? 'wall' : 'wall'));
}

/** A light's colour: any text that can be drawn stays as it is, a number is written as text, and anything else gives the colour of a new light. */
function loadColor(raw: any): string {
  try {
    if (raw === undefined) return DEFAULT_LIGHT.color;
    const hex = new Color(raw).toHex();
    return typeof raw === 'string' ? raw : hex;
  } catch {
    return DEFAULT_LIGHT.color;
  }
}

/**
 * Throws unless the map's walls, objects and lights are there and have their places. What else they can't be drawn or
 * changed without is put right: walls get kinds that fit their points, objects and lights what a new one has.
 */
function checkItems(doc: MapDoc): void {
  const isItem = (v: any) => !!v && typeof v === 'object';
  const isPlace = (p: any) => isItem(p) && Number.isFinite(p.x) && Number.isFinite(p.y);
  const ok = [doc.walls, doc.objects, doc.lights].every((list) => Array.isArray(list) && list.every(isItem)) &&
    doc.walls.every((w) => Array.isArray(w.points) && w.points.length >= 2 && w.points.every(isPlace)) &&
    doc.objects.every((o) => typeof o.asset === 'string' && isPlace(o.pos)) &&
    doc.lights.every((l) => isPlace(l.pos));
  if (!ok) throw mapDamaged();
  const fill = <T extends object>(item: T, usual: Partial<T>) => {
    for (const k of Object.keys(usual) as (keyof T)[]) if (!Number.isFinite(item[k])) item[k] = usual[k]!;
  };
  for (const w of doc.walls) w.kinds = loadKinds(w.kinds, w.points.length - 1);
  for (const o of doc.objects) fill(o, { rotation: 0, scale: 1, z: 0 });
  for (const l of doc.lights) {
    fill(l, { radius: DEFAULT_LIGHT.radius, intensity: DEFAULT_LIGHT.intensity });
    l.color = loadColor(l.color);
  }
  for (const x of [...doc.walls, ...doc.objects, ...doc.lights]) if (typeof x.id !== 'string') x.id = crypto.randomUUID();
}

const layersDamaged = () => new ProjectFormatError('The layers in this file are damaged.');

/** A version-2 layer list, with each paint layer's ground read by `ground` (index in the list). */
function readLayers(raw: unknown, ground: (meta: any, index: number) => GroundState | null): Layer[] {
  if (!Array.isArray(raw)) throw layersDamaged();
  for (const r of raw) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || typeof r.name !== 'string') throw layersDamaged();
    if (!['paint', 'objects', 'walls', 'lights', 'roofs'].includes(r.kind)) throw layersDamaged();
  }
  checkLayers(raw);
  return raw.map((r: any, i): Layer => {
    // Keys in the order createMap uses, so a reopened map reads the same.
    const gm = r.kind === 'objects' && (r.gm === 'shown' || r.gm === 'hidden');
    const layer = { id: r.id, kind: r.kind, name: r.name, ...(r.hidden === true && !(gm && r.gm === 'shown') ? { hidden: true } : {}), ...(r.locked === true ? { locked: true } : {}), ...(gm ? { gm: true } : {}) } as Layer;
    if (r.kind === 'paint' && r.ground) {
      const g = ground(r.ground, i);
      if (!g) throw new ProjectFormatError('The ground painting in this file is damaged.');
      (layer as PaintLayer).ground = g;
    }
    return layer;
  });
}

/** The rules every layer list keeps: a base paint layer with a ground, one walls and one lights layer, at most one roofs layer, unique ids, at most 8 paint layers. */
function checkLayers(layers: { id: string; kind: Layer['kind']; ground?: unknown }[]): void {
  const count = (k: Layer['kind']) => layers.filter((l) => l.kind === k).length;
  const ok =
    layers.length > 0 && layers[0].kind === 'paint' && !!layers[0].ground &&
    count('walls') === 1 && count('lights') === 1 && count('roofs') <= 1 && count('paint') <= MAX_PAINT_LAYERS &&
    new Set(layers.map((l) => l.id)).size === layers.length;
  if (!ok) throw layersDamaged();
}

/**
 * Items whose layer names something other than an object layer move to the bottom object layer (items
 * without one already count as there, and are put there when only the GM sees that layer). If items exist and no object layer does, an "Objects" layer is
 * added directly above the top paint layer.
 */
function placeStrayItems(doc: MapDoc): void {
  const items = [...doc.objects, ...(doc.scatter ?? []), ...(doc.paths ?? [])];
  if (!items.length) return;
  if (!doc.layers.some((l) => l.kind === 'objects')) {
    const top = doc.layers.reduce((at, l, i) => (l.kind === 'paint' ? i : at), 0);
    const ids = new Set(doc.layers.map((l) => l.id));
    let id = 'objects';
    for (let n = 2; ids.has(id); n++) id = `objects-${n}`;
    doc.layers.splice(top + 1, 0, { id, kind: 'objects', name: 'Objects' });
  }
  const bottom = doc.layers.find((l): l is ObjectsLayer => l.kind === 'objects')!;
  for (const item of items) if (item.layer === undefined ? bottom.gm : layerById(doc, item.layer)?.kind !== 'objects') item.layer = bottom.id;
}

/** Reads a map from its entries (paths as in a .battlemap). Throws ProjectFormatError. */
export function readMapEntries(files: Record<string, Uint8Array>): MapDoc {
  if (!files['map.json']) throw new ProjectFormatError('This file is not a map project (map.json is missing).');
  let raw: any;
  try {
    raw = JSON.parse(strFromU8(files['map.json']));
  } catch {
    throw mapDamaged();
  }
  if (raw?.version !== 1 && raw?.version !== 2) throw new (raw?.version > 2 ? NewerFormatError : ProjectFormatError)(`This map was made by a newer version of the app (format ${raw?.version}).`);

  const { ground: v1Ground, layers: rawLayers, ...rest } = raw;
  // Same key order as createMap, so a saved and reopened map reads the same.
  const doc = { version: 2, name: rest.name, width: rest.width, height: rest.height, layers: [] as Layer[], ...rest } as MapDoc;
  doc.version = 2;
  // A project whose list holds a map without a name can't be opened again.
  if (typeof doc.name !== 'string') doc.name = 'Untitled map';
  checkItems(doc);
  loadOrigin(doc, raw.origin);
  const floor = readFloor(raw.floor);
  if (floor) doc.floor = floor;
  else delete doc.floor;
  const { w, h } = maskSize(doc);
  const expected = w * h * 4;
  /** A paint layer's ground from its saved slots and weight files; null if its files are missing or the wrong size. */
  const readGround = (meta: any, stem: string): GroundState | null => {
    const weights: Uint8ClampedArray[] = [];
    for (const m of [0, 1] as const) {
      const bin = files[`${stem}-${m}.bin`];
      if (!bin || bin.length !== expected) return null;
      // Copy: the doc must own its weights (painting edits them in place), and a view would pin the whole unzipped file.
      weights.push(new Uint8ClampedArray(bin.slice().buffer));
    }
    if (!Array.isArray(meta.slots) || !meta.slots.every((s: unknown) => s === null || typeof s === 'string')) throw mapDamaged();
    const g: GroundState = { slots: meta.slots, weights: weights as [Uint8ClampedArray, Uint8ClampedArray] };
    if (typeof meta.borders === 'boolean') g.borders = meta.borders;
    return g;
  };

  if (raw.version === 1) {
    // Update-1 maps: the ground becomes the base layer, everything else goes on one Objects layer (today's draw order).
    const ground = readGround(v1Ground ?? {}, 'ground/weights');
    if (!ground) throw new ProjectFormatError('The ground painting in this file is damaged.');
    doc.layers = defaultLayers(ground);
    for (const o of doc.objects) o.layer = 'objects';
    for (const a of raw.scatter ?? []) if (a && typeof a === 'object') a.layer = 'objects';
    for (const p of raw.paths ?? []) if (p && typeof p === 'object') p.layer = 'objects';
  } else {
    doc.layers = readLayers(rawLayers, (meta, i) => readGround(meta, i === 0 ? 'ground/weights' : `ground/layer-${i}-weights`));
    // Maps saved before roofs have no Roofs layer: it goes on top.
    if (!doc.layers.some((l) => l.kind === 'roofs')) {
      let id = 'roofs';
      for (let n = 2; doc.layers.some((l) => l.id === id); n++) id = `roofs-${n}`;
      doc.layers.push({ id, kind: 'roofs', name: 'Roofs' });
    }
  }

  const rIds = files['rooms/ids.bin'], rH = files['rooms/h.bin'], rV = files['rooms/v.bin'];
  if (rIds || rH || rV) {
    const w = doc.width, ht = doc.height;
    if (!rIds || !rH || !rV || rIds.length !== w * ht * 2 || rH.length !== w * (ht + 1) || rV.length !== (w + 1) * ht) {
      throw new ProjectFormatError('The rooms in this file are damaged.');
    }
    // Copy: zip entries may be unaligned for a Uint16Array view.
    doc.rooms = { ids: new Uint16Array(rIds.slice().buffer), h: rH.slice(), v: rV.slice() };
    const rRoofs = files['rooms/roofs.bin'];
    if (rRoofs) {
      const ids = doc.rooms.ids;
      if (rRoofs.length !== w * ht || rRoofs.some((c, i) => c > 4 || (c !== 0 && ids[i] === 0))) {
        throw new ProjectFormatError('The rooms in this file are damaged.');
      }
      if (rRoofs.some((c) => c !== 0)) doc.rooms.roofs = rRoofs.slice();
    }
  } else {
    delete doc.rooms;
  }

  if (raw.cave !== undefined) {
    const mask = unpackCells(raw.cave?.cells, emptyMask(doc).length);
    if (!mask) throw new ProjectFormatError('The cave in this file is damaged.');
    const cave = tidyCave({ mask, ...(raw.cave.fill === true ? { fill: true as const } : {}) });
    if (cave) doc.cave = cave; else delete doc.cave;
  }

  // How many versions a pack piece has may only be known once its picture is there: `versionOf` passes over a wrong one.
  const isVersion = (o: { asset: AssetId; variant?: unknown }) => (isPackArt(o.asset) ? Number.isInteger(o.variant) && (o.variant as number) >= 0 : validVariant(o.asset, o.variant));
  for (const o of doc.objects) if ('variant' in o && !isVersion(o)) delete o.variant;

  if (Array.isArray(raw.scatter) && raw.scatter.length) {
    doc.scatter = raw.scatter.map((a: unknown, i: number) => loadArea(doc, a, files[`scatter/area-${i}.bin`]));
  } else {
    delete doc.scatter;
  }

  if (raw.paths !== undefined && !(Array.isArray(raw.paths) && raw.paths.length === 0)) {
    doc.paths = loadPaths(doc, raw.paths);
  } else {
    delete doc.paths;
  }

  placeStrayItems(doc);
  loadTexts(doc, raw);
  return doc;
}

const MAX_WORDS = 40, MAX_LETTERS = 40, MAX_LOOPS = 8, MAX_CORNERS = 64;

/** What a file says a pack picture does on a map, without what makes no sense. */
export function cleanRules(raw: any): Pick<AssetMeta, 'flat' | 'under' | 'outline' | 'words'> {
  const isCorner = (p: any): p is Vec2 => Number.isFinite(p?.x) && Number.isFinite(p?.y);
  const words = Array.isArray(raw?.words) ? raw.words.filter((w: unknown): w is string => typeof w === 'string' && !!w).slice(0, MAX_WORDS).map((w: string) => w.slice(0, MAX_LETTERS)) : [];
  const loops: unknown = raw?.outline;
  const isOutline = Array.isArray(loops) && loops.length > 0 && loops.length <= MAX_LOOPS &&
    loops.every((l) => Array.isArray(l) && l.length >= 3 && l.length <= MAX_CORNERS && l.every(isCorner));
  return {
    ...(raw?.flat === true ? { flat: true } : {}),
    ...(raw?.under === true ? { under: true } : {}),
    ...(isOutline ? { outline: (loops as Vec2[][]).map((l) => l.map(({ x, y }) => ({ x, y }))) } : {}),
    ...(words.length ? { words } : {}),
  };
}

const packMeta = ({ id, name, category, group, pxPerSquare, width, height, ...rest }: AssetMeta): AssetMeta => ({ id, name, category, group, pxPerSquare, width, height, ...cleanRules(rest) });

/** The picture files by the id in their names (what comes before the first dot), each with the rest of its name. */
function picturesById(files: Record<string, Uint8Array>): Map<string, { rest: string; bytes: Uint8Array }[]> {
  const out = new Map<string, { rest: string; bytes: Uint8Array }[]>();
  for (const [path, bytes] of Object.entries(files)) {
    const [, id, rest] = /^assets\/([^.]*)\.(.*)$/s.exec(path) ?? [];
    if (id === undefined || !bytes.length) continue;
    const had = out.get(id);
    if (had) had.push({ rest, bytes });
    else out.set(id, [{ rest, bytes }]);
  }
  return out;
}

export function readAssetEntries(files: Record<string, Uint8Array>): { userAssets: Map<AssetId, StoredAsset>; names: Map<AssetId, string>; metas: Map<AssetId, AssetMeta> } {
  const metas = new Map<AssetId, AssetMeta>();
  const userAssets = new Map<AssetId, StoredAsset>();
  let index: AssetMeta[] = [];
  try {
    index = files['assets/index.json'] ? JSON.parse(strFromU8(files['assets/index.json'])) : [];
  } catch {
    index = [];
  }
  if (!Array.isArray(index) || !index.every((m) => typeof m?.id === 'string')) throw new ProjectFormatError('The list of images in this file is damaged.');
  const byId = picturesById(files);
  // One that is listed twice is read once, as the last of them says.
  for (const meta of new Map(index.map((m) => [m.id, m])).values()) {
    const there = byId.get(hashOf(meta.id)) ?? [];
    metas.set(meta.id, isPackArt(meta.id) ? packMeta(meta) : meta);
    if (!isPackArt(meta.id)) {
      if (there.length) userAssets.set(meta.id, { meta, bytes: there[0].bytes });
      continue;
    }
    // `.webp` is the first version, `.2.webp` the second.
    const versions = new Map<string, Uint8Array>();
    for (const { rest, bytes } of there) {
      const n = /^(?:(\d+)\.)?[a-z]+$/.exec(rest);
      if (n && !versions.has(n[1] ?? '')) versions.set(n[1] ?? '', bytes);
    }
    const pictures: Uint8Array[] = [];
    for (let next = versions.get(''); next; next = versions.get(String(pictures.length + 1))) pictures.push(next);
    const [bytes, ...more] = pictures;
    if (bytes) userAssets.set(meta.id, { meta: packMeta(meta), bytes, ...(more.length ? { more } : {}) });
  }
  const names = new Map(index.map((m) => [m.id, m.name] as const));
  return { userAssets, names, metas };
}

export function loadProject(zip: Uint8Array): LoadedProject {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(zip);
  } catch {
    throw new ProjectFormatError('This file is not a map project.');
  }
  const doc = readMapEntries(files);
  // On its own a map is no floor, also if it was one.
  delete doc.floor;
  const { userAssets, names, metas } = readAssetEntries(files);
  const missing = carriedArt(doc).filter((id) => !userAssets.has(id));
  return { doc, userAssets, missing, names, metas };
}
