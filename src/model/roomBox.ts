import { squareAt, type Square } from './squares';
import type { MapDoc, Vec2 } from './types';

/** Squares: an end of a drag this close to a grid line counts as on it. */
export const NEAR_LINE = 0.25;
/** The same for a line that a room ends on, when rooms are drawn. */
const ON_LINE = 0.4;

/** The grid line within `reach` of `v`; null when none is. */
const lineBy = (v: number, reach = ON_LINE): number | null => (Math.abs(v - Math.round(v)) <= reach + 1e-9 ? Math.round(v) + 0 : null); // + 0: never -0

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
 * The squares a dragged box covers, corner to corner. An end near a grid line counts as on that line; further in it is the
 * square under the pointer. With `walls`, a line where a room ends reaches further, so that the box starts or stops at the
 * room's wall and the new room stands beside the old one. With both ends on one line it is one square wide, on the side
 * where the drag ends. An end on a line at the map's edge stays on the map, unless the whole drag is off it.
 */
export function dragBox(doc: MapDoc, start: Vec2, end: Vec2, walls = false): { from: Square; to: Square } {
  const from = squareAt(start), to = squareAt(end);
  for (const [axis, other] of [['x', 'y'], ['y', 'x']] as const) {
    const lineAt = (v: number) => {
      const near = lineBy(v, NEAR_LINE), line = lineBy(v);
      if (near !== null || !walls) return near;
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
