import { tidyCave } from './caves';
import { roomBytes } from './commands';
import { distToSegment, movedBy } from './geometry';
import type { Command } from './history';
import { paintLayers } from './layers';
import { checkSide } from './mapDoc';
import { isOpeningId } from './openings';
import { originOf, putOrigin } from './origin';
import { smoothPath } from './pathGeometry';
import { clampPathPoint } from './pathStyles';
import { planRoomChange } from './rooms';
import { applyEdgeChanges, unitEdges, type WallEdge } from './roomWalls';
import { CELLS_PER_SQUARE, emptyMask, isEmpty } from './scatterMask';
import { pruneSelection } from './selection';
import type { Square } from './squares';
import { MASK_PX_PER_SQUARE, MAX_MAP_SIDE, MIN_MAP_SIDE, type GroundState, type MapDoc, type MapPath, type RoomState, type TextList, type Vec2, type Wall } from './types';
import { namesOf, notesOf } from './texts';
import { clipSegment, clipWall, within, type Sides } from './wallClip';
import { DEFAULT_WALL_LOOK } from './wallLook';

/** What stays put: 0 the left or top side, 1 the middle, 2 the right or bottom side. */
export type Keep = 0 | 1 | 2;
export interface SizeChange { width: number; height: number; keepX: Keep; keepY: Keep }
export type Counted = { objects: number; lights: number; walls: number; rooms: number; paths: number; areas: number; names: number; notes: number };

type Size = Pick<MapDoc, 'width' | 'height'>;

/** How far everything moves: an odd square in the middle comes or goes on the right or at the bottom. */
export function shiftOf(doc: Size, c: SizeChange): Vec2 {
  // `|| 0`: half of -1 is cut to -0.
  const shift = (by: number, keep: Keep) => (keep === 0 ? 0 : keep === 1 ? Math.trunc(by / 2) || 0 : by);
  return { x: shift(c.width - doc.width, c.keepX), y: shift(c.height - doc.height, c.keepY) };
}

/** Squares added (positive) or cut (negative) on each side. */
export function sidesOf(doc: Size, c: SizeChange): { left: number; top: number; right: number; bottom: number } {
  const by = shiftOf(doc, c);
  return { left: by.x, top: by.y, right: c.width - doc.width - by.x, bottom: c.height - doc.height - by.y };
}

/** The same squares added or cut on each side of another floor, as far as a map's limits let it. */
export function sameChange(open: Size, c: SizeChange, other: Size): SizeChange {
  const held = (n: number) => Math.min(MAX_MAP_SIDE, Math.max(MIN_MAP_SIDE, n));
  return { ...c, width: held(other.width + c.width - open.width), height: held(other.height + c.height - open.height) };
}

/** A size change, seen on the new map's grid. */
interface Frame {
  by: Vec2;
  /** Where the old map lies. */
  was: Sides;
  /** The new map. */
  now: Sides;
  /** The parts of the old map that are off the new one; they overlap at the corners. */
  cut: Sides[];
}

function frameOf(doc: Size, c: SizeChange): Frame {
  const by = shiftOf(doc, c);
  const was = { x0: by.x, y0: by.y, x1: by.x + doc.width, y1: by.y + doc.height }, now = { x0: 0, y0: 0, x1: c.width, y1: c.height };
  const cut = [{ ...was, x1: now.x0 }, { ...was, x0: now.x1 }, { ...was, y1: now.y0 }, { ...was, y0: now.y1 }];
  return { by, was, now, cut: cut.filter((s) => s.x0 < s.x1 && s.y0 < s.y1) };
}

/**
 * What a size change does to one thing. It is whole unless it loses something that was on the map; what lies off
 * the map altogether just moves along. A wall that is cut also loses what it had past the other sides.
 */
type Fate = 'whole' | 'cut' | 'gone';

const moved = <T extends { pos: Vec2 }>(item: T, f: Frame): T => ({ ...item, pos: movedBy(item.pos, f.by) });
const movedWall = (w: Wall, f: Frame): Wall => ({ ...w, points: w.points.map((p) => movedBy(p, f.by)), kinds: [...w.kinds] });
const movedPath = (p: MapPath, f: Frame): MapPath => ({ ...p, points: p.points.map((q) => clampPathPoint(movedBy(q, f.by), f.now.x1, f.now.y1)) });

/** For an object, a light, a name or a note, already moved. */
const pointFate = (f: Frame, { pos }: { pos: Vec2 }): Fate => (within(pos, f.was) && !within(pos, f.now) ? 'gone' : 'whole');

/** For a wall, already moved. */
function wallFate(f: Frame, w: Wall): Fate {
  const part = (i: number, box: Sides) => clipSegment(w.points[i], w.points[i + 1], box);
  if (!w.kinds.some((_, i) => part(i, f.was)?.some((p) => !within(p, f.now)))) return 'whole';
  return w.kinds.some((_, i) => part(i, f.now)) ? 'cut' : 'gone';
}

/** Does a band reaching `r` to each side of the line, with round ends, cover any of the box? */
function bandIn(line: Vec2[], r: number, b: Sides): boolean {
  const reach = r - 1e-6;
  const corners = [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: b.x0, y: b.y1 }, { x: b.x1, y: b.y1 }];
  return line.some((p, i) => {
    if (Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1)) < reach) return true;
    const q = line[i + 1];
    if (!q || Math.min(p.x, q.x) - r > b.x1 || Math.max(p.x, q.x) + r < b.x0 || Math.min(p.y, q.y) - r > b.y1 || Math.max(p.y, q.y) + r < b.y0) return false;
    return clipSegment(p, q, b) !== null || corners.some((c) => distToSegment(c, p, q) < reach);
  });
}

/** For a path, already moved. */
function pathFate(f: Frame, p: MapPath): Fate {
  if (!f.cut.length) return 'whole';
  const line = smoothPath(p.points), r = p.width / 2;
  if (!f.cut.some((s) => bandIn(line, r, s))) return 'whole';
  return bandIn(line, r, f.now) ? 'cut' : 'gone';
}

/** For a Scatter area's cells, on the old map. */
function areaFate(doc: Size, f: Frame, mask: Uint8Array): Fate {
  const N = CELLS_PER_SQUARE, cols = doc.width * N;
  const any = (s: Sides) => {
    const x0 = Math.max(s.x0, f.was.x0) - f.by.x, x1 = Math.min(s.x1, f.was.x1) - f.by.x;
    const y0 = Math.max(s.y0, f.was.y0) - f.by.y, y1 = Math.min(s.y1, f.was.y1) - f.by.y;
    for (let y = y0 * N; y < y1 * N; y++) if (!isEmpty(mask.subarray(y * cols + x0 * N, y * cols + x1 * N))) return true;
    return false;
  };
  if (!f.cut.some(any)) return 'whole';
  return any(f.now) ? 'cut' : 'gone';
}

/** The room squares that go, on the old grid, and what becomes of each room. */
function roomFates(doc: MapDoc, f: Frame): { squares: Square[]; fates: Fate[] } {
  const squares: Square[] = [], lost = new Set<number>(), kept = new Set<number>();
  if (f.cut.length) doc.rooms?.ids.forEach((id, i) => {
    if (!id) return;
    const x = i % doc.width, y = (i - x) / doc.width;
    if (within({ x: x + f.by.x + 0.5, y: y + f.by.y + 0.5 }, f.now)) { kept.add(id); return; }
    lost.add(id);
    squares.push({ x, y });
  });
  return { squares, fates: [...lost].map((id) => (kept.has(id) ? 'cut' : 'gone')) };
}

/** The rooms on the two sides of a grid edge; 0 for none. */
function roomsBeside(doc: Size, ids: Uint16Array, e: Pick<WallEdge, 'dir' | 'x' | 'y'>): [number, number] {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= doc.width || y >= doc.height ? 0 : ids[y * doc.width + x]);
  return [at(e.x, e.y), e.dir === 'h' ? at(e.x, e.y - 1) : at(e.x - 1, e.y)];
}

/** Is all that a wall loses part of rooms? Those are counted as rooms, not as walls. */
function goesWithRooms(doc: MapDoc, f: Frame, w: Wall): boolean {
  const ids = doc.rooms?.ids, edges = w.room && ids ? unitEdges(w) : null;
  if (!ids || !edges) return false;
  return edges.every((e) => {
    const middle = { x: e.x + f.by.x + (e.dir === 'h' ? 0.5 : 0), y: e.y + f.by.y + (e.dir === 'v' ? 0.5 : 0) };
    return within(middle, f.now) || roomsBeside(doc, ids, e).some((id) => id !== 0);
  });
}

/** What the change takes away whole, and what it cuts through. Cheap: called on every key press in the window. */
export function lossesOf(doc: MapDoc, c: SizeChange): { gone: Counted; cut: Counted } {
  const f = frameOf(doc, c);
  const fates: Record<keyof Counted, Fate[]> = {
    objects: doc.objects.map((o) => pointFate(f, moved(o, f))),
    lights: doc.lights.map((l) => pointFate(f, moved(l, f))),
    walls: doc.walls.map((w) => { const fate = wallFate(f, movedWall(w, f)); return fate !== 'whole' && goesWithRooms(doc, f, w) ? 'whole' : fate; }),
    rooms: roomFates(doc, f).fates,
    paths: (doc.paths ?? []).map((p) => pathFate(f, movedPath(p, f))),
    areas: (doc.scatter ?? []).map((a) => areaFate(doc, f, a.mask)),
    names: namesOf(doc).map((n) => pointFate(f, moved(n, f))),
    notes: notesOf(doc).map((n) => pointFate(f, moved(n, f))),
  };
  const count = (fate: Fate): Counted => {
    const n = (k: keyof Counted) => fates[k].filter((x) => x === fate).length;
    return { objects: n('objects'), lights: n('lights'), walls: n('walls'), rooms: n('rooms'), paths: n('paths'), areas: n('areas'), names: n('names'), notes: n('notes') };
  };
  return { gone: count('gone'), cut: count('cut') };
}

/** For each room, the look most of its outline has, as its walls store it. */
function outlineLooks(doc: MapDoc, ids: Uint16Array): Map<number, WallEdge['look']> {
  const tally = new Map<number, Map<string, { look: WallEdge['look']; n: number }>>();
  for (const w of doc.walls) for (const e of unitEdges(w) ?? []) {
    const [a, b] = roomsBeside(doc, ids, e);
    if (a === b) continue;
    const key = `${e.look.style},${e.look.thickness}`;
    for (const id of [a, b]) {
      if (!id) continue;
      if (!tally.has(id)) tally.set(id, new Map());
      const looks = tally.get(id)!, l = looks.get(key);
      if (l) l.n++; else looks.set(key, { look: e.look, n: 1 });
    }
  }
  return new Map([...tally].map(([id, looks]) => [id, [...looks.values()].reduce((a, b) => (b.n > a.n ? b : a)).look]));
}

/**
 * The rooms and walls on the old grid without the room squares that go. Each cut room is closed by a wall in its own
 * look; where a room wall already stands on the cut, that one stays.
 */
function withoutSquares(doc: MapDoc, squares: Square[], newId: () => string): { rooms?: RoomState; walls: Wall[] } {
  if (!doc.rooms || !squares.length) return { rooms: doc.rooms, walls: doc.walls };
  const { next, added, removed } = planRoomChange(doc, squares, 'erase');
  const looks = outlineLooks(doc, doc.rooms.ids);
  const name = (e: Pick<WallEdge, 'dir' | 'x' | 'y'>) => `${e.dir}${e.x},${e.y}`;
  const standing = new Set(doc.walls.filter((w) => w.room).flatMap((w) => unitEdges(w) ?? []).map(name));
  const closing = added.filter((e) => !standing.has(name(e))).map((e): WallEdge => {
    const [a, b] = roomsBeside(doc, next.ids, e);
    return { ...e, kind: 'wall', look: looks.get(a || b) ?? { ...DEFAULT_WALL_LOOK } };
  });
  return { rooms: next, walls: applyEdgeChanges(doc.walls, closing, removed, newId) };
}

type Cells = Uint8Array | Uint8ClampedArray | Uint16Array;

/** Copies what fits of a grid `fromCols` wide into one `toCols` wide, moved by dx, dy cells; returns `to`. */
function regrid<T extends Cells>(from: T, fromCols: number, to: T, toCols: number, dx: number, dy: number): T {
  const x0 = Math.max(0, -dx), x1 = Math.min(fromCols, toCols - dx);
  const y0 = Math.max(0, -dy), y1 = Math.min(from.length / fromCols, to.length / toCols - dy);
  for (let y = y0; y < y1; y++) to.set(from.subarray(y * fromCols + x0, y * fromCols + x1), (y + dy) * toCols + x0 + dx);
  return to;
}

/** The parts of a map that its size reaches, each a new version of its own. */
type Parts = Pick<MapDoc, 'width' | 'height' | 'origin' | 'objects' | 'lights' | 'walls' | 'paths' | 'scatter' | 'rooms' | 'cave' | 'names' | 'notes'> & {
  /** By paint layer id; undefined for a layer not used yet. */
  grounds: Map<string, GroundState | undefined>;
};

function resizedRooms(doc: Size, r: RoomState, { by, now }: Frame): RoomState {
  const w = doc.width, W = now.x1, H = now.y1;
  return {
    ids: regrid(r.ids, w, new Uint16Array(W * H), W, by.x, by.y),
    h: regrid(r.h, w, new Uint8Array(W * (H + 1)), W, by.x, by.y),
    v: regrid(r.v, w + 1, new Uint8Array((W + 1) * H), W + 1, by.x, by.y),
    ...(r.roofs && { roofs: regrid(r.roofs, w, new Uint8Array(W * H), W, by.x, by.y) }),
  };
}

/** The ground at the new size. New squares are solid in the first texture used, or empty for a layer above the base. */
function resizedGround(doc: Size, g: GroundState, base: boolean, { by, now }: Frame): GroundState {
  const N = MASK_PX_PER_SQUARE, row = N * 4, cols = now.x1 * row;
  const weights = g.weights.map(() => new Uint8ClampedArray(cols * now.y1 * N)) as GroundState['weights'];
  if (base) {
    const slot = Math.max(0, g.slots.findIndex((s) => s !== null)), pixel = new Uint8ClampedArray(4);
    pixel[slot & 3] = 255;
    // Four weights at a time.
    new Uint32Array(weights[slot >> 2].buffer).fill(new Uint32Array(pixel.buffer)[0]);
  }
  g.weights.forEach((from, i) => regrid(from, doc.width * row, weights[i], cols, by.x * row, by.y * N));
  return { ...g, slots: [...g.slots], weights };
}

function resized(doc: MapDoc, f: Frame, newId: () => string): Parts {
  const size: Size = { width: f.now.x1, height: f.now.y1 }, N = CELLS_PER_SQUARE;
  const cells = (mask: Uint8Array) => regrid(mask, doc.width * N, emptyMask(size), size.width * N, f.by.x * N, f.by.y * N);
  const { rooms, walls } = withoutSquares(doc, roomFates(doc, f).squares, newId);
  const paths = (doc.paths ?? []).map((p) => movedPath(p, f)).filter((p) => pathFate(f, p) !== 'gone');
  const scatter = (doc.scatter ?? []).filter((a) => areaFate(doc, f, a.mask) !== 'gone').map((a) => ({ ...a, mask: cells(a.mask) }));
  const o = originOf(doc);
  const texts = <T extends { pos: Vec2 }>(list?: TextList<T>): TextList<T> | undefined => {
    const items = (list?.items ?? []).map((x) => moved(x, f)).filter((x) => pointFate(f, x) !== 'gone');
    return list && (items.length || list.hidden || list.locked) ? { ...list, items } : undefined;
  };
  const parts: Parts = {
    ...size,
    objects: doc.objects.map((x) => moved(x, f)).filter((x) => pointFate(f, x) !== 'gone'),
    lights: doc.lights.map((x) => moved(x, f)).filter((x) => pointFate(f, x) !== 'gone'),
    walls: walls.map((w) => movedWall(w, f)).flatMap((w) => (wallFate(f, w) === 'whole' ? [w] : clipWall(w, size.width, size.height, newId))),
    paths: paths.length ? paths : undefined,
    scatter: scatter.length ? scatter : undefined,
    rooms: rooms && resizedRooms(doc, rooms, f),
    cave: doc.cave && tidyCave({ ...doc.cave, mask: cells(doc.cave.mask) }),
    names: texts(doc.names),
    notes: texts(doc.notes),
    grounds: new Map(paintLayers(doc).map((l, i) => [l.id, l.ground && resizedGround(doc, l.ground, i === 0, f)])),
  };
  putOrigin(parts, { x: o.x + f.by.x, y: o.y + f.by.y });
  return parts;
}

/** Puts `next` in the map and returns what was there. The layers stay, only their ground is exchanged. */
function exchange(d: MapDoc, next: Parts): Parts {
  const { width, height, origin, objects, lights, walls, paths, scatter, rooms, cave, names, notes } = d;
  const { grounds, ...rest } = next, layers = paintLayers(d);
  const before = new Map(layers.map((l) => [l.id, l.ground]));
  Object.assign(d, rest);
  for (const k of ['origin', 'paths', 'scatter', 'rooms', 'cave', 'names', 'notes'] as const) if (!next[k]) delete d[k];
  for (const l of layers) {
    const g = grounds.get(l.id);
    if (g) l.ground = g; else delete l.ground;
  }
  return { width, height, origin, objects, lights, walls, paths, scatter, rooms, cave, names, notes, grounds: before };
}

/** Memory the parts hold; an item counts 64 bytes, as in a room change, and a path point 16. */
function bytesOf(p: Parts): number {
  let n = roomBytes(p.rooms) + (p.cave?.mask.byteLength ?? 0) + 64 * (p.objects.length + p.lights.length + p.walls.length + namesOf(p).length + notesOf(p).length);
  for (const g of p.grounds.values()) if (g) n += g.weights[0].byteLength + g.weights[1].byteLength;
  for (const a of p.scatter ?? []) n += a.mask.byteLength;
  for (const x of p.paths ?? []) n += 16 * x.points.length;
  return n;
}

/**
 * Gives the map another size: one undo step, or null when the size stays as it is. The new parts are worked
 * out here, once; doing and undoing exchanges them with those in the map, so that the steps before and after
 * find the very things they know.
 */
export function resizeMap(doc: MapDoc, c: SizeChange, newId: () => string): Command | null {
  checkSide('width', c.width);
  checkSide('height', c.height);
  if (c.width === doc.width && c.height === doc.height) return null;
  let held = resized(doc, frameOf(doc, c), newId);
  const swap = (d: MapDoc) => {
    held = exchange(d, held);
    command.bytes = bytesOf(held);
  };
  const command: Command = { label: 'Change map size', bytes: bytesOf(held), do: swap, undo: swap };
  return command;
}

/**
 * What stays selected of `ids` after a size change, where `walls` are the walls from before it. Cutting rooms gives
 * walls other ids and closes the cut with new ones: with a wall of such a room selected nothing stays, or the furniture
 * of a house would move without it.
 */
export function keptAfterSize(doc: MapDoc, walls: Wall[], ids: string[]): string[] {
  // A roof's id is a square's number, which may be another roof's; a door's says where it was.
  const kept = pruneSelection(doc, ids.filter((id) => !id.startsWith('roof:') && !isOpeningId(id))), picked = new Set(ids), still = new Set(kept);
  if (walls.some((w) => w.room && picked.has(w.id) && !still.has(w.id))) return [];
  const before = new Set(walls.map((w) => w.id)), roomsAt = (w: Wall) => (w.room && doc.rooms ? unitEdges(w) ?? [] : []).flatMap((e) => roomsBeside(doc, doc.rooms!.ids, e)).filter((id) => id);
  const changed = new Set(doc.walls.filter((w) => !before.has(w.id)).flatMap(roomsAt));
  return changed.size && doc.walls.some((w) => still.has(w.id) && roomsAt(w).some((id) => changed.has(id))) ? [] : kept;
}
