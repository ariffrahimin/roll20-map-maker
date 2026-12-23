import type { Settings } from '../settings/settings';

const SPEED: Record<Settings['wheelSpeed'], number> = { slow: 0.5, normal: 1, fast: 2 };

/** How much one wheel step zooms: above 1 zooms in. */
export function wheelFactor(deltaY: number, speed: Settings['wheelSpeed'], reversed: boolean): number {
  return Math.exp(-deltaY * 0.0015 * SPEED[speed] * (reversed ? -1 : 1));
}
