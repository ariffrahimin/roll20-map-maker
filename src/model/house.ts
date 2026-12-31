import { floorShift, type FloorWay } from './floors';
import { baseGround, isOpen, paintLayers, roofsLayer } from './layers';
import { touchingSquares } from './newFloor';
import { roofGroups } from './roofs';
import { enclosedBy, pickRooms, thingsOn } from './roomPick';
import { CELLS_PER_SQUARE } from './scatterMask';
import type { Square } from './squares';
import { MASK_PX_PER_SQUARE, type MapDoc, type Vec2 } from './types';
import { wholeRooms } from './wholeRooms';

const PX = MASK_PX_PER_SQUARE;

/** A floor of the open map's building; `doc` null when it can't be read. `name` as the Floors list shows it. */
export interface Floor { id: string; level: number; name: string; doc: MapDoc | null }

type ReadFloor = Floor & { doc: MapDoc };

/** Part of a floor that belongs to a house, in that map's own squares. */
export interface Piece {
  floor: ReadFloor;
  /** From a square of the open map to the same place on this one. */
  shift: Vec2;
  /** Row by row. */
  squares: Square[];
  /** Those of them without a room: painted floor. */
  boards: Square[];
  /** Its rooms, each whole, also when their walls can't be picked because the layer is hidden or locked. */
  rooms: number[];
  /** What goes with it. */
  ids: string[];
  /** Those of `ids` that weren't picked on the open floor and only go because they lie on its boards: they aren't selected after it. */
  along: string[];
  /** Whether a dug cave touches it, which stays. The panel says so of other floors only: rooms leave caves behind without floors too, and on the open floor the GM sees it. */
  cave: boolean;
}

/**
 * A floor, or `part` of one, that stays: because most of it lies elsewhere, because its map can't be read (closed), or
 * because a floor before it stays (beyond) or has nothing of the house (`apart`). On the open floor no room goes that
 * isn't picked, so there it is the rooms that belong to the house and are `unpicked`.
 */
export type Stays = { name: string; why: 'elsewhere' | 'closed' | 'beyond' | 'unpicked'; part?: true; apart?: true };

export interface House { open: Piece; others: Piece[]; stays: Stays[] }

/** Four weights of a mask pixel at a time, to find those without paint quickly. */
const inFours = (weights: Uint8ClampedArray): Uint32Array =>
  weights.byteOffset % 4 ? new Uint32Array(weights.slice().buffer) : new Uint32Array(weights.buffer, weights.byteOffset, weights.length / 4);

/** A paint layer above the base: its two masks, by weight and in fours. */
interface Cover { a: Uint8ClampedArray; b: Uint8ClampedArray; a4: Uint32Array; b4: Uint32Array }

/** How much of what is below shows through mask pixel `p` of these layers, 0 to 1. */
function showsThrough(over: Cover[], p: number): number {
  let open = 1;
  for (const { a, b, a4, b4 } of over) {
    if (!a4[p] && !b4[p]) continue;
    const i = p * 4;
    open *= (255 - Math.min(255, a[i] + a[i + 1] + a[i + 2] + a[i + 3] + b[i] + b[i + 1] + b[i + 2] + b[i + 3])) / 255;
  }
  return open;
}

/** Whether more than half of the square whose mask pixels start at `at` is covered: by the base, but for its slot 0 (`first`), and by the layers over it. */
function isCovered(first: Uint8ClampedArray, over: Cover[], at: number, maskWidth: number): boolean {
  const all = PX * PX * 255;
  let gap = 0;
  for (let y = 0; y < PX; y++) {
    const row = at + y * maskWidth;
    if (over.length) for (let p = row; p < row + PX; p++) gap += first[p * 4] && first[p * 4] * showsThrough(over, p);
    else for (let i = row * 4; i < (row + PX) * 4; i += 4) gap += first[i];
    // Most squares are all one or the other: half of one is enough to know.
    if (gap * 2 >= all) return false;
    if (((y + 1) * PX * 255 - gap) * 2 > all) return true;
  }
  return false;
}

/** 1 where a map has a room or, on an open floor, ground that is more than half covered. */
export function floorSquares(doc: MapDoc): Uint8Array {
  const { width: w, height: h } = doc, out = new Uint8Array(w * h);
  doc.rooms?.ids.forEach((id, i) => { if (id) out[i] = 1; });
  if (!doc.floor?.open) return out;
  // Of the layers above the base only those that show and have a texture.
  const over = paintLayers(doc).slice(1).flatMap((l): Cover[] => {
    if (l.hidden || !l.ground?.slots.some((s) => s)) return [];
    const [a, b] = l.ground.weights;
    return [{ a, b, a4: inFours(a), b4: inFours(b) }];
  });
  const first = baseGround(doc).weights[0], mw = w * PX;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!out[y * w + x] && isCovered(first, over, (y * mw + x) * PX, mw)) out[y * w + x] = 1;
  return out;
}

/** What holds together on a floor. */
interface Part { squares: Square[]; rooms: number[] }

const roomAt = (doc: MapDoc, s: Square): number => doc.rooms?.ids[s.y * doc.width + s.x] ?? 0;

/** Squares with a floor that touch each other are one part. So are the two halves of a room that was cut through, for it is picked and moved as one. */
function partsOf(doc: MapDoc): Part[] {
  const out = new Set<Part>(), of = new Map<number, Part>();
  for (const squares of touchingSquares(doc, floorSquares(doc))) {
    const rooms = new Set(squares.map((s) => roomAt(doc, s)));
    rooms.delete(0);
    const same = [...new Set([...rooms].flatMap((id) => of.get(id) ?? []))];
    const part = { squares: [squares, ...same.map((p) => p.squares)].flat(), rooms: [...new Set([...rooms, ...same.flatMap((p) => p.rooms)])] };
    for (const p of same) out.delete(p);
    for (const id of part.rooms) of.set(id, part);
    out.add(part);
  }
  return [...out];
}

/** One number for a square of the open map, which can lie beyond its edges on a larger floor. */
const place = (x: number, y: number): number => y * 2 ** 20 + x;

/** The group that each of these squares is in, of those that share a side, and how large the groups are. */
function groupsOf(over: ReadonlySet<number>): { of: Map<number, number>; sizes: number[] } {
  const of = new Map<number, number>(), sizes: number[] = [];
  for (const start of over) {
    if (of.has(start)) continue;
    const group = [start], n = sizes.length;
    of.set(start, n);
    // Grows while it is walked through.
    for (const at of group) {
      for (const next of [at - 1, at + 1, at - place(0, 1), at + place(0, 1)]) {
        if (!over.has(next) || of.has(next)) continue;
        of.set(next, n);
        group.push(next);
      }
    }
    sizes.push(group.length);
  }
  return { of, sizes };
}

/**
 * The parts of a floor that go with the squares `over` of the open map, those that go already (`before`) among them, and
 * whether another part, which stays, lies over or under them. A part goes when half of it does. On the way `home`, to
 * the ground floor, it also goes when it has half of what goes already over or under it, for a small cellar or tower room
 * belongs to the wide house it is part of. Each house that goes already counts by itself there, so that picking a second
 * one never leaves something behind.
 */
function goingOf(doc: MapDoc, parts: Part[], shift: Vec2, before: Iterable<Part>, over: ReadonlySet<number>, home: boolean): { go: Set<Part>; left: boolean } {
  const under = new Map(parts.map((p) => [p, p.squares.map((s) => place(s.x - shift.x, s.y - shift.y)).filter((at) => over.has(at))]));
  const groups = home ? groupsOf(over) : null;
  const holdsHalf = (at: number[]): boolean => {
    if (!groups) return false;
    const n = groups.sizes.map(() => 0);
    for (const a of at) n[groups.of.get(a)!]++;
    return n.some((k, i) => k * 2 >= groups.sizes[i]);
  };
  const go = new Set([...before, ...parts.filter((p) => under.get(p)!.length * 2 >= p.squares.length || holdsHalf(under.get(p)!))]);
  // Rooms in the middle of these go along on every floor, as they do when a house is picked.
  const enclosed = new Set(enclosedBy(doc, new Set([...go].flatMap((p) => p.rooms))));
  for (const p of parts) if (p.rooms.some((id) => enclosed.has(id))) go.add(p);
  return { go, left: parts.some((p) => !go.has(p) && under.get(p)!.length > 0) };
}

/** Whether a cave is dug in one of the squares or right beside one. */
function touchesCave(doc: MapDoc, squares: Square[]): boolean {
  const N = CELLS_PER_SQUARE, w = doc.width * N, h = doc.height * N, mask = doc.cave?.mask;
  if (!mask) return false;
  const dug = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  return squares.some((s) => {
    for (let a = 0; a < N; a++) {
      const x = s.x * N + a, y = s.y * N + a;
      if (dug(x, s.y * N - 1) || dug(x, (s.y + 1) * N) || dug(s.x * N - 1, y) || dug((s.x + 1) * N, y)) return true;
      // Only squares without a room can have a cave in them.
      if (!roomAt(doc, s)) for (let b = 0; b < N; b++) if (dug(x, s.y * N + b)) return true;
    }
    return false;
  });
}

/** `picked` is what is selected of it on the open floor; without that, all there is. */
function pieceOf(floor: ReadFloor, shift: Vec2, parts: Part[], picked?: string[]): Piece {
  const { doc } = floor, squares = parts.flatMap((p) => p.squares).sort((a, b) => a.y - b.y || a.x - b.x);
  const rooms = parts.flatMap((p) => p.rooms).sort((a, b) => a - b), boards = squares.filter((s) => !roomAt(doc, s));
  const inRooms = pickRooms(doc, rooms), more = boards.length ? thingsOn(doc, squares) : [];
  let ids: string[], along: string[] = [];
  if (picked) {
    // What lies on boards can't be picked with the rooms, and would be left in the air. What was unpicked in a room stays.
    const known = new Set([...inRooms, ...picked]);
    along = more.filter((id) => !known.has(id));
    ids = [...picked, ...along];
  } else {
    const of = new Set(rooms), roofs = isOpen(roofsLayer(doc)) ? roofGroups(doc).filter((g) => of.has(doc.rooms!.ids[g.squares[0]])) : [];
    ids = [...inRooms, ...more, ...roofs.map((g) => g.id)];
  }
  return { floor, shift, squares, boards, rooms, ids: [...new Set(ids)], along, cave: touchesCave(doc, squares) };
}

/** The other floors by how far they are from `here`, the one above before the one below. */
function outwards(floors: readonly Floor[], here: Floor): { floor: Floor; way: FloorWay }[] {
  const sorted = [...floors].sort((a, b) => b.level - a.level), at = sorted.indexOf(here), out: { floor: Floor; way: FloorWay }[] = [];
  for (let n = 1; n < sorted.length; n++) {
    if (at - n >= 0) out.push({ floor: sorted[at - n], way: 'above' });
    if (at + n < sorted.length) out.push({ floor: sorted[at + n], way: 'below' });
  }
  return out;
}

const isRead = (f: Floor): f is ReadFloor => f.doc !== null;

/**
 * The house picked whole by `ids` on `open`, with its other floors outwards from there. First the way home, floor by
 * floor to the ground floor, finds the house that the picked part belongs to. From there it is the same house whichever
 * floor it was picked on: outwards both ways, also over the floors passed before, go the parts that lie at least half
 * over or under what goes, until there are no more. On the open floor only those rooms go that are picked. Null without a whole
 * house, or when it is on this floor only and nothing of it stays elsewhere.
 */
export function houseOf(floors: readonly Floor[], open: string, ids: string[]): House | null {
  const here = floors.find((f) => f.id === open);
  if (!here || !isRead(here) || floors.length < 2) return null;
  const all = new Map<Floor, Part[]>(), partsOn = (f: ReadFloor): Part[] => {
    if (!all.has(f)) all.set(f, partsOf(f.doc));
    return all.get(f)!;
  };
  const picked = new Set(wholeRooms(here.doc, ids)?.rooms), mine = partsOn(here).filter((p) => p.rooms.some((id) => picked.has(id)));
  if (!mine.length || mine.some((p) => p.rooms.some((id) => !picked.has(id)))) return null;

  /** What goes: by floor, and all its squares on the open map. */
  const goes = new Map<Floor, Set<Part>>(), over = new Set<number>(), shiftTo = (f: ReadFloor) => floorShift(here.doc, f.doc);
  /** Takes the parts in; whether there was a new one among them. */
  const take = (floor: ReadFloor, parts: Iterable<Part>): boolean => {
    const have = goes.get(floor) ?? new Set(), fresh = [...parts].filter((p) => !have.has(p)), shift = shiftTo(floor);
    if (!fresh.length) return false;
    goes.set(floor, new Set([...have, ...fresh]));
    for (const p of fresh) for (const s of p.squares) over.add(place(s.x - shift.x, s.y - shift.y));
    return true;
  };
  const find = (f: ReadFloor, home: boolean) => goingOf(f.doc, partsOn(f), shiftTo(f), goes.get(f) ?? [], over, home);
  take(here, mine);

  let from: ReadFloor = here;
  for (const { floor, way } of outwards(floors, here)) {
    if (way === 'above' ? floor.level > 0 : floor.level < 0) continue;
    if (!isRead(floor) || !take(floor, find(floor, true).go)) break;
    from = floor;
  }
  // A part can lie over one that only goes because of a floor past it, so the way is gone again until nothing is new.
  let stays: Stays[], more: boolean;
  do {
    more = false;
    stays = [];
    /** Which ways have ended, and whether at a floor that stays: then what is past it stays too, wherever it lies. */
    const ended = new Map<FloorWay | null, { stays: boolean }>();
    for (const { floor, way } of [{ floor: from, way: null }, ...outwards(floors, from)]) {
      const { name } = floor, end = ended.get(way);
      if (!isRead(floor)) {
        stays.push({ name, why: 'closed' });
        ended.set(way, { stays: true });
        continue;
      }
      const { go, left } = find(floor, false);
      if (floor === here) {
        // Floor without rooms can't be picked, so that goes as on the other floors.
        const rooms = [...go].filter((p) => p.rooms.length);
        if (rooms.length > mine.length) stays.push({ name, why: 'unpicked' });
        if (take(floor, [...go].filter((p) => !p.rooms.length))) more = true;
      } else if (end) {
        if (end.stays ? partsOn(floor).length : go.size || left) stays.push({ name, why: 'beyond', ...(!end.stays && { apart: true as const }) });
      } else {
        if (left) stays.push({ name, why: 'elsewhere', ...(go.size && { part: true as const }) });
        if (!go.size) ended.set(way, { stays: left });
        if (take(floor, go)) more = true;
      }
    }
  } while (more);

  const others = outwards(floors, here).flatMap(({ floor }) => (isRead(floor) && goes.has(floor) ? [pieceOf(floor, shiftTo(floor), [...goes.get(floor)!])] : []));
  if (!others.length && stays.every((s) => s.why === 'unpicked')) return null;
  return { open: pieceOf(here, { x: 0, y: 0 }, [...goes.get(here)!], ids), others, stays };
}

/** "Attic, Upper floor and Cellar". */
export const list = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join());

/** "Upper floor and Cellar go along." and so on, for the panel. */
export function goesAlong(h: House): string {
  const said: string[] = [], go = [...h.others].sort((a, b) => b.floor.level - a.floor.level), names = go.map((p) => p.floor.name);
  const caves = go.filter((p) => p.cave).map((p) => p.floor.name);
  if (go.length) {
    const cave = go.length === 1 ? 'its cave stays' : caves.length === 1 ? `the cave on ${caves[0]} stays` : `the caves on ${list(caves)} stay`;
    said.push(`${list(names)} ${go.length > 1 ? 'go' : 'goes'} along${caves.length ? `, but ${cave}` : ''}.`);
  }
  const of = (yes: (s: Stays) => boolean) => h.stays.filter(yes).map((s) => s.name);
  const parts = of((s) => !!s.part), elsewhere = of((s) => s.why === 'elsewhere' && !s.part), closed = of((s) => s.why === 'closed');
  const beyond = of((s) => s.why === 'beyond' && !s.apart), apart = of((s) => !!s.apart), stay = (names: string[]) => `${list(names)} ${names.length > 1 ? 'stay' : 'stays'}`;
  if (h.stays.some((s) => s.why === 'unpicked')) said.push('The rest of this floor stays: pick it too to take it along.');
  if (parts.length) said.push(`Part of ${list(parts)} stays: most of it lies elsewhere.`);
  if (elsewhere.length) said.push(`${stay(elsewhere)}: most of ${elsewhere.length > 1 ? 'each' : 'it'} lies elsewhere.`);
  if (closed.length) said.push(`${list(closed)} can't be opened, so ${closed.length > 1 ? 'they stay' : 'it stays'}.`);
  if (beyond.length) said.push(`${stay(beyond)} too.`);
  if (apart.length) said.push(`${stay(apart)}: a floor between has nothing of this house.`);
  return said.join(' ');
}
