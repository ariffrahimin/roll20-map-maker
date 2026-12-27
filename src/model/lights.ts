import type { Light } from './types';

/** What a light looks like, wherever it stands. */
export type LightLook = Pick<Light, 'radius' | 'color' | 'intensity'>;

/** What a light in a map file has when the file doesn't say. */
export const DEFAULT_LIGHT: Readonly<LightLook> = { radius: 6, color: '#ffd9a0', intensity: 0.8 };

export type LightKind = 'torch' | 'candle' | 'campfire' | 'moonlight';
export const LIGHT_KINDS: Readonly<Record<LightKind, { label: string } & LightLook>> = {
  torch: { label: 'Torch', radius: 4, color: '#ffc27a', intensity: 0.5 },
  candle: { label: 'Candle', radius: 2, color: '#ffd08a', intensity: 0.4 },
  campfire: { label: 'Campfire', radius: 6, color: '#ffab5c', intensity: 0.6 },
  moonlight: { label: 'Moonlight', radius: 10, color: '#a9c4ff', intensity: 0.35 },
};

export function lookOfKind(k: LightKind): LightLook {
  const { radius, color, intensity } = LIGHT_KINDS[k];
  return { radius, color, intensity };
}

/** The kind that looks just like this; null when none does. */
export function lightKindOf(l: LightLook): LightKind | null {
  const same = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
  return (Object.keys(LIGHT_KINDS) as LightKind[]).find((k) => {
    const to = LIGHT_KINDS[k];
    return same(l.radius, to.radius) && same(l.intensity, to.intensity) && l.color.toLowerCase() === to.color;
  }) ?? null;
}
