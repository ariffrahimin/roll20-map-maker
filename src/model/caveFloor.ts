import { distanceAt, type CaveShape } from './caveShape';
import { readGroundRect, type GroundPatch, type GroundRect } from './mapDoc';
import { CELLS_PER_SQUARE, type CellRect } from './scatterMask';
import { MASK_PX_PER_SQUARE as PX, type GroundState, type MapDoc } from './types';

/** Squares the floor runs into the rock, so that it meets the lip under its ragged edge. */
const UNDER_LIP = 0.3;
/** Squares around the painted cells where the edge can still have moved. */
const MARGIN = 2;

/**
 * The floor to paint, solid in `slot`, where a cave opened up between two shapes (null: no cave), inside `bounds`
 * and a little around it. Ground that was already in the cave, and rooms, are left alone. Null when nothing changes.
 */
export function caveFloorPatch(
  doc: MapDoc, ground: GroundState, slot: number, before: CaveShape | null, after: CaveShape | null, bounds: CellRect,
): { rect: GroundRect; before: GroundPatch; after: GroundPatch } | null {
  if (!after) return null;
  const px = PX / CELLS_PER_SQUARE;
  const x0 = Math.max(0, bounds.x * px - MARGIN * PX), x1 = Math.min(doc.width * PX, (bounds.x + bounds.w) * px + MARGIN * PX);
  const y0 = Math.max(0, bounds.y * px - MARGIN * PX), y1 = Math.min(doc.height * PX, (bounds.y + bounds.h) * px + MARGIN * PX);
  if (x1 <= x0 || y1 <= y0) return null;
  const rect: GroundRect = { mx: x0, my: y0, w: x1 - x0, h: y1 - y0 };
  const was = readGroundRect(doc, rect, ground);
  const now: GroundPatch = [was[0].slice(), was[1].slice()];
  const [solid, other] = slot < 4 ? now : [now[1], now[0]];
  let changed = false;
  for (let my = y0; my < y1; my++) {
    const row = Math.floor(my / PX) * doc.width;
    for (let mx = x0; mx < x1; mx++) {
      if (doc.rooms?.ids[row + Math.floor(mx / PX)]) continue;
      const p = { x: (mx + 0.5) / PX, y: (my + 0.5) / PX };
      if (distanceAt(after, p) <= -UNDER_LIP || (before && distanceAt(before, p) > -UNDER_LIP)) continue;
      const i = ((my - y0) * rect.w + mx - x0) * 4;
      if (solid[i + (slot % 4)] === 255) continue;
      solid.fill(0, i, i + 4);
      other.fill(0, i, i + 4);
      solid[i + (slot % 4)] = 255;
      changed = true;
    }
  }
  return changed ? { rect, before: was, after: now } : null;
}
