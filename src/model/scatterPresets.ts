import type { ScatterPick, ScatterPreset } from './types';

/** Weight of a pick marked "more"; ordinary picks weigh 1. */
export const MORE_WEIGHT = 3;

export const DENSITY_RANGE: [number, number] = [0.05, 1];
export const SIZE_RANGE: [number, number] = [0.5, 1.5];

export const PRESETS: Record<Exclude<ScatterPreset, 'custom'>, ScatterPick[]> = {
  forest: [
    { asset: 'starter:tree', more: true },
    { asset: 'starter:bush', more: false },
    { asset: 'starter:rock', more: false },
  ],
  pines: [
    { asset: 'starter:pine', more: true },
    { asset: 'starter:bush', more: false },
    { asset: 'starter:rock', more: false },
  ],
  deadwood: [
    { asset: 'starter:dead-tree', more: true },
    { asset: 'starter:stump', more: false },
    { asset: 'starter:rock', more: false },
  ],
  rocky: [
    { asset: 'starter:rock', more: true },
    { asset: 'starter:bush', more: false },
  ],
  scrub: [
    { asset: 'starter:bush', more: true },
    { asset: 'starter:rock', more: false },
  ],
  rubble: [
    { asset: 'starter:rubble', more: true },
    { asset: 'starter:bones', more: false },
    { asset: 'starter:rock', more: false },
  ],
  cave: [
    { asset: 'starter:mushrooms', more: true },
    { asset: 'starter:stalagmites', more: false },
    { asset: 'starter:crystals', more: false },
  ],
};

export const PRESET_LABELS: Record<ScatterPreset, string> = {
  forest: 'Forest',
  pines: 'Pine woods',
  deadwood: 'Dead wood',
  rocky: 'Rocky ground',
  scrub: 'Scrub',
  rubble: 'Rubble',
  cave: 'Cave growth',
  custom: 'Custom',
};

export const DEFAULT_SETTINGS: {
  preset: ScatterPreset; picks: ScatterPick[]; density: number; sizeMin: number; sizeMax: number;
} = { preset: 'forest', picks: PRESETS.forest.map((p) => ({ ...p })), density: 0.6, sizeMin: 0.8, sizeMax: 1.2 };
