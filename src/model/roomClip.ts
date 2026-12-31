import type { Box } from './boxSelect';
import { caveWithout } from './caves';
import { setCave, setRooms } from './commands';
import { copyFloor, pasteFloor, putFloor, type FloorClip } from './floorClip';
import { movedBy } from './geometry';
import type { Command } from './history';
import { baseLayer, layerById, refusal, type Refusal, roofsLayer, wallsLayer } from './layers';
import type { GroundRect } from './mapDoc';
import { putBox, putEdge, putGrid, squaresAround, type Placement } from './placement';
import { planRoomChange, roomsOf, type Edge } from './rooms';
import { applyEdgeChanges, unitEdges, type WallEdge } from './roomWalls';
import type { Square } from './squares';
import type { CaveState, MapDoc, RoomState, Vec2, Wall } from './types';
import type { WholeRooms } from './wholeRooms';

/** Rooms lifted off a map, with everything that makes them look and work as they do. */
export interface RoomClip {
  /** Top-left square and size, on the map they were copied from. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** w*h: 0 where no copied room is, else 1, 2, 3… for each room. */
  ids: Uint16Array;
  /** w*h: roof codes, as in RoomState. */
  roofs: Uint8Array;
  floor: FloorClip;
  /** The walls on the rooms' outlines, on that map's grid. An outline edge without one is open. */
  walls: WallEdge[];
  /** Ids of the walls they were part of, so that Cut can name them. */
  wallIds: string[];
}

/** The rooms of a clip without their floor. */
export type RoomShape = Omit<RoomClip, 'floor'>;

export const NO_ROOMS: RoomShape = { x: 0, y: 0, w: 0, h: 0, ids: new Uint16Array(0), roofs: new Uint8Array(0), walls: [], wallIds: [] };

/** Painted squares without a room, such as a terrace: `on` is w*h, 1 for each of them. */
export interface BoardClip extends Box { on: Uint8Array; floor: FloorClip }

export const edgeKey = (e: Edge) => `${e.dir}${e.x},${e.y}`;

/** Copies whole rooms. `rest` is what their walls do besides going around them, as ordinary walls. */
export function copyRooms(doc: MapDoc, whole: WholeRooms): { clip: RoomClip; rest: Wall[] } {
  const { clip, rest } = roomShape(doc, whole);
  return { clip: { ...clip, floor: copyFloor(doc, whole.squares, { x: clip.x, y: clip.y }, { w: clip.w, h: clip.h }) }, rest };
}

/** Copies squares with floor but no room; at least one. */
export function copyBoards(doc: MapDoc, squares: Square[]): BoardClip {
  const { x, y, w, h } = squaresAround(squares.flatMap((s) => [s, { x: s.x + 1, y: s.y + 1 }])), on = new Uint8Array(w * h);
  for (const s of squares) on[(s.y - y) * w + s.x - x] = 1;
  return { x, y, w, h, on, floor: copyFloor(doc, squares, { x, y }, { w, h }) };
}

/** Lifts whole rooms off a map without their floor. `rest` as for `copyRooms`. */
export function roomShape(doc: MapDoc, whole: WholeRooms): { clip: RoomShape; rest: Wall[] } {
  const xs = whole.squares.map((s) => s.x), ys = whole.squares.map((s) => s.y);
  const x = xs.reduce((a, b) => Math.min(a, b)), y = ys.reduce((a, b) => Math.min(a, b));
  const w = xs.reduce((a, b) => Math.max(a, b)) - x + 1, h = ys.reduce((a, b) => Math.max(a, b)) - y + 1;
  const ids = new Uint16Array(w * h), roofs = new Uint8Array(w * h), rooms = roomsOf(doc);
  const number = new Map(whole.rooms.map((id, i) => [id, i + 1]));
  for (const s of whole.squares) {
    const from = s.y * doc.width + s.x, to = (s.y - y) * w + s.x - x;
    ids[to] = number.get(rooms.ids[from])!;
    roofs[to] = rooms.roofs?.[from] ?? 0;
  }
  const at = (sx: number, sy: number) => (sx < x || sy < y || sx >= x + w || sy >= y + h ? 0 : ids[(sy - y) * w + sx - x]);
  const onOutline = (e: Edge) => at(e.x, e.y) !== (e.dir === 'h' ? at(e.x, e.y - 1) : at(e.x - 1, e.y));
  const walls: WallEdge[] = [], rest: Wall[] = [], around = new Set(whole.walls);
  for (const wall of doc.walls) {
    if (!around.has(wall.id)) continue;
    const others: WallEdge[] = [];
    for (const e of unitEdges(wall)!) (onOutline(e) ? walls : others).push(e);
    // Joined back into straight walls, still under the id of the wall they are part of.
    if (others.length) rest.push(...applyEdgeChanges([], others, [], () => wall.id));
  }
  return { clip: { x, y, w, h, ids, roofs, walls, wallIds: whole.walls }, rest };
}

/** The clip's rooms placed by `p`, still on the grid of the map they were copied from. */
export function putShape(p: Placement, { x, y, w, h, ids, roofs, walls, wallIds }: RoomShape): RoomShape {
  return { ...putBox(p, { x, y, w, h }), ids: putGrid(p, ids, w, h), roofs: putGrid(p, roofs, w, h), walls: walls.map((e) => putEdge(p, e)), wallIds };
}

/** The clip's boards placed by `p`, as `putShape` places rooms. */
export const putBoards = (p: Placement, b: BoardClip): BoardClip => ({ ...putBox(p, b), on: putGrid(p, b.on, b.w, b.h), floor: putFloor(p, b.floor) });

/** What setting rooms down does, or why it can't be done. */
type Landed = { commands: Command[]; ids: string[]; ground: { rect: GroundRect; layer: string }; roofsHidden: boolean } | Refusal;

/** The top-left square of the clip's box once it is moved by `d`. */
const landedAt = (clip: Pick<Box, 'x' | 'y'>, d: Vec2): Square => movedBy({ x: clip.x, y: clip.y }, d);

/** The clip's edge `e` once the clip is moved by `d`. */
const landedEdge = <E extends Edge>(e: E, d: Vec2): E => ({ ...e, ...movedBy({ x: e.x, y: e.y }, d) });

/** The squares of a clip that `on` has a number for, once it is moved by `d`. */
function squaresOn(clip: Box, on: Uint8Array | Uint16Array, d: Vec2): Square[] {
  const at = landedAt(clip, d), squares: Square[] = [];
  on.forEach((v, i) => { if (v) squares.push({ x: at.x + (i % clip.w), y: at.y + Math.floor(i / clip.w) }); });
  return squares;
}

/** The squares the clip's rooms cover once it is moved by `d`. */
const landedSquares = (clip: RoomShape, d: Vec2): Square[] => squaresOn(clip, clip.ids, d);

/** The squares that rooms and boards cover once they are moved by `d`. */
export const squaresTaken = (rooms: RoomShape | undefined, boards: BoardClip | undefined, d: Vec2): Square[] =>
  [...(rooms ? landedSquares(rooms, d) : []), ...(boards ? squaresOn(boards, boards.on, d) : [])];

/** Sets rooms, boards or both down with their floor on `paintLayer`; see `landShape`, and `pasteFloor` for `asCopied`. */
export function landRooms(doc: MapDoc, lifted: RoomClip | undefined, boards: BoardClip | undefined, d: Vec2, paintLayer: string, newId: () => string, asCopied?: boolean): Landed {
  const paint = layerById(doc, paintLayer) ?? baseLayer(doc), clip = lifted ?? NO_ROOMS, onBoards = squaresTaken(undefined, boards, d);
  // Boards alone change walls only where they cut a room.
  const cuts = onBoards.some((s) => doc.rooms?.ids[s.y * doc.width + s.x]);
  const why = refusal(paint) ?? (lifted || cuts ? refusal(wallsLayer(doc)) : null);
  if (paint.kind !== 'paint' || why) return why ?? { notice: `${paint.name} can't hold a floor` };
  const { rooms, walls, cave, roofsChange } = landShape(doc, clip, d, newId, onBoards), roofs = roofsLayer(doc);
  if (roofs.locked && roofsChange) return refusal(roofs)!;
  const floor = pasteFloor(doc, [
    ...(lifted ? [{ floor: lifted.floor, squares: landedSquares(lifted, d), at: landedAt(lifted, d) }] : []),
    ...(boards ? [{ floor: boards.floor, squares: onBoards, at: landedAt(boards, d) }] : []),
  ], paint, asCopied);
  if ('notice' in floor) return floor;
  const mine = new Set(clip.walls.map((e) => edgeKey(landedEdge(e, d))));
  return {
    commands: [...floor.commands, ...(lifted || cuts ? [setRooms(rooms, walls)] : []), ...(cave === doc.cave ? [] : [setCave(cave)])],
    ids: walls.filter((x) => x.room && unitEdges(x)!.every((e) => mine.has(edgeKey(e)))).map((x) => x.id),
    ground: { rect: floor.rect, layer: paint.id },
    roofsHidden: roofsChange && !!roofs.hidden,
  };
}

/**
 * The map's rooms, walls and cave once the clip's rooms are set down moved by `d` (whole squares, wholly
 * on the map); `roofsChange` says that a roof comes or goes. Rooms and caves on those squares give way: a
 * room that is only partly covered keeps the rest and gets a wall along the cut. The clip's walls win
 * where another room has one too; hand-drawn walls stay. Floor without rooms lands on the squares `boards`: what is
 * there gives way as well. Never modifies `doc`.
 */
export function landShape(doc: MapDoc, clip: RoomShape, d: Vec2, newId: () => string, boards: Square[] = []): { rooms: RoomState; walls: Wall[]; cave: CaveState | undefined; roofsChange: boolean } {
  const { width: w, height: h } = doc, mine = landedSquares(clip, d), squares = [...mine, ...boards];
  const cleared = planRoomChange(doc, squares, 'erase'), rooms = settle(doc, cleared.next, clip, landedAt(clip, d), mine);
  const old = roomsOf(doc).roofs;
  const roofsChange = squares.some(({ x, y }) => (old?.[y * w + x] ?? 0) !== (rooms.roofs?.[y * w + x] ?? 0));

  // Room walls between two of the squares go with the rooms that were there.
  const under = new Uint8Array(w * h);
  for (const s of squares) under[s.y * w + s.x] = 1;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && under[y * w + x] === 1;
  const between = doc.walls.filter((x) => x.room).flatMap((x) => unitEdges(x) ?? [])
    .filter((e) => inside(e.x, e.y) && (e.dir === 'h' ? inside(e.x, e.y - 1) : inside(e.x - 1, e.y)));
  const placed = clip.walls.map((e) => landedEdge(e, d));
  const walls = applyEdgeChanges(doc.walls, [...cleared.added, ...placed], [...cleared.removed, ...between], newId);
  return { rooms, walls, cave: caveWithout(doc, squares), roofsChange };
}

/** `cleared` with the clip's rooms and roofs on `squares`, under room ids not in use. */
function settle(doc: MapDoc, cleared: RoomState, clip: RoomShape, at: Square, squares: Square[]): RoomState {
  const { width: w, height: h } = doc;
  const ids = cleared.ids.slice(), hs = cleared.h.slice(), vs = cleared.v.slice(), roofs = cleared.roofs?.slice() ?? new Uint8Array(w * h);
  const highest = ids.reduce((a, b) => Math.max(a, b), 0);
  for (const s of squares) {
    const from = (s.y - at.y) * clip.w + s.x - at.x, to = s.y * w + s.x;
    ids[to] = highest + clip.ids[from];
    roofs[to] = clip.roofs[from];
  }
  // A room edge is where the room on one side isn't the room on the other.
  const room = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : ids[y * w + x]);
  const flag = (a: number, b: number) => (a === b ? 0 : 1);
  for (const { x, y } of squares) {
    const id = room(x, y);
    hs[y * w + x] = flag(id, room(x, y - 1));
    hs[(y + 1) * w + x] = flag(id, room(x, y + 1));
    vs[y * (w + 1) + x] = flag(id, room(x - 1, y));
    vs[y * (w + 1) + x + 1] = flag(id, room(x + 1, y));
  }
  return { ids, h: hs, v: vs, ...(roofs.some((c) => c) && { roofs }) };
}

/** Where rooms would go: their squares as boxes, their walls as lines (x0, y0, x1, y1). */
export type RoomOutline = { boxes: Box[]; lines: [number, number, number, number][] };

/** One box for each run of squares in a row that `on` has a number for. */
function runs(clip: Box, on: Uint8Array | Uint16Array): Box[] {
  const boxes: Box[] = [];
  for (let y = 0; y < clip.h; y++) {
    for (let x = 0; x < clip.w; x++) {
      if (!on[y * clip.w + x]) continue;
      const from = x;
      while (x < clip.w && on[y * clip.w + x]) x++;
      boxes.push({ x: clip.x + from, y: clip.y + y, w: x - from, h: 1 });
    }
  }
  return boxes;
}

/** The boxes of the rooms and boards; openings leave a gap in the lines. */
export function roomOutline(clip: RoomShape, boards?: BoardClip): RoomOutline {
  const solid = clip.walls.filter((e) => e.kind !== 'opening').map((e): WallEdge => ({ dir: e.dir, x: e.x, y: e.y, kind: 'wall', look: {} }));
  const lines = applyEdgeChanges([], solid, [], () => '').map((l): [number, number, number, number] => [l.points[0].x, l.points[0].y, l.points[1].x, l.points[1].y]);
  return { boxes: [...runs(clip, clip.ids), ...(boards ? runs(boards, boards.on) : [])], lines };
}
