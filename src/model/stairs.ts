import { addObject, batch } from './commands';
import { floorShift, type FloorWay } from './floors';
import { movedBy } from './geometry';
import { gmLayerFor, isGmItem } from './gmLayer';
import type { Command } from './history';
import { addLayer } from './layerCommands';
import { isOpen, layerIndex, newLayerName, objectLayers, paintLayers, type Refusal } from './layers';
import { topZ } from './rugs';
import type { AssetId, MapDoc, PlacedObject, Vec2 } from './types';

const UP = 'starter:stairs-up', DOWN = 'starter:stairs-down', TRAPDOOR = 'starter:trapdoor', SPIRAL = 'starter:spiral-stairs';

/** Where each piece leads, and which pieces lead back from there; the first is what is put there. */
const STAIRS: Readonly<Record<AssetId, { ways: readonly FloorWay[]; back: readonly AssetId[] }>> = {
  [UP]: { ways: ['above'], back: [DOWN, TRAPDOOR] },
  [DOWN]: { ways: ['below'], back: [UP] },
  [TRAPDOOR]: { ways: ['below'], back: [UP] },
  [SPIRAL]: { ways: ['above', 'below'], back: [SPIRAL] },
};

/** Where this piece leads, [] when it is no stairs. */
export const waysOf = (asset: AssetId): FloorWay[] => [...(STAIRS[asset]?.ways ?? [])];

const placeOn = (here: MapDoc, o: PlacedObject, there: MapDoc): Vec2 => movedBy(o.pos, floorShift(here, there));

/** The stairs on `there` that match, within a square; null without any. */
export function matching(here: MapDoc, o: PlacedObject, there: MapDoc, way: FloorWay): PlacedObject | null {
  if (!waysOf(o.asset).includes(way)) return null;
  const p = placeOn(here, o, there), { back } = STAIRS[o.asset];
  let best: PlacedObject | null = null, least = 1 + 1e-9;
  for (const x of there.objects) {
    const far = back.includes(x.asset) ? Math.hypot(x.pos.x - p.x, x.pos.y - p.y) : Infinity;
    if (far < least) [best, least] = [x, far];
  }
  return best;
}

/** The layer they go on: one that players see, or don't, as here. It is made when there is none that is open. */
function layerFor(there: MapDoc, gm: boolean, newId: () => string): { id: string; add?: Command } | Refusal {
  if (gm) return gmLayerFor(there, newId);
  const open = objectLayers(there).filter((l) => !l.gm && isOpen(l)).pop();
  if (open) return { id: open.id };
  const id = newId(), above = Math.max(...[...objectLayers(there), ...paintLayers(there)].map((l) => layerIndex(there, l.id)));
  return { id, add: addLayer({ id, kind: 'objects', name: newLayerName(there, 'objects') }, above + 1) };
}

/** The step that puts them on `there`, or why it can't be done. `name` is what that floor is called. */
export function putStairs(here: MapDoc, o: PlacedObject, there: MapDoc, way: FloorWay, newId: () => string, name = there.name): Command | Refusal {
  const pos = placeOn(here, o, there);
  if (pos.x < 0 || pos.y < 0 || pos.x > there.width || pos.y > there.height) return { notice: `This place isn't on ${name}'s map.` };
  const to = layerFor(there, isGmItem(here, o), newId);
  // The layer is on another map: there is none here to point at.
  if ('notice' in to) return { notice: `${to.notice} on ${name}` };
  const asset = STAIRS[o.asset].back[0];
  const add = addObject({
    id: newId(), asset, pos, flipX: o.flipX, z: topZ(there), layer: to.id,
    // Both run the same way: what goes up from here comes down there. A trapdoor and spiral stairs run no way.
    rotation: o.asset === UP || o.asset === DOWN ? (o.rotation + 180) % 360 : o.rotation,
    // The steps are two squares wide, a trapdoor one.
    scale: o.asset === TRAPDOOR ? o.scale / 2 : o.scale,
  });
  return batch(way === 'above' ? 'Stairs from below' : 'Stairs from above', to.add ? [to.add, add] : [add]);
}
