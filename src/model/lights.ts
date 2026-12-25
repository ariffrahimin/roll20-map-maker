import type { Light } from './types';

/** What a new light has. */
export const DEFAULT_LIGHT: Readonly<Pick<Light, 'radius' | 'color' | 'intensity'>> = { radius: 6, color: '#ffd9a0', intensity: 0.8 };
