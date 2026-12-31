import { artVersions } from '../assets/artRules';
import type { AssetId, ScatterArea } from './types';

/** 32-bit FNV-1a hash of a string: small and stable across runs and platforms. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Whether `v` names one of the asset's versions (0-based). */
export function validVariant(asset: AssetId, v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < artVersions(asset);
}

/**
 * The 0-based version of `asset` to draw: `stored` when it names a real version, else one picked
 * from a hash of `owner` (the object id; for a scatter instance see `versionInArea`), so it
 * never changes between opens.
 */
export function versionOf(asset: AssetId, owner: string, stored?: unknown): number {
  if (validVariant(asset, stored)) return stored;
  return hashString(owner) % Math.max(1, artVersions(asset));
}

/** The version that a scatter area shows of `asset` at the candidate spot `key` (see ScatterInstance.key). */
export const versionInArea = (area: Pick<ScatterArea, 'id' | 'look'>, asset: AssetId, key: string): number => versionOf(asset, `${area.look ?? area.id}:${key}`);
