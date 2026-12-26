import { caveWithout } from './caves';
import { batch, paintGround, setCave, setRooms } from './commands';
import type { Command } from './history';
import { blockedReason, paintLayers, roofsLayer, wallsLayer } from './layers';
import { readGroundRect, type GroundPatch, type GroundRect } from './mapDoc';
import type { Placed } from './placeItems';
import { edgeKey, roomOutline, roomShape, type RoomOutline } from './roomClip';
import { roomsOf, type Edge } from './rooms';
import { applyEdgeChanges, underHandDrawn, unitEdges, type WallEdge } from './roomWalls';
import { inMap, type Square } from './squares';
import { MASK_PX_PER_SQUARE, type GroundState, type MapDoc, type RoomState, type Wall } from './types';

/** A straight side: the unit edges `from`..`to`-1 along line `at` ('v': x = at, 'h': y = at). */
export interface RoomSide { dir: 'h' | 'v'; at: number; from: number; to: number }

const PX = MASK_PX_PER_SQUARE;

type Owner = (s: Square) => number;
/** The room of a square; 0 is the ground outside, also beyond the map. */
const ownerIn = (doc: MapDoc, ids: Uint16Array): Owner => (s) => (inMap(doc, s) ? ids[s.y * doc.width + s.x] : 0);
/** The owners on the two sides of an edge. */
const ownersOf = (owner: Owner, { dir, x, y }: Edge): [number, number] => [owner(dir === 'h' ? { x, y: y - 1 } : { x: x - 1, y }), owner({ x, y })];
const isOutline = (owner: Owner, e: Edge): boolean => { const [a, b] = ownersOf(owner, e); return a !== b; };

/**
 * The map as seen from a side that moves: `row` counts along it, `step` the squares across it, with 0 the first
 * one beyond the line and -1 the one just behind it. Only this knows which of the four ways the side goes.
 */
function viewFrom({ dir, at }: RoomSide, back: boolean) {
  const place = (across: number, row: number) => (dir === 'v' ? { x: across, y: row } : { x: row, y: across });
  const square = (row: number, step: number): Square => place(back ? at - 1 - step : at + step, row);
  return {
    square,
    /** The edge of the side itself once it is moved by `step`. */
    front: (row: number, step: number): Edge => ({ dir, ...place(back ? at - step : at + step, row) }),
    /** The edge at right angles to it, between this row and the one before. */
    flank: (row: number, step: number): Edge => ({ dir: dir === 'v' ? 'h' : 'v', ...square(row, step) }),
  };
}

const rowsOf = ({ from, to }: RoomSide): number[] => Array.from({ length: to - from }, (_, i) => from + i);

/** The whole side room wall `wallId` stands on; null when it isn't a room wall on a room's outline. */
export function sideOf(doc: MapDoc, wallId: string): RoomSide | null {
  const wall = doc.walls.find((w) => w.id === wallId), edges = wall?.room && doc.rooms && unitEdges(wall);
  if (!edges || !edges.length) return null;
  const { dir } = edges[0], across = (e: Edge) => (dir === 'v' ? e.x : e.y), along = (e: Edge) => (dir === 'v' ? e.y : e.x), at = across(edges[0]);
  if (edges.some((e) => e.dir !== dir || across(e) !== at)) return null;
  const owner = ownerIn(doc, doc.rooms!.ids), { square } = viewFrom({ dir, at, from: 0, to: 0 }, false);
  const pair = (row: number) => [owner(square(row, -1)), owner(square(row, 0))];
  const differs = (row: number) => pair(row)[0] !== pair(row)[1];
  /** A room beside `row` goes on in `next`, the row beside it, on the same side of the line. */
  const goesOn = (row: number, next: number) => differs(next) && pair(row).some((room, i) => room !== 0 && room === pair(next)[i]);
  const own = new Set(edges.filter((e) => isOutline(owner, e)).map(along));
  if (!own.size) return null;
  let from = Math.min(...own), to = from + 1;
  while (own.has(to) || goesOn(to - 1, to)) to++;
  while (goesOn(from, from - 1)) from--;
  return { dir, at, from, to };
}

/** `ids` once the owner before the line has the first `n` squares beyond it, in each row. */
function given(doc: MapDoc, ids: Uint16Array, side: RoomSide, back: boolean, n: number): Uint16Array {
  const { square } = viewFrom(side, back), owner = ownerIn(doc, ids), out = ids.slice();
  for (const row of rowsOf(side)) {
    const gets = owner(square(row, -1));
    for (let step = 0; step < n; step++) { const s = square(row, step); out[s.y * doc.width + s.x] = gets; }
  }
  return out;
}

/** Squares of one room that hang together, as a list and marked on the map. */
interface Piece { squares: number[]; has: Uint8Array }

/** The squares joined to `start` that have the same owner. */
function pieceAt({ width: w }: MapDoc, ids: Uint16Array, start: number): Piece {
  const has = new Uint8Array(ids.length), squares = [start], room = ids[start];
  has[start] = 1;
  const visit = (i: number) => { if (ids[i] === room && !has[i]) { has[i] = 1; squares.push(i); } };
  for (let k = 0; k < squares.length; k++) {
    const i = squares[k], x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i + w < ids.length) visit(i + w);
  }
  return { squares, has };
}

/** The pieces of rooms that have a square at `step` in some row of the side. */
function piecesAt(doc: MapDoc, ids: Uint16Array, side: RoomSide, back: boolean, step: number): Piece[] {
  const { square } = viewFrom(side, back), out: Piece[] = [];
  for (const row of rowsOf(side)) {
    const s = square(row, step), i = s.y * doc.width + s.x;
    if (inMap(doc, s) && ids[i] && !out.some((p) => p.has[i])) out.push(pieceAt(doc, ids, i));
  }
  return out;
}

/** How many squares the side can go this way. */
function reach(doc: MapDoc, side: RoomSide, back: boolean): number {
  const { ids } = roomsOf(doc), owner = ownerIn(doc, ids), { square } = viewFrom(side, back), rows = rowsOf(side);
  let far = Infinity;
  for (const row of rows) {
    const loses = owner(square(row, 0));
    let n = 0;
    while (inMap(doc, square(row, n)) && owner(square(row, n)) === loses) n++;
    far = Math.min(far, loses ? n - 1 : n);
  }
  const pieces = far ? piecesAt(doc, ids, side, back, 0) : [];
  for (let n = 1; n <= far; n++) {
    const next = given(doc, ids, side, back, n), after = ownerIn(doc, next);
    // What goes in this step held nothing together unless its room goes on beside it: then, count the pieces.
    const beside = (row: number, by: number) => after(square(row + by, n - 1)) === owner(square(row, 0));
    if (!rows.some((row) => owner(square(row, 0)) && (beside(row, -1) || beside(row, 1)))) continue;
    for (const piece of pieces) {
      const left = piece.squares.filter((i) => next[i] === ids[i]), { has } = pieceAt(doc, next, left[0]);
      if (left.some((i) => !has[i])) return n - 1;
    }
  }
  return far;
}

/** How far the side can move: `min` ≤ 0 ≤ `max`. It stops at the next room, the edge of the map, a room's last square in a row, and before a room comes apart. */
export function sideRange(doc: MapDoc, side: RoomSide): { min: number; max: number } {
  return { min: 0 - reach(doc, side, true), max: reach(doc, side, false) };
}

/** `by` cut to how far the side can go. */
const cut = (doc: MapDoc, side: RoomSide, by: number): number => (by ? Math.sign(by) * Math.min(Math.abs(by), reach(doc, side, by < 0)) : 0);

/** The rooms beside the line as they would be, and the size of the one that grows (else of the one that shrinks). */
export function sideShape(doc: MapDoc, side: RoomSide, by: number): { outline: RoomOutline; size: { w: number; h: number } } {
  let n = 0;
  const go = cut(doc, side, by), back = by < 0, { rooms, walls } = change(doc, side, go, () => `${n++}`), after = { ...doc, rooms, walls };
  const grows = piecesAt(doc, rooms.ids, side, back, -1), shrinks = piecesAt(doc, rooms.ids, side, back, Math.abs(go));
  const toSquare = (i: number): Square => ({ x: i % doc.width, y: Math.floor(i / doc.width) });
  const all = new Set([...grows, ...shrinks].flatMap((p) => p.squares)), size = (grows[0] ?? shrinks[0]).squares.map(toSquare);
  const xs = size.map((s) => s.x), ys = size.map((s) => s.y), owner = ownerIn(doc, rooms.ids.map((id, i) => (all.has(i) ? id : 0)));
  const { clip } = roomShape(after, {
    rooms: [...new Set([...all].map((i) => rooms.ids[i]))],
    squares: [...all].map(toSquare),
    walls: walls.filter((w) => w.room && unitEdges(w)!.some((e) => isOutline(owner, e))).map((w) => w.id),
  });
  return { outline: roomOutline(clip), size: { w: Math.max(...xs) - Math.min(...xs) + 1, h: Math.max(...ys) - Math.min(...ys) + 1 } };
}

/** Rooms, roofs and walls once the side is moved by `by`, which is in its range. Pure. */
function change(doc: MapDoc, side: RoomSide, by: number, newId: () => string): { rooms: RoomState; walls: Wall[]; roofsChange: boolean } {
  const old = roomsOf(doc), n = Math.abs(by), { square, front, flank } = viewFrom(side, by < 0), w = doc.width, rows = rowsOf(side);
  const ids = given(doc, old.ids, side, by < 0, n), h = old.h.slice(), v = old.v.slice(), roofs = old.roofs?.slice();
  const was = ownerIn(doc, old.ids), now = ownerIn(doc, ids), steps = Array.from({ length: n }, (_, i) => i), ends = [...rows, side.to];

  let roofsChange = false;
  if (roofs) for (const row of rows) {
    const from = square(row, -1), code = inMap(doc, from) ? roofs[from.y * w + from.x] : 0;
    for (const step of steps) {
      const s = square(row, step), i = s.y * w + s.x;
      if (roofs[i] !== code) roofsChange = true;
      roofs[i] = code;
    }
  }

  // Every edge of a square that changes hands: the flags of the rooms, and no wall where nothing is divided any more.
  const removed: Edge[] = [];
  for (const e of n ? [...rows.flatMap((row) => [...steps, n].map((step) => front(row, step))), ...ends.flatMap((row) => steps.map((step) => flank(row, step)))] : []) {
    const flag = isOutline(now, e);
    if (e.dir === 'h') h[e.y * w + e.x] = +flag; else v[e.y * (w + 1) + e.x] = +flag;
    if (!flag) removed.push(e);
  }

  const around = [...rows.flatMap((row) => [front(row, 0), front(row, n)]), ...ends.flatMap((row) => [-1, ...steps].map((step) => flank(row, step)))];
  const stands = new Map<string, WallEdge>();
  // A room wall counts before a hand-drawn one over it.
  for (const e of [...underHandDrawn(doc.walls, around), ...doc.walls.flatMap((x) => (x.room && unitEdges(x)) || [])]) stands.set(edgeKey(e), e);
  const wallOn = (e: Edge) => stands.get(edgeKey(e));

  const added: WallEdge[] = [];
  for (const row of rows) {
    const e = front(row, n), moved = wallOn(front(row, 0)), there = wallOn(e);
    if (moved && isOutline(now, e) && (!there || (moved.kind !== 'wall' && there.kind === 'wall'))) added.push({ ...e, kind: moved.kind, look: moved.look });
  }
  const look = rows.map((row) => wallOn(front(row, 0))).find((e) => e)?.look ?? {};
  for (const row of ends) {
    for (const step of steps) {
      const e = flank(row, step), behind = flank(row, step - 1);
      if (!isOutline(now, e) || isOutline(was, e) || wallOn(e)) continue;
      const [a, b] = ownersOf(now, e), [c, d] = ownersOf(now, behind), last = c !== d ? wallOn(behind) : undefined;
      // A gap runs on only between the same two owners: one between two rooms makes no hole to the outside.
      if (!last && a === c && b === d) continue;
      const wall: WallEdge = { ...e, kind: 'wall', look: last?.look ?? look };
      added.push(wall);
      stands.set(edgeKey(e), wall);
    }
  }
  return {
    rooms: { ids, h, v, ...(roofs?.some((c) => c) && { roofs }) },
    walls: applyEdgeChanges(doc.walls, added, removed, newId),
    roofsChange,
  };
}

/**
 * Moves the side by `by` squares, cut to its range: rooms, walls, floor, roof and cave in one step. `ids` names the
 * walls that stand where the moved side is now.
 */
export function moveSide(doc: MapDoc, side: RoomSide, by: number, newId: () => string): Placed {
  const go = cut(doc, side, by), n = Math.abs(go), { square, front } = viewFrom(side, go < 0), rows = rowsOf(side);
  const line = new Set(rows.map((row) => edgeKey(front(row, n))));
  const standing = (walls: Wall[]) => walls.filter((w) => w.room && unitEdges(w)?.some((e) => line.has(edgeKey(e)))).map((w) => w.id);
  if (!go) return { command: batch('Move side', []), ids: standing(doc.walls), ground: [] };

  const why = blockedReason(wallsLayer(doc));
  if (why) return { notice: why };
  const { rooms, walls, roofsChange } = change(doc, side, go, newId), owner = ownerIn(doc, roomsOf(doc).ids);
  // At the edge of the map nothing is behind the line; the ground beside the side comes in, if there is any.
  const beside = [side.from - 1, side.to].map((row) => square(row, 0)).find((s) => inMap(doc, s) && !owner(s));
  const taken = rows.flatMap((row) => {
    const behind = square(row, -1), from = inMap(doc, behind) ? behind : beside;
    return Array.from({ length: n }, (_, step) => ({ to: square(row, step), from }));
  });
  const commands: Command[] = [], ground: { rect: GroundRect; layer: string }[] = [], rect = rectOf(taken.map((t) => t.to));
  for (const layer of paintLayers(doc)) {
    if (!layer.ground) continue;
    const before = readGroundRect(doc, rect, layer.ground), after = floorAfter(doc, layer.ground, rect, before, taken);
    if (!after) continue;
    const shut = blockedReason(layer);
    if (shut) return { notice: shut };
    commands.push(paintGround(rect, before, after, layer.id));
    ground.push({ rect, layer: layer.id });
  }
  const roofs = roofsLayer(doc);
  if (roofs.locked && roofsChange) return { notice: `${roofs.name} is locked` };

  // Ground outside that changes hands always goes to a room.
  const cave = caveWithout(doc, taken.filter((t) => !owner(t.to)).map((t) => t.to));
  commands.push(setRooms(rooms, walls), ...(cave === doc.cave ? [] : [setCave(cave)]));
  return { command: batch('Move side', commands), ids: standing(walls), ground, ...(roofs.hidden && roofsChange && { roofsHidden: true as const }) };
}

/** `before`, the weights in `rect`, with those of square `from` in each square `to`; null when that changes nothing. */
function floorAfter(doc: MapDoc, ground: GroundState, rect: GroundRect, before: GroundPatch, taken: { to: Square; from?: Square }[]): GroundPatch | null {
  const after: GroundPatch = [before[0].slice(), before[1].slice()], mw = doc.width * PX;
  let changed = false;
  for (const { to, from } of taken) {
    if (!from) continue;
    after.forEach((map, m) => {
      for (let y = 0; y < PX; y++) {
        const src = ((from.y * PX + y) * mw + from.x * PX) * 4, dst = ((to.y * PX + y - rect.my) * rect.w + to.x * PX - rect.mx) * 4;
        for (let i = 0; i < PX * 4; i++) {
          const weight = ground.weights[m][src + i];
          if (map[dst + i] === weight) continue;
          map[dst + i] = weight;
          changed = true;
        }
      }
    });
  }
  return changed ? after : null;
}

/** The mask area of a block of squares. */
function rectOf(squares: Square[]): GroundRect {
  const xs = squares.map((s) => s.x), ys = squares.map((s) => s.y), x = xs.reduce((a, b) => Math.min(a, b)), y = ys.reduce((a, b) => Math.min(a, b));
  return { mx: x * PX, my: y * PX, w: (xs.reduce((a, b) => Math.max(a, b)) - x + 1) * PX, h: (ys.reduce((a, b) => Math.max(a, b)) - y + 1) * PX };
}
