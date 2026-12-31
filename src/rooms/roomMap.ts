import { areaBox } from '../model/areas';
import type { Box } from '../model/boxSelect';
import { clipOfMap, pasteBy, type Clip } from '../model/clipboard';
import { GAP, gapsToRock, withoutGaps, type FloorClip } from '../model/floorClip';
import { floorCalled, floorShift } from '../model/floors';
import { createMap } from '../model/mapDoc';
import { putOrigin } from '../model/origin';
import { GROUND_SLOTS, type AssetId, type FloorOf, type MapDoc, type Vec2 } from '../model/types';

/** How large a picture is on the map, in squares; undefined when it isn't known. */
export type SizeOf = (asset: AssetId) => { w: number; h: number } | undefined;

const MAX_SIDE = 100;

interface Span { lo: number; hi: number }

/** The clip's things with their full size, across and down. */
function spans(clip: Clip, sizeOf: SizeOf): { x: Span; y: Span } {
  const x: Span = { lo: Infinity, hi: -Infinity }, y: Span = { lo: Infinity, hi: -Infinity };
  const add = (s: Span, lo: number, hi = lo) => { s.lo = Math.min(s.lo, lo); s.hi = Math.max(s.hi, hi); };
  for (const o of clip.objects) {
    const { w, h } = sizeOf(o.asset) ?? { w: 1, h: 1 }, a = (o.rotation * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    const rx = (o.scale * (w * c + h * s)) / 2, ry = (o.scale * (w * s + h * c)) / 2;
    add(x, o.pos.x - rx, o.pos.x + rx);
    add(y, o.pos.y - ry, o.pos.y + ry);
  }
  for (const p of [...clip.walls.flatMap((w) => w.points), ...[...clip.lights, ...clip.names, ...clip.notes].map((l) => l.pos)]) { add(x, p.x); add(y, p.y); }
  // Roads and rivers may run far off the map: only what is on it counts.
  const on = (v: number, size: number) => Math.max(0, Math.min(size, v)), { width, height } = clip.from;
  for (const p of clip.paths) for (const q of p.points) {
    add(x, on(q.x - p.width / 2, width), on(q.x + p.width / 2, width));
    add(y, on(q.y - p.width / 2, height), on(q.y + p.width / 2, height));
  }
  for (const b of clip.areas.map(areaBox)) { add(x, b.x, b.x + b.w); add(y, b.y, b.y + b.h); }
  for (const r of [clip.rooms, clip.boards]) if (r) { add(x, r.x, r.x + r.w); add(y, r.y, r.y + r.h); }
  return { x, y };
}

/** The squares a clip covers: its rooms when it has any, else its things with their full size, at least 1 × 1. */
export function clipSize(clip: Clip, sizeOf: SizeOf): { w: number; h: number } {
  if (clip.rooms) return { w: clip.rooms.w, h: clip.rooms.h };
  const { x, y } = spans(clip, sizeOf), side = ({ lo, hi }: Span) => Math.max(1, Math.round(hi - lo));
  return { w: side(x), h: side(y) };
}

/** Where a small map starts and how long its side is: whole squares around `s` and one more, or, where a map can't be that large, what is on the map it is from. */
function sideOf(s: Span, size: number): { from: number; side: number } {
  const lo = Math.floor(s.lo + 1e-9) - 1, hi = Math.ceil(s.hi - 1e-9) + 1;
  if (hi - lo <= MAX_SIDE) return { from: lo, side: hi - lo };
  const from = Math.max(lo, 0);
  return { from, side: Math.min(hi, size) - from };
}

/** The squares of the clip's own map that a small map of it takes in, with a margin of one. */
function frameOf(clip: Clip, sizeOf: SizeOf): Box {
  const { x, y } = spans(clip, sizeOf), across = sideOf(x, clip.from.width), down = sideOf(y, clip.from.height);
  return { x: across.from, y: down.from, w: across.side, h: down.side };
}

/** Throws when a floor has more kinds of ground than a layer holds. `whose` as in "This room has", and then `it`. */
function fits({ textures: { length } }: FloorClip, whose: string, it: 'it' | 'they'): void {
  if (length > GROUND_SLOTS) throw new Error(`${whose} ${length} kinds of ground, but in the Library ${it} can have only ${GROUND_SLOTS}.`);
}

/** What `frame` takes in of the clip's map, as a map of its own; for a floor of a house with its first corner. Throws, in words for the GM, when a floor has more textures than a layer holds. */
function smallMap(clip: Clip, name: string, frame: Box, as?: { floor: FloorOf; origin: Vec2 }): MapDoc {
  const doc = createMap({ name, width: frame.w, height: frame.h }), { boards, ...rest } = clip, { rooms } = rest;
  // Before anything lies on it: the trees of an area are counted from the first corner.
  if (as) {
    doc.floor = as.floor;
    putOrigin(doc, as.origin);
  }
  // Beside the ground's own texture there may not be a place for all of the floor's, nor beside the rooms' for all of the boards'.
  doc.layers.splice(1, 0, ...(rooms ? [{ id: 'floor', kind: 'paint' as const, name: 'Floor' }] : []), ...(boards ? [{ id: 'boards', kind: 'paint' as const, name: 'Boards' }] : []));
  const laid = <T extends { floor: FloorClip }>(x: T): T => ({ ...x, floor: (as?.floor.open ? withoutGaps : gapsToRock)(x.floor) });
  const on = as && floorCalled(as.floor.level);
  if (rooms) fits(laid(rooms).floor, on ? `The rooms on ${on} have` : 'This room has', on ? 'they' : 'it');
  if (boards) fits(laid(boards).floor, `The painted floor without a room${on ? ` on ${on}` : ''} has`, 'it');
  let n = 0;
  const put = (part: Clip, paint: string) => {
    const done = pasteBy(doc, part, { x: 0 - frame.x, y: 0 - frame.y }, { objects: 'objects', paint }, () => `r${n++}`);
    if ('notice' in done) throw new Error(done.notice);
    done.command.do(doc);
  };
  put(rooms ? { ...rest, rooms: laid(rooms) } : rest, rooms ? 'floor' : 'base');
  if (boards) put({ from: clip.from, layers: clip.layers, objects: [], walls: [], paths: [], areas: [], lights: [], names: [], notes: [], boards: laid(boards) }, 'boards');
  return doc;
}

/**
 * The clip as a small map with a margin of one square, as far as a map's largest size allows. It is moved by whole
 * squares, so that everything keeps its place within its square. Never taken from a turned clip.
 */
export const mapOfClip = (clip: Clip, name: string, sizeOf: SizeOf): MapDoc => smallMap(clip, name, frameOf(clip, sizeOf));

/** The building that the maps of a house are floors of. */
const HOUSE = 'house';

/**
 * The clip's floors as small maps, ground floor (else the one nearest to it) first; `level` is that of the floor in the
 * hand. Each has `floor.level`, and an `origin` that lays it right over the first. One floor alone is a map without
 * either, as `mapOfClip` makes it.
 */
export function mapsOfClip(clip: Clip, level: number, name: string, sizeOf: SizeOf): MapDoc[] {
  if (!clip.others?.length) return [mapOfClip(clip, name, sizeOf)];
  const floors = [{ level, shift: { x: 0, y: 0 }, clip }, ...clip.others.map((o) => ({ level: level + o.by, shift: o.shift, clip: o.clip }))]
    .sort((a, b) => Math.abs(a.level) - Math.abs(b.level) || b.level - a.level)
    .map((f) => {
      const frame = frameOf(f.clip, sizeOf);
      // Where the first square of the map in the hand lies on this small one.
      return { ...f, frame, at: { x: f.shift.x - frame.x, y: f.shift.y - frame.y } };
    });
  const [first] = floors;
  return floors.map((f) => {
    const { rooms, boards } = f.clip, open = f.level > 0 || !!boards || !!rooms?.floor.textures.includes(GAP);
    return smallMap(f.clip, name, f.frame, { floor: { building: HOUSE, level: f.level, ...(open && { open }) }, origin: { x: f.at.x - first.at.x, y: f.at.y - first.at.y } });
  });
}

/** What is kept of a clip as a room, with all the floors it has, and the squares it covers: those of the first floor. `level` is that of the floor in the hand. */
export function roomOf(clip: Clip, level: number, name: string, sizeOf: SizeOf): { docs: MapDoc[]; w: number; h: number } {
  const docs = mapsOfClip(clip, level, name, sizeOf);
  return { docs, ...clipSize(docs.length > 1 ? clipOfMaps(docs)! : clip, sizeOf) };
}

/** Back again: the first is the clip, the rest its `others`. Null when there is nothing on the first. */
export function clipOfMaps(docs: MapDoc[]): Clip | null {
  const [first, ...rest] = docs, clip = clipOfMap(first);
  if (!clip || !rest.length) return clip;
  const others = rest.flatMap((doc) => {
    const c = clipOfMap(doc);
    return c ? [{ by: doc.floor!.level - first.floor!.level, shift: floorShift(first, doc), clip: c }] : [];
  });
  return { ...clip, others };
}
