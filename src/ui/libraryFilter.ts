import type { AssetId } from '../model/types';

/** The items whose name holds `query` (any case), within one group (null = every group). */
export function filterAssets<T extends { name: string; group: string }>(items: T[], query: string, group: string | null): T[] {
  const q = query.trim().toLowerCase();
  return items.filter((it) => (group === null || it.group === group) && (!q || it.name.toLowerCase().includes(q)));
}

/** Where a chosen texture goes: the slot already holding it, else the first free one, else none (full). */
export function chooseSlotFor(slots: readonly (AssetId | null)[], asset: AssetId): { slot: number } | { full: true } {
  const held = slots.indexOf(asset);
  if (held >= 0) return { slot: held };
  const free = slots.indexOf(null);
  return free >= 0 ? { slot: free } : { full: true };
}
