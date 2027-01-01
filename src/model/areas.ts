import type { Box } from './boxSelect';
import { originOf } from './origin';
import { putBox, putGrid, putPoint, type Placement } from './placement';
import { CELLS_PER_SQUARE as CELLS, emptyMask, isEmpty, maskBounds, readCells, writeCells, type CellRect } from './scatterMask';
import type { Square } from './squares';
import type { MapDoc, ScatterArea, Vec2 } from './types';

/** A scatter area lifted off its map: `cells` is its mask inside `box`; `at` is where its spots count from, on that map. */
export interface AreaClip extends Omit<ScatterArea, 'mask' | 'at'> {
  box: CellRect;
  cells: Uint8Array;
  at: Vec2;
}

/** How far from the map's first corner an area's spots may be counted from, in squares: more than any run of moves needs, and few enough for `drawZ`. */
const MAX_AT = 5000;

/** An area's `at` when `place` is a number of half squares, not too far away; anything else counts as none. */
export function keptAt(place: any): Pick<ScatterArea, 'at'> {
  const ok = [place?.x, place?.y].every((v) => typeof v === 'number' && Number.isInteger(v * 2) && Math.abs(v) <= MAX_AT);
  return ok && (place.x || place.y) ? { at: { x: place.x, y: place.y } } : {};
}

const copyPicks = (a: Pick<ScatterArea, 'picks'>) => a.picks.map((p) => ({ ...p }));

/** A copy of its own; an empty area has an empty box. */
export function liftArea(doc: MapDoc, a: ScatterArea): AreaClip {
  const { mask, at, ...rest } = a, o = originOf(doc), box = maskBounds(doc, mask) ?? { x: 0, y: 0, w: 0, h: 0 };
  return { ...rest, picks: copyPicks(a), box, cells: readCells(doc, mask, box), at: { x: o.x + (at?.x ?? 0), y: o.y + (at?.y ?? 0) } };
}

/** The area where `p` puts it. Moved, it keeps its trees; turned or mirrored, its shape turns and the trees in it are spread anew. */
export const putArea = (p: Placement, a: AreaClip): AreaClip => ({
  ...a,
  box: putBox({ ...p, d: { x: p.d.x * CELLS, y: p.d.y * CELLS } }, a.box),
  cells: putGrid(p, a.cells, a.box.w, a.box.h),
  at: putPoint(p, a.at),
});

/**
 * The area set down where `p` puts it. `p` moves by half squares at least, as the spots lie half a square apart;
 * what comes to lie beyond the map is cut off. Null when nothing is left. With another `id` than `a` has it is a
 * copy, which shows the same drawings. An `at` that a saved map wouldn't keep is left out here already: the trees are
 * then spread anew, and stay so.
 */
export function landArea(doc: MapDoc, a: AreaClip, p: Placement, id: string): ScatterArea | null {
  const { box, cells, at: from, ...rest } = putArea(p, a), o = originOf(doc);
  const x = Math.max(0, box.x), y = Math.max(0, box.y);
  const w = Math.min(doc.width * CELLS, box.x + box.w) - x, h = Math.min(doc.height * CELLS, box.y + box.h) - y;
  if (w <= 0 || h <= 0) return null;
  const kept = new Uint8Array(w * h);
  for (let row = 0; row < h; row++) {
    const s = (y - box.y + row) * box.w + x - box.x;
    kept.set(cells.subarray(s, s + w), row * w);
  }
  if (isEmpty(kept)) return null;
  const mask = emptyMask(doc);
  writeCells(doc, mask, { x, y, w, h }, kept);
  return { ...rest, id, picks: copyPicks(a), ...keptAt({ x: from.x - o.x, y: from.y - o.y }), ...(id !== a.id && { look: a.look ?? a.id }), mask };
}

const inSquares = (r: CellRect): Box => ({ x: r.x / CELLS, y: r.y / CELLS, w: r.w / CELLS, h: r.h / CELLS });

/** In squares. */
export const areaBox = (a: AreaClip): Box => inSquares(a.box);

/** The box around each scatter area of the map by its id, in squares; none for an empty one. It reads every mask whole. */
export function areaBoxes(doc: MapDoc): Map<string, Box> {
  const boxes = new Map<string, Box>();
  for (const a of doc.scatter ?? []) {
    const box = maskBounds(doc, a.mask);
    if (box) boxes.set(a.id, inSquares(box));
  }
  return boxes;
}

/** The upper left and lower right corners of the boxes around areas. */
export const areaCorners = (boxes: Iterable<Box>): Vec2[] => [...boxes].flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h }]);

/** Whether every cell of the area is on a square that `on` takes; false for an empty one. */
export function areaLiesOn(doc: MapDoc, a: ScatterArea, on: (s: Square) => boolean): boolean {
  const box = maskBounds(doc, a.mask);
  return !!box && readCells(doc, a.mask, box).every((set, i) => !set || on({ x: Math.floor((box.x + (i % box.w)) / CELLS), y: Math.floor((box.y + Math.floor(i / box.w)) / CELLS) }));
}

/** The area where `p` puts it, by half squares at least; itself when `p` changes nothing, null when nothing of it stays on the map. */
export const placedArea = (doc: MapDoc, a: ScatterArea, p: Placement): ScatterArea | null =>
  (p.mirror || p.quarters || p.d.x || p.d.y ? landArea(doc, liftArea(doc, a), p, a.id) : a);
