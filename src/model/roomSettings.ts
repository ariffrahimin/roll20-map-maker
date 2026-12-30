import { batch, paintGround, setGroundSlot, setRooms } from './commands';
import { GAP, floorSlotFor, paintSlots } from './floorSlot';
import type { Command } from './history';
import { baseLayer, ensureGround, paintLayers, refusal, type Refusal, roofsLayer } from './layers';
import { getWeight, readGroundRect, writeGroundRect, type GroundRect } from './mapDoc';
import { rectOf, sameBytes } from './placeFloor';
import { roofCode, roofMaterial, withRoofs, type RoofMaterial } from './roofs';
import { fillSquares, inMap, type Square } from './squares';
import { GROUND_SLOTS, MASK_PX_PER_SQUARE, type AssetId, type GroundState, type MapDoc, type PaintLayer } from './types';

/** What all of `values` are, or 'mixed' when they differ; null for none. */
function common<T extends string>(values: Set<T | null>): T | 'mixed' | null {
  return values.size > 1 ? 'mixed' : [...values][0] ?? null;
}

const shown = (doc: MapDoc): PaintLayer[] => paintLayers(doc).filter((l) => !l.hidden && l.ground).reverse();

/** The heaviest texture in the middle of a square of this ground, null where the floor is open, or undefined where no more than half is covered. */
function middleOf(doc: MapDoc, s: Square, ground: GroundState): AssetId | null | undefined {
  const at = (v: number) => (v + 0.5) * MASK_PX_PER_SQUARE;
  let best = 0, most = 0, sum = 0;
  for (let k = 0; k < GROUND_SLOTS; k++) {
    const w = getWeight(doc, k, at(s.x), at(s.y), ground);
    sum += w;
    if (w > most) { best = k; most = w; }
  }
  const asset = paintSlots(doc, ground)[best];
  return sum * 2 > 255 ? (asset === GAP ? null : asset) : undefined;
}

/** The floor the squares show in their middles. */
export function floorOf(doc: MapDoc, squares: Square[]): AssetId | 'mixed' | null {
  const layers = shown(doc), found = new Set<AssetId | null>();
  for (const s of squares) {
    let floor: AssetId | null | undefined;
    for (const l of layers) if ((floor = middleOf(doc, s, l.ground!)) !== undefined) break;
    found.add(floor ?? null);
  }
  return common(found);
}

/** Whether any paint of this ground lies on the squares, however thin. */
const hasPaint = (doc: MapDoc, squares: Square[], ground: GroundState): boolean => squares.some((s) => {
  const px = MASK_PX_PER_SQUARE;
  return readGroundRect(doc, { mx: s.x * px, my: s.y * px, w: px, h: px }, ground).some((map) => map.some((v) => v > 0));
});

/** Paints the squares whole on the topmost visible paint layer with paint on them, so that it shows. Null when they are painted so already. */
export function setFloor(doc: MapDoc, squares: Square[], floor: AssetId): { command: Command; rect: GroundRect; layer: string } | Refusal | null {
  const on = squares.filter((s) => inMap(doc, s));
  if (!on.length) return null;
  const layer = shown(doc).find((l) => hasPaint(doc, on, l.ground!)) ?? baseLayer(doc), ground = ensureGround(doc, layer), rect = rectOf(on);
  const blocked = refusal(layer), f = floorSlotFor(doc, floor, ground);
  if (!f) return blocked ?? { notice: `${layer.name} already has 8 textures. Pick one that is on the map.` };
  // Paint on the map to learn what changes, then put it back: the command redoes it.
  const before = readGroundRect(doc, rect, ground);
  fillSquares(doc, on, f.slot, ground);
  const after = readGroundRect(doc, rect, ground);
  writeGroundRect(doc, rect, before, ground);
  if (!f.assign && before.every((map, m) => sameBytes(map, after[m]))) return null;
  if (blocked) return blocked;
  const paint = paintGround(rect, before, after, layer.id);
  return { command: batch('Change floor', f.assign ? [setGroundSlot(f.slot, floor, layer.id), paint] : [paint]), rect, layer: layer.id };
}

/** The squares as places in the rooms' lists. */
const placesOf = (doc: MapDoc, squares: Square[]): number[] => squares.filter((s) => inMap(doc, s)).map((s) => s.y * doc.width + s.x);

export function roofOf(doc: MapDoc, squares: Square[]): RoofMaterial | 'mixed' | null {
  return common(new Set(placesOf(doc, squares).map((i) => roofMaterial(doc.rooms?.roofs?.[i] ?? 0))));
}

/** Gives the squares' rooms this roof, or none, also while Roofs is hidden. Null when they have it already. */
export function setRoof(doc: MapDoc, squares: Square[], roof: RoofMaterial | null): Command | Refusal | null {
  const { rooms } = doc, code = roofCode(roof), layer = roofsLayer(doc);
  const on = rooms ? placesOf(doc, squares).filter((i) => rooms.ids[i] && (rooms.roofs?.[i] ?? 0) !== code) : [];
  if (!rooms || !on.length) return null;
  if (layer.locked) return refusal(layer)!;
  const c = setRooms(withRoofs(rooms, on, code), doc.walls);
  c.label = roof ? 'Change roof' : 'Remove roof';
  return c;
}
