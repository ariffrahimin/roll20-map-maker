import { GROUND_SLOTS, MASK_PX_PER_SQUARE, MAX_PAINT_LAYERS, type GroundState, type Layer, type LightsLayer, type MapDoc, type MapPath, type ObjectsLayer, type PaintLayer, type PlacedObject, type RoofsLayer, type ScatterArea, type WallsLayer } from './types';
import { KIND_NAME, openingById } from './openings';
import { roofGroupById, roofGroups } from './roofs';
import { isEmpty } from './scatterMask';
import { textRow, type TextRow } from './texts';

/** The layers a new map starts with, and an update-1 map is converted to: today's draw order. */
export function defaultLayers(ground: GroundState): Layer[] {
  return [
    { id: 'base', kind: 'paint', name: 'Base ground', ground },
    { id: 'objects', kind: 'objects', name: 'Objects' },
    { id: 'lights', kind: 'lights', name: 'Lights' },
    { id: 'walls', kind: 'walls', name: 'Walls' },
    { id: 'roofs', kind: 'roofs', name: 'Roofs' },
  ];
}

/** The bottom layer: always a paint layer with a ground. */
export function baseLayer(doc: Pick<MapDoc, 'layers'>): PaintLayer {
  return doc.layers[0] as PaintLayer;
}

export function baseGround(doc: Pick<MapDoc, 'layers'>): GroundState {
  return baseLayer(doc).ground!;
}

export function isBase(doc: Pick<MapDoc, 'layers'>, layer: Layer): boolean {
  return doc.layers[0] === layer;
}

export function layerById(doc: Pick<MapDoc, 'layers'>, id: string): Layer | undefined {
  return doc.layers.find((l) => l.id === id);
}

/** A layer, or the names or the notes, by the id that messages give. */
export const rowById = (doc: MapDoc, id: string): Layer | TextRow | undefined => layerById(doc, id) ?? [textRow(doc, 'names'), textRow(doc, 'notes')].find((r) => r.id === id);

export function layerIndex(doc: Pick<MapDoc, 'layers'>, id: string): number {
  return doc.layers.findIndex((l) => l.id === id);
}

export const paintLayers = (doc: Pick<MapDoc, 'layers'>): PaintLayer[] => doc.layers.filter((l): l is PaintLayer => l.kind === 'paint');
export const objectLayers = (doc: Pick<MapDoc, 'layers'>): ObjectsLayer[] => doc.layers.filter((l): l is ObjectsLayer => l.kind === 'objects');
export const wallsLayer = (doc: Pick<MapDoc, 'layers'>): WallsLayer => doc.layers.find((l): l is WallsLayer => l.kind === 'walls')!;
export const lightsLayer = (doc: Pick<MapDoc, 'layers'>): LightsLayer => doc.layers.find((l): l is LightsLayer => l.kind === 'lights')!;
export const roofsLayer = (doc: Pick<MapDoc, 'layers'>): RoofsLayer => doc.layers.find((l): l is RoofsLayer => l.kind === 'roofs')!;

/** The layers every map has exactly one of, which can't be deleted. */
export const isFixedKind = (kind: Layer['kind']): boolean => kind === 'walls' || kind === 'lights' || kind === 'roofs';

/** True when the layer's contents can be selected and changed: it exists, and is neither hidden nor locked. */
export const isOpen = (layer: Layer | TextRow | undefined): boolean => !!layer && !layer.hidden && !layer.locked;

/** The items on visible, unlocked layers, bottom to top: by layer, then in list order. */
export function openInOrder<T extends { layer?: string }>(doc: Pick<MapDoc, 'layers'>, list: T[]): T[] {
  const at = new Map<T, number>();
  for (const item of list) {
    const l = itemLayer(doc, item);
    if (isOpen(l)) at.set(item, layerIndex(doc, l!.id));
  }
  return list.filter((item) => at.has(item)).sort((a, b) => at.get(a)! - at.get(b)!);
}

/** The object layer an object, scatter area or path sits on: its own, or the bottom-most object layer when that is missing or not an object layer. */
export function itemLayer(doc: Pick<MapDoc, 'layers'>, item: { layer?: string }): ObjectsLayer | undefined {
  const own = item.layer !== undefined ? layerById(doc, item.layer) : undefined;
  if (own?.kind === 'objects') return own;
  return doc.layers.find((l): l is ObjectsLayer => l.kind === 'objects');
}

/** The layer that holds the object, scatter area, path, wall, opening, light or roof with this id. */
export function layerOfItem(doc: MapDoc, id: string): Layer | undefined {
  const item = doc.objects.find((o) => o.id === id) ?? doc.scatter?.find((a) => a.id === id) ?? doc.paths?.find((p) => p.id === id);
  if (item) return itemLayer(doc, item);
  if (doc.walls.some((w) => w.id === id) || openingById(doc, id)) return wallsLayer(doc);
  if (doc.lights.some((l) => l.id === id)) return lightsLayer(doc);
  if (roofGroupById(doc, id)) return roofsLayer(doc);
  return undefined;
}

/** The layer's ground, created (8 empty slots, nothing painted) the first time it is needed. */
export function ensureGround(doc: Pick<MapDoc, 'width' | 'height'>, layer: PaintLayer): GroundState {
  if (!layer.ground) {
    const n = doc.width * MASK_PX_PER_SQUARE * doc.height * MASK_PX_PER_SQUARE * 4;
    layer.ground = { slots: new Array(GROUND_SLOTS).fill(null), weights: [new Uint8ClampedArray(n), new Uint8ClampedArray(n)] };
  }
  return layer.ground;
}

export const canAddPaintLayer = (doc: Pick<MapDoc, 'layers'>): boolean => paintLayers(doc).length < MAX_PAINT_LAYERS;

/** "Paint layer N" / "Object layer N": N is one more than the layers of that kind, raised until the name is free. */
export function newLayerName(doc: Pick<MapDoc, 'layers'>, kind: 'paint' | 'objects'): string {
  const stem = kind === 'paint' ? 'Paint layer' : 'Object layer';
  const names = new Set(doc.layers.map((l) => l.name));
  let n = doc.layers.filter((l) => l.kind === kind).length + 1;
  while (names.has(`${stem} ${n}`)) n++;
  return `${stem} ${n}`;
}

/** A name as typed, trimmed; null when blank (the old name stays). */
export function cleanLayerName(name: string): string | null {
  const t = name.trim();
  return t ? t : null;
}

/** What an object layer holds, in draw order within each kind. */
export function layerContents(doc: MapDoc, id: string): { objects: PlacedObject[]; areas: ScatterArea[]; paths: MapPath[] } {
  const on = (item: { layer?: string }) => itemLayer(doc, item)?.id === id;
  return { objects: doc.objects.filter(on), areas: (doc.scatter ?? []).filter(on), paths: (doc.paths ?? []).filter(on) };
}

/** The same as the Layers panel lists it: topmost first within each kind. */
export function layerListing(doc: MapDoc, id: string): ReturnType<typeof layerContents> {
  const { objects, areas, paths } = layerContents(doc, id);
  return { objects: objects.sort((a, b) => a.z - b.z).reverse(), areas: areas.reverse(), paths: paths.reverse() };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const parts = (list: [number, string][]) => list.filter(([n]) => n > 0).map(([n, s]) => count(n, s)).join(' · ') || 'Empty';

/** The line under a layer's name in the Layers panel. */
export function layerSummary(doc: MapDoc, layer: Layer): string {
  if (layer.hidden) return layer.kind === 'walls' || layer.kind === 'lights' ? 'Hidden · kept for dynamic lighting' : 'Hidden · left out of export';
  switch (layer.kind) {
    case 'paint': {
      const n = layer.ground?.slots.filter((s) => s !== null).length ?? 0;
      return n ? `Paint · ${count(n, 'texture')}` : 'Paint · empty';
    }
    case 'objects': {
      const c = layerContents(doc, layer.id);
      const what = parts([[c.objects.length, 'object'], [c.areas.length, 'scatter area'], [c.paths.length, 'path']]);
      return layer.gm ? `Only for the GM · ${what === 'Empty' ? 'empty' : what}` : what;
    }
    case 'walls': {
      const kinds = doc.walls.flatMap((w) => w.kinds);
      const walls = parts([[doc.walls.length, 'wall'], ...(['door', 'secret', 'window', 'opening'] as const).map((k): [number, string] => [kinds.filter((x) => x === k).length, KIND_NAME[k]])]);
      if (!doc.cave) return walls;
      const rock = isEmpty(doc.cave.mask) ? 'rock' : 'cave';
      return doc.walls.length ? `${walls} · ${rock}` : rock[0].toUpperCase() + rock.slice(1);
    }
    case 'lights':
      return parts([[doc.lights.length, 'light']]);
    case 'roofs':
      return parts([[roofGroups(doc).length, 'roof']]);
  }
}

/** Why nothing can be done on this layer, or null when it is open. */
export function blockedReason(layer: Layer | TextRow): string | null {
  if (layer.locked) return `${layer.name} is locked`;
  if (layer.hidden) return `${layer.name} is hidden`;
  return null;
}

/** Why something can't be done, in words for the GM; `blocked` is the id of the locked or hidden layer they are about. */
export interface Refusal {
  notice: string;
  blocked?: string;
}

/** `blockedReason` with the layer it is about. */
export function refusal(layer: Layer | TextRow): Refusal | null {
  const notice = blockedReason(layer);
  return notice === null ? null : { notice, blocked: layer.id };
}
