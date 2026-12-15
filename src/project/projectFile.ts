import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { AssetMeta, StoredAsset } from '../assets/types';
import { maskSize } from '../model/mapDoc';
import { CELLS_PER_SQUARE, emptyMask, maskBounds, readCells, writeCells, type CellRect } from '../model/scatterMask';
import { DEFAULT_SETTINGS, DENSITY_RANGE, SIZE_RANGE } from '../model/scatterPresets';
import { EDGES_RANGE, MAX_PATH_POINTS, PATH_POINT_MARGIN, WIDTH_RANGE, defaultPathSettings } from '../model/pathStyles';
import { validVariant } from '../model/variants';
import type { AssetId, MapDoc, MapPath, PathStyle, ScatterArea, ScatterPick, ScatterPreset } from '../model/types';

export class ProjectFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectFormatError';
  }
}

export interface LoadedProject {
  doc: MapDoc;
  userAssets: Map<AssetId, StoredAsset>;
  /** User assets the map uses that the file does not contain. */
  missing: AssetId[];
  /** Display names of the user assets listed in the file, including ones whose image is missing. */
  names: Map<AssetId, string>;
}

const hashOf = (id: AssetId) => id.slice('user:'.length);

function extFor(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
  if (strFromU8(bytes.subarray(0, 4)) === 'RIFF' && strFromU8(bytes.subarray(8, 12)) === 'WEBP') return 'webp';
  return 'bin';
}

/** User assets the map refers to (ground slots, objects, scatter area props, path textures), in first-use order. */
export function referencedUserAssets(doc: MapDoc): AssetId[] {
  const ids = [...doc.ground.slots, ...doc.objects.map((o) => o.asset), ...(doc.scatter ?? []).flatMap((a) => a.picks.map((p) => p.asset)), ...(doc.paths ?? []).map((p) => p.texture)];
  return [...new Set(ids.filter((id): id is AssetId => !!id && id.startsWith('user:')))];
}

/** A map's zip entries (paths as in a .battlemap), without assets. */
export function mapEntries(doc: MapDoc): Record<string, Uint8Array> {
  const { weights, ...ground } = doc.ground;
  const { rooms, scatter, paths, ...rest } = doc;
  const savedAreas: Omit<ScatterArea, 'mask'>[] = [];
  const maskFiles: Record<string, Uint8Array> = {};
  for (const { mask, ...a } of scatter ?? []) {
    const box = maskBounds(doc, mask);
    if (!box) continue;
    maskFiles[`scatter/area-${savedAreas.length}.bin`] = readCells(doc, mask, box);
    savedAreas.push({ ...a, maskBox: box } as Omit<ScatterArea, 'mask'>);
  }
  const files: Record<string, Uint8Array> = {
    'map.json': strToU8(JSON.stringify({ ...rest, ...(savedAreas.length ? { scatter: savedAreas } : {}), ...(paths?.length ? { paths } : {}), ground })),
    ...maskFiles,
    'ground/weights-0.bin': new Uint8Array(weights[0].buffer, weights[0].byteOffset, weights[0].byteLength),
    'ground/weights-1.bin': new Uint8Array(weights[1].buffer, weights[1].byteOffset, weights[1].byteLength),
  };
  if (rooms) {
    const bytes = (a: Uint16Array | Uint8Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    files['rooms/ids.bin'] = bytes(rooms.ids);
    files['rooms/h.bin'] = bytes(rooms.h);
    files['rooms/v.bin'] = bytes(rooms.v);
  }
  return files;
}

/** The image entries for `ids` (those missing from `userAssets` are skipped) plus assets/index.json; images are stored uncompressed. */
export function assetEntries(ids: Iterable<AssetId>, userAssets: Map<AssetId, StoredAsset>): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const index: AssetMeta[] = [];
  for (const id of ids) {
    const a = userAssets.get(id);
    if (!a) continue;
    index.push(a.meta);
    files[`assets/${hashOf(id)}.${extFor(a.bytes)}`] = a.bytes;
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

export function saveProject(doc: MapDoc, userAssets: Map<AssetId, StoredAsset>): Uint8Array {
  return zipEntries({ ...mapEntries(doc), ...assetEntries(referencedUserAssets(doc), userAssets) });
}

const PRESETS_KNOWN: ScatterPreset[] = ['forest', 'rocky', 'scrub', 'custom'];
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
    preset: PRESETS_KNOWN.includes(raw.preset) ? raw.preset : 'custom',
    picks,
    density: clampTo(raw.density, DENSITY_RANGE, DEFAULT_SETTINGS.density),
    sizeMin,
    sizeMax,
    seed: typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? raw.seed >>> 0 : 0,
    mask,
  };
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
      points,
      style: PATH_STYLES_KNOWN.includes(r.style) ? r.style : 'custom',
      texture: typeof r.texture === 'string' && r.texture ? r.texture : defaults.texture,
      width: clampTo(r.width, [WIDTH_RANGE.min, WIDTH_RANGE.max], defaults.width),
      edges: clampTo(r.edges, [EDGES_RANGE.min, EDGES_RANGE.max], defaults.edges),
      bank: typeof r.bank === 'boolean' ? r.bank : defaults.bank,
    };
  });
}

/** Reads a map from its entries (paths as in a .battlemap). Throws ProjectFormatError. */
export function readMapEntries(files: Record<string, Uint8Array>): MapDoc {
  if (!files['map.json']) throw new ProjectFormatError('This file is not a map project (map.json is missing).');
  let raw: Omit<MapDoc, 'ground'> & { ground: { slots: MapDoc['ground']['slots']; borders?: unknown } };
  try {
    raw = JSON.parse(strFromU8(files['map.json']));
  } catch {
    throw new ProjectFormatError('The map data in this file is damaged.');
  }
  if (raw.version !== 1) throw new ProjectFormatError(`This map was made by a newer version of the app (format ${raw.version}).`);

  const doc = { ...raw, ground: { slots: raw.ground.slots, weights: [new Uint8ClampedArray(0), new Uint8ClampedArray(0)] } } as MapDoc;
  if (typeof raw.ground.borders === 'boolean') doc.ground.borders = raw.ground.borders;
  const { w, h } = maskSize(doc);
  const expected = w * h * 4;
  for (const m of [0, 1] as const) {
    const bin = files[`ground/weights-${m}.bin`];
    if (!bin || bin.length !== expected) throw new ProjectFormatError('The ground painting in this file is damaged.');
    // Copy: the doc must own its weights (painting edits them in place), and a view would pin the whole unzipped file.
    doc.ground.weights[m] = new Uint8ClampedArray(bin.slice().buffer);
  }

  const rIds = files['rooms/ids.bin'], rH = files['rooms/h.bin'], rV = files['rooms/v.bin'];
  if (rIds || rH || rV) {
    const w = doc.width, ht = doc.height;
    if (!rIds || !rH || !rV || rIds.length !== w * ht * 2 || rH.length !== w * (ht + 1) || rV.length !== (w + 1) * ht) {
      throw new ProjectFormatError('The rooms in this file are damaged.');
    }
    // Copy: zip entries may be unaligned for a Uint16Array view.
    doc.rooms = { ids: new Uint16Array(rIds.slice().buffer), h: rH.slice(), v: rV.slice() };
  } else {
    delete doc.rooms;
  }

  for (const o of doc.objects) if ('variant' in o && !validVariant(o.asset, o.variant)) delete o.variant;

  if (Array.isArray(raw.scatter) && raw.scatter.length) {
    doc.scatter = raw.scatter.map((a, i) => loadArea(doc, a, files[`scatter/area-${i}.bin`]));
  } else {
    delete doc.scatter;
  }

  if (raw.paths !== undefined && !(Array.isArray(raw.paths) && raw.paths.length === 0)) {
    doc.paths = loadPaths(doc, raw.paths);
  } else {
    delete doc.paths;
  }

  return doc;
}

export function readAssetEntries(files: Record<string, Uint8Array>): { userAssets: Map<AssetId, StoredAsset>; names: Map<AssetId, string> } {
  const userAssets = new Map<AssetId, StoredAsset>();
  let index: AssetMeta[] = [];
  try {
    index = files['assets/index.json'] ? JSON.parse(strFromU8(files['assets/index.json'])) : [];
  } catch {
    index = [];
  }
  for (const meta of index) {
    const prefix = `assets/${hashOf(meta.id)}.`;
    const name = Object.keys(files).find((f) => f.startsWith(prefix));
    if (name && files[name].length > 0) userAssets.set(meta.id, { meta, bytes: files[name] });
  }
  const names = new Map(index.map((m) => [m.id, m.name] as const));
  return { userAssets, names };
}

export function loadProject(zip: Uint8Array): LoadedProject {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(zip);
  } catch {
    throw new ProjectFormatError('This file is not a map project.');
  }
  const doc = readMapEntries(files);
  const { userAssets, names } = readAssetEntries(files);
  const missing = referencedUserAssets(doc).filter((id) => !userAssets.has(id));
  return { doc, userAssets, missing, names };
}
