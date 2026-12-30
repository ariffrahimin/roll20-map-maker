import { floorShift } from './floors';
import { withRoofs } from './roofs';
import { playersMap } from './secrets';
import type { MapDoc, Vec2 } from './types';

/** What lies under an open floor: a map as players may see it, moved by `d` squares, and what lies under that. */
export interface Beneath {
  /** The floor it is taken from. */
  from: MapDoc;
  doc: MapDoc;
  d: Vec2;
  /** The squares, joined with commas, that lost their roof because rooms stand on them. */
  cut: string;
  under: Beneath | null;
}

/** Whether both show the same around one and the same map, as long as nobody drew on a floor beneath. */
export const sameBeneath = (a: Beneath | null, b: Beneath | null): boolean =>
  a === b || (!!a && !!b && a.from === b.from && a.d.x === b.d.x && a.d.y === b.d.y && a.cut === b.cut && sameBeneath(a.under, b.under));

/**
 * What shows around `doc`. `floors` is its building, highest first; one that can't be read isn't in it, and the next one
 * down shows instead. Null when `doc` isn't open or nothing lies beneath.
 */
export function beneathOf(doc: MapDoc, floors: readonly MapDoc[]): Beneath | null {
  const { floor } = doc;
  if (!floor?.open) return null;
  const from = floors.find((f) => f.floor?.building === floor.building && f.floor.level < floor.level);
  if (!from) return null;
  const cut = roofsUnder(from, doc);
  return { from, doc: seenFromAbove(from, cut), d: floorShift(from, doc), cut: cut.join(), under: beneathOf(from, floors) };
}

/** The squares of `doc` with a roof on which rooms of the floor `above` stand. */
function roofsUnder(doc: MapDoc, above: MapDoc): number[] {
  const roofs = doc.rooms?.roofs, { width: w, height: h } = doc, cut: number[] = [];
  if (!roofs || !above.rooms) return cut;
  const d = floorShift(above, doc);
  above.rooms.ids.forEach((id, i) => {
    const x = (i % above.width) + d.x, y = Math.floor(i / above.width) + d.y;
    if (id && x >= 0 && y >= 0 && x < w && y < h && roofs[y * w + x]) cut.push(y * w + x);
  });
  return cut;
}

/** `doc` as one sees it from above: no secrets, nothing written, no lights, and its roofs except the squares in `cut`. */
function seenFromAbove(doc: MapDoc, cut: number[]): MapDoc {
  const { names: _names, notes: _notes, ...out } = playersMap(doc);
  out.lights = [];
  out.layers = out.layers.map((l) => {
    if (l.kind !== 'roofs' || !l.hidden) return l;
    const { hidden: _hidden, ...shown } = l;
    return shown;
  });
  if (cut.length) out.rooms = withRoofs(doc.rooms!, cut, 0);
  return out;
}
