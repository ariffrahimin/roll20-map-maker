import {
  GROUND_SLOTS,
  MASK_PX_PER_SQUARE,
  MAX_MAP_SIDE,
  MIN_MAP_SIDE,
  type AssetId,
  type GroundState,
  type MapDoc,
} from './types';
import { baseGround, defaultLayers } from './layers';

export interface CreateMapOptions {
  name?: string;
  width?: number;
  height?: number;
  baseTexture?: AssetId;
}

/** Throws unless `v` is a size a map's side may have. */
export function checkSide(label: string, v: number): void {
  if (!Number.isInteger(v) || v < MIN_MAP_SIDE || v > MAX_MAP_SIDE) {
    throw new RangeError(`Map ${label} must be a whole number from ${MIN_MAP_SIDE} to ${MAX_MAP_SIDE}, got ${v}`);
  }
}

export function createMap(opts: CreateMapOptions): MapDoc {
  const width = opts.width ?? 30;
  const height = opts.height ?? 20;
  checkSide('width', width);
  checkSide('height', height);
  const pixels = width * MASK_PX_PER_SQUARE * height * MASK_PX_PER_SQUARE;
  const base = new Uint8ClampedArray(pixels * 4);
  for (let i = 0; i < base.length; i += 4) base[i] = 255;
  const slots: (AssetId | null)[] = new Array(GROUND_SLOTS).fill(null);
  slots[0] = opts.baseTexture ?? 'starter:grass';
  return {
    version: 2,
    name: opts.name ?? 'Untitled map',
    width,
    height,
    layers: defaultLayers({ slots, weights: [base, new Uint8ClampedArray(pixels * 4)] }),
    objects: [],
    walls: [],
    lights: [],
  };
}

/** Whether texture borders are drawn (on unless explicitly turned off). */
export const bordersOn = (doc: Pick<MapDoc, 'layers'>): boolean => baseGround(doc).borders !== false;

/** Size of the ground masks in mask pixels. */
export function maskSize(doc: Pick<MapDoc, 'width' | 'height'>): { w: number; h: number } {
  return { w: doc.width * MASK_PX_PER_SQUARE, h: doc.height * MASK_PX_PER_SQUARE };
}

function index(doc: Pick<MapDoc, 'width' | 'height'>, slot: number, mx: number, my: number): [number, number] {
  const { w } = maskSize(doc);
  return [slot >> 2, (my * w + mx) * 4 + (slot & 3)];
}

export function getWeight(doc: MapDoc, slot: number, mx: number, my: number, ground: GroundState = baseGround(doc)): number {
  const [map, i] = index(doc, slot, mx, my);
  return ground.weights[map][i];
}

/** Write all 8 slot weights of one mask pixel. */
export function setWeights(doc: MapDoc, mx: number, my: number, weights: number[], ground: GroundState = baseGround(doc)): void {
  for (let s = 0; s < GROUND_SLOTS; s++) {
    const [map, i] = index(doc, s, mx, my);
    ground.weights[map][i] = weights[s];
  }
}

/** A rectangle of ground mask pixels. */
export interface GroundRect {
  mx: number;
  my: number;
  w: number;
  h: number;
}

/** Weights inside a rect: one RGBA array per splat map, each w*h*4. */
export type GroundPatch = [Uint8ClampedArray, Uint8ClampedArray];

export function readGroundRect(doc: MapDoc, r: GroundRect, ground: GroundState = baseGround(doc)): GroundPatch {
  const { w: mw } = maskSize(doc);
  const out: GroundPatch = [new Uint8ClampedArray(r.w * r.h * 4), new Uint8ClampedArray(r.w * r.h * 4)];
  for (let m = 0; m < 2; m++) {
    for (let y = 0; y < r.h; y++) {
      const src = ((r.my + y) * mw + r.mx) * 4;
      out[m].set(ground.weights[m].subarray(src, src + r.w * 4), y * r.w * 4);
    }
  }
  return out;
}

export function writeGroundRect(doc: MapDoc, r: GroundRect, patch: GroundPatch, ground: GroundState = baseGround(doc)): void {
  const { w: mw } = maskSize(doc);
  for (let m = 0; m < 2; m++) {
    for (let y = 0; y < r.h; y++) {
      ground.weights[m].set(patch[m].subarray(y * r.w * 4, (y + 1) * r.w * 4), ((r.my + y) * mw + r.mx) * 4);
    }
  }
}
