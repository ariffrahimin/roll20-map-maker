import type { FloorWay } from './floors';
import type { AssetId } from './types';

const WAYS: Readonly<Record<AssetId, readonly FloorWay[]>> = {
  'starter:stairs-up': ['above'],
  'starter:stairs-down': ['below'],
  'starter:trapdoor': ['below'],
  'starter:spiral-stairs': ['above', 'below'],
};

/** Where this piece leads, [] when it is no stairs. */
export const waysOf = (asset: AssetId): FloorWay[] => [...(WAYS[asset] ?? [])];
