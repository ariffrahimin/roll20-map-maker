import { isOpenGround } from './floors';
import { baseGround } from './layers';
import type { AssetId, GroundState, MapDoc } from './types';

/** What an open floor has instead of a texture where it is open. */
export const GAP: AssetId = 'gap';

/** The slots of a ground as places for textures: where a floor is open there is a gap, which is none. */
export function paintSlots(doc: MapDoc, ground: Pick<GroundState, 'slots'>): (AssetId | null)[] {
  return isOpenGround(doc, ground) ? [GAP, ...ground.slots.slice(1)] : ground.slots;
}

/** The ground slot to paint a floor with: one already holding `asset`, else the first empty one, else null. */
export function floorSlotFor(doc: MapDoc, asset: AssetId, ground: Pick<GroundState, 'slots'> = baseGround(doc)): { slot: number; assign: boolean } | null {
  const slots = paintSlots(doc, ground), have = slots.indexOf(asset);
  if (have >= 0) return { slot: have, assign: false };
  const empty = slots.indexOf(null);
  return empty >= 0 ? { slot: empty, assign: true } : null;
}
