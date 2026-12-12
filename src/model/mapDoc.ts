import {
  GROUND_SLOTS,
  MASK_PX_PER_SQUARE,
  MAX_MAP_SIDE,
  MIN_MAP_SIDE,
  type AssetId,
  type MapDoc,
} from './types';

export interface CreateMapOptions {
  name?: string;
  width?: number;
  height?: number;
  baseTexture?: AssetId;
}

function checkSide(label: string, v: number): void {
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
    version: 1,
    name: opts.name ?? 'Untitled map',
    width,
    height,
    ground: { slots, weights: [base, new Uint8ClampedArray(pixels * 4)] },
    objects: [],
    walls: [],
    lights: [],
  };
}

/** Size of the ground masks in mask pixels. */
export function maskSize(doc: MapDoc): { w: number; h: number } {
  return { w: doc.width * MASK_PX_PER_SQUARE, h: doc.height * MASK_PX_PER_SQUARE };
}

function index(doc: MapDoc, slot: number, mx: number, my: number): [number, number] {
  const { w } = maskSize(doc);
  return [slot >> 2, (my * w + mx) * 4 + (slot & 3)];
}

export function getWeight(doc: MapDoc, slot: number, mx: number, my: number): number {
  const [map, i] = index(doc, slot, mx, my);
  return doc.ground.weights[map][i];
}

/** Write all 8 slot weights of one mask pixel. */
export function setWeights(doc: MapDoc, mx: number, my: number, weights: number[]): void {
  for (let s = 0; s < GROUND_SLOTS; s++) {
    const [map, i] = index(doc, s, mx, my);
    doc.ground.weights[map][i] = weights[s];
  }
}
