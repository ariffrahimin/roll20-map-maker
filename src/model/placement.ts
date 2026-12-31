import type { Box } from './boxSelect';
import { movedBy } from './geometry';
import type { RoomOutline } from './roomClip';
import type { Edge } from './rooms';
import type { Square } from './squares';
import type { PlacedObject, Vec2 } from './types';

/** Where things go: first mirrored left to right (x becomes -x), then turned clockwise by quarters about 0, 0, then moved by `d`. */
export interface Placement { mirror: boolean; quarters: 0 | 1 | 2 | 3; d: Vec2 }

export type TurnWay = 'left' | 'right' | 'mirror';

export const moveBy = (d: Vec2): Placement => ({ mirror: false, quarters: 0, d });

/** Adding 0 turns -0 into 0. */
const plain = (n: number) => n + 0;

export function putPoint(p: Placement, q: Vec2): Vec2 {
  let x = p.mirror ? -q.x : q.x, y = q.y;
  // y points down, so a clockwise quarter takes (1, 0) to (0, 1).
  for (let i = 0; i < p.quarters; i++) [x, y] = [-y, x];
  const to = movedBy({ x, y }, p.d);
  return { x: plain(to.x), y: plain(to.y) };
}

/** One placement that does `a` first, then `b`. (A module can't export `then`: awaiting it would call it.) */
export function andThen(a: Placement, b: Placement): Placement {
  // Mirroring after a turn is the same as turning the other way after mirroring.
  const quarters = ((b.quarters + (b.mirror ? 4 - a.quarters : a.quarters)) % 4) as Placement['quarters'];
  return { mirror: a.mirror !== b.mirror, quarters, d: putPoint(b, a.d) };
}

/** The same placement on a map whose squares lie `shift` further: what lies in the same place on both goes to the same place. */
export const placementOn = (p: Placement, shift: Vec2): Placement => andThen(andThen(moveBy({ x: -shift.x, y: -shift.y }), p), moveBy(shift));

/** A point to keep on a map: the open one, or another floor's, whose box in the open map's squares is `map`. */
export type Corner = Vec2 & { map?: Box };

/** The corner with the smallest x and y of the box between the places of `a` and `b`. */
function putLow(p: Placement, a: Vec2, b: Vec2): Vec2 {
  const c = putPoint(p, a), e = putPoint(p, b);
  return { x: Math.min(c.x, e.x), y: Math.min(c.y, e.y) };
}

export const putSquare = (p: Placement, s: Square): Square => putLow(p, s, { x: s.x + 1, y: s.y + 1 });

export function putEdge<E extends Edge>(p: Placement, e: E): E {
  const end = e.dir === 'h' ? { x: e.x + 1, y: e.y } : { x: e.x, y: e.y + 1 };
  const dir: Edge['dir'] = p.quarters % 2 ? (e.dir === 'h' ? 'v' : 'h') : e.dir;
  return { ...e, dir, ...putLow(p, e, end) };
}

/** An angle from 0 up to 360, without the last-digit noise that would keep turns from cancelling. */
export const tidyAngle = (degrees: number): number => plain((Math.round((((degrees % 360) + 360) % 360) * 1e9) / 1e9) % 360);

export function putObject(p: Placement, o: Pick<PlacedObject, 'pos' | 'rotation' | 'flipX'>): Pick<PlacedObject, 'pos' | 'rotation' | 'flipX'> {
  const turns = p.mirror || p.quarters > 0;
  return {
    pos: putPoint(p, o.pos),
    rotation: turns ? tidyAngle((p.mirror ? -o.rotation : o.rotation) + p.quarters * 90) : o.rotation,
    flipX: o.flipX !== p.mirror,
  };
}

/**
 * Where the cells of a w×h grid go when the grid is turned as `p` says, in rows `stride` cells long: the
 * place of its first cell, and the steps from any cell to those of its neighbours right and below.
 */
export function gridSteps(p: Placement, w: number, h: number, stride: number): { first: number; right: number; down: number } {
  const turn: Placement = { ...p, d: { x: 0, y: 0 } }, across = p.quarters % 2 ? h : w, tall = p.quarters % 2 ? w : h;
  const at = (x: number, y: number) => {
    const c = putSquare(turn, { x, y });
    return (c.y < 0 ? c.y + tall : c.y) * stride + (c.x < 0 ? c.x + across : c.x);
  };
  const first = at(0, 0);
  return { first, right: at(1, 0) - first, down: at(0, 1) - first };
}

/** A copy of a w×h grid, row by row, turned as `p` says. */
export function putGrid<T extends Uint8Array | Uint8ClampedArray | Uint16Array>(p: Placement, grid: T, w: number, h: number): T {
  const out = grid.slice() as T, { first, right, down } = gridSteps(p, w, h, p.quarters % 2 ? h : w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[first + y * down + x * right] = grid[y * w + x];
  return out;
}

export function putBox(p: Placement, b: Box): Box {
  const low = putLow(p, b, { x: b.x + b.w, y: b.y + b.h });
  return p.quarters % 2 ? { ...low, w: b.h, h: b.w } : { ...low, w: b.w, h: b.h };
}

export function putOutline(p: Placement, o: RoomOutline): RoomOutline {
  const lines = o.lines.map(([x0, y0, x1, y1]): RoomOutline['lines'][number] => {
    const a = putPoint(p, { x: x0, y: y0 }), b = putPoint(p, { x: x1, y: y1 });
    // Each line keeps running right or down.
    return a.x + a.y <= b.x + b.y ? [a.x, a.y, b.x, b.y] : [b.x, b.y, a.x, a.y];
  });
  return { boxes: o.boxes.map((b) => putBox(p, b)), lines };
}

/** The box of whole squares around the points. */
export function squaresAround(points: Vec2[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { x, y } of points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  // A hair past a grid line isn't in the next square.
  const x = Math.floor(x0 + 1e-9), y = Math.floor(y0 + 1e-9);
  return { x, y, w: Math.ceil(x1 - 1e-9) - x, h: Math.ceil(y1 - 1e-9) - y };
}

/** A quarter turn or mirror of a box with whole-number corners, about its middle, ending on whole squares. */
export function turnBox(box: Box, way: TurnWay): Placement {
  const { x, y, w, h } = box;
  if (way === 'mirror') return { mirror: true, quarters: 0, d: { x: plain(2 * x + w), y: 0 } };
  // Where the turned box starts. Cutting toward 0 treats both signs alike, so two turns cancel the odd half square.
  const nx = x + Math.trunc((w - h) / 2), ny = y + Math.trunc((h - w) / 2);
  return way === 'right'
    ? { mirror: false, quarters: 1, d: { x: plain(nx + y + h), y: plain(ny - x) } }
    : { mirror: false, quarters: 3, d: { x: plain(nx - y), y: plain(ny + x + w) } };
}
