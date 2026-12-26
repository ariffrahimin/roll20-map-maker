import { squareAt, type Square } from './squares';
import type { MapDoc, Vec2 } from './types';

/** Squares: an end of a drag this close to a line that a room ends on counts as on it. */
const ON_LINE = 0.4;

/** The grid line that `v` counts as on, whether or not a room ends there; null between lines. */
const lineBy = (v: number): number | null => (Math.abs(v - Math.round(v)) <= ON_LINE + 1e-9 ? Math.round(v) + 0 : null); // + 0: never -0

/** Whether a room ends on line `at` across `axis`, somewhere along the box's extent `from`..`to` on the other axis or right at the end of it. */
function roomEndsOn(doc: MapDoc, axis: 'x' | 'y', at: number, from: number, to: number): boolean {
  const { rooms, width: w, height: h } = doc, [across, along] = axis === 'x' ? [w, h] : [h, w];
  if (!rooms || at < 0 || at > across) return false;
  const lo = Math.min(from, to), hi = Math.max(from, to), on = lineBy(lo);
  for (let i = Math.max(0, on === null ? Math.floor(lo) : on - 1); i <= Math.min(along - 1, lineBy(hi) ?? Math.floor(hi)); i++) {
    if (axis === 'x' ? rooms.v[i * (w + 1) + at] : rooms.h[at * w + i]) return true;
  }
  return false;
}

/**
 * The squares a dragged box covers, corner to corner. An end by a line where a room ends counts as on that line, so that
 * the box starts or stops at the room's wall and the new room stands beside the old one; anywhere else it is the square
 * under the pointer. With both ends on one line it is one square wide, on the side where the drag ends. An end on a wall
 * at the map's edge stays on the map, unless the whole drag is off it.
 */
export function roomBox(doc: MapDoc, start: Vec2, end: Vec2): { from: Square; to: Square } {
  const from = squareAt(start), to = squareAt(end);
  for (const [axis, other] of [['x', 'y'], ['y', 'x']] as const) {
    const lineAt = (v: number) => {
      const line = lineBy(v);
      return line !== null && roomEndsOn(doc, axis, line, start[other], end[other]) ? line : null;
    };
    const a = lineAt(start[axis]), b = lineAt(end[axis]), up = end[axis] >= start[axis];
    const size = axis === 'x' ? doc.width : doc.height, touches = Math.max(start[axis], end[axis]) >= 0 && Math.min(start[axis], end[axis]) < size;
    const onMap = (square: number) => (touches ? Math.min(size - 1, Math.max(0, square)) : square);
    if (a !== null && a === b) from[axis] = to[axis] = onMap(to[axis]);
    else {
      if (a !== null) from[axis] = onMap(up ? a : a - 1);
      if (b !== null) to[axis] = onMap(up ? b - 1 : b);
    }
  }
  return { from, to };
}
