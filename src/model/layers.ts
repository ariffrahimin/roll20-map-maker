import { GROUND_SLOTS, MASK_PX_PER_SQUARE, type GroundState, type Layer, type LightsLayer, type MapDoc, type ObjectsLayer, type PaintLayer, type WallsLayer } from './types';

/** The layers a new map starts with, and an update-1 map is converted to: today's draw order. */
export function defaultLayers(ground: GroundState): Layer[] {
  return [
    { id: 'base', kind: 'paint', name: 'Base ground', ground },
    { id: 'objects', kind: 'objects', name: 'Objects' },
    { id: 'lights', kind: 'lights', name: 'Lights' },
    { id: 'walls', kind: 'walls', name: 'Walls' },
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

export function layerIndex(doc: Pick<MapDoc, 'layers'>, id: string): number {
  return doc.layers.findIndex((l) => l.id === id);
}

export const paintLayers = (doc: Pick<MapDoc, 'layers'>): PaintLayer[] => doc.layers.filter((l): l is PaintLayer => l.kind === 'paint');
export const objectLayers = (doc: Pick<MapDoc, 'layers'>): ObjectsLayer[] => doc.layers.filter((l): l is ObjectsLayer => l.kind === 'objects');
export const wallsLayer = (doc: Pick<MapDoc, 'layers'>): WallsLayer => doc.layers.find((l): l is WallsLayer => l.kind === 'walls')!;
export const lightsLayer = (doc: Pick<MapDoc, 'layers'>): LightsLayer => doc.layers.find((l): l is LightsLayer => l.kind === 'lights')!;

/** The object layer an object, scatter area or path sits on: its own, or the bottom-most object layer when that is missing or not an object layer. */
export function itemLayer(doc: Pick<MapDoc, 'layers'>, item: { layer?: string }): ObjectsLayer | undefined {
  const own = item.layer !== undefined ? layerById(doc, item.layer) : undefined;
  if (own?.kind === 'objects') return own;
  return doc.layers.find((l): l is ObjectsLayer => l.kind === 'objects');
}

/** The layer that holds the object, scatter area, path, wall or light with this id. */
export function layerOfItem(doc: MapDoc, id: string): Layer | undefined {
  const item = doc.objects.find((o) => o.id === id) ?? doc.scatter?.find((a) => a.id === id) ?? doc.paths?.find((p) => p.id === id);
  if (item) return itemLayer(doc, item);
  if (doc.walls.some((w) => w.id === id)) return wallsLayer(doc);
  if (doc.lights.some((l) => l.id === id)) return lightsLayer(doc);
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
