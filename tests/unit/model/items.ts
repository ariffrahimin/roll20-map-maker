import { defaultPathSettings } from '../../../src/model/pathStyles';
import type { Light, MapPath, PlacedObject, Wall } from '../../../src/model/types';

type P = [number, number];
const pts = (ps: P[]) => ps.map(([x, y]) => ({ x, y }));

/** Small builders for items on a test map. */
export const crate = (id: string, x: number, y: number, more: Partial<PlacedObject> = {}): PlacedObject =>
  ({ id, asset: 'starter:crate', pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: 0, ...more });
export const light = (id: string, x: number, y: number, more: Partial<Light> = {}): Light =>
  ({ id, pos: { x, y }, radius: 4, color: '#ffcc88', intensity: 1, ...more });
export const wall = (id: string, ...ps: P[]): Wall => ({ id, points: pts(ps), kinds: ps.slice(1).map(() => 'wall' as const) });
export const path = (id: string, ...ps: P[]): MapPath => ({ id, points: pts(ps), ...defaultPathSettings() });
