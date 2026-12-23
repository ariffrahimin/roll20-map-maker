import { baseGround } from '../../model/layers';
import type { AssetId, GroundState, MapDoc } from '../../model/types';

/** The ground slot to paint a floor with: one already holding `asset`, else the first empty one, else null. */
export function floorSlotFor(doc: MapDoc, asset: AssetId, ground: GroundState = baseGround(doc)): { slot: number; assign: boolean } | null {
  const have = ground.slots.indexOf(asset);
  if (have >= 0) return { slot: have, assign: false };
  const empty = ground.slots.indexOf(null);
  return empty >= 0 ? { slot: empty, assign: true } : null;
}
